import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { setAiCallSink, type AiCall } from '../../lib/ai-calls/index';
import { AI_REPORT_SECTIONS } from '../../lib/ai-report/sections';
import { REPORT_VERSION, type ReportReply } from '../../lib/fin/agent-wire';
import { reportRun, reportStatus, reviewRun } from '../../lib/server/agent/http';
import { scriptedClaude, type Sent, type Step } from './claude-script';
import { agentWorld, post, type SavedRun } from './world';

/** The report's commentary: real sign-in, real saved runs, real tools and checks. Only Claude's replies are scripted. */
let w: Awaited<ReturnType<typeof agentWorld>>, log: AiCall[] = [];
beforeAll(async () => { w = await agentWorld(); }, 60_000);
beforeEach(() => { vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'report'); vi.stubEnv('VERCEL', ''); for (const k of ['FINGENCE_AI_BUDGET_REST_URL', 'UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL']) vi.stubEnv(k, ''); log = []; setAiCallSink(async c => { log.push(c); }); });
afterEach(() => { setAiCallSink(null); vi.unstubAllEnvs(); });

const usage = { input_tokens: 100, output_tokens: 20 };
/** One look at everything; `factOf` then finds each fact by its label, as their numbers depend on the run. */
const LOOK = ['cash_summary', 'reconciliation', 'anomalies', 'needs_you', 'cash_plan'];
const INPUT: Record<string, object> = { reconciliation: { status: 'ALL_EXCEPTIONS' }, anomalies: { severity: 'ANY' } };
const look: Step = { usage, content: LOOK.map(name => ({ type: 'tool_use', id: `call_${name}`, name, input: INPUT[name] ?? {} })) };
type Said = Record<string, [text: string, cite: string]>;
const factOf = (sent: Sent, label: RegExp) => sent.body.messages.flatMap(m => Array.isArray(m.content) ? m.content as { type: string; content: string }[] : []).filter(c => c.type === 'tool_result')
    .flatMap(c => (JSON.parse(c.content) as { facts: { id: string; label: string }[] }).facts).find(f => label.test(f.label))!.id;
const FACT = { cash: /^Cash summary/, books: /^Reconciliation of/, unusual: /^Anomaly review/, open: /^What needs a person/, plan: /^Planned month/ };
/** Good sentences for all five sections, with any of them replaced. */
const say = (change: (f: Record<keyof typeof FACT, string>) => Said = () => ({})) => (sent: Sent): Step => {
    const f = Object.fromEntries(Object.entries(FACT).map(([k, label]) => [k, factOf(sent, label)])) as Record<keyof typeof FACT, string>;
    const all: Said = {
        summary: [`Net cash movement was {${f.cash}.net}.`, f.cash], cash: [`Money in was {${f.cash}.moneyIn} and money out {${f.cash}.moneyOut}.`, f.cash],
        reconciliation: [`{${f.books}.onBothSides} payments and receipts are on both sides, and {${f.books}.entriesReady} entries are ready to enter.`, f.books], review: [`{${f.unusual}.candidates} records looked unusual.`, f.unusual],
        outlook: [`For {${f.plan}.period}, the plan is a net cash movement of {${f.plan}.net}. It is a plan, not a promise.`, f.plan], ...change(f),
    };
    return { usage, content: [{ type: 'text', text: JSON.stringify({ kind: 'ANSWER', parts: Object.entries(all).filter(([, v]) => v[0]).map(([about, [text, cite]]) => ({ about, sentences: [{ text, cites: [cite] }] })), links: [], nextStep: null }) }] };
};
const report = (script: ReturnType<typeof scriptedClaude>, saved: SavedRun = w.march, cookie: string | undefined = w.finance, more: object = {}) => reportRun(post('/api/ai/agent/report', cookie, { version: REPORT_VERSION, ...saved, ...more }), { ...w.deps, client: script.client, sleep: async () => undefined });
const events = async (r: Response) => (await r.text()).trim().split('\n').map(l => JSON.parse(l) as { type: string; tools?: string[]; reply?: ReportReply });
const replyOf = async (r: Response) => (await events(r)).at(-1)!.reply!;
const words = (r: ReportReply) => r.status === 'WRITTEN' ? Object.fromEntries(r.sections.map(s => [s.id, s.sentences.map(x => x.map(y => 'text' in y ? y.text : y.value).join('')).join(' ')])) : {};
const correction = (script: ReturnType<typeof scriptedClaude>, n: number) => JSON.stringify(script.sent[n].body.messages.at(-1));

