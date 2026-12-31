import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import Anthropic from '@anthropic-ai/sdk';
import { scriptedClaude, type Step } from './claude-script';
import type { AiCall } from '../../lib/ai-calls/contract';
const { setAiCallSink } = await import('../../lib/ai-calls');
const { afterClaude, askClaude, CLAUDE_MODEL, forgetNewest, newestOf, newestOpus, claudeDoes, ClaudeStopped, ClaudeTask, FALLBACK_BETA } = await import('../../lib/server/ai/claude');

let log: AiCall[] = [];
/** Outages, retries and waits are told at normal speed; fast mode has its own part, which turns it on. */
beforeEach(() => { vi.stubEnv('FINGENCE_CLAUDE_SPEED', 'normal'); forgetNewest(); log = []; setAiCallSink(async call => { log.push(call); }); });
afterEach(() => { setAiCallSink(null); vi.unstubAllEnvs(); });

const answer = { type: 'text', text: '{"kind":"ANSWER"}' }, ok: Step = { content: [answer], usage: { input_tokens: 100, output_tokens: 20 } };
const tool = { type: 'tool_use', id: 'toolu_1', name: 'cash_summary', input: { month: '2025-03' } };
const thinking = { type: 'thinking', thinking: '', signature: 'sig' };
const switchTo = (to: string, category: string | null = 'cyber', from: string = CLAUDE_MODEL) => ({ type: 'fallback', from: { model: from }, to: { model: to }, trigger: { type: 'refusal', category } });

async function ask(steps: Step[], task = new ClaudeTask(), newest?: string) {
    const script = scriptedClaude(steps), waits: number[] = [];
    const turn = await askClaude({ feature: 'fin-assistant', system: [{ type: 'text', text: 'Rules' }], messages: [{ role: 'user', content: 'Hello' }] }, task,
        { client: script.client, sleep: async ms => { waits.push(ms); }, ...(newest ? { newest: async () => newest } : {}) }).then(value => ({ value, stopped: null }), error => {
        if (!(error instanceof ClaudeStopped)) throw error;
        return { value: null, stopped: error };
    });
    return { ...turn, ...script, waits, task };
}
const outcomes = () => log.map(c => [c.status, c.reasonCode]);

describe('what is sent to Claude', () => {
    it('asks Opus 5.6 at high effort, with the model switch on and nothing the model rejects', async () => {
        const { sent, value } = await ask([ok]);
        expect(sent[0].body).toMatchObject({ model: 'claude-opus-5-6', max_tokens: 16_000, stream: true, fallbacks: 'default', output_config: { effort: 'high' }, cache_control: { type: 'ephemeral' } });
        expect(sent[0].betas).toContain(FALLBACK_BETA);
        for (const field of ['thinking', 'temperature', 'top_p', 'tool_choice']) expect(sent[0].body).not.toHaveProperty(field);
        expect(value).toMatchObject({ servedBy: 'claude-opus-5-6', switched: false, toolCalls: [] });
    });
    it('writes one line on the Technical log: Anthropic, the tokens and the exact cost, never the content', async () => {
        await ask([{ content: [answer], usage: { input_tokens: 100, cache_creation_input_tokens: 2_000, cache_read_input_tokens: 10_000, output_tokens: 50 } }]);
        expect(log).toHaveLength(1);
        expect(log[0]).toMatchObject({ provider: 'ANTHROPIC', model: 'claude-opus-5-6', keyLabel: 'claude', requestId: 'req_1', status: 'OK', inputTokens: 12_100, outputTokens: 50 });
        expect(log[0].estimatedUsd).toBeCloseTo((100 * 4 + 2_000 * 5 + 10_000 * 0.2 + 50 * 20) / 1e6, 12);
        expect(JSON.stringify(log)).not.toMatch(/ANSWER|Hello|Rules/);
    });
});

