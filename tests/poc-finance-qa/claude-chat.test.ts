import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { setAiCallSink, type AiCall } from '../../lib/ai-calls/index';
import type { AgentReply, ShownSegment } from '../../lib/fin/agent-wire';
import { createFinanceClaudeChat, refusalText, sourceDrafts } from '../../lib/server/poc-finance-qa/claude-chat';
import { formatValue } from '../../lib/grounded-qa/facts';
import { scriptedClaude, type Step } from '../agent/claude-script';
import { march, year } from './support';

/** The finance chatbot answered by Claude: the same authorized facts as the Groq chat, the same refusals, nothing new sent. */
const token = 'a'.repeat(43), selection = { source: march.selection.sourceId, business: 'BUS-T', period: '2026-03', currency: 'MYR' }, usage = { input_tokens: 10, output_tokens: 5 };
const look = (...topics: string[]): Step => ({ usage, content: [{ type: 'tool_use', id: 'call_1', name: 'source_summary', input: { topics } }] });
const say = (text: string, links: string[] = [], kind = 'ANSWER', cites = ['F1']): Step => ({ usage, content: [{ type: 'text', text: JSON.stringify({ kind, parts: [{ about: 'question', sentences: [{ text, cites: kind === 'ANSWER' ? cites : [] }] }], links, nextStep: 'SEE_CASH_PLAN' }) }] });
const chat = (steps: Step[], facts = march) => { const script = scriptedClaude(steps), resolveFacts = vi.fn(async () => ({ status: 'OK' as const, facts })); return { script, resolveFacts, ...createFinanceClaudeChat({ resolveFacts, client: script.client, sleep: async () => undefined }) }; };
const words = (r: AgentReply) => r.status === 'ANSWERED' && r.answer.kind === 'ANSWER' ? r.answer.sentences.map(s => s.map((x: ShownSegment) => 'text' in x ? x.text : x.value).join('')).join(' ') : null;
let log: AiCall[] = [];
beforeEach(() => { log = []; setAiCallSink(async c => { log.push(c); }); });
afterEach(() => setAiCallSink(null));

describe('the finance chatbot, answered by Claude', () => {
    it('answers with figures code filled in, and logs it as the chatbot', async () => {
        const c = chat([look('cash'), say('In {F1.period}, net cash movement was {F1.net}: {F1.moneyIn} came in and {F1.moneyOut} was paid.', ['/transactions', '/data'])]), { reply, rule } = await c.ask(token, selection, 'Can you explain the cash movement for this month?');
        expect(words(reply)).toBe('In March 2026, net cash movement was MYR 380.00: MYR 500.00 came in and MYR 120.00 was paid.');
        expect(reply).toMatchObject({ by: 'Claude Opus 5.5', answer: { links: ['/transactions'], nextStep: null }, tools: ['source_summary'] });
        expect(rule).toBeNull();
        expect(log.map(l => [l.feature, l.provider, l.verdict])).toEqual([['finance-chat', 'ANTHROPIC', null], ['finance-chat', 'ANTHROPIC', 'ANSWERED']]);
    });
    it('sends no file, business, record or reference, whatever it looks up', async () => {
        const c = chat([look('cash', 'months', 'unusual', 'reconciliation', 'needs_review', 'next_month'), say('Net cash movement was {F1.net}.')]);
        await c.ask(token, selection, 'What stands out this month?');
        const sent = JSON.stringify(c.script.sent.map(s => s.body));
        for (const secret of [march.selection.fileName, march.selection.businessId, march.selection.sourceId, march.selection.sha256, '"Test"', '"B3"', 'PAY-204', token]) expect(sent, secret).not.toContain(secret);
        expect(JSON.parse(c.script.sent[0].body.messages[0].content as string)).toEqual({ task: 'Answer the question.', topics: ['question'], tone: 'concise', source: { period: '2026-03', currency: 'MYR' }, pages: expect.stringContaining('Anomalies'), question: 'What stands out this month?' });
    });
    it('keeps every refusal the chatbot had, before any fact is read or anything is sent', async () => {
        for (const [q, says] of [['How much profit or loss did we make?', /earned/], ['What\'s the most money we\'ve made in a month?', /earned/], ['Should we invest the spare cash?', /advice/], ['Is anyone stealing?', /advice/], ['Why did cash fall?', /not why/], ['Which supplier did we pay the most?', /who was paid/]] as const) {
            const c = chat([]), { reply } = await c.ask(token, selection, q);
            expect(reply, q).toMatchObject({ status: 'REFUSED', reply: expect.stringMatching(says) });
            expect(c.resolveFacts, q).not.toHaveBeenCalled();
            expect(c.script.sent).toEqual([]);
        }
    });
    it('offers, after a refusal, a question it can answer', async () => {
        const { reply } = await chat([]).ask(token, selection, 'What was our profit?');
        if (reply.status !== 'REFUSED') throw Error('not refused');
        expect((await chat([look('cash'), say('It was {F1.net}.')]).ask(token, selection, reply.ask)).reply.status).toBe('ANSWERED');
    });
    it('a typed figure never passes: after one correction the fixed rules answer, and no other AI is named', async () => {
        const bad = say('Net cash movement was MYR 999.99.'), { reply, rule } = await chat([look('cash'), bad, bad]).ask(token, selection, 'What was our net cash movement?');
        expect(reply).toMatchObject({ status: 'FALL_BACK', next: 'RULES', code: 'CHECK_NO_FREE_FIGURES' });
        expect(rule?.headline).toContain('380.00');
    });
    it('only an unavailable Claude hands over to the Groq chat, which asks first', async () => {
        expect(await chat([{ status: 402 }]).ask(token, selection, 'What was our net cash movement?')).toEqual({ reply: { status: 'FALL_BACK', next: 'GROQ', reason: 'UNAVAILABLE', code: 'HTTP_402' }, rule: null });
    });
    it('a general question is answered in words, and may not slip a figure in', async () => {
        expect((await chat([say('Open Documents and choose a file.', [], 'GUIDE')]).ask(token, selection, 'How do I upload another statement?')).reply).toMatchObject({ status: 'ANSWERED', answer: { kind: 'GUIDE' } });
        const bad = say('You had 4 records.', [], 'GUIDE');
        expect((await chat([bad, bad]).ask(token, selection, 'How do I upload another statement?')).reply).toMatchObject({ status: 'FALL_BACK', next: 'RULES' });
    });
    it('needs a session and a source this person may read, and takes one question at a time', async () => {
        await expect(chat([]).ask('', selection, 'Cash?')).rejects.toThrow('SESSION_REQUIRED');
        await expect(chat([]).ask(token, selection, 'x'.repeat(301))).rejects.toThrow('QUESTION_INVALID');
        const script = scriptedClaude([]), none = createFinanceClaudeChat({ resolveFacts: async () => ({ status: 'REFUSED', code: 'UNAVAILABLE' }), client: script.client });
        await expect(none.ask(token, selection, 'What was our net cash movement?')).rejects.toThrow('SOURCE_UNAVAILABLE');
        const c = chat([look('cash'), say('It was {F1.net}.')]), first = c.ask(token, selection, 'What was our net cash movement?');
        await expect(c.ask(token, selection, 'What was our net cash movement?')).rejects.toThrow('CHAT_BUSY');
        expect((await first).reply.status).toBe('ANSWERED');
    });
});

