import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
vi.mock('server-only', () => ({}));
import type { PGlite } from '@electric-sql/pglite';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { interpretationsOf } from '../../lib/document-ingestion/ingest';
import { modelView } from '../../lib/grounded-qa/facts';
import { groundingIndex } from '../../lib/grounded-qa/tools';
import { replayRun } from '../../lib/history/replay';
import { savedRunPayload, type RestoreBundle } from '../../lib/history/saved-run';
import { extractDocument } from '../../lib/interpretation/extract';
import { stopOcr } from '../../lib/interpretation/ocr';
import type { LayoutInterpreter } from '../../lib/interpretation/contracts';
import { savedPeriod } from '../../lib/server/agent/saved-period';
import { agentEnv, MAX_OPENED, runAgentTool } from '../../lib/server/agent/tools';
import { memoryFiles } from '../../lib/server/files/store';
import { saveRun } from '../../lib/server/history/save';
import { createJob, runJob } from '../../lib/server/processing/jobs';
import * as h from '../../lib/server/workspace/handlers';
import * as history from '../../lib/server/workspace/history';
import { newSecret, secretHash, type Store } from '../../lib/server/workspace/store';
import { everyToolResult } from '../fin/battery';
import { CORRECT, wire } from '../interpretation/proposals';
import { rpcTransport, workspaceDatabase } from '../workspace/db';

/**
 * The assistant's server rebuilds a saved period from its stored documents and must read exactly what the person sees
 * when they reopen that run in the browser. Real migrations in an in-memory Postgres; the private bucket in memory; runs
 * saved through the same two paths as the app (a run processed in the browser, and a server job).
 */