describe('fast mode', () => {
    beforeEach(() => { vi.stubEnv('FINGENCE_CLAUDE_SPEED', ''); });
    /** Opus 5.5 has fast mode; Opus 5.6 does not have it at Anthropic itself yet. */
    const quick = (steps: Step[], task?: InstanceType<typeof ClaudeTask>) => ask(steps, task, 'claude-opus-5-5');
    const speeds = (sent: { body: Record<string, unknown> }[]) => sent.map(s => s.body.speed ?? 'normal'), fast: Step = { content: [answer], usage: { input_tokens: 100, output_tokens: 20, speed: 'fast' } };
    it('is asked for on every request, and costs twice as much on the log', async () => {
        const { sent } = await quick([fast]); expect(speeds(sent)).toEqual(['fast']);
        expect(log[0].estimatedUsd).toBeCloseTo(2 * (100 * 4 + 20 * 20) / 1e6, 12);
    });
    it('is only billed as fast when it was: a full fast limit can end at normal speed', async () => { await quick([ok]); expect(log[0].estimatedUsd).toBeCloseTo((100 * 4 + 20 * 20) / 1e6, 12); });
    it('goes on at normal speed at once when fast mode is full, not available or overloaded, and stays there for the task', async () => {
        for (const status of [429, 529, 400]) {
            const task = new ClaudeTask(), first = await quick([{ status, headers: { 'retry-after': '15' } }, ok], task), later = await quick([ok], task);
            expect([speeds(first.sent), first.waits, first.stopped, speeds(later.sent)], String(status)).toEqual([['fast', 'normal'], [], null, ['normal']]);
        }
    });
    it('leaves the one retry for a real outage, and never tries again after a wrong key', async () => {
        const both = await quick([{ status: 429 }, { status: 500 }, ok]); expect([speeds(both.sent), both.stopped]).toEqual([['fast', 'normal', 'normal'], null]);
        const key = await quick([{ status: 401 }]); expect([speeds(key.sent), key.stopped?.reason]).toEqual([['fast'], 'UNAVAILABLE']);
    });
    it('is not asked of a model that has none, so no request is wasted', async () => {
        for (const model of [CLAUDE_MODEL, 'claude-opus-9']) { const { sent, value } = await ask([ok], undefined, model); expect([speeds(sent), value === null], model).toEqual([['normal'], false]); }
    });
    it('can be turned off', async () => { vi.stubEnv('FINGENCE_CLAUDE_SPEED', 'normal'); expect(speeds((await quick([ok])).sent)).toEqual(['normal']); });
    it('is twice the price for the model that ran fast, and not for one that took over after a refusal', async () => {
        await quick([{ content: [switchTo('claude-opus-4-8', 'bio'), answer], usage: { input_tokens: 400, output_tokens: 100, speed: 'fast' }, iterations: [{ type: 'message', model: 'claude-opus-5-5', input_tokens: 500 }, { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 400, output_tokens: 100 }] }]);
        expect(log[0].estimatedUsd).toBeCloseTo((2 * 500 * 4 + 400 * 5 + 100 * 25) / 1e6, 12);
    });
});

