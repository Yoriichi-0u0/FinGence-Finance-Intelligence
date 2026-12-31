import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentAvailable, aiHere, askAgentTurn, savedRunId } from '../../lib/fin/agent-client';
import { agentContext, agentRequestSchema, modelName, stepWords, writtenBy, type AgentReply } from '../../lib/fin/agent-wire';
import { AGENT_TOOL_NAMES } from './agent-tool-names';
import { FIN_LINKS } from '../../lib/fin/contracts';
import { assistantMood } from '../../lib/fin/mood';
import { restoreMessages } from '../../components/fin/fin';

/** The browser's side of a question to Claude, and above all who may answer when Claude does not. */
const RUN = '7b0e9f64-31c4-4a52-9f7e-0d7f1e2a3b4c', PROCESSING = 'a1b2c3d4e5f6a7b8';
const body = { processingId: PROCESSING, name: 'Fin', tone: 'concise' as const, page: '/' as const, turns: [{ role: 'user' as const, text: 'Who did we pay the most?' }] };
const answered: AgentReply = { status: 'ANSWERED', by: 'Claude Opus 5.5', switched: false, tools: ['counterparties'], seconds: 7.9, answer: { kind: 'ANSWER', links: ['/analytics'], nextStep: null, sentences: [[{ text: 'You paid ' }, { value: 'Staff Payroll', ref: 'F1.name', label: 'Counterparty #1', sources: [], sourceCount: 0 }, { text: ' the most: ' }, { value: 'MYR 18,548.18', ref: 'F1.total', label: 'Counterparty #1', sources: [], sourceCount: 2 }, { text: '.' }]] } };
let calls: { url: string; init?: RequestInit }[] = [];
const serve = (reply: (url: string) => Response | Promise<Response>) => { calls = []; vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => { calls.push({ url, init }); return reply(url); })); };
const stream = (...chunks: string[]) => new Response(new ReadableStream({ start(c) { for (const x of chunks) c.enqueue(new TextEncoder().encode(x)); c.close(); } }));
const done = (reply: AgentReply) => `${JSON.stringify({ type: 'done', reply })}\n`;
const ask = async (run: string | null = RUN) => { const steps: string[][] = [], turn = await askAgentTurn(run, body, t => steps.push(t)); return { turn, steps }; };
beforeEach(() => { calls = []; });
afterEach(() => vi.unstubAllGlobals());

describe('asking Claude', () => {
    it('sends words and the saved run, shows each lookup, and returns the checked answer however the lines arrive', async () => {
        const all = `${JSON.stringify({ type: 'step', tools: ['counterparties'] })}\n${done(answered)}`;
        for (const chunks of [[all], [all.slice(0, 20), all.slice(20, 90), all.slice(90)]]) {
            serve(() => stream(...chunks));
            const { turn, steps } = await ask();
            expect(turn).toEqual({ go: 'SHOW', reply: answered });
            expect(steps).toEqual([[], ['counterparties']]);
            expect(agentRequestSchema.safeParse(JSON.parse(calls[0].init!.body as string)).success).toBe(true);
        }
    });
    it('says that it reads the records from the first moment, before the server has answered', async () => {
        let answer!: (r: Response) => void;
        serve(() => new Promise(ok => { answer = ok; }));
        let found!: (run: string) => void;
        const steps: string[][] = [], turn = askAgentTurn(new Promise(ok => { found = ok; }), body, t => steps.push(t));
        // Also while the saved run is still being looked up: the person has already asked.
        expect([steps.map(stepWords), calls.length]).toEqual([['Reading the verified records'], 0]);
        found(RUN); await vi.waitFor(() => expect(calls.length).toBe(1));
        answer(stream(done(answered))); expect((await turn).go).toBe('SHOW');
    });
    it('asks nothing when there turns out to be no saved run', async () => { serve(() => stream(done(answered))); expect((await ask(null)).turn).toMatchObject({ go: 'OTHER_AI', code: 'NOT_SAVED' }); expect(calls).toEqual([]); });
    it('is available only where the server says so', async () => {
        serve(() => Response.json({ available: false })); expect(await agentAvailable()).toBe(false);
        serve(() => new Response('Not found', { status: 404 })); expect(await agentAvailable()).toBe(false);
        serve(() => Response.json({ available: true })); expect(await agentAvailable()).toBe(true);
    });
});

