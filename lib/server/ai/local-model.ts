import 'server-only';
import { z } from 'zod';
import { InterpreterUnavailable, type ModelReceipt } from '../../interpretation/contracts';
import { withAiCall } from '../../ai-calls/index';
import type { StructuredRequest } from './groq';

/**
 * A model served on this machine behind an OpenAI-compatible chat completions API (for example Qwen4 on a GPU box,
 * reached through an SSH tunnel on a loopback port). It is chosen for layout interpretation only, by
 * FINGENCE_INGESTION_PROVIDER=local with FINGENCE_INGESTION_LOCAL_URL (an http loopback base URL, e.g.
 * http://127.0.0.1:18080/v1) and FINGENCE_INGESTION_LOCAL_MODEL. Unset or "groq", nothing changes. Any other value, a
 * non-loopback URL, a missing model or a hosted (Vercel) deployment fails closed: it never falls back to Groq.
 * Like the Groq call, it never retries and it goes through the AI-call door. It costs nothing per token.
 */
export type LocalModelConfig = { baseUrl: string; model: string };
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** null: use Groq (the default). Throws NOT_CONFIGURED when a local model was asked for but cannot be used safely. */
export function localModelConfig(): LocalModelConfig | null {
    const provider = process.env.FINGENCE_INGESTION_PROVIDER?.trim().toLowerCase() ?? '';
    if (provider === '' || provider === 'groq') return null;
    if (provider !== 'local' || process.env.VERCEL) throw new InterpreterUnavailable('NOT_CONFIGURED');
    const model = process.env.FINGENCE_INGESTION_LOCAL_MODEL?.trim() ?? '';
    let url: URL;
    try { url = new URL(process.env.FINGENCE_INGESTION_LOCAL_URL ?? ''); } catch { throw new InterpreterUnavailable('NOT_CONFIGURED'); }
    if (url.protocol !== 'http:' || !LOOPBACK.has(url.hostname) || url.username || url.password || url.search || url.hash || !/^[\w.:/-]{1,100}$/.test(model)) {
        throw new InterpreterUnavailable('NOT_CONFIGURED');
    }
    return { baseUrl: `${url.origin}${url.pathname.replace(/\/+$/, '')}`, model };
}

export type LocalTransport = (url: string, body: Record<string, unknown>, signal: AbortSignal) => Promise<{ status: number; json: unknown }>;
const defaultTransport: LocalTransport = async (url, body, signal) => {
    const response = await fetch(url, { method: 'POST', signal, redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, json: await response.json().catch(() => null) };
};
/** A local model writes far slower than Groq (tens of tokens a second), so one call may take minutes. */
export const LOCAL_TIMEOUT_MS = 300_000;

const responseSchema = z.object({
    id: z.string().optional(), model: z.string(),
    choices: z.array(z.object({ finish_reason: z.string().nullable().optional(), message: z.object({ content: z.string().nullable() }) })).min(1),
    usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).optional(),
});

export function localStructuredCompletion(req: Omit<StructuredRequest, 'transport'>, config: LocalModelConfig, transport: LocalTransport = defaultTransport): Promise<{ content: unknown; receipt: ModelReceipt }> {
    return withAiCall({ feature: req.feature, model: config.model, provider: 'LOCAL', keyLabel: null }, async () => {
        const body: Record<string, unknown> = {
            model: config.model, temperature: 0, max_tokens: req.maxCompletionTokens,
            messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }],
            response_format: { type: 'json_schema', json_schema: { name: req.schemaName, strict: true, schema: req.schema } },
        };
        const started = Date.now();
        let reply: Awaited<ReturnType<LocalTransport>>;
        try { reply = await transport(`${config.baseUrl}/chat/completions`, body, AbortSignal.timeout(LOCAL_TIMEOUT_MS)); }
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
                provider: 'LOCAL', model: r.model, requestId: r.id ?? null, latencyMs: Date.now() - started, mode: 'LIVE',
                inputTokens: r.usage?.prompt_tokens ?? null, outputTokens: r.usage?.completion_tokens ?? null, estimatedUsd: 0,
                finishReason: r.choices[0].finish_reason ?? null,
            },
        };
    });
}