describe('always the newest Opus', () => {
    const listed = (...ids: string[]) => ids.map(id => ({ id, line: 'opus' }));
    it('is the highest version of the Opus line, whatever order Anthropic lists them in', () => {
        expect(newestOf(listed('claude-opus-5-5', 'claude-opus-5-10', 'claude-opus-5-9'))).toBe('claude-opus-5-10');
        expect(newestOf(listed('claude-opus-5-9', 'claude-opus-6'))).toBe('claude-opus-6');
        expect(newestOf([...listed('claude-opus-5-6'), { id: 'claude-sonnet-9', line: 'sonnet' }, { id: 'claude-fable-7', line: 'fable' }])).toBe('claude-opus-5-6');
    });
    it('is known by its version when its name carries a date, and is asked by the name Anthropic gives', () => {
        expect(newestOf(listed('claude-opus-5-5-20260921', 'claude-opus-5-9-20270301'))).toBe('claude-opus-5-9-20270301'); expect(newestOf(listed('claude-opus-6-20270401', 'claude-opus-5-9'))).toBe('claude-opus-6-20270401');
        expect(newestOf(listed(`${CLAUDE_MODEL}-20261221`, 'claude-opus-4-20250514'))).toBe(CLAUDE_MODEL);
    });
    it('is never older than the one FinGence is tested with, nor a special edition', () => {
        for (const ids of [[], ['claude-opus-4-8', 'claude-opus-5-5'], ['claude-opus-5-9-fast', 'claude-opus-preview', 'gb10/qwen4']]) expect(newestOf(listed(...ids)), ids.join()).toBe(CLAUDE_MODEL);
    });
    it('is what a task asks, and the task stays with it', async () => {
        const task = new ClaudeTask(), first = await ask([ok], task, 'claude-opus-9'), later = await ask([ok], task, 'claude-opus-10');
        expect([first.sent[0].body.model, later.sent[0].body.model]).toEqual(['claude-opus-9', 'claude-opus-9']);
        expect(log[0]).toMatchObject({ provider: 'ANTHROPIC', keyLabel: 'claude' });
    });
    it('hands over to the tested one when Anthropic turns the newest down, and is left alone after that', async () => {
        for (const status of [400, 403, 404]) {
            forgetNewest(); const first = await ask([{ status }, ok], undefined, 'claude-opus-9'), next = await ask([ok], undefined, 'claude-opus-9');
            expect([first.sent.map(s => s.body.model), first.stopped, next.sent.map(s => s.body.model)], String(status)).toEqual([['claude-opus-9', CLAUDE_MODEL], null, [CLAUDE_MODEL]]);
        }
    });
    it('stays the newest for everyone else when one request in the middle of a task is turned down', async () => {
        const task = new ClaudeTask(); await ask([ok], task, 'claude-opus-9'); const later = await ask([{ status: 400 }, ok], task, 'claude-opus-9'), other = await ask([ok], undefined, 'claude-opus-9');
        expect([later.sent.map(s => s.body.model), later.stopped, other.sent[0].body.model]).toEqual([['claude-opus-9', CLAUDE_MODEL], null, 'claude-opus-9']);
    });
    it('is not left alone when the tested one is turned down too: then the request or the key was at fault', async () => {
        const both = await ask([{ status: 400 }, { status: 400 }, ok], undefined, 'claude-opus-9'), next = await ask([ok], undefined, 'claude-opus-9');
        expect([both.sent.length, both.stopped?.code, next.sent[0].body.model]).toEqual([2, 'HTTP_400', 'claude-opus-9']);
    });
    it('is tried again after an hour, because what Anthropic turned down may work by then', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            await ask([{ status: 404 }, ok], undefined, 'claude-opus-9'); vi.setSystemTime(Date.now() + 59 * 60_000); expect((await ask([ok], undefined, 'claude-opus-9')).sent[0].body.model).toBe(CLAUDE_MODEL);
            vi.setSystemTime(Date.now() + 2 * 60_000); expect((await ask([ok], undefined, 'claude-opus-9')).sent[0].body.model).toBe('claude-opus-9');
        } finally { vi.useRealTimers(); }
    });
    it('does not blame the model for a wrong key, used-up credit or an outage', async () => {
        for (const status of [401, 402]) { const r = await ask([{ status }, ok], undefined, 'claude-opus-9'); expect([r.sent.length, r.stopped?.reason], String(status)).toEqual([1, 'UNAVAILABLE']); }
        const r = await ask([{ status: 500 }, ok], undefined, 'claude-opus-9'); expect(r.sent.map(s => s.body.model)).toEqual(['claude-opus-9', 'claude-opus-9']);
    });
    it('a model whose price FinGence does not know is counted as unpriced, never guessed', async () => {
        const { task } = await ask([{ ...ok, model: 'claude-opus-9' }], undefined, 'claude-opus-9'); expect([log[0].model, log[0].estimatedUsd, task.unpriced]).toEqual(['claude-opus-9', null, 1]);
    });
    it('asks for the list again after five minutes, and works on with the tested one when there is no list', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            let asked = 0, up = true; const list = async () => { asked++; if (!up) throw new Error('down'); return listed('claude-opus-9'); };
            expect([await newestOpus(list), await newestOpus(list), asked]).toEqual(['claude-opus-9', 'claude-opus-9', 1]);
            up = false; vi.setSystemTime(Date.now() + 6 * 60_000); expect([await newestOpus(list), await newestOpus(list), asked]).toEqual(['claude-opus-9', 'claude-opus-9', 2]);
            forgetNewest(); expect([await newestOpus(list), await newestOpus(list), asked]).toEqual([CLAUDE_MODEL, CLAUDE_MODEL, 3]);
        } finally { vi.useRealTimers(); }
    });
});

