import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { setAiCallSink, type AiCall } from '../../lib/ai-calls/index';
import { CLAUDE_ID, GB10_ID } from '../../lib/ai-models/index';
import { ANSWER_FORMAT } from '../../lib/fin/answer';
import { askClaude, ClaudeTask } from '../../lib/server/ai/claude';
import { gb10Config, gb10Engine } from '../../lib/server/ai/gb10';
import { structuredCompletion } from '../../lib/server/ai/groq';
import { forgetModels, groqChoice, modelList } from '../../lib/server/ai/models';

/** Which AI models a person can choose, and that a chosen one is really the one that answers. No provider is reached. */
const listed = (id: string, more: object = {}) => ({ id, name: id, active: true, context_window: 131_072, input_modalities: ['text'], output_modalities: ['text'], supported_features: ['tools', 'json_mode', 'structured_outputs'], ...more });
const GROQ = [
    listed('openai/gpt-oss-120b', { name: 'GPT OSS 120B' }), listed('qwen/qwen3.8-27b', { name: 'Qwen/Qwen3.8-27B', input_modalities: ['text', 'image'], supported_features: ['tools', 'json_mode', 'reasoning'] }),
    listed('new-lab/brand-new-90b', { name: 'Brand New 90B', supported_features: ['json_mode'] }), listed('old-lab/retired', { active: false }),
    listed('openai/gpt-oss-safeguard-20b'), listed('allam-2-7b', { context_window: 4096, supported_features: ['json_mode'] }), listed('whisper-large-v3', { input_modalities: ['audio'], output_modalities: ['transcription'], supported_features: undefined }),
];
const groq = (models: unknown = { data: GROQ }, status = 200) => { let asked = 0; return { get asked() { return asked; }, fetch: (async () => { asked++; return Response.json(models, { status }); }) as typeof fetch }; };
beforeEach(() => { forgetModels(); vi.stubEnv('FINGENCE_AI_GATEWAY', '1'); vi.stubEnv('GROQ_API_KEY', 'synthetic'); vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'assistant'); vi.stubEnv('VERCEL', ''); vi.stubEnv('FINGENCE_GB10_URL', ''); vi.stubEnv('FINGENCE_GB10_TOKEN', ''); vi.stubEnv('FINGENCE_GB10_TOKEN_FILE', ''); });
afterEach(() => { vi.unstubAllEnvs(); setAiCallSink(null); });
const withGb10 = () => { vi.stubEnv('FINGENCE_GB10_URL', 'http://127.0.0.1:18435/v1'); vi.stubEnv('FINGENCE_GB10_TOKEN', 'synthetic-token'); };