it('work done in parts names each model that wrote some of it, once', () => {
    const [claude, qwen] = ['Claude Opus 5.5', 'Qwen4 on the GB10'];
    expect([writtenBy(undefined, claude), writtenBy(claude, claude), writtenBy(claude, qwen)]).toEqual([claude, claude, `${claude} and ${qwen}`]);
    expect(writtenBy(writtenBy(claude, qwen), qwen)).toBe(`${claude} and ${qwen}`); expect(writtenBy(writtenBy(claude, qwen), claude)).toBe(`${claude} and ${qwen}`);
});
it('while either AI is still being checked for, the assistant is not shown as switched off', () => {
    expect([aiHere(false, null), aiHere(true, null), aiHere(true, false), aiHere(false, true), aiHere(false, false)]).toEqual([null, true, true, true, false]);
    expect(assistantMood({ processing: false, busy: false, ai: aiHere(false, null), issue: null, attention: null, confidence: null, period: null }).mood).toBe('resting');
});

describe('who answers when Claude does not', () => {
    const fallBack = (reason: Extract<AgentReply, { status: 'FALL_BACK' }>['reason'], next: 'GROQ' | 'RULES') => { serve(() => stream(done({ status: 'FALL_BACK', next, reason, code: 'X' }))); return ask(); };
    it('a refusal, a limit, a cut-off or a failed check ends at the fixed rules, and no other address is called', async () => {
        for (const reason of ['REFUSED', 'LIMIT', 'TOO_LONG', 'CHECK_FAILED'] as const) {
            const { turn } = await fallBack(reason, 'RULES');
            expect(turn, reason).toMatchObject({ go: 'RULES', note: expect.stringMatching(/fixed-rule answer/) });
            expect(calls.map(c => c.url)).toEqual(['/api/ai/agent']);
        }
    });
    it('an unavailable Claude hands over to the backup AI, and says so', async () => {
        expect((await fallBack('UNAVAILABLE', 'GROQ')).turn).toMatchObject({ go: 'OTHER_AI', note: expect.stringMatching(/backup AI/) });
    });
    it('AI turned off, a pause, an ended session or a question already running never reaches another AI', async () => {
        for (const code of ['AI_OFF', 'PROCESSING_PAUSED', 'SIGN_IN_REQUIRED', 'SESSION_ENDED', 'BUSY']) { serve(() => Response.json({ code }, { status: 423 })); expect((await ask()).turn, code).toMatchObject({ go: 'RULES', code }); }
    });
    it('a stream that breaks halfway is not asked of another AI', async () => {
        for (const broken of [stream(`${JSON.stringify({ type: 'step', tools: [] })}\n`), stream('{"type":"do'), stream('not json\n')]) { serve(() => broken); expect((await ask()).turn).toMatchObject({ go: 'RULES', code: 'STREAM_BROKEN' }); }
    });
    it('a run Claude cannot read stays on today\'s path, with the reason', async () => {
        serve(() => Response.json({ code: 'READING_NOT_KEPT', reason: 'This scan was read in the browser.' }, { status: 409 }));
        expect((await ask()).turn).toEqual({ go: 'OTHER_AI', code: 'READING_NOT_KEPT', note: 'This scan was read in the browser.' });
        serve(() => { throw Error('not called'); });
        expect((await ask(null)).turn).toMatchObject({ go: 'OTHER_AI', code: 'NOT_SAVED' });
        expect(calls).toEqual([]);
    });
});