describe('a safety refusal: another Claude model tries', () => {
    const iterations = [{ type: 'message' as const, model: 'claude-opus-5-6', input_tokens: 500 }, { type: 'fallback_message' as const, model: 'claude-opus-4-8', input_tokens: 400, output_tokens: 100 }];
    it('names the model that answered, on the turn and on the log', async () => {
        const { value } = await ask([{ model: 'claude-opus-4-8', content: [switchTo('claude-opus-4-8'), answer], usage: { input_tokens: 400, output_tokens: 100 }, iterations }]);
        expect(value).toMatchObject({ servedBy: 'claude-opus-4-8', switched: true });
        expect(log[0].model).toBe('claude-opus-4-8');
    });
    it('bills the second model at its own price, and the refused try only for the billed categories', async () => {
        const reply = (category: string | null, output = 0): Step => ({ content: [switchTo('claude-opus-4-8', category), answer], usage: { input_tokens: 400, output_tokens: 100 },
            iterations: [{ ...iterations[0], output_tokens: output }, iterations[1]] });
        const second = (400 * 5 + 100 * 25) / 1e6, first = 500 * 4 / 1e6;
        await ask([reply('cyber')]); await ask([reply(null)]); await ask([reply('bio')]); await ask([reply('frontier_llm')]); await ask([reply('cyber', 10)]);
        expect(log.map(c => c.estimatedUsd!.toFixed(9))).toEqual([second, second, first + second, first + second, first + second + 10 * 20 / 1e6].map(n => n.toFixed(9)));
        expect(log[0]).toMatchObject({ inputTokens: 900, outputTokens: 100 });
    });
    it('knows a later turn stayed on the second model even with no marker in the content', async () => {
        const { value } = await ask([{ model: 'claude-opus-4-8', content: [answer], usage: { input_tokens: 1, output_tokens: 1 }, iterations: [iterations[1]] }]);
        expect(value).toMatchObject({ servedBy: 'claude-opus-4-8', switched: true });
    });
    it('sends back the marker and everything after it, but no thinking or tool call from before it, and never runs that tool call', async () => {
        const marker = switchTo('claude-opus-4-8'), later = { ...tool, id: 'toolu_2' }, said = { type: 'text', text: 'Looking' };
        const { value } = await ask([{ content: [thinking, { type: 'redacted_thinking', data: 'x' }, said, tool, marker, thinking, later], iterations }]);
        expect(value!.echo).toEqual({ role: 'assistant', content: [said, marker, thinking, later] });
        expect(value!.toolCalls.map(t => t.id)).toEqual(['toolu_2']);
    });
    it('reads the last piece of text by itself too: an earlier one can hold an unfinished answer', async () => {
        const { value } = await ask([{ content: [{ type: 'text', text: '{"kind":"ANS' }, answer] }]); expect(value!.texts).toContain(answer.text); expect(value!.echo.content).toHaveLength(2);
        expect((await ask([ok])).value!.texts).toEqual([answer.text]);
    });
    it('without a switch, sends the reply back exactly as it came', async () => {
        const { value } = await ask([{ content: [thinking, tool] }]);
        expect(value!.echo.content).toEqual([thinking, tool]);
    });
    it('when every model declines, stops for the rule-based answer and logs the category', async () => {
        const { stopped, sent } = await ask([{ content: [switchTo('claude-opus-4-8', 'bio')], stop: 'refusal', category: 'bio', iterations: [iterations[0], { ...iterations[1], output_tokens: 0 }] }]);
        expect(stopped).toMatchObject({ reason: 'REFUSED', code: 'SAFETY_REFUSAL_BIO' });
        expect(sent).toHaveLength(1);
        expect(outcomes()).toEqual([['REFUSED', 'SAFETY_REFUSAL_BIO']]);
        expect(log[0].estimatedUsd).toBeCloseTo((500 * 4 + 400 * 5) / 1e6, 12);
    });
    it('a refusal with no category is still a refusal, and an unfinished tool call in it is never returned', async () => {
        const { stopped, value } = await ask([{ content: [tool], stop: 'refusal', usage: { input_tokens: 300 } }]);
        expect([value, stopped?.code, log[0].estimatedUsd]).toEqual([null, 'SAFETY_REFUSAL', 0]);
    });
});