describe('the models a person can choose', () => {
    it('Claude first, then every Groq model that can do the work, also one FinGence has never heard of', async () => {
        const list = await modelList({ fetch: groq().fetch });
        expect(list.usual).toBe(CLAUDE_ID);
        expect(list.models.map(m => [m.id, m.does])).toEqual([[CLAUDE_ID, 'EVERYTHING'], ['openai/gpt-oss-120b', 'ANSWERS'], ['qwen/qwen3.8-27b', 'ANSWERS'], ['new-lab/brand-new-90b', 'ANSWERS']]);
    });
    it('names the Claude that really answers, and says so when FinGence has not been tried with it', async () => {
        const claude = async (newest?: string) => (await modelList({ fetch: groq().fetch, ...(newest ? { newest: async () => newest } : {}) })).models[0];
        expect(await claude()).toMatchObject({ id: CLAUDE_ID, name: 'Claude Opus 5.6', note: expect.stringMatching(/test questions/) });
        const next = await claude('claude-opus-6'); expect(next).toMatchObject({ id: CLAUDE_ID, name: 'Claude Opus 6' }); expect(next.note).toMatch(/newest.*not tried/i); expect(next.note).not.toMatch(/\d+ of \d+/);
    });
    it('says which Groq models cannot do it, and why', async () => {
        const why = Object.fromEntries((await modelList({ fetch: groq().fetch })).left.map(l => [l.id, l.why]));
        expect(Object.keys(why).sort()).toEqual(['allam-2-7b', 'openai/gpt-oss-safeguard-20b', 'whisper-large-v3']);
        expect([why['allam-2-7b'], why['openai/gpt-oss-safeguard-20b'], why['whisper-large-v3']]).toEqual([expect.stringMatching(/too little/i), expect.stringMatching(/safety/i), expect.stringMatching(/speech/i)]);
    });
    it('asks Groq once in ten minutes, and still offers the known models when Groq cannot say', async () => {
        const once = groq(); await modelList({ fetch: once.fetch }); await modelList({ fetch: once.fetch }); expect(once.asked).toBe(1);
        forgetModels(); expect((await modelList({ fetch: groq({}, 500).fetch })).models.map(m => m.id)).toEqual([CLAUDE_ID, 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b']);
    });
    it('still offers the models it knows when Groq lists only their names', async () => {
        const list = await modelList({ fetch: groq({ data: [{ id: 'openai/gpt-oss-120b' }, { id: 'qwen/qwen3.8-27b' }, { id: 'new-lab/unknown' }] }).fetch });
        expect(list.models.map(m => m.id)).toEqual([CLAUDE_ID, 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b']); expect(list.left).toEqual([{ id: 'new-lab/unknown', name: 'unknown', why: expect.stringMatching(/does not say/) }]);
    });
    it('keeps the last list while Groq is down, and does not make every question wait for it', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            await modelList({ fetch: groq().fetch }); vi.setSystemTime(Date.now() + 11 * 60_000);
            const down = groq({}, 503); expect((await modelList({ fetch: down.fetch })).models.map(m => m.id)).toContain('new-lab/brand-new-90b');
            await groqChoice('qwen/qwen3.8-27b', { fetch: down.fetch }); await modelList({ fetch: down.fetch }); expect(down.asked).toBe(1);
            vi.setSystemTime(Date.now() + 61_000); await modelList({ fetch: down.fetch }); expect(down.asked).toBe(2);
        } finally { vi.useRealTimers(); }
    });
    it('offers Qwen4 only where a GB10 is set up on this computer, and says when it does not answer', async () => {
        withGb10();
        const up = (await modelList({ fetch: (async (u: string) => String(u).includes('groq') ? Response.json({ data: GROQ }) : Response.json({ data: [] })) as typeof fetch })).models.find(m => m.id === GB10_ID);
        expect([up?.does, up?.ready]).toEqual(['EVERYTHING', true]);
        forgetModels(); expect((await modelList({ fetch: (async (u: string) => { if (String(u).includes('groq')) return Response.json({ data: GROQ }); throw new TypeError('refused'); }) as typeof fetch })).models.find(m => m.id === GB10_ID)?.ready).toBe(false);
    });
    it('names as usual what the server really asks when nothing is chosen', async () => {
        withGb10(); const ask = (async (u: string) => Response.json({ data: String(u).includes('groq') ? GROQ : [] })) as typeof fetch, usual = async (tasks: string) => { vi.stubEnv('FINGENCE_CLAUDE_TASKS', tasks); return (await modelList({ fetch: ask })).usual; };
        expect([await usual('assistant'), await usual('report'), await usual('')]).toEqual([CLAUDE_ID, 'openai/gpt-oss-120b', GB10_ID]);
    });
    it('never sends anything to a GB10 address that is not this computer, nor from Vercel', () => {
        withGb10(); expect(gb10Config()).not.toBeNull();
        for (const url of ['http://192.168.1.5:18435/v1', 'https://example.com/v1', 'http://127.0.0.1.example.com/v1', 'not a url']) { vi.stubEnv('FINGENCE_GB10_URL', url); expect(gb10Config(), url).toBeNull(); }
        withGb10(); vi.stubEnv('VERCEL', '1'); expect(gb10Config()).toBeNull();
    });
    it('takes a Groq model only from the list', async () => {
        expect((await groqChoice('qwen/qwen3.8-27b', { fetch: groq().fetch }))?.id).toBe('qwen/qwen3.8-27b');
        for (const no of ['allam-2-7b', 'openai/gpt-oss-safeguard-20b', 'nobody/knows', CLAUDE_ID, GB10_ID]) expect(await groqChoice(no, { fetch: groq().fetch }), no).toBeNull();
    });
});

describe('Qwen4 in Claude\'s place', () => {
    const TOOL = { name: 'cash_summary', description: 'Totals', input_schema: { type: 'object' as const, properties: {} } }, answer = { kind: 'CANNOT', parts: [{ about: 'question', sentences: [{ text: 'The records do not say.', cites: [] }] }], links: [], nextStep: null };
    type Body = { tools?: unknown[]; response_format?: unknown; messages: { role: string; content: string; tool_calls?: unknown[]; tool_call_id?: string }[] };
    const chat = (...messages: object[]) => { const sent: { url: string; body: Body; headers: Headers }[] = []; return { sent, fetch: (async (u: string, init: RequestInit) => {
        sent.push({ url: String(u), body: JSON.parse(String(init.body)) as Body, headers: new Headers(init.headers) });
        const m = messages.shift() as { tool_calls?: unknown[] }; return Response.json({ id: 'chat-1', choices: [{ finish_reason: m.tool_calls ? 'tool_calls' : 'stop', message: m }], usage: { prompt_tokens: 50, completion_tokens: 7 } });
    }) as typeof fetch }; };
    const ask = (fetch: typeof globalThis.fetch, messages: Parameters<typeof askClaude>[0]['messages'] = [{ role: 'user', content: 'hello' }]) => askClaude({ feature: 'fin-assistant', system: [{ type: 'text', text: 'The rules.' }], tools: [TOOL], messages, answerSchema: ANSWER_FORMAT }, new ClaudeTask(), { engine: gb10Engine(fetch)!, sleep: async () => undefined });
    let log: AiCall[] = [];
    beforeEach(() => { withGb10(); log = []; setAiCallSink(async c => { log.push(c); }); });

    it('gets the same rules and tools, and is on the Technical log under its own name, at no cost', async () => {
        const c = chat({ content: '', tool_calls: [{ id: 'a1', type: 'function', function: { name: 'cash_summary', arguments: '{}' } }] }), turn = await ask(c.fetch);
        expect(turn.toolCalls.map(t => [t.id, t.name, t.input])).toEqual([['a1', 'cash_summary', {}]]);
        expect([c.sent[0].url, c.sent[0].headers.get('x-gb10-token')]).toEqual(['http://127.0.0.1:18435/v1/chat/completions', 'synthetic-token']);
        expect(c.sent[0].body.messages[0].content).toContain('The rules.'); expect(c.sent[0].body.tools).toHaveLength(1);
        expect(log[0]).toMatchObject({ provider: 'GB10', model: GB10_ID, keyLabel: 'gb10', status: 'OK', estimatedUsd: 0, inputTokens: 50, outputTokens: 7 });
    });
    it('sees what its lookups gave, with an error marked as one', async () => {
        const c = chat({ content: JSON.stringify(answer) });
        await ask(c.fetch, [{ role: 'user', content: 'hello' }, { role: 'assistant', content: [{ type: 'tool_use', id: 'a1', name: 'cash_summary', input: {} }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a1', content: 'No such month.', is_error: true }] }]);
        expect(c.sent[0].body.messages.slice(2).map(m => [m.role, m.tool_call_id ?? null, m.content])).toEqual([['assistant', null, ''], ['tool', 'a1', 'ERROR: No such month.']]);
    });
    it('an answer in another shape is asked for once more in the format', async () => {
        const c = chat({ content: '{"type":"CANNOT"}' }, { content: JSON.stringify(answer) }), turn = await ask(c.fetch);
        expect(JSON.parse(turn.texts[0])).toEqual(answer);
        expect([c.sent.length, c.sent[0].body.response_format, !!c.sent[1].body.response_format, c.sent[1].body.tools]).toEqual([2, undefined, true, undefined]);
        expect(log).toHaveLength(1); expect(log[0].inputTokens).toBe(100);
    });
    it('one request that takes too long ends the task, and is not sent a second time to a shared machine', async () => {
        let asked = 0; await expect(ask((async () => { asked++; throw new DOMException('timed out', 'TimeoutError'); }) as typeof fetch)).rejects.toMatchObject({ reason: 'LIMIT' }); expect(asked).toBe(1);
    });
    it('a GB10 that cannot be reached is unavailable, not a wrong answer', async () => {
        await expect(ask((async () => { throw new TypeError('refused'); }) as typeof fetch)).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
        await expect(ask((async () => new Response('no', { status: 502 })) as typeof fetch)).rejects.toMatchObject({ reason: 'UNAVAILABLE' });
    });
});

describe('a Groq model that cannot be held to a format', () => {
    it('is told the format in words, and gets no setting it does not know', async () => {
        const bodies: Record<string, unknown>[] = [], transport = async (body: Record<string, unknown>) => { bodies.push(body); return { status: 200, json: { model: String(body.model), choices: [{ message: { content: '{"a":1}' } }] } }; };
        const req = { feature: 'fin-assistant', system: 'Rules.', user: 'Hi', schemaName: 'x', schema: { type: 'object', properties: { a: { type: 'number' } } }, maxCompletionTokens: 10, reasoningEffort: 'low', transport } as const;
        await structuredCompletion({ ...req, model: 'new-lab/brand-new-90b', looseFormat: true }); await structuredCompletion({ ...req, model: 'openai/gpt-oss-120b' });
        expect(bodies[0].response_format).toEqual({ type: 'json_object' }); expect(JSON.stringify(bodies[0].messages)).toContain('properties'); expect(bodies[0]).not.toHaveProperty('reasoning_effort');
        expect(bodies[1].response_format).toMatchObject({ type: 'json_schema' }); expect(bodies[1].reasoning_effort).toBe('low');
    });
});

describe('an answer Groq turned down for one field too many', () => {
    const schema = { type: 'object', additionalProperties: false, required: ['plan'], properties: { plan: { type: 'object', additionalProperties: false, required: ['queries'], properties: { queries: { type: 'array', items: { anyOf: [
        { type: 'object', additionalProperties: false, required: ['tool', 'limit'], properties: { tool: { type: 'string', enum: ['transactions'] }, limit: { type: 'number' } } }, { type: 'object', additionalProperties: false, required: ['tool'], properties: { tool: { type: 'string', enum: ['monthly_history'] } } },
    ] } } } } } };
    const ask = (written: unknown, code = 'json_validate_failed') => structuredCompletion({ feature: 'finance-qa', model: 'openai/gpt-oss-120b', system: 's', user: 'u', schemaName: 'x', schema, maxCompletionTokens: 10, reasoningEffort: 'low',
        transport: async () => ({ status: 400, json: { error: { code, message: 'Generated JSON does not match', failed_generation: typeof written === 'string' ? written : JSON.stringify(written) } } }) });
    it('is used without that field: what the two models really wrote on 25 December', async () => {
        for (const extra of [{ period: null }, { type: 'object' }]) expect((await ask({ plan: { queries: [{ tool: 'monthly_history', ...extra }] } })).content).toEqual({ plan: { queries: [{ tool: 'monthly_history' }] } });
    });
    it('stays refused when anything else is wrong, so nothing is ever made up for it', async () => {
        for (const bad of [{ plan: { queries: [{ tool: 'transactions' }] } }, { plan: { queries: [{ tool: 'delete_everything' }] } }, { plan: { queries: [{ tool: 'monthly_history', period: '2026-01' }] } }, { plan: { queries: [{ tool: 'monthly_history', type: 'January' }] } }, { queries: [] }, '{"plan":', 'Sure! Here is the plan.', '']) await expect(ask(bad), JSON.stringify(bad)).rejects.toMatchObject({ code: 'PROVIDER_HTTP_400_JSON_VALIDATE_FAILED' });
        await expect(ask({ plan: { queries: [{ tool: 'monthly_history' }] } }, 'invalid_request')).rejects.toMatchObject({ code: 'PROVIDER_HTTP_400_INVALID_REQUEST' });
    });
    it('has no token count, because Groq gives none, and its cost is not guessed', async () => expect((await ask({ plan: { queries: [{ tool: 'monthly_history', period: null }] } })).receipt).toMatchObject({ model: 'openai/gpt-oss-120b', inputTokens: null, outputTokens: null, estimatedUsd: null }));
});