describe('which saved run is on screen', () => {
    const runs = (...list: object[]) => serve(() => Response.json({ runs: list }));
    it('is the reopened one, or the one this processing was saved as with its documents', async () => {
        runs(); expect(await savedRunId({ processingId: 'x1' }, { id: RUN })).toBe(RUN); expect(calls).toEqual([]);
        runs({ id: 'other', processingId: 'x3', filesKept: true }, { id: 'bare', processingId: 'x4', filesKept: false }); expect(await savedRunId({ processingId: 'x4' }, null)).toBeNull();
        runs({ id: RUN, processingId: 'x2', filesKept: true }); expect(await savedRunId({ processingId: 'x2' }, null)).toBe(RUN);
        serve(() => { throw Error('offline'); }); expect(await savedRunId({ processingId: 'x2' }, null)).toBe(RUN); expect(await savedRunId({ processingId: 'x9' }, null)).toBeNull();
    });
    it('does not ask again at once for a period that is not saved, but does soon after, in case it was saved since', async () => {
        vi.useFakeTimers();
        try {
            runs(); expect(await savedRunId({ processingId: 'm1' }, null)).toBeNull();
            runs({ id: RUN, processingId: 'm1', filesKept: true }); expect(await savedRunId({ processingId: 'm1' }, null)).toBeNull(); expect(calls).toEqual([]);
            vi.advanceTimersByTime(10_001); expect(await savedRunId({ processingId: 'm1' }, null)).toBe(RUN);
        } finally { vi.useRealTimers(); }
    });
    it('a History that cannot be reached is not remembered as "not saved"', async () => {
        serve(() => Response.json({}, { status: 503 })); expect(await savedRunId({ processingId: 'm2' }, null)).toBeNull();
        runs({ id: RUN, processingId: 'm2', filesKept: true }); expect(await savedRunId({ processingId: 'm2' }, null)).toBe(RUN);
    });
    it('forgets a run the server no longer has', async () => {
        const gone = '99999999-9999-4999-8999-999999999999';
        runs({ id: gone, processingId: 'm3', filesKept: true }); expect(await savedRunId({ processingId: 'm3' }, null)).toBe(gone);
        serve(() => Response.json({ code: 'NOT_FOUND', reason: 'This saved run was not found.' }, { status: 404 })); expect((await ask(gone)).turn).toMatchObject({ go: 'OTHER_AI', code: 'NOT_FOUND' });
        runs({ id: RUN, processingId: 'm3', filesKept: true }); expect(await savedRunId({ processingId: 'm3' }, null)).toBe(RUN);
    });
});

describe('words', () => {
    it('every lookup has words, and none shows its code name', () => {
        for (const t of AGENT_TOOL_NAMES) { expect(stepWords([t]), t).toMatch(/^Looking at /); expect(stepWords([t]), t).not.toMatch(/_|the records$/); }
        expect(stepWords(['categories', 'needs_you', 'categories'])).toBe('Looking at the categories and what needs a person');
    });
    it('a model is named as people know it', () => expect(['claude-opus-5-6', 'claude-opus-5-5', 'claude-opus-5', 'claude-opus-4-8-20260901', ''].map(modelName)).toEqual(['Claude Opus 5.6', 'Claude Opus 5.5', 'Claude Opus 5', 'Claude Opus 4.8', 'Claude']));
    it('a follow-up carries the names of the last answer and none of its figures', () => {
        expect(agentContext(answered)).toBe('Verified answer (figures withheld): You paid Staff Payroll the most: [figure].');
        expect(agentContext(undefined)).toBeNull();
    });
    it('a conversation kept from before, and one with Claude\'s answers, both still open', () => {
        const old = { id: 1, role: 'fin', text: 'Hello', links: ['/overview'] }, now = { id: 2, role: 'fin', text: '', links: ['/analytics'], claude: answered, step: 'Looking at…', pending: true };
        const [a, b] = restoreMessages(JSON.stringify([old, now]));
        expect(a).toMatchObject({ text: 'Hello', links: ['/'] });
        expect(b).toMatchObject({ claude: answered, pending: false, step: undefined });
        expect(FIN_LINKS).toContain('/');
    });
});