describe('rate limits and outages', () => {
    it('429 with a short wait: waits that long, retries once, and logs both', async () => {
        const { value, waits } = await ask([{ status: 429, type: 'rate_limit_error', headers: { 'retry-after': '7' } }, ok]);
        expect(value).not.toBeNull();
        expect(waits).toEqual([7_000]);
        expect(outcomes()).toEqual([['RATE_LIMITED', 'RATE_LIMITED'], ['OK', null]]);
    });
    it('429 twice, with a long wait, or with no wait given: stops, and the first gets only one retry', async () => {
        const limited = (after?: string): Step => ({ status: 429, type: 'rate_limit_error', headers: after ? { 'retry-after': after } : {} });
        for (const [steps, requests] of [[[limited('2'), limited('2'), ok], 2], [[limited('21'), ok], 1], [[limited(), ok], 1]] as const) {
            const { stopped, sent } = await ask([...steps]);
            expect([stopped?.reason, sent.length]).toEqual(['UNAVAILABLE', requests]);
        }
    });
    it.each([['500', { status: 500 }], ['504', { status: 504, type: 'timeout_error' }], ['529', { status: 529, type: 'overloaded_error' }], ['a dropped connection', { drop: true }],
        ['an overload in mid-answer', { content: [answer], breaks: { error: 'overloaded_error' } }], ['a stream that just ends', { content: [answer], breaks: 'cut' }],
        ['a tool call that is not JSON', { content: [{ ...tool, input: '{"month": nonsense' }] }]] as [string, Step][])('%s: retries once, then stops', async (_, broken) => {
        const recovered = await ask([broken, ok]);
        expect([recovered.value === null, recovered.sent.length]).toEqual([false, 2]);
        const failed = await ask([broken, broken, ok]);
        expect([failed.stopped?.reason, failed.sent.length]).toEqual(['UNAVAILABLE', 2]);
        expect(outcomes().filter(([status]) => status === 'FAILED')).toHaveLength(3);
    });
    it('an answer that never fitted its format: none of it is used, asked once more, then stops', async () => {
        const misfit: Step = { content: [tool], stop: 'schema_enforcement_failed', usage: { input_tokens: 100, output_tokens: 20 } }, again = await ask([misfit, ok]);
        expect([again.value?.toolCalls, again.sent.length, outcomes()]).toEqual([[], 2, [['FAILED', 'SCHEMA_ENFORCEMENT_FAILED'], ['OK', null]]]);
        expect((await ask([misfit, misfit, ok])).stopped).toMatchObject({ reason: 'UNAVAILABLE', code: 'SCHEMA_ENFORCEMENT_FAILED' });
    });
    it('counts what a broken answer had already used', async () => {
        await ask([{ content: [answer], usage: { input_tokens: 1_000 }, breaks: 'cut' }, ok]);
        expect(log[0]).toMatchObject({ status: 'FAILED', reasonCode: 'CONNECTION_DROPPED', inputTokens: 1_000 });
        expect(log[0].estimatedUsd).toBeGreaterThan(0.004);
    });
    it.each([400, 401, 402, 403, 404, 413])('%i (402 is credit used up): no retry, and the status is on the log', async status => {
        const { stopped, sent } = await ask([{ status, type: 'invalid_request_error' }, ok]);
        expect([stopped?.reason, stopped?.code, sent.length]).toEqual(['UNAVAILABLE', `HTTP_${status}`, 1]);
        expect(outcomes()).toEqual([['REFUSED', `HTTP_${status}`]]);
    });
});

