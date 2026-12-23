import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
vi.mock('server-only', () => ({}));
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { interpretationsOf } from '../../lib/document-ingestion/ingest';
import { MAX_SCANS } from '../../lib/document-ingestion/limits';
import { replayRun } from '../../lib/history/replay';
import { savedRunPayload, sha256Hex, type RestoreBundle } from '../../lib/history/saved-run';
import type { LayoutInterpreter } from '../../lib/interpretation/contracts';
import { replayExtractor, type StoredExtraction } from '../../lib/processing/extractions';
import { memoryFiles } from '../../lib/server/files/store';
import { joinSavedRuns } from '../../lib/server/history/join-saved';
import { saveRun } from '../../lib/server/history/save';
import { createJob, runJob } from '../../lib/server/processing/jobs';
import * as h from '../../lib/server/workspace/handlers';
import * as history from '../../lib/server/workspace/history';
import { newSecret, secretHash, type Store } from '../../lib/server/workspace/store';
import { doc, edit, figures, month, YEAR } from '../document-ingestion/monthly';
import { layoutPdf, reader } from '../document-ingestion/monthly-layouts';
import { rpcTransport, workspaceDatabase } from '../workspace/db';

/** Joining months that are already in History (step 4), against the real migrations, with the private bucket in memory. */
const ORIGIN = 'http://localhost:3000', store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' };
let files = memoryFiles(), db: PGlite, transport: typeof fetch, organization: string, ana: string, ben: string;
const post = (path: string, cookie: string | undefined, body: unknown) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { host: 'localhost:3000', origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const hdeps = () => ({ store, transport, attempts: async () => true });
const redeem = async (code: string) => (await h.join(post('/api/workspace/join', undefined, { code, password: 'correct horse battery' }), hdeps())).headers.get('set-cookie')!.split(';')[0];
const invite = async (by: string, email: string, role: string) => (await (await h.teamChange(post('/api/workspace/team', by, { action: 'invite', email, role }), hdeps())).json()).code as string;
const memberId = async (email: string) => (await db.query<{ id: string }>('select id::text from fingence_workspace.members where email = $1', [email])).rows[0].id;
const as = (cookie?: string) => new Headers(cookie ? { cookie } : {});
const deps = () => ({ store, transport, files, processing: { url: store.url, key: store.key, local: false } });
const count = async (table: string) => Number((await db.query<{ n: string }>(`select count(*)::text as n from ${table}`)).rows[0].n);
const ANA = 'ana@example.invalid', BEN = 'ben@example.invalid';

beforeAll(async () => {
    db = await workspaceDatabase(); transport = rpcTransport(db);
    const code = newSecret();
    await db.query('select public.fingence_workspace_bootstrap($1, $2, $3)', ['SAIC', 'super@example.invalid', secretHash(code)]);
    const admin = await redeem(await invite(await redeem(code), 'admin@example.invalid', 'ADMIN'));
    ana = await redeem(await invite(admin, ANA, 'FINANCE')); ben = await redeem(await invite(admin, BEN, 'FINANCE'));
    organization = (await db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id;
}, 60_000);
beforeEach(async () => { await db.exec('delete from fingence_workspace.saved_runs; delete from fingence_workspace.saved_files; delete from fingence_processing.jobs;'); files = memoryFiles(); });

/** A month processed in a browser, as History keeps it. */
async function keep(documents: DocumentInput[], email = ANA, interpreter: LayoutInterpreter | null = null, change: (b: RestoreBundle) => RestoreBundle = b => b) {
    const c = await processDocuments(documents, undefined, undefined, { interpreter });
    const saved = await saveRun(organization, await memberId(email), await savedRunPayload(c, documents, change({ interpretations: interpretationsOf(c.documents) }), '2026-12-20T03:00:00.000Z'), documents, deps());
    if ('error' in saved) throw Error(saved.error);
    return saved.id;
}
/** The same, processed by a server job, which keeps its readings of PDFs and scans. */
async function keepJob(documents: DocumentInput[], interpreter: LayoutInterpreter, email = ANA) {
    let id = '';
    const jobs = { store: deps().processing, transport, interpreter, organization, member: await memberId(email) }, created = await createJob(documents, null, jobs) as { jobId: string };
    expect(await runJob(created.jobId, documents, '127.0.0.1', { ...jobs, saveRun: async (o, m, p, d) => { const s = await saveRun(o, m, p, d, deps()); if ('id' in s) id = s.id; return s; } })).toBe('COMPLETED');
    return id;
}
const pair = (m: string) => [month('bank', m), month('ledger', m)];
const Q1 = ['2025-01', '2025-02', '2025-03'];
const join = (ids: string[], cookie = ben) => joinSavedRuns(as(cookie), ids, deps());
/** The run as the browser opens it. */
async function open(id: string, cookie = ben) {
    const run = await (await history.openSaved(new Request(`${ORIGIN}/x`, { headers: as(cookie) }), id, deps())).json() as { processingId: string; documents: { name: string; provenance: DocumentInput['provenance'] }[]; bundle: RestoreBundle };
    const documents = await Promise.all(run.documents.map(async (d, i) => ({ name: d.name, provenance: d.provenance, bytes: new Uint8Array(await (await history.savedDocument(new Request(`${ORIGIN}/x`, { headers: as(cookie) }), id, String(i), deps())).arrayBuffer()) })));
    return { run, context: await replayRun(documents, run.bundle) };
}
const made = async (ids: string[], cookie?: string) => { const r = await join(ids, cookie); if (!r.ok) throw Error(`${r.code} ${r.why ?? ''}`); return r; };

describe('joining months that are already in History', () => {
    it('gives the run that uploading the files together gives, whoever processed the months', async () => {
        const ids = [await keep(pair(Q1[2])), await keep(pair(Q1[0]), BEN), await keep(pair(Q1[1]))], stored = files.objects.size;
        const joined = await made(ids), { run, context } = await open(joined.id), together = await processDocuments(Q1.flatMap(pair), undefined, undefined, { job: { id: 'x', runner: 'BACKEND_JOB_RUNNER' } });
        expect(joined.already).toBe(false);
        expect(context.processingId).toBe(run.processingId); expect(run.processingId).toBe(together.processingId);
        expect(figures(context)).toEqual(figures(together)); expect(context.scope!.period).toBe('2025-01/2025-03');
        // The months stay, the files are not stored twice, and the run belongs to the person who joined them.
        expect(files.objects.size).toBe(stored); expect(await count('fingence_workspace.saved_runs')).toBe(4);
        expect((await (await history.listHistory(new Request(`${ORIGIN}/x?scope=mine`, { headers: as(ben) }), deps())).json()).runs.map((r: { period: string }) => r.period).sort()).toEqual(['2025-01', '2025-01/2025-03']);
    });
    it('adds a month to a longer run', async () => {
        const first = await made([await keep(pair(Q1[0])), await keep(pair(Q1[1]))]), all = await made([first.id, await keep(pair(Q1[2]))]);
        expect((await open(all.id)).run.processingId).toBe((await processDocuments(Q1.flatMap(pair))).processingId);
    });
    it('opens the run that already holds exactly these months instead of making a second one', async () => {
        const ids = [await keep(pair(Q1[0])), await keep(pair(Q1[1]))], first = await made(ids), again = await made([...ids].reverse(), ana);
        expect(again).toEqual({ ok: true, id: first.id, already: true }); expect(await count('fingence_processing.jobs')).toBe(1);
    });
    it('reads no PDF again and asks no AI: the kept readings are enough', async () => {
        const pdfs = (m: string) => Promise.all([layoutPdf('bank', m, m, { balances: true }), layoutPdf('ledger', m, m, { balances: true })]);
        const ids: string[] = [];
        for (const m of Q1) ids.push(await keepJob(await pdfs(m), reader()));
        const joined = await made(ids), { context } = await open(joined.id);
        expect(context.outputs.joined.map(j => j.files.length)).toEqual([3, 3]);
        expect(context.outputs.joined[0].checks.map(k => k.label)).toContain('Balances carry over');
        expect(context.documents.map(d => d.interpretation!.receipt!.mode)).toEqual(Array(6).fill('REPLAYED'));
        expect(context.processingId).toBe((await open(joined.id)).run.processingId);
    }, 60_000);
});

describe('one bank history for the joined months', () => {
    const until = (m: string) => { const [head, ...rows] = YEAR.history.split('\n'), k = head.split(',').indexOf('TransactionDate'); return doc(`history-to-${m}.csv`, [head, ...rows.filter(r => r.split(',')[k].slice(0, 7) <= m)].join('\n')); };
    it('is the newest one that covers them all', async () => {
        const ids = [await keep([...pair(Q1[0]), until(Q1[0])]), await keep([...pair(Q1[1]), until(Q1[1])])];
        const { context } = await open((await made(ids)).id);
        expect(context.documents.map(d => d.name).filter(x => x.startsWith('history'))).toEqual(['history-to-2025-02.csv']);
        expect(context.outputs.history.accepted).toBe(true);
    });
    it('is left out when none covers them all, so it is not set aside as wrong', async () => {
        const { context } = await open((await made([await keep([...pair(Q1[0]), until(Q1[0])]), await keep(pair(Q1[1]))])).id);
        expect(context.documents).toHaveLength(4); expect(context.quarantine.filter(q => q.kind === 'DOCUMENT')).toEqual([]);
    });
});

describe('what is refused, with nothing saved', () => {
    const nothing = async (runs: number) => { expect(await count('fingence_workspace.saved_runs')).toBe(runs); expect(await count('fingence_processing.jobs')).toBe(0); };
    it('a missing month, in words a person can act on', async () => {
        expect(await join([await keep(pair(Q1[0])), await keep(pair(Q1[2]))])).toMatchObject({ ok: false, status: 409, code: 'NOT_JOINED', why: 'February 2025 is missing from the bank statements.', next: 'Process each missing month from Documents, then join.' });
        await nothing(2);
    });
    it('another account of the same business', async () => {
        const other = [edit(month('bank', Q1[1]), 'AccountNumber', '999-000-1'), month('ledger', Q1[1])];
        expect(await join([await keep(pair(Q1[0])), await keep(other)])).toMatchObject({ ok: false, code: 'NOT_JOINED', why: expect.stringContaining('account'), next: 'Only periods of one account can be joined. If a month was processed with the wrong file, process it again from Documents.' });
        await nothing(2);
    });
    it('a month saved without its documents, a changed file, and a PDF whose reading was not kept', async () => {
        const jan = await keep(pair(Q1[0]));
        const pdf = await keep(await Promise.all([layoutPdf('bank', Q1[1], Q1[1], { balances: true }), layoutPdf('ledger', Q1[1], Q1[1], { balances: true })]), ANA, reader());
        expect(await join([jan, pdf])).toMatchObject({ ok: false, status: 409, code: 'READING_NOT_KEPT', why: expect.stringContaining('bank-2025-02.pdf') });
        const feb = await keep(pair(Q1[1]));
        await db.query('update fingence_workspace.saved_runs set files_kept = false where id = $1', [feb]);
        expect(await join([jan, feb])).toMatchObject({ ok: false, status: 409, code: 'FILES_NOT_KEPT' });
        await db.query('update fingence_workspace.saved_runs set files_kept = true where id = $1', [feb]);
        for (const path of [...files.objects.keys()]) if (path.includes(await sha256Hex(month('bank', Q1[1]).bytes))) files.objects.set(path, new Uint8Array([1]));
        expect(await join([jan, feb])).toMatchObject({ ok: false, status: 409, code: 'FILE_CHANGED' });
        await nothing(3);
    });
    it('anyone signed out, a run that is not the team’s, and a list that is not two to thirty runs', async () => {
        const jan = await keep(pair(Q1[0])), feb = await keep(pair(Q1[1]));
        expect(await join([jan, feb], '')).toMatchObject({ ok: false, status: 401 });
        expect(await join([jan, '00000000-0000-4000-8000-000000000000'])).toMatchObject({ ok: false, status: 404 });
        for (const ids of [[], [jan], [jan, jan], ['x', jan]]) expect(await join(ids), String(ids)).toMatchObject({ ok: false, status: 400, code: 'INVALID_JOIN' });
        await nothing(2);
    });
});

describe('scans that were read before', () => {
    it('do not count against how many one run can read', async () => {
        const png = (i: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, i]), scans = Array.from({ length: MAX_SCANS + 1 }, (_, i): DocumentInput => ({ name: `scan-${i}.png`, bytes: png(i), provenance: 'USER_SUPPLIED' }));
        await expect(processDocuments(scans, undefined, undefined, { extract: async () => ({ error: 'not read' }) })).rejects.toThrow('TOO_MANY_SCANS');
        const kept: Record<string, StoredExtraction> = {};
        for (const s of scans) { const sha = await sha256Hex(s.bytes); kept[sha] = { base64: btoa('a,b\n1,2\n'), source: { kind: 'OCR', file: s.name, fileSha256: sha, pages: 1, confidence: 90, notes: [], disputes: [] } }; }
        expect((await processDocuments(scans, undefined, undefined, { extract: replayExtractor(kept) })).status).toBe('QUARANTINED');
        // A server job passes on what was read before, so joining many scanned months is not refused either.
        const jobs = { store: deps().processing, transport, interpreter: null, organization }, created = await createJob(scans, null, jobs) as { jobId: string };
        expect(await runJob(created.jobId, scans, '127.0.0.1', { ...jobs, extractor: replayExtractor(kept) })).toBe('COMPLETED');
    });
});
