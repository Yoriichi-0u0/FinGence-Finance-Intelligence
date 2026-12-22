import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
vi.mock('server-only', () => ({}));
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { MAX_NEW_LAYOUTS, MAX_RUN_DOCUMENTS, MAX_SCANS, refusalText, tooManyFiles } from '../../lib/document-ingestion/limits';
import { runPayload, runPayloadSchema } from '../../lib/document-ingestion/run-payload';
import type { LayoutInterpreter } from '../../lib/interpretation/contracts';
import { savedRunPayload, savedRunSchema } from '../../lib/history/saved-run';
import { jobResult } from '../../lib/processing/job-result';
import { createJob, getJob, jobManifestSchema, runJob } from '../../lib/server/processing/jobs';
import type { Store } from '../../lib/server/workspace/store';
import { submitServerJob } from '../../components/demo/server-jobs';
import { textWorkbook } from '../interpretation/xlsx';
import { rpcTransport, workspaceDatabase } from '../workspace/db';

/** Room for monthly files (step 1 of joining them): one limit everywhere, and a set over it is refused, never cut to size. */
const LIMIT = 30, V16 = 'supabase/sql/workspace-v16-monthly-files.sql';
const sample = (name: string): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(`public/demo/${name}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const other = (i: number): DocumentInput => ({ name: `note-${i}.csv`, bytes: new TextEncoder().encode(`Remark,Number\nNothing to read here,${i}\n`), provenance: 'USER_SUPPLIED' });
/** A statement and a ledger that process, among other files that are only listed as set aside. */
const files = (n: number) => [sample('demo-bank-statement-2026-03.csv'), ...Array.from({ length: n - 2 }, (_, i) => other(i)), sample('demo-general-ledger-2026-03.csv')];
/** A finished run listing `n` documents. The pipeline itself refuses more than the limit, so what stores a run is checked apart from it. */
async function holding(n: number) {
    const c = await processDocuments(files(LIMIT)), more = files(n).map(d => c.documents.find(x => x.name === d.name) ?? { ...c.documents[1], name: d.name });
    expect(c.status).toBe('COMPLETED_WITH_EXCEPTIONS');
    return { ...c, documents: more };
}
const store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' };

describe('how many files one run takes', () => {
    it('is thirty: a year of monthly statements and ledgers, and a history', () => {
        expect(MAX_RUN_DOCUMENTS).toBe(LIMIT);
        expect(tooManyFiles(LIMIT)).toBeNull();
        expect(tooManyFiles(LIMIT + 4)).toBe('You chose 34 files, and one run takes at most 30. None of them were added. Choose fewer files and try again.');
        // An earlier choice stays on the page, so the message says so.
        expect(tooManyFiles(LIMIT + 4, 1)).toMatch(/try again\. The file you chose before is still here\.$/);
        expect(tooManyFiles(LIMIT + 4, 3)).toMatch(/try again\. The 3 files you chose before are still here\.$/);
    });
    it('is the same for a job, a stored run and a saved run', async () => {
        const manifest = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `${i}.csv`, provenance: 'USER_SUPPLIED' }));
        expect([LIMIT, LIMIT + 1].map(n => jobManifestSchema.safeParse(manifest(n)).success)).toEqual([true, false]);
        for (const [n, ok] of [[LIMIT, true], [LIMIT + 1, false]] as const) {
            const c = await holding(n);
            expect(runPayloadSchema.safeParse(runPayload(c)).success).toBe(ok);
            expect(savedRunSchema.safeParse(await savedRunPayload(c, files(n), { interpretations: {} }, new Date().toISOString())).success).toBe(ok);
        }
    });
    it('never leaves a document out of what is stored: the ledger is the last of these', async () => {
        const c = await holding(LIMIT + 1), names = files(LIMIT + 1).map(d => d.name);
        expect(runPayload(c).documents.map(d => d.name)).toEqual(names);
        expect(jobResult(c).documents.map(d => d.name)).toEqual(names);
    });
    it('the page refuses a larger choice instead of keeping the first files', () => {
        const page = readFileSync('components/demo/data-workspace.tsx', 'utf8');
        expect(page).toMatch(/tooManyFiles\(list\.length, selected\.length\)/);
        expect(page).not.toMatch(/\[\.\.\.list\]\.slice/); expect(page).not.toMatch(/up to 6 files/);
    });
});

describe('the database limit (workspace v16)', () => {
    const organization = randomUUID(), member = randomUUID();
    let db: PGlite, deps: { store: Store & { local: false }; transport: typeof fetch; interpreter: null; organization: string; member: string };
    beforeAll(async () => {
        db = await workspaceDatabase();
        await db.query(`insert into fingence_workspace.organizations (id, name) values ($1, 'Synthetic')`, [organization]);
        await db.query(`insert into fingence_workspace.members (id, organization_id, email, role, password_hash) values ($1, $2, 'pat@example.invalid', 'FINANCE', $3)`, [member, organization, 'x'.repeat(64)]);
        deps = { store: { ...store, local: false }, transport: rpcTransport(db), interpreter: null, organization, member };
    }, 60_000);
    const save = (async (org: string, who: string, run: Record<string, unknown>) => { await db.query('select public.fingence_workspace_save_run($1, $2, $3)', [org, who, JSON.stringify({ ...run, filesKept: false })]); return { id: 'x', filesKept: false }; }) as never;

    it('takes a job of thirty documents to the end and into History, with every document stored', async () => {
        const made = await createJob(files(LIMIT), null, deps) as { jobId: string };
        expect(await runJob(made.jobId, files(LIMIT), 'synthetic', { ...deps, saveRun: save })).toBe('COMPLETED');
        const { rows } = await db.query<{ n: number; stored: number; saved: number }>(`select r.document_count as n, (select count(*)::int from fingence_ingestion.documents d where d.run_id = r.id) as stored,
            (select jsonb_array_length(s.documents) from fingence_workspace.saved_runs s where s.processing_id = r.processing_id) as saved from fingence_ingestion.runs r`);
        expect(rows).toEqual([{ n: LIMIT, stored: LIMIT, saved: LIMIT }]);
    }, 60_000);
    it('refuses more in every place that stores them', async () => {
        await expect(createJob(files(LIMIT + 1), null, deps)).rejects.toThrow();
        const run = runPayload(await holding(LIMIT + 1));
        await expect(db.query('select public.fingence_ingestion_record_run($1)', [JSON.stringify(run)])).rejects.toThrow(/array of 1 to 30/);
        await expect(db.query(`insert into fingence_ingestion.runs (pipeline_version, processing_id, scope, document_count) values ('x', 'abcdef01', '{}', 31)`)).rejects.toThrow(/check constraint/);
        await expect(db.query(`update fingence_workspace.saved_runs set documents = (select jsonb_agg(i) from generate_series(1, 31) i)`)).rejects.toThrow(/check constraint/);
    });
    /** An interpreter that only counts how often it is asked: each call would be one paid model call. */
    const counting = () => { const asked: string[] = []; return { asked, interpreter: { async propose(e: { fileName: string }) { asked.push(e.fileName); return { proposal: { layout: { role: 'UNSUPPORTED' }, rationale: '', unresolved: [] }, receipt: { provider: 'GROQ', model: 'recorded-test', requestId: null, latencyMs: 0, inputTokens: null, outputTokens: null, estimatedUsd: null, mode: 'LIVE' } }; } } as unknown as LayoutInterpreter }; };
    const book = (sheets: number): DocumentInput => ({ name: 'book.xlsx', bytes: textWorkbook(Array.from({ length: sheets }, (_, i) => [`Sheet ${i}`, `Remark,Number,Kind ${i}\nNothing,${i},x\n`])), provenance: 'USER_SUPPLIED' });
    const pair = () => [sample('demo-bank-statement-2026-03.csv'), sample('demo-general-ledger-2026-03.csv')];
    it.each([
        ['more than thirty tables in one workbook', 'TOO_MANY_DOCUMENTS', () => [...pair(), book(LIMIT)]],
        ['more new layouts than AI can be asked about', 'TOO_MANY_LAYOUTS', () => [...pair(), book(MAX_NEW_LAYOUTS + 1)]],
    ] as const)('%s: stopped before the first model call, with its reason, and nothing is stored', async (_, code, documents) => {
        const { asked, interpreter } = counting(), made = await createJob(documents(), null, deps) as { jobId: string };
        expect(await runJob(made.jobId, documents(), 'synthetic', { ...deps, interpreter, saveRun: save })).toBe('FAILED');
        expect(asked).toEqual([]);
        expect(await getJob(made.jobId, false, deps)).toMatchObject({ status: 'FAILED', error: code, ingestionRunId: null });
        // The same in the browser, which has no job to fail.
        await expect(processDocuments(documents(), undefined, undefined, { interpreter })).rejects.toMatchObject({ code });
    });
    it.each([['with AI on', true], ['with AI off', false]] as const)('counts scans and PDFs before any of them is read, %s', async (_, on) => {
        const { asked, interpreter: ai } = counting(), interpreter = on ? ai : null, scans = Array.from({ length: MAX_SCANS + 1 }, (_, i): DocumentInput => ({ name: `${i}.pdf`, bytes: new TextEncoder().encode(`%PDF-1.4 ${i}`), provenance: 'USER_SUPPLIED' }));
        let read = 0;
        await expect(processDocuments([...pair(), ...scans], undefined, undefined, { interpreter, extract: async () => { read++; return { error: 'unused' }; } })).rejects.toMatchObject({ code: 'TOO_MANY_SCANS' });
        expect([read, asked.length]).toEqual([0, 0]);
    });
    it('still reads as many as before, and does not count files in the standard layout, or unknown tables while AI is off', async () => {
        const { asked, interpreter } = counting();
        expect((await processDocuments([...pair(), book(MAX_NEW_LAYOUTS)], undefined, undefined, { interpreter })).status).toBe('COMPLETED_WITH_EXCEPTIONS');
        expect(asked).toHaveLength(MAX_NEW_LAYOUTS);
        expect((await processDocuments(files(LIMIT))).documents).toHaveLength(LIMIT);
    });
    it.each([['TOO_MANY_DOCUMENTS', /at most 30 documents, and every sheet of an Excel file counts as one/], ['TOO_MANY_SCANS', /at most 8 scans or photos/], ['TOO_MANY_LAYOUTS', /at most 8 different layouts/]] as const)('the page says in plain words what to do about %s', async (error, words) => {
        vi.stubGlobal('fetch', (async (url: string) => Response.json(url.endsWith('/jobs') ? { jobId: 'j' } : { id: 'j', status: 'FAILED', stages: [], error }, { status: url.endsWith('/jobs') ? 202 : 200 })) as typeof fetch);
        try {
            const out = await submitServerJob(files(2), () => undefined, null, async () => undefined) as { refusal: string };
            expect(out.refusal).toMatch(words); expect(out.refusal).toMatch(/nothing was processed/);
            expect(out.refusal).toBe(refusalText(error));
        } finally { vi.unstubAllGlobals(); }
        expect(readFileSync('components/demo/context.tsx', 'utf8')).toMatch(/error instanceof RunRefused \? refusalText\(error\.code\)/);
    });
    it('changes only the number: the function is otherwise the one from v1, still for the service role alone, and it can be applied again', async () => {
        const fn = (path: string) => readFileSync(path, 'utf8').match(/function public\.fingence_ingestion_record_run[\s\S]+?\nend \$\$;/)![0];
        expect(fn(V16).replace('not between 1 and 30', 'not between 1 and 20').replace('1 to 30', '1 to 20')).toBe(fn('supabase/sql/ingestion-layer-v1.sql'));
        const before = (await db.query('select count(*)::int as n from fingence_workspace.saved_runs')).rows;
        await db.exec(readFileSync(V16, 'utf8'));
        expect((await db.query('select count(*)::int as n from fingence_workspace.saved_runs')).rows).toEqual(before);
        const { rows } = await db.query(`select r as role, has_function_privilege(r, 'public.fingence_ingestion_record_run(jsonb)', 'execute') as may from unnest(array['anon', 'authenticated', 'service_role']) r`);
        expect(rows).toEqual([{ role: 'anon', may: false }, { role: 'authenticated', may: false }, { role: 'service_role', may: true }]);
    });
    it('stops, and changes nothing, if an old limit stays under another name', async () => {
        const old = await workspaceDatabase({ until: 15 });
        await old.exec('alter table fingence_workspace.saved_runs rename constraint saved_runs_documents_check to some_other_name');
        await expect(old.exec(readFileSync(V16, 'utf8'))).rejects.toThrow(/limit of 20/);
        const { rows } = await old.query<{ n: number }>(`select count(*)::int as n from pg_constraint where conname in ('runs_document_count_check', 'jobs_inputs_check') and pg_get_constraintdef(oid) like '%20%'`);
        expect(rows).toEqual([{ n: 2 }]);
    }, 60_000);
});
