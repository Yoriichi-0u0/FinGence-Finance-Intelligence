import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { PGlite } from '@electric-sql/pglite';
vi.mock('server-only', () => ({}));
import { GPTFinancialSummaryView } from '../../components/reconciliation/gpt-financial-summary';
import type { GPTReviewControls } from '../../components/reconciliation/gpt-review';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { financeGPTView, onlyReferenceDiffers, pairVerificationResult, type GPTEvidenceView } from '../../lib/gpt-evidence-view';
import type { GPTReviewView } from '../../lib/gpt-review-view';
import type { TransactionDatabase } from '../../lib/server/db/postgres';
import { createJob, runJob } from '../../lib/server/processing/jobs';
import { websiteGPTReview } from '../../lib/server/reconciliation/website-gpt-review';
import { PostgresWebsiteGPTStore } from '../../lib/server/reconciliation/website-gpt-storage';
import { generateWebsiteJobGPT, type Owner } from '../../lib/server/reconciliation/website-job-gpt';
import { caller } from '../../lib/server/workspace/session';
import { secretHash, type Store } from '../../lib/server/workspace/store';
import { rpcTransport, workspaceDatabase } from '../workspace/db';

/**
 * A person may approve a suggested match when only the reference differs (#112, the owner's decision of 19 December 2026).
 * Everything else still has to hold: the same amount, currency and direction, at most two days apart, and no other record
 * that fits either side. The rules must also not have settled either record in another way. The real migrations, pipeline,
 * restricted database role and API in an in-memory Postgres; only the model's answer is written here.
 */
const store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' };
const organizationId = randomUUID();
let db: PGlite, transport: typeof fetch;
/** The app's own login, which has no table access: every statement of a transaction runs as it, as on the live site. */
const restricted = (): TransactionDatabase => ({
    transaction: async (work: (tx: never) => Promise<unknown>) => { try { return await db.transaction(async tx => {
        await tx.exec('set local session authorization fingence_ai06_website_login');
        return await work({ query: async (sql: string, values?: readonly unknown[]) => { const r = await tx.query(sql, values as unknown[]); return { rows: r.rows, rowCount: r.rows.length }; } } as never);
    }); } finally { await db.exec('set session authorization postgres'); } },
    close: async () => undefined,
}) as unknown as TransactionDatabase;

beforeAll(async () => {
    db = await workspaceDatabase(); transport = rpcTransport(db);
    for (const file of ['ai06-website-gpt-storage-review.sql', 'ai06-website-gpt-login-review.sql', 'ai06-unexplained-review-approval.sql', 'ai06-approve-reference-difference.sql']) await db.exec(readFileSync(`supabase/sql/${file}`, 'utf8'));
    await db.query(`insert into fingence_workspace.organizations (id, name) values ($1, 'Synthetic')`, [organizationId]);
}, 60_000);
// A new member for each test, because a source record can be approved only once by the same person.
let member: string, session: string, mine: PostgresWebsiteGPTStore;
beforeEach(async () => {
    member = randomUUID(); session = randomUUID().replaceAll('-', '') + 'T'.repeat(11);
    await db.query(`insert into fingence_workspace.members (id, organization_id, email, role, password_hash) values ($1, $2, $3, 'FINANCE', $4)`, [member, organizationId, `${member}@example.invalid`, 'x'.repeat(64)]);
    await db.query(`insert into fingence_workspace.sessions (member_id, token_hash, expires_at) values ($1, $2, now() + interval '1 hour')`, [member, secretHash(session)]);
    mine = new PostgresWebsiteGPTStore(restricted(), secretHash(session));
});