describe('answers that run too long, and the limits of one task', () => {
    const long: Step = { content: [tool], stop: 'max_tokens', usage: { input_tokens: 10, output_tokens: 16_000 } };
    it('max_tokens: runs none of that turn’s tools and asks once more with 32,000', async () => {
        const { value, sent } = await ask([long, ok]);
        expect(sent.map(s => s.body.max_tokens)).toEqual([16_000, 32_000]);
        expect(sent[1].body.messages).toEqual(sent[0].body.messages);
        expect(value!.toolCalls).toEqual([]);
        expect(outcomes()).toEqual([['FAILED', 'MAX_TOKENS'], ['OK', null]]);
    });
    it('max_tokens twice stops, and both tries are paid for and counted', async () => {
        const { stopped, task } = await ask([long, long, ok]);
        expect(stopped).toMatchObject({ reason: 'TOO_LONG', code: 'MAX_TOKENS' });
        expect(task.requests).toBe(2);
        expect(task.usd).toBeCloseTo(2 * (10 * 4 + 16_000 * 20) / 1e6, 10);
    });
    it('stops at the request limit without sending, retries included', async () => {
        const task = new ClaudeTask({ requests: 1 }), { stopped, sent } = await ask([{ status: 500 }, ok], task);
        expect([stopped?.reason, stopped?.code, sent.length]).toEqual(['LIMIT', 'REQUEST_LIMIT', 1]);
    });
    it('stops a request that is still running when the time is up, and does not retry it', async () => {
        const { stopped, sent } = await ask([{ hang: true }, ok], new ClaudeTask({ ms: 30 }));
        expect([stopped?.reason, stopped?.code, sent.length]).toEqual(['LIMIT', 'TIME_LIMIT', 1]);
        expect(outcomes()).toEqual([['FAILED', 'TIME_LIMIT']]);
    });
    it('does not wait for a rate limit longer than the time left', async () => {
        const { stopped, waits } = await ask([{ status: 429, headers: { 'retry-after': '15' } }, ok], new ClaudeTask({ ms: 5_000 }));
        expect([stopped?.reason, waits]).toEqual(['UNAVAILABLE', []]);
    });
});

describe('which part uses Claude, and what comes after it', () => {
    it('an empty switch means no part does, and each part turns on by itself', () => {
        vi.stubEnv('FINGENCE_CLAUDE_TASKS', '');
        expect((['assistant', 'report', 'review', 'papers', 'proactive'] as const).map(claudeDoes)).toEqual([false, false, false, false, false]);
        vi.stubEnv('FINGENCE_CLAUDE_TASKS', ' Assistant, papers,asistant ');
        expect((['assistant', 'report', 'review', 'papers', 'proactive'] as const).map(claudeDoes)).toEqual([true, false, false, true, false]);
    });
    it('only an unavailable Claude goes to Groq; a refusal, a limit or a failed check never does', () => {
        const parts = ['assistant', 'report', 'papers', 'suggestions', 'notes'] as const;
        expect(parts.map(p => afterClaude(p, 'UNAVAILABLE'))).toEqual(['GROQ', 'GROQ', 'GROQ', 'GROQ', 'NOTHING']);
        for (const reason of ['REFUSED', 'TOO_LONG', 'LIMIT', 'CHECK_FAILED'] as const) expect(parts.map(p => afterClaude(p, reason))).toEqual(['RULES', 'RULES', 'RULES', 'NOTHING', 'NOTHING']);
    });
    it('with no key and no sign-in, stops at once and says so on the log', async () => {
        // A developer's own sign-in on this computer (ant auth login) must not count, so the SDK looks in a folder that is not there.
        vi.stubEnv('ANTHROPIC_CONFIG_DIR', '/nonexistent/fingence-test');
        const client = new Anthropic({ apiKey: null, authToken: null, maxRetries: 0, logLevel: 'off', fetch: async () => { throw new Error('sent'); } });
        await expect(askClaude({ feature: 'fin-assistant', system: [], messages: [{ role: 'user', content: 'x' }] }, new ClaudeTask(), { client })).rejects.toMatchObject({ reason: 'UNAVAILABLE', code: 'NOT_CONFIGURED' });
        expect(outcomes()).toEqual([['FAILED', 'NOT_CONFIGURED']]);
    });
    it('never builds a real client inside a test run', async () => {
        await expect(askClaude({ feature: 'fin-assistant', system: [], messages: [{ role: 'user', content: 'x' }] }, new ClaudeTask())).rejects.toMatchObject({ reason: 'UNAVAILABLE', code: 'NOT_CONFIGURED' });
    });
});
