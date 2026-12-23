import 'server-only';
import { z } from 'zod';
import type { DocumentInput, ProcessedDocument } from '../../demo/pipeline';
import type { NotJoinedCode } from '../../document-ingestion/join';
import { MAX_RUN_DOCUMENTS, refusalText, RunRefused } from '../../document-ingestion/limits';
import { replayRun, storedReadings } from '../../history/replay';
import { sha256Hex, type RestoreBundle } from '../../history/saved-run';
import { replayInterpreter } from '../../interpretation/client';
import type { Extractor } from '../../interpretation/extract';
import { replayExtractor } from '../../processing/extractions';
import { createJob, runJob } from '../processing/jobs';
import type { ProcessingStore } from '../processing/store';
import { teamSavedRuns, type HistoryDeps } from '../workspace/history';
import { requireRole } from '../workspace/session';
import { reopenRun, type Reopened } from './reopen';
import { saveRun } from './save';

/**
 * Joins runs that are already in History into one longer run, without uploading or reading anything again. Each run is
 * first rebuilt from its own documents, with the caller's rights, and must still give its own result. Then all their files
 * go through the usual pipeline, which decides by itself whether they belong together. Neither the model nor OCR can be
 * reached from here: a file without a kept reading is a refusal. A refusal saves nothing.
 */
export type JoinSavedDeps = HistoryDeps & { processing: ProcessingStore | null; client?: string; clientHash?: string | null };
export type JoinSaved = { ok: true; id: string; already: boolean } | { ok: false; status: number; code: string; why: string | null; next: string | null };
export const joinRequestSchema = z.array(z.uuid()).min(2).max(MAX_RUN_DOCUMENTS).refine(ids => new Set(ids).size === ids.length);

const refuse = (status: number, code: string, why: string | null = null, next: string | null = null): JoinSaved => ({ ok: false, status, code, why, next });
const noReading: Extractor = async () => ({ error: 'No stored reading.' });
/** The uploaded file a processed document came from: a workbook, PDF or scan becomes a table with a fingerprint of its own. */
const fileOf = (d: ProcessedDocument) => !d.source ? d.sha256 : d.source.kind === 'WORKSHEET' ? d.source.workbookSha256 : d.source.fileSha256;
/** The pipeline's advice speaks to someone choosing files. On History the files are chosen already, so what to do is said here. */
const wrongFile = (one: string) => `Only periods of one ${one} can be joined. If a month was processed with the wrong file, process it again from Documents.`;
const INSTEAD: Partial<Record<NotJoinedCode, string>> = {
    OTHER_BUSINESS: wrongFile('business'), OTHER_CURRENCY: wrongFile('currency'), OTHER_ACCOUNT: wrongFile('account'),
    GAP: 'Process each missing month from Documents, then join.', SAME_FILE: 'Process one of these months again from Documents, with its own file, then join.',
    OVERLAP: 'Process one of them again from Documents, without the days the other has, then join.', TOO_MANY_ROWS: 'Start from a later month.',
    BALANCE: 'A transaction may be missing or read wrongly, or a file may belong to another account. Compare them with the originals, process the wrong one again from Documents, then join.',
};
const NEXT = { READING_NOT_KEPT: 'Process that month again from Documents, then join.', FILES_NOT_KEPT: 'Process that month again from Documents, then join.' } as Record<string, string>;

/** Every file once, in the order of the runs, with one bank history: the newest that covers every month, or none. */
async function filesTogether(runs: Reopened[]): Promise<DocumentInput[]> {
    const ends = (r: Reopened) => r.context.scope?.months.at(-1) ?? '', months = new Set(runs.flatMap(r => r.context.scope?.months ?? []));
    const files = new Map<string, DocumentInput>(), histories = new Map<string, { covers: string[]; until: string }>();
    for (const r of runs) for (const file of r.documents) {
        const sha256 = await sha256Hex(file.bytes), read = r.context.documents.filter(d => fileOf(d) === sha256);
        files.set(sha256, file);
        if (read.length && read.every(d => d.role === 'BANK_HISTORY')) histories.set(sha256, { covers: read.flatMap(d => d.periods), until: ends(r) });
    }
    const best = [...histories].filter(([, h]) => [...months].every(m => h.covers.includes(m))).sort(([, a], [, b]) => b.until.localeCompare(a.until))[0]?.[0];
    return [...files].flatMap(([sha256, file]) => histories.has(sha256) && sha256 !== best ? [] : [file]);
}

export async function joinSavedRuns(headers: Headers, runs: unknown, deps: JoinSavedDeps): Promise<JoinSaved> {
    const who = await requireRole(headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return refuse(who.refusal.status, who.refusal.code);
    const ids = joinRequestSchema.safeParse(runs);
    if (!ids.success) return refuse(400, 'INVALID_JOIN');
    const opened = await Promise.all(ids.data.map(id => reopenRun(headers, id, deps)));
    for (const r of opened) if (!r.ok) return refuse(r.status, r.code, r.reason, NEXT[r.code] ?? null);
    const parts = opened.filter(r => r.ok).sort((a, b) => (a.period ?? '').localeCompare(b.period ?? ''));

    const documents = await filesTogether(parts);
    if (documents.length > MAX_RUN_DOCUMENTS) return refuse(409, 'TOO_MANY_DOCUMENTS', refusalText('TOO_MANY_DOCUMENTS'));
    const interpretations: RestoreBundle['interpretations'] = Object.assign({}, ...parts.map(r => r.bundle.interpretations)), extractions = Object.assign({}, ...parts.map(r => storedReadings(r.bundle) ?? {}));
    // Once without a trace, so a refusal leaves nothing behind.
    let joined;
    try { joined = await replayRun(documents, { interpretations, extractions, job: { id: 'join', processingId: '' } }, noReading); }
    catch (error) { return error instanceof RunRefused ? refuse(409, error.code, refusalText(error.code)) : refuse(500, 'JOIN_FAILED'); }
    const no = joined.outputs.notJoined;
    if (no) return refuse(409, 'NOT_JOINED', no.why, INSTEAD[no.code] ?? no.next);
    if (joined.status === 'QUARANTINED' || !joined.outputs.joined.length) return refuse(409, 'NOT_JOINED', 'These files do not make one period that FinGence can verify.', 'Open each period and check its documents.');
    const same = (await teamSavedRuns(headers, deps))?.find(r => r.processingId === joined.processingId && r.filesKept);
    if (same) return { ok: true, id: same.id, already: true };

    const organization = who.principal.organization.id, member = who.principal.memberId;
    const job = { store: deps.processing, transport: deps.transport, organization, member, interpreter: replayInterpreter(interpretations, null), extractor: replayExtractor(extractions, noReading) };
    const created = await createJob(documents, deps.clientHash ?? null, job).catch(() => null);
    if (!created) return refuse(503, 'WORKSPACE_UNAVAILABLE');
    if ('error' in created) return refuse(423, created.error);
    let saved: Awaited<ReturnType<typeof saveRun>> | null = null;
    const status = await runJob(created.jobId, documents, deps.client ?? '', { ...job, saveRun: async (o, m, payload, files) => saved = await saveRun(o, m, payload, files, deps) });
    const kept = saved as Awaited<ReturnType<typeof saveRun>> | null;
    if (status !== 'COMPLETED') return refuse(500, 'JOIN_FAILED');
    if (!kept || 'error' in kept) return refuse(kept?.error === 'STORAGE_FULL' ? 507 : 502, kept?.error === 'STORAGE_FULL' ? 'STORAGE_FULL' : 'SAVE_FAILED');
    return { ok: true, id: kept.id, already: false };
}