const sample = (): DocumentInput[] => ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv'].map(name => ({ name, bytes: new Uint8Array(readFileSync(`public/demo/${name}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }));
const settled = (): DocumentInput[] => ['bank', 'ledger'].map(name => ({ name: `${name}.csv`, bytes: new Uint8Array(readFileSync(`tests/reconciliation-persistence/fixtures/ai06-reference-link/${name}.csv`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }));
/** A server job with its saved suggestion: the model pairs the first bank record it is offered with the first ledger record. */
async function suggested(documents = sample(), change: (data: GPTEvidenceView) => void = () => undefined): Promise<{ owner: Owner; data: GPTEvidenceView }> {
    const deps = { store: { ...store, local: false }, transport, interpreter: null, organization: organizationId, member };
    const made = await createJob(documents, null, deps);
    if ('error' in made) throw Error(made.error);
    const owner = { organizationId, memberId: member, jobId: made.jobId };
    const complete = async (q: { user: string }) => { const offered = JSON.parse(q.user) as { bank: { id: string }[]; ledger: { id: string }[] }; return { content: { suggestions: [{ bankId: offered.bank[0].id, ledgerId: offered.ledger[0].id }], abstentions: [] }, receipt: { provider: 'GROQ', model: 'openai/gpt-oss-120b', requestId: 'x', latencyMs: 1, mode: 'LIVE', inputTokens: 1, outputTokens: 1, estimatedUsd: 0 } }; };
    const changing = { claim: mine.claim.bind(mine), audit: mine.audit.bind(mine), read: mine.read.bind(mine), save: async (o: Owner, data: GPTEvidenceView) => { change(data); await mine.save(o, data); } };
    let failed: unknown;
    expect(await runJob(made.jobId, documents, 'synthetic', { ...deps, saveRun: (async () => ({ id: 'x', filesKept: true })) as never, suggestions: async context => {
        await generateWebsiteJobGPT(context, owner, 'synthetic', { store: changing, complete: complete as never, admission: (async () => ({ admitted: true, reservedMicros: 0, settle: async () => undefined })) as never }).catch(e => { failed = e; });
    } })).toBe('COMPLETED');
    if (failed) throw failed;
    return { owner, data: (await mine.read(owner))! };
}
const ask = (jobId: string, body?: object) => websiteGPTReview(new Request(`https://synthetic.invalid/api/reconciliation/website-gpt-review?jobId=${jobId}`, { method: body ? 'POST' : 'GET', headers: { host: 'synthetic.invalid', origin: 'https://synthetic.invalid', 'content-type': 'application/json', cookie: `fingence_session=${session}` }, ...(body ? { body: JSON.stringify(body) } : {}) }),
    { store: hash => new PostgresWebsiteGPTStore(restricted(), hash), verify: headers => caller(headers, store, transport) });
const review = async (jobId: string) => await (await ask(jobId)).json() as GPTReviewView;
const decision = (data: GPTEvidenceView, choice: 'APPROVE' | 'REJECT' = 'APPROVE') => ({ decision: choice, ordinal: 0, requestId: randomUUID(), expectedEvidenceId: data.runs[0].evidenceId });
/** Straight to the database function, past the app's own check: the database has to refuse by itself as well. */
const direct = (owner: Owner, data: GPTEvidenceView) => { const { decision: action, ...payload } = decision(data); return db.query('select fingence_gpt_website.review($1, $2, $3, $4)', [secretHash(session), owner.jobId, action, JSON.stringify(payload)]); };
const results = async (jobId: string) => (await db.query<{ r: string }>('select reconciliation::text r from fingence_processing.results where job_id = $1', [jobId])).rows[0].r;
/** Rewrites what the rules stored for this pair, to reach states that the sample does not have. */
const restate = async (owner: Owner, change: (stored: { periods: { items: Record<string, unknown>[] }[]; entries: unknown[] }, item: Record<string, unknown>) => void, data: GPTEvidenceView) => {
    const stored = JSON.parse(await results(owner.jobId)), item = stored.periods.flatMap((p: { items: Record<string, unknown>[] }) => p.items).find((i: Record<string, unknown>) => i.bankRecordId === data.runs[0].items[0].bankId);
    change(stored, item); await db.query('update fingence_processing.results set reconciliation = $2 where job_id = $1', [owner.jobId, JSON.stringify(stored)]);
};

describe('a suggested match whose reference is the only difference', () => {
    it('can be approved on the March sample, through the API, and changes no figure', async () => {
        const { owner, data } = await suggested(), item = data.runs[0].items[0], before = await results(owner.jobId);
        expect(item).toMatchObject({ suggestionState: 'NEEDS_REVIEW', verification: { referenceAgreement: false, equalSignedCents: true, uniqueFinancialPartner: true } });
        expect([onlyReferenceDiffers(item), pairVerificationResult(item)]).toEqual([true, 'FAIL']);
        expect(await review(owner.jobId)).toMatchObject({ accountingEffect: 'NONE', items: [{ ordinal: 0, decision: 'PENDING', canApprove: true, canReject: true }] });
        const answer = await ask(owner.jobId, decision(data));
        expect([answer.status, await answer.json()]).toEqual([200, { version: 'website-gpt-review/1', ordinal: 0, decision: 'APPROVE', financialOutcome: 'UNRESOLVED', accountingEffect: 'NONE' }]);
        expect(await review(owner.jobId)).toMatchObject({ items: [{ decision: 'APPROVE', canApprove: false, canReject: false }] });
        expect(await results(owner.jobId)).toBe(before);
        expect(await mine.read(owner)).toEqual(data);
        expect((await db.query('select decision, bank_id, ledger_id, outcome from fingence_gpt_website.reviews where job_id = $1', [owner.jobId])).rows).toEqual([{ decision: 'APPROVE', bank_id: item.bankId, ledger_id: item.ledgerId, outcome: 'UNRESOLVED' }]);
        // A decision is final.
        expect((await ask(owner.jobId, decision(data, 'REJECT'))).status).toBe(409);
    });
    it('is tied to the table it was read from, not to the uploaded file, which differs for a workbook', async () => {
        const { owner } = await suggested(), change = (column: string) => db.query(`update fingence_ingestion.documents set ${column} = $2 where run_id = (select ingestion_run_id from fingence_processing.jobs where id = $1)`, [owner.jobId, '9'.repeat(64)]);
        await change('file_sha256');
        expect(await review(owner.jobId)).toMatchObject({ items: [{ canApprove: true }] });
        await change('table_sha256');
        expect(await review(owner.jobId)).toMatchObject({ items: [{ canApprove: false, canReject: true }] });
    });
    it('can be rejected instead', async () => {
        const { owner, data } = await suggested();
        expect((await ask(owner.jobId, decision(data, 'REJECT'))).status).toBe(200);
        expect(await review(owner.jobId)).toMatchObject({ items: [{ decision: 'REJECT', canApprove: false, canReject: false }] });
    });
    it('can be approved when the rules left both records unexplained', async () => {
        const { owner, data } = await suggested();
        await restate(owner, (_, item) => Object.assign(item, { resolution: 'UNEXPLAINED', category: 'UNEXPLAINED' }), data);
        expect((await ask(owner.jobId, decision(data))).status).toBe(200);
    });
    it('is approved once for the same records: a second run of the same documents offers only Reject', async () => {
        const first = await suggested(), second = await suggested();
        expect((await ask(first.owner.jobId, decision(first.data))).status).toBe(200);
        expect(await review(second.owner.jobId)).toMatchObject({ items: [{ canApprove: false, canReject: true }] });
        expect((await ask(second.owner.jobId, decision(second.data))).status).toBe(409);
    });
});

describe('stays refused, by the app and by the database itself', () => {
    const refused = async (owner: Owner, data: GPTEvidenceView) => {
        expect(await review(owner.jobId)).toMatchObject({ items: [{ canApprove: false, canReject: true }] });
        expect((await ask(owner.jobId, decision(data))).status).not.toBe(200);
        await expect(direct(owner, data)).rejects.toThrow(/AI06 review denied/);
        expect((await db.query('select 1 from fingence_gpt_website.reviews where job_id = $1', [owner.jobId])).rows).toEqual([]);
    };
    it('when the rules settled a record another way, such as a correcting entry', async () => {
        const { owner, data } = await suggested(settled());
        expect(onlyReferenceDiffers(data.runs[0].items[0])).toBe(true);
        await refused(owner, data);
    });
    it.each(['equalSignedCents', 'sameCurrency', 'sameDirection', 'dateWithinSevenDays', 'uniqueFinancialPartner', 'uniqueAssignment', 'authoritativeReferences', 'businessScope', 'pairTopology'])('when the %s check failed as well', async check => {
        const { owner, data } = await suggested(sample(), d => { d.runs[0].items[0].verification[check] = false; });
        expect(onlyReferenceDiffers(data.runs[0].items[0])).toBe(false);
        await refused(owner, data);
    });
    it('when a check is missing, not only when it is false', async () => {
        const { owner, data } = await suggested(sample(), d => { delete d.runs[0].items[0].verification.uniqueFinancialPartner; });
        expect(onlyReferenceDiffers(data.runs[0].items[0])).toBe(false);
        await refused(owner, data);
    });
    it.each([
        ['the stored amount is no longer the same', `update fingence_ingestion.records set signed_cents = signed_cents + 1`],
        ['the stored date is more than two days away', `update fingence_ingestion.records set transaction_date = transaction_date + 3`],
        ['the stored reference is not the one the person saw', `update fingence_ingestion.records set reference = 'CHANGED'`],
    ])('when %s', async (_, change) => {
        const { owner, data } = await suggested();
        await db.query(`${change} where record_id = $1 and document_id in (select d.id from fingence_ingestion.documents d join fingence_processing.jobs j on j.ingestion_run_id = d.run_id where j.id = $2)`, [data.runs[0].items[0].ledgerId, owner.jobId]);
        await refused(owner, data);
    });
    it('when another record in the books fits as well', async () => {
        const { owner, data } = await suggested(), item = data.runs[0].items[0];
        await db.query(`update fingence_ingestion.records set signed_cents = s.signed_cents, transaction_date = s.transaction_date from fingence_ingestion.records s join fingence_ingestion.documents d on d.id = s.document_id join fingence_processing.jobs j on j.ingestion_run_id = d.run_id
            where j.id = $2 and s.record_id = $1 and fingence_ingestion.records.document_id = s.document_id and fingence_ingestion.records.record_id = (select min(o.record_id) from fingence_ingestion.records o where o.document_id = s.document_id and o.record_id <> $1)`, [item.ledgerId, owner.jobId]);
        await refused(owner, data);
    });
    it.each<[string, (stored: { periods: { items: Record<string, unknown>[] }[]; entries: unknown[] }, item: Record<string, unknown>) => void]>([
        ['matched the bank record to another one', (_, item) => { item.ledgerRecordIds = ['SOMETHING-ELSE']; }],
        ['matched it for another reason', (_, item) => { item.category = 'DUPLICATE_BANK_MATCHED'; }],
        ['prepared an entry from it', (stored, item) => { stored.entries.push({ sourceRecordIds: [item.bankRecordId] }); }],
        ['linked it to another month', (_, item) => { item.link = { recordId: 'X' }; }],
        ['found a check that failed', stored => { (stored as unknown as { checks: { passed: boolean }[] }).checks[0].passed = false; }],
    ])('when the rules have since %s', async (_, change) => {
        const { owner, data } = await suggested();
        await restate(owner, change, data);
        await refused(owner, data);
    });
    it('for another member, and for a caller without the database role', async () => {
        const { owner, data } = await suggested(), other = new PostgresWebsiteGPTStore(restricted(), secretHash('S'.repeat(43)));
        await expect(other.reviewOperation(owner, 'APPROVE', { ordinal: 0, requestId: randomUUID(), expectedEvidenceId: data.runs[0].evidenceId })).rejects.toThrow();
        const open = (await db.query<{ f: string; who: string }>(`select p.proname f, r.rolname who from pg_proc p join pg_namespace n on n.oid = p.pronamespace cross join pg_roles r where n.nspname = 'fingence_gpt_website' and r.rolname in ('anon', 'authenticated', 'service_role', 'fingence_ai06_website_login') and has_function_privilege(r.oid, p.oid, 'execute') order by 1, 2`)).rows;
        expect(open.map(x => `${x.f}:${x.who}`)).toEqual(['operate:fingence_ai06_website_login', 'review:fingence_ai06_website_login']);
    });
});

describe('the page', () => {
    const row = async (canApprove: boolean, decision: 'PENDING' | 'APPROVE' | 'REJECT' = 'PENDING') => {
        const c = await processDocuments(sample()), b = c.outputs.resolution!.periods[0].items.find(i => i.category === 'REFERENCE_ONLY')!;
        const names = 'authoritativeRecordIds pairTopology uniqueSourceIdentities distinctRoles equalSignedCents'.split(' ');
        const data: GPTEvidenceView = { version: 'gpt-evidence-view/1', batchId: randomUUID(), processingId: c.processingId, runs: [{ evidenceId: 'a'.repeat(64), model: 'x', prompt: 'website-job-gpt/1', createdAt: new Date().toISOString(), bankSha256: 'b'.repeat(64), ledgerSha256: 'c'.repeat(64), outcome: 'UNRESOLVED', items: [
            { type: 'SUGGESTION', ordinal: 0, bankId: b.bankRecordId, ledgerId: b.ledgerRecordIds[0], recordId: null, bankReference: 'PAY-1', ledgerReference: 'PAY-2', explanation: '', reasons: ['VERIFICATION_FAILED', 'REVIEW_REFERENCE_NOT_VERIFIED'], verification: { ...Object.fromEntries(names.map(n => [n, true])), policy: 'website-pair-verifier/2', referenceAgreement: false }, score: null, outcome: 'UNRESOLVED' }] }] };
        const reviewControls: GPTReviewControls = { review: { version: 'website-gpt-review/1', evidenceId: 'a'.repeat(64), accountingEffect: 'NONE', items: [{ ordinal: 0, decision, canApprove, canReject: decision === 'PENDING' }] }, busy: false, message: '', decide: async () => undefined };
        return renderToStaticMarkup(createElement(GPTFinancialSummaryView, { data: financeGPTView(data), technical: false, reviewControls, view: 'SUGGESTED', onViewChange: () => undefined }));
    };
    it('offers both answers and says what differs and what approving does', async () => {
        const html = await row(true);
        expect([html.includes('>Approve</button>'), html.includes('>Reject</button>')]).toEqual([true, true]);
        expect(html).toContain('Only the reference differs');
        expect(html).toContain('changes no total');
        expect(html).not.toContain('approval is unavailable');
    });
    it.each([['APPROVE', 'You approved this match'], ['REJECT', 'You rejected this match']] as const)('says what was decided, and never that it was unavailable: %s', async (decision, says) => {
        const html = await row(false, decision);
        expect(html).toContain(says);
        expect(html).toContain('changes no total');
        expect(html).not.toContain('approval is unavailable');
        expect(html).not.toMatch(/>(Approve|Reject)<\/button>/);
    });
    it('offers only Reject when the server does not allow approval', async () => {
        const html = await row(false);
        expect([html.includes('>Approve</button>'), html.includes('>Reject</button>')]).toEqual([false, true]);
        expect(html).toContain('approval is unavailable');
    });
});