describe('Claude writes the commentary of the report', () => {
    it('studies the period, then writes all five sections, with every figure filled in by code', async () => {
        const all = await events(await report(scriptedClaude([look, say()])));
        expect(all[0]).toEqual({ type: 'step', tools: LOOK });
        const reply = all.at(-1)!.reply!;
        expect(reply).toMatchObject({ status: 'WRITTEN', by: 'Claude Opus 5.6', lookups: 5, sections: AI_REPORT_SECTIONS.map(s => ({ id: s.id })) });
        expect(words(reply).cash).toBe('Money in was MYR 68,633.32 and money out MYR 40,401.31.');
        expect(words(reply).outlook).toMatch(/^For April 2026, the plan is a net cash movement of MYR [\d,.]+\./);
    });
    it('is one task, logged as the AI report, and is told the period but no amount', async () => {
        const script = scriptedClaude([look, say()]);
        await replyOf(await report(script));
        expect(log.map(c => [c.feature, c.provider, c.verdict])).toEqual([['report-explain', 'ANTHROPIC', null], ['report-explain', 'ANTHROPIC', 'ANSWERED']]);
        const first = JSON.parse(script.sent[0].body.messages[0].content as string);
        expect(first.topics).toEqual(['summary', 'cash', 'reconciliation', 'review', 'outlook']);
        expect(JSON.stringify(first)).not.toMatch(/\d\.\d\d/);
    });
    it('carries no record IDs or labels that hold them', async () => {
        expect(JSON.stringify(await replyOf(await report(scriptedClaude([look, say()]), w.open)))).not.toMatch(/BANK-|GL-/);
    });
});

describe('what a section must hold', () => {
    it('must be about its own subject, not a correct sentence about something else', async () => {
        const script = scriptedClaude([look, say(f => ({ outlook: [`Net cash movement was {${f.cash}.net}.`, f.cash] })), say()]);
        expect((await replyOf(await report(script))).status).toBe('WRITTEN');
        expect(correction(script, 2)).toMatch(/outlook: it must rest on facts from cash_plan/);
    });
    it('the cash section may rest on a category or a payee, as its job asks', async () => {
        const study: Step = { usage, content: [...(look as { content: Record<string, unknown>[] }).content, ...[['categories', { limit: 3 }], ['counterparties', { direction: 'OUT', limit: 3 }]].map(([name, input]) => ({ type: 'tool_use', id: `call_${name}`, name, input }))] };
        for (const [label, text] of [[/^Category #2 by size/, 'Money out under {F.category} was {F.moneyOut}.'], [/^Counterparty #1 by/, 'The largest payee was {F.name}.']] as const) {
            const step = (sent: Sent): Step => { const id = factOf(sent, label); return say(() => ({ cash: [text.replaceAll('F.', `${id}.`), id] }))(sent); };
            const reply = await replyOf(await report(scriptedClaude([study, step])));
            expect(words(reply).cash, String(label)).toMatch(/Payroll/);
        }
    });
    it('cannot say that nothing is open when a payment is', async () => {
        const wrong = say(f => ({ reconciliation: [`Nothing needs you for {${f.open}.period}.`, f.open] })), reply = await replyOf(await report(scriptedClaude([look, wrong, wrong, wrong]), w.open));
        expect(Object.keys(words(reply))).toEqual(['summary', 'cash', 'review', 'outlook']);
    });
    it('keeps the sections that passed, and leaves the others to FinGence', async () => {
        const typed = say(() => ({ cash: ['Money in was MYR 1.00.', 'F1'] }));
        expect(Object.keys(words(await replyOf(await report(scriptedClaude([look, typed, typed, typed])))))).toEqual(['summary', 'reconciliation', 'review', 'outlook']);
    });
    it('is asked again when a section is missing', async () => {
        const script = scriptedClaude([look, say(() => ({ outlook: ['', ''] })), say()]);
        expect(Object.keys(words(await replyOf(await report(script))))).toHaveLength(5);
        expect(correction(script, 2)).toMatch(/no part about \\"outlook\\"/);
    });
});

describe('who may have a report written, and when', () => {
    it('is off unless the setting names it', async () => {
        expect(await reportStatus(w.deps).json()).toEqual({ available: true });
        vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'assistant,review');
        expect(await reportStatus(w.deps).json()).toEqual({ available: false });
        expect((await report(scriptedClaude([]))).status).toBe(404);
        vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'report');
        expect((await reviewRun(post('/api/ai/agent/review', w.finance, {}), w.deps)).status).toBe(404);
    });
    it('turns away someone signed out, a run that is not there, and another period', async () => {
        const script = scriptedClaude([]);
        expect((await report(script, w.march, '')).status).toBe(401);
        expect((await report(script, { ...w.march, run: '00000000-0000-4000-8000-000000000001' }, w.other)).status).toBe(404);
        expect((await report(script, { ...w.march, processingId: 'a'.repeat(64) })).status).toBe(409);
        expect((await report(script, w.march, w.finance, { section: 'cash' })).status).toBe(400);
        expect(script.sent).toEqual([]);
    });
    it('says that Claude could not be reached, so the page can use its other writer', async () => {
        expect(await replyOf(await report(scriptedClaude([{ status: 402 }])))).toEqual({ status: 'STOPPED', reason: 'UNAVAILABLE', code: 'HTTP_402' });
    });
});
