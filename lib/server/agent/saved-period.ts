import 'server-only';
import { z } from 'zod';
import type { DocumentInput } from '../../demo/pipeline';
import { groundingIndex, type GroundingIndex } from '../../grounded-qa/tools';
import { replayRun, storedReadings } from '../../history/replay';
import { sha256Hex, type RestoreBundle } from '../../history/saved-run';
import { isExtractable } from '../../interpretation/extract';
import { objectPath } from '../files/store';
import { filesOf, loadSavedRun, type HistoryDeps } from '../workspace/history';

/**
 * The verified period behind a saved run, rebuilt on the server for the assistant. The browser sends only the run's ID,
 * never a figure: the caller's session decides whether they may open it, its documents come from private storage, and the
 * same pipeline runs again with the stored readings. If anything cannot be shown to be the same, there is no period, only
 * a reason. Nothing is read, guessed or fetched anew.
 */
const REFUSALS = {
    FILES_NOT_KEPT: [409, 'This run was saved without its documents, so it cannot be checked again here.'],
    FILES_UNAVAILABLE: [503, 'The saved documents cannot be reached right now. Please try again.'],
    FILE_CHANGED: [409, 'A saved document is not the one this run was made from.'],
    READING_NOT_KEPT: [409, 'This PDF or scan was read in the browser and its reading was not saved'],
    PERIOD_UNREADABLE: [409, 'The saved run could not be read back. Please process the documents again.'],
    PERIOD_CHANGED: [409, 'This saved result no longer matches this version of FinGence. Please process the documents again.'],
    NOTHING_VERIFIED: [409, 'This run has no verified bank figures to work from.'],
} as const satisfies Record<string, readonly [number, string]>;

export type SavedPeriod =
    | { ok: true; id: string; organizationId: string; memberId: string; index: GroundingIndex }
    | { ok: false; status: number; code: string; reason: string };
const refuse = (code: keyof typeof REFUSALS, detail = ''): SavedPeriod => ({ ok: false, status: REFUSALS[code][0], code, reason: `${REFUSALS[code][1]}${detail}` });

/** What the rebuild relies on; the pipeline's own gates check the readings and proposals themselves. */
const rowSchema = z.object({
    processingId: z.string(), filesKept: z.boolean(),
    documents: z.array(z.object({ name: z.string(), provenance: z.enum(['PUBLIC_SYNTHETIC_SAMPLE', 'USER_SUPPLIED']), sha256: z.string(), stored: z.boolean(), objectKey: z.string().nullable() })).min(1),
    bundle: z.object({
        interpretations: z.record(z.string(), z.object({ proposal: z.unknown(), receipt: z.looseObject({}), statedCurrency: z.string().optional(), reusedFrom: z.string().optional() })),
        extractions: z.record(z.string(), z.object({ base64: z.string(), source: z.looseObject({ kind: z.enum(['PDF_TEXT', 'OCR']), fileSha256: z.string() }) })).optional(),
        job: z.object({ id: z.string(), processingId: z.string() }).optional(),
    }),
});

export async function savedPeriod(headers: Headers, id: string, deps: HistoryDeps): Promise<SavedPeriod> {
    const got = await loadSavedRun(headers, id, deps);
    if (!got.ok) return { ok: false, status: got.status, code: got.code, reason: got.status === 503 ? 'The workspace cannot be reached right now. Please try again.' : got.status === 401 ? 'Please sign in again.' : 'This saved run was not found.' };
    const row = rowSchema.safeParse(got.run);
    if (!row.success) return refuse('PERIOD_UNREADABLE');
    const run = row.data, bundle = run.bundle as unknown as RestoreBundle, files = filesOf(deps);
    if (!run.filesKept || run.documents.some(d => !d.stored || !d.objectKey)) return refuse('FILES_NOT_KEPT');
    if (!files) return refuse('FILES_UNAVAILABLE');

    const read = await Promise.all(run.documents.map(d => files.read(objectPath(got.run.organizationId, d.sha256, d.objectKey!))));
    const documents: DocumentInput[] = [], readings = storedReadings(bundle) ?? {};
    for (const [i, d] of run.documents.entries()) {
        const bytes = read[i];
        if (!bytes) return refuse('FILES_UNAVAILABLE');
        if (await sha256Hex(bytes) !== d.sha256) return refuse('FILE_CHANGED');
        // A second OCR pass is not a re-check of the first (lib/processing/extractions.ts), so a missing reading ends here.
        if (isExtractable(bytes) && (!Object.hasOwn(readings, d.sha256) || readings[d.sha256].source.fileSha256 !== d.sha256)) return refuse('READING_NOT_KEPT', `: ${d.name}. Process the documents again as a server job to use it here.`);
        documents.push({ name: d.name, provenance: d.provenance, bytes });
    }
    const context = await replayRun(documents, bundle, async () => ({ error: 'No stored reading.' })).catch(() => null);
    if (!context) return refuse('PERIOD_UNREADABLE');
    if (context.processingId !== run.processingId) return refuse('PERIOD_CHANGED');
    const index = groundingIndex(context);
    return index ? { ok: true, id, organizationId: got.run.organizationId, memberId: got.who.principal.memberId, index } : refuse('NOTHING_VERIFIED');
}
