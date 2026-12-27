import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { quiet } from '../fixtures/quiet';
vi.mock('server-only', () => ({}));
import type { PGlite } from '@electric-sql/pglite';
import { setAiCallSink, type AiCall, type AiCaller } from '../../lib/ai-calls/index';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { interpretationsOf } from '../../lib/document-ingestion/ingest';
import { REVIEW_VERSION, type ReviewEvent, type ReviewReply } from '../../lib/fin/agent-wire';
import { savedRunPayload } from '../../lib/history/saved-run';
import { agentAnswer, reviewGet, reviewRun, reviewStatus } from '../../lib/server/agent/http';
import { findingCheck } from '../../lib/server/agent/review';
import { memoryFiles } from '../../lib/server/files/store';
import { saveRun } from '../../lib/server/history/save';
import * as h from '../../lib/server/workspace/handlers';
import { newSecret, secretHash, type Store } from '../../lib/server/workspace/store';
import { rpcTransport, workspaceDatabase } from '../workspace/db';
import { scriptedClaude, type Sent, type Step } from './claude-script';

/** Fin's own review of a run: real sign-in, real saved runs, real tools and checks. Only Claude's replies are scripted. */
const ORIGIN = 'http://localhost:3000';
const store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' }, files = memoryFiles();
type Saved = { run: string; processingId: string };
let db: PGlite, transport: typeof fetch, finance: string, other: string, march: Saved, open: Saved, openCount: number;
const post = (path: string, cookie: string | undefined, body: unknown) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { host: 'localhost:3000', origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const hdeps = () => ({ store, transport, attempts: async () => true });
const redeem = async (code: string) => (await h.join(post('/api/workspace/join', undefined, { code, password: 'correct horse battery' }), hdeps())).headers.get('set-cookie')!.split(';')[0];
const invite = async (by: string, email: string, role: string) => (await (await h.teamChange(post('/api/workspace/team', by, { action: 'invite', email, role }), hdeps())).json()).code as string;
const doc = (name: string, edit: (text: string) => string = t => t): DocumentInput => ({ name, bytes: new TextEncoder().encode(edit(quiet(readFileSync(join('public/demo', name), 'utf8')))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const MARCH = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'];

beforeAll(async () => {
    db = await workspaceDatabase(); transport = rpcTransport(db);
    const code = newSecret();
    await db.query('select public.fingence_workspace_bootstrap($1, $2, $3)', ['SAIC', 'super@example.invalid', secretHash(code)]);
    const superadmin = await redeem(code), admin = await redeem(await invite(superadmin, 'admin@example.invalid', 'ADMIN'));
    finance = await redeem(await invite(admin, 'finance@example.invalid', 'FINANCE')); other = await redeem(await invite(admin, 'other@example.invalid', 'FINANCE'));
    const organization = (await db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id;
    const member = (await db.query<{ id: string }>(`select id::text from fingence_workspace.members where email = 'finance@example.invalid'`)).rows[0].id;
    const save = async (documents: DocumentInput[], at: string) => {
        const c = await processDocuments(documents), saved = await saveRun(organization, member, await savedRunPayload(c, documents, { interpretations: interpretationsOf(c.documents) }, at), documents, { store, transport, files });
        if ('error' in saved) throw Error(saved.error);
        return { saved: { run: saved.id, processingId: c.processingId }, open: needsYou(c).length };
    };
    march = (await save(MARCH.map(n => doc(n)), '2026-12-17T03:00:00.000Z')).saved;
    // The same month with the rent missing from the books: one payment no rule can explain.
    const without = await save([doc(MARCH[0]), doc(MARCH[1], t => t.split('\n').filter(l => !/JALAN DEMO PROPERTIES/i.test(l)).join('\n')), doc(MARCH[2])], '2026-12-17T04:00:00.000Z');
    open = without.saved; openCount = without.open;
}, 60_000);

let log: { call: AiCall; caller: AiCaller | null }[] = [];
beforeEach(() => { vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'assistant,review'); vi.stubEnv('VERCEL', ''); for (const k of ['FINGENCE_AI_BUDGET_REST_URL', 'UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL']) vi.stubEnv(k, ''); log = []; setAiCallSink(async (call, caller) => { log.push({ call, caller }); }); });
afterEach(() => { setAiCallSink(null); vi.unstubAllEnvs(); });

const usage = { input_tokens: 100, output_tokens: 20 };
const look = (...names: string[]): Step => ({ usage, content: names.map((name, i) => ({ type: 'tool_use', id: `call_${name}_${i}`, name, input: {} })) });
type Said = [about: string, text: string, cites: string[]];
const say = (...parts: Said[]): Step => ({ usage, content: [{ type: 'text', text: JSON.stringify({ kind: 'ANSWER', parts: parts.map(([about, text, cites]) => ({ about, sentences: [{ text, cites }] })), links: [], nextStep: null }) }] });
const NOTHING: Said = ['finding 1', 'For {F1.period}, {F1.needYou} records need you.', ['F1']], CASH: Said = ['finding 2', 'Net cash movement was {F2.net}.', ['F2']];
const review = (script: ReturnType<typeof scriptedClaude>, saved = march, cookie: string | undefined = finance, more: object = {}) =>
    reviewRun(post('/api/ai/agent/review', cookie, { version: REVIEW_VERSION, ...saved, ...more }), { store, transport, files, client: script.client, sleep: async () => undefined });
const events = async (r: Response) => (await r.text()).trim().split('\n').map(l => JSON.parse(l) as ReviewEvent);
const replyOf = async (r: Response) => ((await events(r)).at(-1) as { reply: ReviewReply }).reply;
const words = (r: ReviewReply) => r.status === 'REVIEWED' ? r.findings.map(f => f.sentences.map(s => s.map(x => 'text' in x ? x.text : x.value).join('')).join(' ')) : [];

describe('Fin reviews a run without being asked a question', () => {
    it('sends each lookup as it starts, then the checked findings, with every figure filled in by code', async () => {
        const all = await events(await review(scriptedClaude([look('needs_you', 'cash_summary'), say(NOTHING, CASH)])));
        expect(all[0]).toEqual({ type: 'step', tools: ['needs_you', 'cash_summary'] });
        const reply = (all.at(-1) as { reply: ReviewReply }).reply;
        expect(reply).toMatchObject({ status: 'REVIEWED', by: 'Claude Opus 5.5', switched: false, tools: ['needs_you', 'cash_summary'], lookups: 2 });
        expect(words(reply)).toEqual(['For March 2026, 0 records need you.', expect.stringMatching(/^Net cash movement was MYR [\d,]+\.\d\d\.$/)]);
    });
    it('gives Claude the job and the period, and no amount until it looks one up', async () => {
        const script = scriptedClaude([look('needs_you'), say(NOTHING)]);
        await replyOf(await review(script));
        const first = JSON.parse((script.sent[0] as Sent).body.messages[0].content as string);
        expect(first.task).toMatch(/review/i);
        expect(first).toMatchObject({ topics: ['finding 1', 'finding 2', 'finding 3'], period: { period: '2026-03', currency: 'MYR' } });
        expect(JSON.stringify(first)).not.toMatch(/\d\.\d\d|"question"/);
    });
    it('uses the same rules and tools as a question, so both share one cache and neither can change anything', async () => {
        const asked = scriptedClaude([look('cash_summary'), { usage, content: [{ type: 'text', text: JSON.stringify({ kind: 'ANSWER', parts: [{ about: 'question', sentences: [{ text: 'Net cash movement was {F1.net}.', cites: ['F1'] }] }], links: [], nextStep: null }) }] }]), own = scriptedClaude([look('needs_you'), say(NOTHING)]);
        await (await agentAnswer(post('/api/ai/agent', finance, { version: 'fingence-agent-v1', ...march, name: 'Fin', tone: 'concise', page: '/', turns: [{ role: 'user', text: 'What was our net cash movement?' }] }), { store, transport, files, client: asked.client, sleep: async () => undefined })).text();
        await replyOf(await review(own));
        for (const part of ['system', 'tools', 'output_config', 'model'] as const) expect(JSON.stringify(own.sent[0].body[part])).toBe(JSON.stringify(asked.sent[0].body[part]));
    });
    it('is on the Technical log under its own name and the person whose run it is', async () => {
        await replyOf(await review(scriptedClaude([look('needs_you'), say(NOTHING)])));
        expect(log.map(l => [l.call.feature, l.call.provider, l.call.verdict])).toEqual([['fin-review', 'ANTHROPIC', null], ['fin-review', 'ANTHROPIC', 'ANSWERED']]);
        expect(log.every(l => l.caller?.memberId)).toBe(true);
    });
});

describe('what a review must hold', () => {
    const correction = (script: ReturnType<typeof scriptedClaude>, n: number) => JSON.stringify(script.sent[n].body.messages.at(-1));
    it('the first finding rests on the list Today shows, so an open payment cannot be left out', async () => {
        // One open record, so needs_you gives F1 (the list) and F2 (the record), and the cash is F3.
        expect(openCount).toBe(1);
        const skips = say(['finding 1', 'Net cash movement was {F3.net}.', ['F3']]), cash: Said = ['finding 2', 'Net cash movement was {F3.net}.', ['F3']];
        const script = scriptedClaude([look('needs_you', 'cash_summary'), skips, say(['finding 1', '{F1.needYou} record needs you, for {F1.total}.', ['F1']], cash)]), reply = await replyOf(await review(script, open));
        expect(correction(script, 2)).toMatch(/finding 1.*needs_you/);
        expect(words(reply)[0]).toMatch(/^\d+ record needs you, for MYR/);
    });
    it('cannot say that nothing is open when something is', async () => {
        const script = scriptedClaude([look('needs_you'), ...Array.from({ length: 3 }, () => say(['finding 1', 'Nothing needs you for {F1.period}.', ['F1']]))]);
        expect(await replyOf(await review(script, open))).toEqual({ status: 'STOPPED', reason: 'CHECK_FAILED', code: 'CHECK_OPEN_ITEMS' });
    });
    it('names a payment by its payee, date and amount, never by a record ID, which only Admins are shown', async () => {
        const withId = say(['finding 1', '{F1.needYou} record needs you: {F2.recordId}.', ['F1', 'F2']]), script = scriptedClaude([look('needs_you'), withId, say(['finding 1', '{F1.needYou} record needs you: {F2.amount} to {F2.counterparty} on {F2.date}.', ['F1', 'F2']])]);
        const reply = await replyOf(await review(script, open));
        expect(JSON.stringify(reply)).not.toMatch(/BANK-|GL-/);
        expect(words(reply)).toEqual(['1 record needs you: MYR 4,200.00 to Jalan Demo Properties on 14 March 2026.']);
        expect(correction(script, 2)).toMatch(/finding 1.*record's ID/);
    });
    it('nor by the ID of the other side, inside a field that explains why the books confirm a payment', async () => {
        // The flagged payment that the books hold: its outcome names the entry in the books, which is not among the fact's own records.
        const books: Step = { usage, content: [{ type: 'tool_use', id: 'n', name: 'needs_you', input: {} }, { type: 'tool_use', id: 'a', name: 'anomalies', input: { severity: 'ANY' } }] };
        const script = scriptedClaude([books, say(NOTHING, ['finding 2', 'The payment is not open: {F3.outcome}.', ['F3']]), say(NOTHING)]);
        expect(JSON.stringify(await replyOf(await review(script)))).not.toMatch(/GL-/); expect(correction(script, 2)).toMatch(/finding 2.*record's ID/);
    });
    it('but what else an outcome says in brackets is no ID', () => {
        const facts = (outcome: string) => new Map([['F1', { id: 'F1', query: 0, label: 'What needs a person', primary: 'needYou', fields: { needYou: { kind: 'COUNT' as const, n: 0 }, outcome: { kind: 'TEXT' as const, text: outcome } }, sources: [] }]]), part = (text: string) => ({ about: 'finding 1', sentences: [[{ text }]], cited: ['F1'] });
        expect(findingCheck!(part('It came 3 days late.'), facts('Flagged: the books hold it too (3 days late)'), [])).toBeNull();
        for (const id of ['GL-0041', 'RENT-MARCH', 'GL-1, GL-0041']) expect(findingCheck!(part(`The entry is ${id.split(', ').at(-1)}.`), facts(`Confirmed by the books (${id}); no action needed`), []), id).toMatch(/record's ID/);
    });
    it('nor by an ID it typed itself, even one without digits', () => {
        const facts = new Map([['F1', { id: 'F1', query: 0, label: 'Needs a person #1', primary: 'needsYouBecause', fields: { needsYouBecause: { kind: 'TEXT' as const, text: 'it looks unusual' } }, sources: [{ kind: 'BANK_ROW' as const, id: 'RENT-MARCH' }] }]]);
        const part = (text: string) => ({ about: 'finding 1', sentences: [[{ text }]], cited: ['F1'] });
        expect(findingCheck!(part('Look at RENT-MARCH first.'), facts, [])).toMatch(/record's ID/);
        expect(findingCheck!(part('Look at the rent first.'), facts, [])).toBeNull();
    });
    it('a sentence without a citation never reaches these checks: every one must cite a fact', async () => {
        const script = scriptedClaude([look('needs_you'), say(NOTHING, ['finding 2', 'The rest looks settled.', []]), say(NOTHING)]);
        expect((await replyOf(await review(script))).status).toBe('REVIEWED');
        expect(correction(script, 2)).toMatch(/finding 2: Answer matches the strict grounded-answer schema/);
    });
    it('holds at most three findings, and each says something new', async () => {
        const four = scriptedClaude([look('needs_you', 'cash_summary'), say(NOTHING, CASH, ['finding 4', 'Net cash movement was {F2.net}.', ['F2']]), say(NOTHING)]);
        expect((await replyOf(await review(four))).status).toBe('REVIEWED');
        expect(correction(four, 2)).toMatch(/finding 4/);
        const twice = scriptedClaude([look('needs_you', 'cash_summary'), say(NOTHING, CASH, ['finding 3', 'Net cash movement was {F2.net}.', ['F2']]), say(NOTHING, CASH)]);
        expect(words(await replyOf(await review(twice)))).toHaveLength(2);
        expect(correction(twice, 2)).toMatch(/finding 3.*finding 2/);
    });
    it('gives Claude two corrections, then shows what passed and never the one that failed', async () => {
        const bad: Said = ['finding 2', 'Net cash movement was MYR 100.00.', ['F2']], reply = await replyOf(await review(scriptedClaude([look('needs_you', 'cash_summary'), say(NOTHING, bad), say(NOTHING, bad), say(NOTHING, bad)])));
        expect(reply).toMatchObject({ status: 'REVIEWED', partial: true });
        expect(words(reply)).toEqual(['For March 2026, 0 records need you.']);
    });
    it('a finding that Claude dropped in its second try is not shown', async () => {
        const bad: Said = ['finding 1', 'Net cash movement was {F2.net}.', ['F2']];
        // The first try passed finding 2 alone, the second passed nothing: without finding 1 there is no review.
        expect(await replyOf(await review(scriptedClaude([look('needs_you', 'cash_summary'), say(bad, ['finding 2', 'Cash in was {F2.cashIn}.', ['F2']]), say(bad), say(bad)])))).toMatchObject({ status: 'STOPPED', reason: 'CHECK_FAILED' });
    });
    it('a reply without findings is not a review', async () => {
        const guide: Step = { usage, content: [{ type: 'text', text: JSON.stringify({ kind: 'GUIDE', parts: [{ about: 'finding 1', sentences: [{ text: 'Open Documents to start.', cites: [] }] }], links: [], nextStep: null }) }] };
        expect(await replyOf(await review(scriptedClaude([look('needs_you'), guide])))).toMatchObject({ status: 'STOPPED', reason: 'CHECK_FAILED' });
    });
});

describe('where the month-end check goes through the open items, the review does not repeat them', () => {
    /** One open record, the rent: F1 is the list, F2 the record, and the cash totals are F3. */
    const TOTAL: Said = ['finding 1', '{F1.needYou} record in {F1.period} needs a person, {F1.total} in total.', ['F1']], RENT: Said = ['finding 1', '{F1.needYou} record needs a person: {F2.amount} to {F2.counterparty}.', ['F1', 'F2']], MONEY: Said = ['finding 2', 'Net cash movement was {F3.net}.', ['F3']];
    const correction = (script: ReturnType<typeof scriptedClaude>) => JSON.stringify(script.sent[2].body.messages.at(-1)), taskOf = (script: ReturnType<typeof scriptedClaude>) => (JSON.parse((script.sent[0] as Sent).body.messages[0].content as string) as { task: string }).task;
    beforeEach(() => { vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'review,month-end'); });
    it('says how much is open, and nothing about a single item', async () => {
        const script = scriptedClaude([look('needs_you', 'cash_summary'), say(RENT, MONEY), say(TOTAL, MONEY)]), reply = await replyOf(await review(script, open));
        expect(taskOf(script)).toMatch(/month-end check goes through every open item/); expect(correction(script)).toMatch(/finding 1.*one open item/);
        expect(words(reply)).toEqual(['1 record in March 2026 needs a person, MYR 4,200.00 in total.', expect.stringMatching(/^Net cash movement/)]);
    });
    it('nor in another finding, from whatever lookup the record came', async () => {
        const rent: Step = { usage, content: [{ type: 'tool_use', id: 'n', name: 'needs_you', input: {} }, { type: 'tool_use', id: 't', name: 'transactions', input: { counterparty: 'Jalan Demo Properties', direction: 'ANY', sort: 'LATEST', limit: 1 } }] };
        const script = scriptedClaude([rent, say(TOTAL, ['finding 2', 'The latest payment was {F4.amount} on {F4.date}.', ['F4']]), say(TOTAL)]);
        expect(words(await replyOf(await review(script, open)))).toHaveLength(1); expect(correction(script)).toMatch(/finding 2.*one open item/);
    });
    it('a total that the open item is part of may still be said', async () => {
        const change: Step = { usage, content: [{ type: 'tool_use', id: 'n', name: 'needs_you', input: {} }, { type: 'tool_use', id: 'c', name: 'categories', input: { limit: 8 } }] };
        expect(words(await replyOf(await review(scriptedClaude([change, say(TOTAL, ['finding 2', 'Money out under {F7.category} was {F7.moneyOut}.', ['F7']])]), open)))).toHaveLength(2);
    });
    it('with nothing open, or without the month-end check, the review is the whole one', async () => {
        const none = scriptedClaude([look('needs_you', 'cash_summary'), say(NOTHING, CASH)]); await replyOf(await review(none)); expect(taskOf(none)).not.toMatch(/month-end check/);
        vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'review'); const alone = scriptedClaude([look('needs_you', 'cash_summary'), say(RENT, MONEY)]);
        expect(words(await replyOf(await review(alone, open)))[0]).toMatch(/Jalan Demo Properties/); expect(taskOf(alone)).not.toMatch(/month-end check/);
    });
    it('a GB10 that could do the check does not count for someone whose review Claude writes', async () => {
        vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'review'); vi.stubEnv('FINGENCE_GB10_URL', 'http://127.0.0.1:18435/v1');
        const script = scriptedClaude([look('needs_you', 'cash_summary'), say(RENT, MONEY)]);
        expect(words(await replyOf(await review(script, open)))[0]).toMatch(/Jalan Demo Properties/); expect(taskOf(script)).not.toMatch(/month-end check/);
    });
    it('one that was kept from before and describes an item is not shown again', async () => {
        const kept = async () => (await (await reviewGet(new Request(`${ORIGIN}/x?run=${open.run}`, { headers: { host: 'localhost:3000', cookie: other } }), { store, transport, files })).json()) as { kept: object | null; stale?: true };
        vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'review'); await replyOf(await review(scriptedClaude([look('needs_you', 'cash_summary'), say(RENT, MONEY)]), open)); expect((await kept()).kept).not.toBeNull();
        vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'review,month-end'); expect(await kept()).toEqual({ kept: null, stale: true });
        await replyOf(await review(scriptedClaude([look('needs_you', 'cash_summary'), say(TOTAL, MONEY)]), open)); expect((await kept()).kept).not.toBeNull();
    });
});

describe('who may have a run reviewed, and when', () => {
    it('is off unless the setting names it, whatever the assistant does', async () => {
        expect(await reviewStatus({ store, transport, files }).json()).toEqual({ available: true });
        for (const tasks of ['', 'assistant', 'report']) {
            vi.stubEnv('FINGENCE_CLAUDE_TASKS', tasks);
            expect(await reviewStatus({ store, transport, files }).json()).toEqual({ available: false });
            expect((await review(scriptedClaude([]))).status).toBe(404);
        }
    });
    it('turns away someone signed out, a run that is not there, and a period that is not the one on screen', async () => {
        const script = scriptedClaude([]);
        expect((await review(script, march, '')).status).toBe(401);
        expect((await review(script, { ...march, run: '00000000-0000-4000-8000-000000000001' }, other)).status).toBe(404);
        expect((await review(script, { ...march, processingId: 'a'.repeat(64) })).status).toBe(409);
        expect((await review(script, march, finance, { question: 'Anything else?' })).status).toBe(400);
        expect(script.sent).toEqual([]);
    });
    it('no other AI steps in when Claude cannot be reached', async () => {
        expect(await replyOf(await review(scriptedClaude([{ status: 402 }])))).toEqual({ status: 'STOPPED', reason: 'UNAVAILABLE', code: 'HTTP_402' });
    });
    it('one review at a time, and a question can still be asked meanwhile', async () => {
        const slow = await review(scriptedClaude([look('needs_you'), say(NOTHING)]));
        expect((await review(scriptedClaude([]))).status).toBe(409);
        const asked = await agentAnswer(post('/api/ai/agent', finance, { version: 'fingence-agent-v1', ...march, name: 'Fin', tone: 'concise', page: '/', turns: [{ role: 'user', text: 'Should we invest the spare cash?' }] }), { store, transport, files, client: scriptedClaude([]).client });
        expect(asked.status).toBe(200); await asked.text();
        expect((await replyOf(slow)).status).toBe('REVIEWED');
        expect((await replyOf(await review(scriptedClaude([look('needs_you'), say(NOTHING)])))).status).toBe('REVIEWED');
    });
});
