import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { layoutModelLabel, proposeLayout, SYSTEM_PROMPT } from '../../lib/server/ai/groq-interpreter';
import { localModelConfig, type LocalTransport } from '../../lib/server/ai/local-model';
import { InterpreterUnavailable, type LayoutEvidence } from '../../lib/interpretation/contracts';
import { setAiCallSink, type AiCall } from '../../lib/ai-calls';
import type { GroqTransport } from '../../lib/server/ai/groq';

/**
 * The layout interpreter may run on a model served on this machine (an OpenAI-compatible server on a loopback port),
 * chosen by FINGENCE_INGESTION_PROVIDER=local. Unset, nothing changes: Groq answers. Set, Groq is never called, and a
 * configuration that is not a loopback URL with a model name fails closed instead of falling back.
 */
const evidence = { head: [], tail: [], profiles: [] } as unknown as LayoutEvidence;
const groqOk = { status: 200, json: { model: 'openai/gpt-oss-120b', choices: [{ message: { content: '{"layout":{"role":"UNSUPPORTED"}}' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } } };
const localOk = { status: 200, json: { id: 'chatcmpl-1', model: 'qwen4-35b-a3b-compact', choices: [{ finish_reason: 'stop', message: { content: '{"layout":{"role":"UNSUPPORTED"}}' } }], usage: { prompt_tokens: 1200, completion_tokens: 300 } } };
const useLocal = (url = 'http://127.0.0.1:18080/v1', model = 'qwen4-35b-a3b-compact') => {
    vi.stubEnv('FINGENCE_INGESTION_PROVIDER', 'local'); vi.stubEnv('FINGENCE_INGESTION_LOCAL_URL', url); vi.stubEnv('FINGENCE_INGESTION_LOCAL_MODEL', model); vi.stubEnv('VERCEL', '');
};
afterEach(() => { vi.unstubAllEnvs(); setAiCallSink(null); });

describe('default: the layout interpreter stays on Groq', () => {
    it('with FINGENCE_INGESTION_PROVIDER unset, the Groq transport answers and the local one is never called', async () => {
        vi.stubEnv('FINGENCE_INGESTION_PROVIDER', ''); vi.stubEnv('GROQ_API_KEY', 'test-key-not-real');
        let groq = 0, local = 0;
        const result = await proposeLayout(evidence, { transport: (async () => { groq++; return groqOk; }) as GroqTransport, localTransport: async () => { local++; return localOk; } });
        expect([groq, local]).toEqual([1, 0]);
        expect(result.receipt.provider).toBe('GROQ');
    });
    it('"groq" written out is the same as unset', () => {
        vi.stubEnv('FINGENCE_INGESTION_PROVIDER', 'groq');
        expect(localModelConfig()).toBeNull();
    });
});

describe('FINGENCE_INGESTION_PROVIDER=local', () => {
    it('sends the same prompt and strict schema to the loopback server, never to Groq', async () => {
        useLocal(); vi.stubEnv('GROQ_API_KEY', 'test-key-not-real');
        let groq = 0;
        const seen: { url: string; body: Record<string, unknown> }[] = [];
        const result = await proposeLayout(evidence, { transport: (async () => { groq++; return groqOk; }) as GroqTransport, localTransport: async (url, body) => { seen.push({ url, body }); return localOk; } });
        expect(groq).toBe(0);
        expect(seen.map(s => s.url)).toEqual(['http://127.0.0.1:18080/v1/chat/completions']);
        const body = seen[0].body as { model: string; temperature: number; messages: { role: string; content: string }[]; response_format: { type: string; json_schema: { strict: boolean } } };
        expect(body.model).toBe('qwen4-35b-a3b-compact');
        expect(body.temperature).toBe(0);
        expect(body.messages[0]).toEqual({ role: 'system', content: SYSTEM_PROMPT });
        expect(body.messages[1]).toEqual({ role: 'user', content: JSON.stringify(evidence) });
        expect(body.response_format.type).toBe('json_schema');
        expect(body.response_format.json_schema.strict).toBe(true);
        expect(result.proposal).toEqual({ layout: { role: 'UNSUPPORTED' } });
        expect(result.receipt).toMatchObject({ provider: 'LOCAL', model: 'qwen4-35b-a3b-compact', requestId: 'chatcmpl-1', mode: 'LIVE', inputTokens: 1200, outputTokens: 300, estimatedUsd: 0, finishReason: 'stop' });
    });
    it.each([
        ['a remote host', 'https://api.example.com/v1'],
        ['plain http to another machine', 'http://192.168.1.20:8080/v1'],
        ['credentials in the URL', 'http://user:pass@127.0.0.1:18080/v1'],
        ['a query string', 'http://127.0.0.1:18080/v1?x=1'],
        ['no URL', ''],
    ])('refuses %s without calling anything', async (_, url) => {
        useLocal(url); vi.stubEnv('GROQ_API_KEY', 'test-key-not-real');
        let calls = 0;
        const error = await proposeLayout(evidence, { transport: (async () => { calls++; return groqOk; }) as GroqTransport, localTransport: async () => { calls++; return localOk; } }).catch(e => e);
        expect(error).toBeInstanceOf(InterpreterUnavailable);
        expect([error.code, calls]).toEqual(['NOT_CONFIGURED', 0]);
    });
    it('sends FINGENCE_INGESTION_LOCAL_KEY as a bearer key when set, and none when unset', async () => {
        useLocal(); vi.stubEnv('FINGENCE_INGESTION_LOCAL_KEY', 'local-key-not-real-0000');
        const seen: Record<string, string>[] = [];
        await proposeLayout(evidence, { localTransport: async (_u, _b, _s, headers) => { seen.push(headers); return localOk; } });
        vi.stubEnv('FINGENCE_INGESTION_LOCAL_KEY', '');
        await proposeLayout(evidence, { localTransport: async (_u, _b, _s, headers) => { seen.push(headers); return localOk; } });
        expect(seen).toEqual([{ Authorization: 'Bearer local-key-not-real-0000' }, {}]);
    });
    it('refuses without a model name', async () => {
        useLocal(undefined, '');
        const error = await proposeLayout(evidence, { localTransport: async () => localOk }).catch(e => e);
        expect(error.code).toBe('NOT_CONFIGURED');
    });
    it('refuses on a hosted (Vercel) deployment', async () => {
        useLocal(); vi.stubEnv('VERCEL', '1');
        let calls = 0;
        const error = await proposeLayout(evidence, { localTransport: async () => { calls++; return localOk; } }).catch(e => e);
        expect([error.code, calls]).toEqual(['NOT_CONFIGURED', 0]);
    });
    it('an unknown provider name fails closed instead of falling back to Groq', async () => {
        vi.stubEnv('FINGENCE_INGESTION_PROVIDER', 'qwen'); vi.stubEnv('GROQ_API_KEY', 'test-key-not-real');
        let calls = 0;
        const error = await proposeLayout(evidence, { transport: (async () => { calls++; return groqOk; }) as GroqTransport, localTransport: async () => { calls++; return localOk; } }).catch(e => e);
        expect([error.code, calls]).toEqual(['NOT_CONFIGURED', 0]);
    });
    it('a server error is final and named; it is never retried', async () => {
        useLocal();
        let calls = 0;
        const error = await proposeLayout(evidence, { localTransport: async () => { calls++; return { status: 500, json: null }; } }).catch(e => e);
        expect([error.code, calls]).toEqual(['PROVIDER_HTTP_500', 1]);
    });
    it('keeps the machine error code the server gives (e.g. invalid JSON from the model), never its message', async () => {
        useLocal();
        const error = await proposeLayout(evidence, { localTransport: async () => ({ status: 502, json: { error: { code: 'structured_output_failed', message: 'model did not return valid JSON: secret-ish text' } } }) }).catch(e => e);
        expect(error.code).toBe('PROVIDER_HTTP_502_STRUCTURED_OUTPUT_FAILED');
    });
    it('an unreachable server is PROVIDER_UNREACHABLE', async () => {
        useLocal();
        const error = await proposeLayout(evidence, { localTransport: async () => { throw new TypeError('fetch failed'); } }).catch(e => e);
        expect(error.code).toBe('PROVIDER_UNREACHABLE');
    });
    it('a reply that is not JSON reaches the gates as a null proposal', async () => {
        useLocal();
        const result = await proposeLayout(evidence, { localTransport: async () => ({ status: 200, json: { model: 'qwen4-35b-a3b-compact', choices: [{ finish_reason: 'length', message: { content: '{"layout":' } }] } }) });
        expect(result.proposal).toBeNull();
        expect(result.receipt.finishReason).toBe('length');
    });
    it('the Technical log records the call as LOCAL, with no key and no cost', async () => {
        useLocal();
        const calls: AiCall[] = [];
        setAiCallSink(async call => { calls.push(call); });
        await proposeLayout(evidence, { localTransport: async () => localOk });
        expect(calls.map(c => [c.feature, c.provider, c.model, c.status, c.keyLabel ?? null])).toEqual([['layout-interpretation', 'LOCAL', 'qwen4-35b-a3b-compact', 'OK', null]]);
    });
});

/**
 * FINGENCE_INGESTION_PROVIDER=remote: the same self-hosted model reached over HTTPS (e.g. a Tailscale Funnel address),
 * with a bearer key, allowed on a hosted deployment only when explicitly authorized. FINGENCE_INGESTION_FALLBACK=groq
 * sends a document to Groq once when the self-hosted model fails at run time (off, unreachable, slow, invalid JSON).
 */
const useRemote = (over: Record<string, string> = {}) => {
    const env = { FINGENCE_INGESTION_PROVIDER: 'remote', FINGENCE_INGESTION_REMOTE_URL: 'https://katana.example-tailnet.ts.net/v1', FINGENCE_INGESTION_REMOTE_MODEL: 'qwen4-35b-a3b-compact',
        FINGENCE_INGESTION_REMOTE_KEY: 'remote-key-not-real', FINGENCE_INGESTION_REMOTE_AUTHORIZED: '1', FINGENCE_INGESTION_FALLBACK: '', VERCEL: '1', ...over };
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
};

describe('FINGENCE_INGESTION_PROVIDER=remote', () => {
    it('calls the HTTPS endpoint with the bearer key, also on a hosted deployment, and never logs the key', async () => {
        useRemote(); vi.stubEnv('GROQ_API_KEY', 'test-key-not-real');
        const calls: AiCall[] = [];
        setAiCallSink(async call => { calls.push(call); });
        let groq = 0;
        const seen: { url: string; headers: Record<string, string> }[] = [];
        const result = await proposeLayout(evidence, { transport: (async () => { groq++; return groqOk; }) as GroqTransport, localTransport: async (url, _body, _signal, headers) => { seen.push({ url, headers }); return localOk; } });
        expect(groq).toBe(0);
        expect(seen.map(s => s.url)).toEqual(['https://katana.example-tailnet.ts.net/v1/chat/completions']);
        expect(seen[0].headers.Authorization).toBe('Bearer remote-key-not-real');
        expect(result.receipt).toMatchObject({ provider: 'REMOTE', model: 'qwen4-35b-a3b-compact', estimatedUsd: 0 });
        expect(calls.map(c => [c.provider, c.status])).toEqual([['REMOTE', 'OK']]);
        expect(JSON.stringify([calls, result])).not.toContain('remote-key-not-real');
    });
    it.each([
        ['plain http', { FINGENCE_INGESTION_REMOTE_URL: 'http://katana.example-tailnet.ts.net/v1' }],
        ['credentials in the URL', { FINGENCE_INGESTION_REMOTE_URL: 'https://u:p@katana.example-tailnet.ts.net/v1' }],
        ['a query string', { FINGENCE_INGESTION_REMOTE_URL: 'https://katana.example-tailnet.ts.net/v1?x=1' }],
        ['no key', { FINGENCE_INGESTION_REMOTE_KEY: '' }],
        ['no model', { FINGENCE_INGESTION_REMOTE_MODEL: '' }],
        ['no authorization flag', { FINGENCE_INGESTION_REMOTE_AUTHORIZED: '' }],
        ['an unknown fallback', { FINGENCE_INGESTION_FALLBACK: 'openai' }],
    ])('a configuration with %s fails closed, even with a fallback set, and calls nothing', async (_, over) => {
        useRemote({ FINGENCE_INGESTION_FALLBACK: 'groq', ...over }); vi.stubEnv('GROQ_API_KEY', 'test-key-not-real');
        let calls = 0;
        const error = await proposeLayout(evidence, { transport: (async () => { calls++; return groqOk; }) as GroqTransport, localTransport: async () => { calls++; return localOk; } }).catch(e => e);
        expect([error.code, calls]).toEqual(['NOT_CONFIGURED', 0]);
    });
    it('without a fallback, a run-time failure is final and Groq is never called', async () => {
        useRemote(); vi.stubEnv('GROQ_API_KEY', 'test-key-not-real');
        let groq = 0;
        const error = await proposeLayout(evidence, { transport: (async () => { groq++; return groqOk; }) as GroqTransport, localTransport: async () => { throw new TypeError('fetch failed'); } }).catch(e => e);
        expect([error.code, groq]).toEqual(['PROVIDER_UNREACHABLE', 0]);
    });
    it.each([
        ['unreachable', async () => { throw new TypeError('fetch failed'); }, 'PROVIDER_UNREACHABLE'],
        ['invalid JSON from the model', async () => ({ status: 502, json: { error: { code: 'structured_output_failed' } } }), 'PROVIDER_HTTP_502_STRUCTURED_OUTPUT_FAILED'],
        ['a wrong key', async () => ({ status: 401, json: null }), 'PROVIDER_HTTP_401'],
    ] as [string, LocalTransport, string][])('with FINGENCE_INGESTION_FALLBACK=groq, %s sends the document to Groq once and says why', async (_, remote, code) => {
        useRemote({ FINGENCE_INGESTION_FALLBACK: 'groq' }); vi.stubEnv('GROQ_API_KEY', 'test-key-not-real');
        const calls: AiCall[] = [];
        setAiCallSink(async call => { calls.push(call); });
        let groq = 0;
        const result = await proposeLayout(evidence, { transport: (async () => { groq++; return groqOk; }) as GroqTransport, localTransport: remote });
        expect(groq).toBe(1);
        expect(result.receipt).toMatchObject({ provider: 'GROQ', model: 'openai/gpt-oss-120b', fallbackFrom: code });
        expect(result.proposal).toEqual({ layout: { role: 'UNSUPPORTED' } });
        expect(calls.map(c => [c.provider, c.status === 'OK'])).toEqual([['REMOTE', false], ['GROQ', true]]);
    });
    it('when Groq fails too, the Groq error is final (one attempt each)', async () => {
        useRemote({ FINGENCE_INGESTION_FALLBACK: 'groq' }); vi.stubEnv('GROQ_API_KEY', 'test-key-not-real'); vi.stubEnv('GROQ_API_KEY2', '');
        let groq = 0, remote = 0;
        const error = await proposeLayout(evidence, { transport: (async () => { groq++; return { status: 500, json: null }; }) as GroqTransport, localTransport: async () => { remote++; throw new TypeError('down'); } }).catch(e => e);
        expect([error.code, remote, groq]).toEqual(['PROVIDER_HTTP_500', 1, 1]);
    });
    it('the fallback works for the local (loopback) mode as well', async () => {
        useLocal(); vi.stubEnv('FINGENCE_INGESTION_FALLBACK', 'groq'); vi.stubEnv('GROQ_API_KEY', 'test-key-not-real');
        const result = await proposeLayout(evidence, { transport: (async () => groqOk) as GroqTransport, localTransport: async () => { throw new TypeError('down'); } });
        expect(result.receipt).toMatchObject({ provider: 'GROQ', fallbackFrom: 'PROVIDER_UNREACHABLE' });
    });
});

describe('what the Documents page says about where layouts are read', () => {
    it('names Groq by default, and the self-hosted model with its fallback when remote', () => {
        vi.stubEnv('FINGENCE_INGESTION_PROVIDER', '');
        expect(layoutModelLabel()).toBe('openai/gpt-oss-120b on Groq');
        useRemote({ FINGENCE_INGESTION_FALLBACK: 'groq' });
        expect(layoutModelLabel()).toBe('qwen4-35b-a3b-compact, a model FinGence hosts itself (openai/gpt-oss-120b on Groq when it is unavailable)');
        useRemote();
        expect(layoutModelLabel()).toBe('qwen4-35b-a3b-compact, a model FinGence hosts itself');
    });
    it('a configuration that cannot be used is never advertised as available', () => {
        useRemote({ FINGENCE_INGESTION_REMOTE_KEY: '' });
        expect(layoutModelLabel()).toBeNull();
    });
});
