import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { proposeLayout, SYSTEM_PROMPT } from '../../lib/server/ai/groq-interpreter';
import { localModelConfig } from '../../lib/server/ai/local-model';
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
