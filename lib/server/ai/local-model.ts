import 'server-only';
import { z } from 'zod';
import { InterpreterUnavailable, type ModelReceipt } from '../../interpretation/contracts';
import { withAiCall } from '../../ai-calls/index';
import type { StructuredRequest } from './groq';

/**
 * A model FinGence hosts itself (for example Qwen4 on a GPU box) behind an OpenAI-compatible chat completions API, for
 * layout interpretation only. FINGENCE_INGESTION_PROVIDER chooses it:
 * - unset or "groq": Groq, as before.
 * - "local": FINGENCE_INGESTION_LOCAL_URL (http, loopback only), FINGENCE_INGESTION_LOCAL_MODEL and, when the server asks
 *   for one, FINGENCE_INGESTION_LOCAL_KEY (sent as a bearer token); refused on Vercel.
 * - "remote": FINGENCE_INGESTION_REMOTE_URL (https, e.g. a Tailscale Funnel address), FINGENCE_INGESTION_REMOTE_MODEL,
 *   FINGENCE_INGESTION_REMOTE_KEY (sent as a bearer token, never logged) and FINGENCE_INGESTION_REMOTE_AUTHORIZED=1.
 * Any other value, or a mode whose settings are incomplete or unsafe, fails closed with NOT_CONFIGURED.
 * FINGENCE_INGESTION_FALLBACK=groq (see groq-interpreter.ts) sends a document to Groq once when the self-hosted model
 * fails at run time; unset, there is no fallback. Like the Groq call, this one never retries and goes through the
 * AI-call door. It costs nothing per token.
 */
export type SelfHostedConfig = { provider: 'LOCAL' | 'REMOTE'; baseUrl: string; model: string; apiKey: string | null; timeoutMs: number };
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MODEL = /^[\w.:/-]{1,100}$/;
/** A local model writes far slower than Groq (tens of tokens a second), so one call may take minutes. */
export const LOCAL_TIMEOUT_MS = 300_000;
/** Over the internet the call is bounded tighter, so a slow or queued answer leaves time for the fallback within a request. */
export const REMOTE_TIMEOUT_MS = 75_000;

const fail = (): never => { throw new InterpreterUnavailable('NOT_CONFIGURED'); };
function baseUrl(raw: string | undefined, protocol: 'http:' | 'https:', loopbackOnly: boolean) {
    let url: URL;
    try { url = new URL(raw ?? ''); } catch { return fail(); }
    if (url.protocol !== protocol || (loopbackOnly && !LOOPBACK.has(url.hostname)) || url.username || url.password || url.search || url.hash) return fail();
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** null: use Groq (the default). Throws NOT_CONFIGURED when a self-hosted model was asked for but cannot be used safely. */
export function localModelConfig(): SelfHostedConfig | null {
    const provider = process.env.FINGENCE_INGESTION_PROVIDER?.trim().toLowerCase() ?? '';
    if (provider === '' || provider === 'groq') return null;
    if (provider === 'local') {
        const model = process.env.FINGENCE_INGESTION_LOCAL_MODEL?.trim() ?? '';
        if (process.env.VERCEL || !MODEL.test(model)) fail();
        const apiKey = process.env.FINGENCE_INGESTION_LOCAL_KEY?.trim() || null;
        return { provider: 'LOCAL', baseUrl: baseUrl(process.env.FINGENCE_INGESTION_LOCAL_URL, 'http:', true), model, apiKey, timeoutMs: LOCAL_TIMEOUT_MS };
    }
    if (provider === 'remote') {
        const model = process.env.FINGENCE_INGESTION_REMOTE_MODEL?.trim() ?? '', apiKey = process.env.FINGENCE_INGESTION_REMOTE_KEY?.trim() ?? '';
        if (process.env.FINGENCE_INGESTION_REMOTE_AUTHORIZED !== '1' || !MODEL.test(model) || apiKey.length < 16) fail();
        return { provider: 'REMOTE', baseUrl: baseUrl(process.env.FINGENCE_INGESTION_REMOTE_URL, 'https:', false), model, apiKey, timeoutMs: REMOTE_TIMEOUT_MS };
    }
    return fail();
}

/** Whether a failed self-hosted call is sent to Groq once (FINGENCE_INGESTION_FALLBACK=groq). Any other value fails closed. */
export function fallbackToGroq(): boolean {
    const value = process.env.FINGENCE_INGESTION_FALLBACK?.trim().toLowerCase() ?? '';
    if (value === '') return false;
    return value === 'groq' ? true : fail();
}

export type LocalTransport = (url: string, body: Record<string, unknown>, signal: AbortSignal, headers: Record<string, string>) => Promise<{ status: number; json: unknown }>;
const defaultTransport: LocalTransport = async (url, body, signal, headers) => {
    const response = await fetch(url, { method: 'POST', signal, redirect: 'error', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    return { status: response.status, json: await response.json().catch(() => null) };
};

const responseSchema = z.object({
    id: z.string().optional(), model: z.string(),
    choices: z.array(z.object({ finish_reason: z.string().nullable().optional(), message: z.object({ content: z.string().nullable() }) })).min(1),
    usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).optional(),
});

export function localStructuredCompletion(req: Omit<StructuredRequest, 'transport'>, config: SelfHostedConfig, transport: LocalTransport = defaultTransport): Promise<{ content: unknown; receipt: ModelReceipt }> {
    return withAiCall({ feature: req.feature, model: config.model, provider: config.provider, keyLabel: null }, async () => {
        const body: Record<string, unknown> = {
            model: config.model, temperature: 0, max_tokens: req.maxCompletionTokens,
            messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
            response_format: { type: 'json_schema', json_schema: { name: req.schemaName, strict: true, schema: req.schema } },
        };
        const headers: Record<string, string> = config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {};
        const started = Date.now();
        let reply: Awaited<ReturnType<LocalTransport>>;
        try { reply = await transport(`${config.baseUrl}/chat/completions`, body, AbortSignal.timeout(config.timeoutMs), headers); }
        catch { throw new InterpreterUnavailable('PROVIDER_UNREACHABLE'); }
        if (reply.status !== 200) {
            // As for Groq: keep only the server's machine code (e.g. structured_output_failed when the model wrote invalid
            // JSON); its message may quote the model's output and is not surfaced.
            const code = (reply.json as { error?: { code?: unknown } } | null)?.error?.code;
            throw new InterpreterUnavailable(`PROVIDER_HTTP_${reply.status}${typeof code === 'string' && /^[a-z_]{1,40}$/.test(code) ? `_${code.toUpperCase()}` : ''}`);
        }
        const parsed = responseSchema.safeParse(reply.json);
        if (!parsed.success) throw new InterpreterUnavailable('PROVIDER_RESPONSE_INVALID');
        const r = parsed.data, text = r.choices[0].message.content;
        let content: unknown = null;
        if (text && text.length <= 32_000) { try { content = JSON.parse(text); } catch { content = null; } }
        return {
            content,
            receipt: {
                provider: config.provider, model: r.model, requestId: r.id ?? null, latencyMs: Date.now() - started, mode: 'LIVE',
                inputTokens: r.usage?.prompt_tokens ?? null, outputTokens: r.usage?.completion_tokens ?? null, estimatedUsd: 0,
                finishReason: r.choices[0].finish_reason ?? null,
            },
        };
    });
}