const ORIGIN = 'http://localhost:3000';
const store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' };
const files = memoryFiles();
let db: PGlite, transport: typeof fetch, organization: string, admin: string, finance: string, finance2: string;
const deps = () => ({ store, transport, files });
const post = (path: string, cookie: string | undefined, body: unknown) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { host: 'localhost:3000', origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const as = (cookie?: string) => new Headers(cookie ? { cookie } : {});
const cookieOf = (res: Response) => res.headers.get('set-cookie')!.split(';')[0];
const hdeps = () => ({ store, transport, attempts: async () => true });
const redeem = async (code: string) => cookieOf(await h.join(post('/api/workspace/join', undefined, { code, password: 'correct horse battery' }), hdeps()));
const invite = async (by: string, email: string, role: string) => (await (await h.teamChange(post('/api/workspace/team', by, { action: 'invite', email, role }), hdeps())).json()).code as string;
const memberId = async (email: string) => (await db.query<{ id: string }>('select id::text from fingence_workspace.members where email = $1', [email])).rows[0].id;

beforeAll(async () => {
    db = await workspaceDatabase(); transport = rpcTransport(db);
    const code = newSecret();
    await db.query('select public.fingence_workspace_bootstrap($1, $2, $3)', ['SAIC', 'super@example.invalid', secretHash(code)]);
    admin = await redeem(await invite(await redeem(code), 'admin@example.invalid', 'ADMIN'));
    finance = await redeem(await invite(admin, 'finance@example.invalid', 'FINANCE'));
    finance2 = await redeem(await invite(admin, 'finance2@example.invalid', 'FINANCE'));
    organization = (await db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id;
}, 60_000);
afterAll(() => stopOcr());

const doc = (path: string): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(join('public/demo', path))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const MARCH = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'];
const SAMPLES: Record<string, () => DocumentInput[]> = {
    month: () => MARCH.map(doc),
    quarter: () => ['bank-statement-2026-q1-sgd', 'general-ledger-2026-q1-sgd', 'bank-history-2025-04-to-2026-03-sgd'].map(n => doc(`quarter/demo-${n}.csv`)),
    'full year': () => ['bank-statement-2025-fy-myr', 'general-ledger-2025-fy-myr', 'bank-history-2024-01-to-2025-12-myr'].map(n => doc(`full-year/demo-${n}.csv`)),
    // One ledger amount changed in memory, so the exception tools have an item no rule explains.
    'month with an unexplained item': () => MARCH.map(doc).map(d => d.name.includes('ledger') ? { ...d, bytes: new TextEncoder().encode(new TextDecoder().decode(d.bytes).replace('GrabFood Marketplace Payout,1567.26,0.00,1567.26', 'GrabFood Marketplace Payout,1500.00,0.00,1500.00')) } : d),
};
const receipt = { provider: 'GROQ' as const, model: 'recorded-test', requestId: null, latencyMs: 0, inputTokens: null, outputTokens: null, estimatedUsd: null, mode: 'LIVE' as const };
const recorded: LayoutInterpreter = { async propose(e) { const p = CORRECT[e.fileName]; return { proposal: p ? wire(p) : { layout: { role: 'UNSUPPORTED' }, rationale: '', unresolved: [] }, receipt }; } };

/** A run processed in the browser, saved to its person's History. */
async function saveInBrowser(documents: DocumentInput[], email = 'finance@example.invalid', change: (b: RestoreBundle) => RestoreBundle = b => b, interpreter: LayoutInterpreter | null = null) {
    const c = await processDocuments(documents, undefined, undefined, { interpreter });
    const payload = await savedRunPayload(c, documents, change({ interpretations: interpretationsOf(c.documents) }), '2026-12-17T03:00:00.000Z');
    const saved = await saveRun(organization, await memberId(email), payload, documents, deps());
    if ('error' in saved) throw Error(saved.error);
    return saved.id;
}
/** The same documents as a server job, which saves the run itself. */
async function saveInJob(documents: DocumentInput[], email: string, interpreter: LayoutInterpreter = recorded) {
    const jobs = { store: { url: store.url, key: store.key, local: false }, transport, organization, member: await memberId(email) };
    const created = await createJob(documents, null, jobs);
    if (!('jobId' in created)) throw Error(created.error);
    const saves: Promise<unknown>[] = [];
    const status = await runJob(created.jobId, documents, '127.0.0.1', { ...jobs, interpreter, saveRun: (o, m, p, d) => { const s = saveRun(o, m, p, d, deps()); saves.push(s); return s; } });
    expect(status).toBe('COMPLETED');
    return (await saves[0] as { id: string }).id;
}
/** What the browser shows for a saved run: its documents and bundle as History hands them out, then the browser's own restore. */
async function reopened(id: string, cookie: string): Promise<ProcessingContext> {
    const run = await (await history.openSaved(new Request(`${ORIGIN}/x`, { headers: { cookie } }), id, deps())).json() as { documents: DocumentInput[]; bundle: RestoreBundle };
    const documents = await Promise.all(run.documents.map(async (d, i) => ({ name: d.name, provenance: d.provenance, bytes: new Uint8Array(await (await history.savedDocument(new Request(`${ORIGIN}/x`, { headers: { cookie } }), id, String(i), deps())).arrayBuffer()) })));
    return replayRun(documents, run.bundle);
}
async function expectSame(id: string, cookie: string, atLeast: number) {
    const server = await savedPeriod(as(cookie), id, deps());
    if (!server.ok) throw Error(server.code);
    const browser = await reopened(id, cookie);
    expect(server.index.context).toEqual(browser);
    const mine = everyToolResult(server.index), theirs = everyToolResult(groundingIndex(browser)!);
    expect(mine.filter(r => r.result.ok).length).toBeGreaterThan(atLeast);
    expect(mine).toEqual(theirs);
    return server;
}
/** A bank statement that prints no currency, and the books of the same account. */
const UNSTATED = (): DocumentInput[] => [
    ['statement.csv', 'BANK Z\nACCOUNT STATEMENT\nAccount number 8633688652\nPeriod 01/2026\n\nDATE,DESCRIPTION,REFERENCE,AMOUNT,DC,BALANCE\n01/01/2026,CARD PURCHASE,R1,100.00,DB,900.00\n14/01/2026,SALARY CREDIT,R2,1500.00,CR,2400.00\n15/01/2026,ATM WITHDRAWAL,R3,400.00,DB,2000.00\n'],
    ['ledger.csv', 'LedgerEntryID,BusinessID,PostingDate,CashAccount,Currency,LedgerReference,LedgerMemo,Counterparty,CashAccountDebitMYR,CashAccountCreditMYR,SignedCashMovementMYR,CategoryLabel\n'
        + [['01', 'R1', '0.00', '100.00', '-100.00'], ['14', 'R2', '1500.00', '0.00', '1500.00'], ['15', 'R3', '0.00', '400.00', '-400.00']].map(([d, ref, dr, cr, s], n) => `G${n + 1},8633688652,2026-01-${d},1000-BANK,IDR,${ref},Entry ${n + 1},Party,${dr},${cr},${s},`).join('\n') + '\n'],
].map(([name, text]) => ({ name, bytes: new TextEncoder().encode(text), provenance: 'USER_SUPPLIED' }));
const unstatedLayout: LayoutInterpreter = { async propose() { return { receipt: { provider: 'GROQ', model: 'recorded-test', requestId: null, latencyMs: 0, inputTokens: null, outputTokens: null, estimatedUsd: null, mode: 'LIVE' }, proposal: {
    layout: { role: 'BANK_STATEMENT', headerLine: 5, dateFormat: 'DD/MM/YYYY', numberFormat: 'PLAIN', scope: { businessId: null, businessName: null, currency: null, statementPeriod: { line: 3, literal: '01/2026' } },
        columns: { recordId: null, date: 0, reference: 2, description: 1, counterparty: null, balance: 5, currency: null, businessId: null, businessName: null }, money: { representation: 'AMOUNT_AND_DIRECTION', amount: 3, direction: 4, inflowTokens: ['CR'], outflowTokens: ['DB'] } }, rationale: '', unresolved: [] } }; } };

const refusal = async (id: string, cookie = finance) => { const r = await savedPeriod(as(cookie), id, deps()); return r.ok ? 'OK' : `${r.status} ${r.code}`; };

describe('a saved period rebuilt on the server', () => {
    for (const [label, documents] of Object.entries(SAMPLES)) it(`${label}: every tool gives what the reopened run gives in the browser`, async () => {
        const server = await expectSame(await saveInBrowser(documents()), finance, 60);
        expect(server.index.context.runner).toBe('BROWSER_DEMO_RUNNER');
    }, 60_000);

    it('a PDF and a scan read by a server job: the stored readings are replayed, nothing is read again', async () => {
        const id = await saveInJob(['unfamiliar/bank-statement-march-2026.pdf', 'unfamiliar/general-ledger-cash-march-2026-scan.jpg', MARCH[2]].map(doc), 'finance@example.invalid');
        const server = await expectSame(id, finance, 60);
        expect(server.index.context.documents.map(d => d.source?.kind ?? null)).toEqual(['PDF_TEXT', 'OCR', null]);
        expect(server.index.context).toMatchObject({ runner: 'BACKEND_JOB_RUNNER', job: { id: expect.any(String) } });
        // Remove one stored reading: the run is turned away with its reason, and never read again.
        await db.query(`update fingence_workspace.saved_runs set bundle = jsonb_set(bundle, '{extractions}', '{}') where id = $1`, [id]);
        const refused = await savedPeriod(as(finance), id, deps());
        expect(refused).toMatchObject({ ok: false, code: 'READING_NOT_KEPT', reason: expect.stringContaining('bank-statement-march-2026.pdf') });
    }, 180_000);
});

describe('a saved period is turned away, with a reason, when it cannot be proved the same', () => {
    let id: string;
    beforeAll(async () => { id = await saveInBrowser(SAMPLES.month()); });
    const changed = async (set: string, fn: () => Promise<void>) => {
        await db.query('create temp table if not exists kept as select * from fingence_workspace.saved_runs where id = $1', [id]);
        await db.query(`update fingence_workspace.saved_runs set ${set} where id = $1`, [id]);
        try { await fn(); } finally { await db.query('update fingence_workspace.saved_runs s set processing_id = k.processing_id, files_kept = k.files_kept, documents = k.documents, bundle = k.bundle from kept k where s.id = k.id'); }
    };

    it('a changed processing ID', () => changed(`processing_id = 'abcdef0123456789abcdef01'`, async () => {
        expect(await savedPeriod(as(finance), id, deps())).toMatchObject({ ok: false, status: 409, code: 'PERIOD_CHANGED', reason: expect.stringMatching(/process the documents again/i) });
    }));
    it('a run saved without its documents', () => changed('files_kept = false', async () => expect(await refusal(id)).toBe('409 FILES_NOT_KEPT')));
    it('a document missing from storage, or whose bytes changed', async () => {
        const [path, bytes] = [...files.objects][0], original = bytes.slice();
        const mine = await saveInBrowser(SAMPLES.month());
        files.objects.delete(path); expect(await refusal(mine)).toBe('503 FILES_UNAVAILABLE');
        const other = original.slice(); other[other.length - 2] ^= 1;
        files.objects.set(path, other); expect(await refusal(mine)).toBe('409 FILE_CHANGED');
        files.objects.set(path, original); expect(await refusal(mine)).toBe('OK');
    });
    it('a PDF read in the browser, whose reading was not stored, even if one was sent without a job', async () => {
        const pdf = [doc('unfamiliar/bank-statement-march-2026.pdf'), doc(MARCH[1])];
        expect(await refusal(await saveInBrowser(pdf, undefined, undefined, recorded))).toBe('409 READING_NOT_KEPT');
        const sha = (await savedRunPayload(await processDocuments(SAMPLES.month()), pdf, { interpretations: {} }, '')).documents[0].sha256;
        const read = await extractDocument(pdf[0].name, pdf[0].bytes, sha);
        if ('error' in read) throw Error(read.error);
        // The browser ignores readings that did not come from a server job, so the server does too.
        expect(await refusal(await saveInBrowser(pdf, undefined, b => ({ ...b, extractions: { [sha]: { base64: Buffer.from(read.bytes).toString('base64'), source: read.source } } }), recorded))).toBe('409 READING_NOT_KEPT');
    }, 60_000);
    it('a run that verified nothing', async () => expect(await refusal(await saveInBrowser([doc(MARCH[0])]))).toBe('409 NOTHING_VERIFIED'));
    it('a damaged saved bundle', () => changed(`bundle = '{"interpretations": 4}'`, async () => expect(await refusal(id)).toBe('409 PERIOD_UNREADABLE')));
});

describe('the tools that read a person\'s other saved periods', () => {
    let open: string, quarter: string, theirs: string;
    beforeAll(async () => {
        quarter = await saveInBrowser(SAMPLES.quarter(), 'admin@example.invalid'); open = await saveInBrowser(SAMPLES.month(), 'admin@example.invalid');
        theirs = await saveInBrowser(SAMPLES.month(), 'finance2@example.invalid');
    }, 60_000);
    const envFor = async (id = open, cookie = admin, d = deps()) => { const p = await savedPeriod(as(cookie), id, deps()); if (!p.ok) throw Error(p.code); return agentEnv(p, as(cookie), d); };
    const run = async (env: Awaited<ReturnType<typeof envFor>>, name: string, args: object = {}) => { const r = await runAgentTool(env, { name, arguments: args }, []); return r.ok ? modelView(r.facts) : r.error; };

    it('list the whole team\'s periods, each set of documents once and without the open one, for a Finance user as for an Admin', async () => {
        const runs = await run(await envFor(), 'saved_runs') as { fields: Record<string, string> }[];
        expect(runs.find(r => r.fields.id === quarter)!.fields).toMatchObject({ currency: 'SGD', canBeOpened: 'yes' });
        // A teammate's run of the documents on screen is the same period again, so it is not offered as another one.
        expect(runs.map(r => r.fields.id)).not.toContain(open); expect(runs.map(r => r.fields.id)).not.toContain(theirs);
        expect(await run(await envFor(), 'saved_run_summary', { id: theirs })).toBe(`No saved period ${theirs}. Use saved_runs for the list.`);
        const teammate = await run(await envFor(theirs, finance2), 'saved_runs') as { fields: Record<string, string> }[];
        expect(teammate.map(r => r.fields.id)).toEqual(runs.map(r => r.fields.id));
        expect(Array.isArray(await run(await envFor(theirs, finance2), 'saved_run_summary', { id: quarter }))).toBe(true);
    });
    it('give another period\'s own figures, each labelled with that period', async () => {
        const facts = await run(await envFor(), 'saved_run_summary', { id: quarter }) as { label: string; fields: Record<string, string> }[];
        const there = await savedPeriod(as(admin), quarter, deps());
        if (!there.ok) throw Error(there.code);
        const own = await runAgentTool(agentEnv(there, as(admin), deps()), { name: 'cash_summary', arguments: {} }, []);
        expect(facts.length).toBeGreaterThan(3);
        expect(facts.every(f => f.label.startsWith('Saved period '))).toBe(true);
        expect(facts.map(f => f.fields.savedPeriod)).toEqual(facts.map(() => 'January 2026 to March 2026'));
        expect(facts[0].fields).toEqual(own.ok && { ...modelView(own.facts)[0].fields, savedPeriod: 'January 2026 to March 2026' });
        expect(JSON.stringify(facts)).toContain('SGD');
    });
    it('open at most two other periods in a task, and the same one again for free', async () => {
        const env = await envFor();
        for (let n = 0; n < MAX_OPENED; n++) env.opened.add(`other-${n}`);
        expect(await run(env, 'saved_run_summary', { id: quarter })).toBe('Only two other periods can be opened in one task.');
        env.opened.delete('other-0'); env.opened.add(quarter);
        expect(Array.isArray(await run(env, 'saved_run_summary', { id: quarter }))).toBe(true);
    });
    it('say so when there are none, or when the store cannot be reached, and never throw', async () => {
        const alone = { ...await envFor(), otherRuns: async () => [] };
        expect(JSON.stringify(await run(alone, 'saved_runs'))).toContain('There are no other saved periods.');
        const down = { ...deps(), transport: (async () => { throw new TypeError('network'); }) as typeof fetch };
        for (const [name, args] of [['saved_runs', {}], ['saved_run_summary', { id: quarter }]] as const) expect(await run(await envFor(open, admin, down), name, args), name).toBe('The saved runs cannot be read right now.');
    });
});

describe('who may have a period rebuilt', () => {
    let id: string;
    beforeAll(async () => { id = await saveInBrowser(SAMPLES.month()); });
    it('anyone in the team; never a signed-out visitor, someone turned off or a made-up ID', async () => {
        expect(await refusal(id, finance)).toBe('OK');
        expect(await refusal(id, admin)).toBe('OK');
        expect(await refusal(id, finance2)).toBe('OK');
        expect(await refusal('00000000-0000-4000-8000-000000000001', finance2)).toBe('404 NOT_FOUND');
        await db.query("update fingence_workspace.members set active = false where email = 'finance2@example.invalid'");
        expect(await refusal(id, finance2)).toMatch(/^401 /);
        await db.query("update fingence_workspace.members set active = true where email = 'finance2@example.invalid'");
        expect(await refusal(id, 'fingence_session=made-up')).toMatch(/^401 /);
        expect((await savedPeriod(as(), id, deps())).ok).toBe(false);
        expect(await refusal('not-an-id')).toBe('404 NOT_FOUND');
        expect(await savedPeriod(as(finance), id, { ...deps(), store: null })).toMatchObject({ ok: false, status: 503 });
    });
    it('nobody from another organization, whatever their role', async () => {
        // Production allows one organization (organizations_single); the rule must hold without that.
        await db.exec('drop index fingence_workspace.organizations_single');
        const other = (await db.query<{ id: string }>(`insert into fingence_workspace.organizations (name) values ('Other') returning id::text`)).rows[0].id;
        await db.query('update fingence_workspace.saved_runs set organization_id = $1 where id = $2', [other, id]);
        for (const who of [finance, admin]) expect(await refusal(id, who)).toBe('404 NOT_FOUND');
    });

    it('keeps the currency a person gave through a server job, the saved run, the browser and the assistant (#106)', async () => {
        const given = UNSTATED().map((d, i) => i ? d : { ...d, currency: 'IDR' }), id = await saveInJob(given, 'finance@example.invalid', unstatedLayout);
        // The browser's own re-check of the job: the same files without the answer, and what the job handed back.
        const run = await (await history.openSaved(new Request(`${ORIGIN}/x`, { headers: { cookie: finance } }), id, deps())).json() as { processingId: string; bundle: RestoreBundle };
        const checked = await replayRun(UNSTATED(), run.bundle);
        expect([checked.status, checked.scope?.currency, checked.processingId]).toEqual(['COMPLETED', 'IDR', run.processingId]);
        expect(run.bundle.job!.processingId).toBe(checked.processingId);
        // Three rows are too few for every tool in the battery, so the rebuilt periods themselves are compared.
        const server = await savedPeriod(as(finance), id, deps());
        if (!server.ok) throw Error(server.code);
        expect(server.index.context).toEqual(checked);
        expect(server.index.context.scope).toMatchObject({ currency: 'IDR', businessId: '8633688652' });
    });
});