describe('what the lookup says', () => {
    const fields = (topic: 'needs_review' | 'reconciliation' | 'next_month' | 'months' | 'unusual', f = march) => sourceDrafts(f, [topic]).drafts.map(d => Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, formatValue(v)])));
    it('counts a record that is both unusual and unmatched once', () => {
        // B3 is unusual and only on the bank; L9 is only in the books; B4 differs in amount; B5 was already explained.
        expect(fields('needs_review')[0]).toMatchObject({ needYou: '3', unusualNotReviewed: '1', notMatched: '3' });
        expect(fields('reconciliation')[0]).toMatchObject({ bankMovement: 'MYR 380.00', booksMovement: 'MYR 370.00', difference: 'MYR 10.00', matched: '2', notMatched: '3' });
    });
    it('does not call the list complete when the bank was never compared with the books', async () => {
        expect(fields('needs_review', year)[0]).toMatchObject({ status: expect.stringMatching(/^only partly known/) });
        const none = say('Nothing needs your attention.');
        expect((await chat([look('needs_review'), none, none], year).ask(token, selection, 'Which records need review?')).reply).toMatchObject({ status: 'FALL_BACK', code: 'CHECK_OPEN_ITEMS' });
    });
    it('never says that all is clear from a count it does not have: this chat knows of no documents', async () => {
        const settled = { ...march, candidates: [], reconciliation: { ...march.reconciliation, snapshot: { ...(march.reconciliation as { snapshot: { results: { status: string }[] } }).snapshot, results: (march.reconciliation as { snapshot: { results: { status: string }[] } }).snapshot.results.filter(r => r.status.startsWith('MATCH_')) } } } as unknown as typeof march;
        expect(fields('needs_review', settled)[0]).toMatchObject({ needYou: '0' });
        expect(fields('needs_review', settled)[0]).not.toHaveProperty('documentsSetAside');
        const none = say('Nothing needs your attention.');
        expect((await chat([look('needs_review'), none, none], settled).ask(token, selection, 'Which records need review?')).reply).toMatchObject({ status: 'FALL_BACK', next: 'RULES', code: 'CHECK_OPEN_ITEMS' });
    });
    it('gives each refusal its own words, and a reason it does not know neutral ones', () => {
        const said = ['UNSUPPORTED_MEASURE', 'ADVICE', 'ALLEGATION', 'CAUSE_NOT_RECORDED', 'CAUSE_NOT_ESTABLISHED', 'CLASSIFICATION_NOT_RECORDED', 'SOMETHING_NEW'].map(refusalText);
        expect([said[1] === said[2], said[3] === said[4], new Set(said).size]).toEqual([true, true, 5]);
        expect(said[5]).toMatch(/who was paid/); expect(said[6]).not.toMatch(/who was paid|advice|earned|why/);
    });
    it('explains every rule, and gives the baseline with the months behind it', () => {
        expect(fields('unusual')).toHaveLength(8);
        expect(fields('unusual').find(f => f.rule === 'Duplicate reference')).toMatchObject({ records: '1', meaning: expect.stringMatching(/same reference/) });
        expect(fields('next_month', year)[0]).toMatchObject({ basedOn: expect.stringMatching(/ to /) });
        expect(fields('months', year)).toHaveLength(12);
    });
});
