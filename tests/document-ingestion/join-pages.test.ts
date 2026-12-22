import { beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/data', useRouter: () => ({ push: () => undefined }) }));
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { qaFacts } from '../../lib/demo/questions';
import { MAX_RUN_DOCUMENTS, onceEach } from '../../lib/document-ingestion/limits';
import { setAside } from '../../lib/document-ingestion/set-aside';
import { sourceWords } from '../../lib/document-ingestion/source-words';
import { createManagementReport } from '../../lib/reporting/management-report';
import { createJob, getJob, runJob } from '../../lib/server/processing/jobs';
import { savedRunPayload, savedRunSchema, type SavedRunPayload } from '../../lib/history/saved-run';
import { saveRun } from '../../lib/server/history/save';
import { replayRun } from '../../lib/history/replay';
import { rpcTransport, workspaceDatabase } from '../workspace/db';
import { doc, month, months, shuffled, YEAR } from './monthly';
const { JoinedFilesPanel, NotJoinedPanel } = await import('../../components/demo/joined-files');
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { default: DemoDataWorkspace } = await import('../../components/demo/data-workspace');

const text = (node: ReactNode) => renderToStaticMarkup(node).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const year = () => [...months('bank'), ...months('ledger'), doc('history.csv', YEAR.history)];

describe('joined files on the pages and in the reports', () => {
    let c: ProcessingContext;
    beforeAll(async () => { c = await processDocuments(year()); }, 60_000);

    it('Documents says what was joined, what was checked and what could not be', () => {
        const said = text(createElement(JoinedFilesPanel, { joined: c.outputs.joined }));
        for (const x of ['12 bank statements joined, January 2025 to December 2025', '12 ledgers joined, January 2025 to December 2025', 'Same account', 'No missing month', 'could not check that one closes where the next opens']) expect(said).toContain(x);
    });
    it('a refusal gives the reason, what to do and no figure', async () => {
        const no = await processDocuments([...months('bank').filter(d => !d.name.includes('2025-07')), ...months('ledger')]);
        const said = text(createElement(NotJoinedPanel, { why: no.outputs.notJoined! }));
        expect(said).toContain('July 2025 is missing from the bank statements.'); expect(said).toContain('Add it and process again.'); expect(said).not.toMatch(/MYR|\d+\.\d\d/);
    });
    it('the chooser says how many files, and counts the very same file once', () => {
        const Provider = DemoProcessingProvider as (p: { enabled: boolean; children?: ReactNode }) => ReactNode;
        expect(text(createElement(Provider, { enabled: true }, createElement(DemoDataWorkspace)))).toContain(`up to ${MAX_RUN_DOCUMENTS} files`);
        const a = month('bank', '2025-01'), copy = { ...month('bank', '2025-01'), name: 'copy.csv' }, b = month('bank', '2025-02');
        expect(onceEach([a, copy, b])).toEqual({ files: [a, b], notice: 'copy.csv is the same file as bank-2025-01.csv. It counts once.' });
        expect(onceEach([a, b])).toEqual({ files: [a, b], notice: null });
    });
    it('names twelve files by their number, the first and the last, and one or two by name', () => {
        const words = ['12 bank statements: bank-2025-01.csv to bank-2025-12.csv', '12 general ledgers: ledger-2025-01.csv to ledger-2025-12.csv', 'bank history: history.csv'];
        expect(sourceWords(c.outputs.report!.sources)).toEqual(words);
        expect(sourceWords([{ role: 'BANK_STATEMENT', name: 'a.csv' }, { role: 'GENERAL_LEDGER', name: 'b.csv' }])).toEqual(['bank statement: a.csv', 'general ledger: b.csv']);
        expect(qaFacts(c)!.selection.fileName).toBe(words[0]);
    });
    it('the PDF report lists every file with its month and fingerprint', () => {
        const table = createManagementReport(c as Parameters<typeof createManagementReport>[0], new Date().toISOString()).sections.flatMap(s => s.tables ?? []).find(t => t.title === 'Source documents')!;
        expect(table.rows).toHaveLength(25);
        expect(table.rows[1]).toEqual(['BANK STATEMENT', 'bank-2025-02.csv', 'February 2025', expect.stringMatching(/^[0-9a-f]{64}$/)]);
    });
    it('two bank histories are set aside with words that fit', async () => {
        const two = await processDocuments([...year().slice(0, 24), doc('h1.csv', YEAR.history), doc('h2.csv', YEAR.history)]);
        const aside = two.documents.filter(d => d.role === 'BANK_HISTORY').map(d => setAside(d)!.why);
        expect(aside).toHaveLength(2); expect(aside[0]).toMatch(/more than one bank history/);
        expect(two.outputs.reconciliation).not.toBeNull();
    });
});

describe('a server job of twenty-five files', () => {
    it('are saved to History from the browser in the order they were chosen, though they are listed by date', async () => {
        const chosen = shuffled(year()), c = await processDocuments(chosen), sent = await savedRunPayload(c, chosen, { interpretations: {} }, new Date().toISOString());
        expect(c.documents.map(d => d.name)).not.toEqual(chosen.map(d => d.name));
        expect(sent.documents.map(d => d.name)).toEqual(chosen.map(d => d.name));
        const db = await workspaceDatabase(), organization = randomUUID(), member = randomUUID();
        await db.query(`insert into fingence_workspace.organizations (id, name) values ($1, 'Synthetic')`, [organization]);
        await db.query(`insert into fingence_workspace.members (id, organization_id, email, role, password_hash) values ($1, $2, 'pat@example.invalid', 'FINANCE', $3)`, [member, organization, 'x'.repeat(64)]);
        const put = new Map<string, number>(), files = { put: async (path: string, bytes: Uint8Array) => { put.set(path, bytes.byteLength); return true; } } as never;
        // The store compares each upload with its description, one by one (DOCUMENTS_MISMATCH).
        expect(await saveRun(organization, member, sent, chosen, { store: { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' }, transport: rpcTransport(db), files })).toMatchObject({ filesKept: true });
        expect(put.size).toBe(25);
    }, 60_000);
    it('that do not fit together ends with the reason stored, no figure, and the same refusal in the browser', async () => {
        const db = await workspaceDatabase(), organization = randomUUID(), member = randomUUID(), saved: SavedRunPayload[] = [], files = () => year().filter(d => d.name !== 'ledger-2025-07.csv');
        await db.query(`insert into fingence_workspace.organizations (id, name) values ($1, 'Synthetic')`, [organization]);
        await db.query(`insert into fingence_workspace.members (id, organization_id, email, role, password_hash) values ($1, $2, 'pat@example.invalid', 'FINANCE', $3)`, [member, organization, 'x'.repeat(64)]);
        const deps = { store: { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real', local: false }, transport: rpcTransport(db), interpreter: null, organization, member, saveRun: (async (_o: string, _m: string, p: SavedRunPayload) => { saved.push(p); return { id: 'x', filesKept: true }; }) as never };
        const { jobId } = await createJob(files(), null, deps) as { jobId: string };
        expect(await runJob(jobId, files(), 'synthetic', deps)).toBe('COMPLETED');
        const job = (await getJob(jobId, true, deps))!;
        expect(job).toMatchObject({ outcome: 'QUARANTINED', scope: null, flaggedCount: 1 }); expect(job.results?.reconciliation).toBeNull(); expect(job.results?.report).toBeNull();
        expect(job.flagged).toEqual([expect.objectContaining({ kind: 'DOCUMENT', reference: '11 ledgers', status: 'NOT_JOINED_GAP', reason: 'July 2025 is missing from the ledgers.' })]);
        // The browser re-checks a finished job from the same files, and a saved one from History, both with the job's bundle.
        const again = await replayRun(files(), { interpretations: job.interpretations, extractions: job.extractions, job: { id: jobId, processingId: job.processingId! } });
        expect(again.processingId).toBe(job.processingId); expect(again.outputs.notJoined).toMatchObject({ side: 'LEDGER', code: 'GAP' });
        // No unverified record is stored for a refused run, and it is kept in History as set aside.
        const { rows } = await db.query<{ n: number }>('select count(*)::int as n from fingence_ingestion.records'); expect(rows).toEqual([{ n: 0 }]);
        expect(saved).toMatchObject([{ status: 'QUARANTINED', processingId: job.processingId, period: null }]);
    }, 60_000);
    it('is stored with every record under its own file, saved to History, and re-checked to the same ID', async () => {
        const db = await workspaceDatabase(), organization = randomUUID(), member = randomUUID(), saved: SavedRunPayload[] = [];
        await db.query(`insert into fingence_workspace.organizations (id, name) values ($1, 'Synthetic')`, [organization]);
        await db.query(`insert into fingence_workspace.members (id, organization_id, email, role, password_hash) values ($1, $2, 'pat@example.invalid', 'FINANCE', $3)`, [member, organization, 'x'.repeat(64)]);
        const deps = { store: { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real', local: false }, transport: rpcTransport(db), interpreter: null, organization, member,
            saveRun: (async (_o: string, _m: string, p: SavedRunPayload) => { saved.push(p); return { id: 'x', filesKept: true }; }) as never };
        const { jobId } = await createJob(year(), null, deps) as { jobId: string };
        expect(await runJob(jobId, year(), 'synthetic', deps)).toBe('COMPLETED');
        const job = (await getJob(jobId, false, deps))!, local = await processDocuments(year());
        expect(job.processingId).toBe(local.processingId);
        const { rows } = await db.query<{ name: string; n: number; months: number }>(`select d.name, count(*)::int as n, count(distinct date_trunc('month', x.transaction_date))::int as months from fingence_ingestion.documents d join fingence_ingestion.records x on x.document_id = d.id where d.role <> 'BANK_HISTORY' group by d.name order by d.name`);
        expect(rows).toHaveLength(24); expect(rows.every(r => r.months === 1)).toBe(true);
        expect(rows.reduce((n, r) => n + r.n, 0)).toBe(local.outputs.bankRows.length + local.outputs.ledger!.rows.length);
        expect(saved).toHaveLength(1); expect(saved[0]).toMatchObject({ processingId: local.processingId, period: '2025-01/2025-12' }); expect(saved[0].documents).toHaveLength(25);
        const browser = { ...saved[0], bundle: { interpretations: {} } }; expect(savedRunSchema.safeParse(browser).success).toBe(true);
    }, 60_000);
});
