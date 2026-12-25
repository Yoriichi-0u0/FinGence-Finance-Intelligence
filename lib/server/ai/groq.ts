import 'server-only';
import { z } from 'zod';
import { InterpreterUnavailable, type ModelReceipt } from '../../interpretation/contracts';
import { MODEL_PRICES, withAiCall, type AiFeature } from '../../ai-calls/index';
import { DEAREST_PRICE } from '../../ai-calls/prices';

/**
 * One strict-JSON-schema Groq completion, shared by every FinGence AI call (layout interpretation, grounded
 * Q&A). It never retries: a provider 429 (refused, not billed) surfaces as RATE_LIMITED with Retry-After so the
 * browser may make one new, separately budgeted request. The content is returned parsed but UNTRUSTED.
 */
/** Published Groq prices (USD per million tokens), kept with the AI-call door in lib/ai-calls/prices.ts. */
export const GROQ_PRICES = MODEL_PRICES;
export const GROQ_MODELS = Object.keys(GROQ_PRICES);
export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';

/** Strict-mode friendly JSON schema: no draft marker, and `const` written as a one-value enum. */
export function portableJsonSchema(schema: z.ZodType) {
    const portable = (node: unknown): unknown => Array.isArray(node) ? node.map(portable) : node && typeof node === 'object'
        ? Object.fromEntries(Object.entries(node).filter(([k]) => k !== '$schema').map(([k, v]) => k === 'const' ? ['enum', [v]] : [k, portable(v)]))
        : node;
    return portable(z.toJSONSchema(schema)) as Record<string, unknown>;
}

/** Upper bound on one call's cost, reserved before dispatch: one token per prompt character plus the full completion budget. A model with no price counts as the dearest one. */
export function worstCaseCompletionUsd(promptChars: number, maxCompletionTokens: number, model: string) {
    const [inPrice, outPrice] = GROQ_PRICES[model] ?? DEAREST_PRICE;
    return ((promptChars + 64) * inPrice + maxCompletionTokens * outPrice) / 1_000_000;
}

const responseSchema = z.object({
    id: z.string().optional(), model: z.string(),
    choices: z.array(z.object({ finish_reason: z.string().nullable().optional(), message: z.object({ content: z.string().nullable() }) })).min(1),
    usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).optional(),
});

/** `key` is the API key this attempt uses; transports in tests may ignore it. */
export type GroqTransport = (body: Record<string, unknown>, signal: AbortSignal, key: string) => Promise<{ status: number; json: unknown; retryAfterSeconds?: number }>;
const defaultTransport: GroqTransport = async (body, signal, key) => {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST', signal, redirect: 'error',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    const retryAfter = Number(response.headers.get('retry-after'));
    return { status: response.status, json: await response.json().catch(() => null), retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined };
};
/**
 * Configured Groq keys, in order: GROQ_API_KEY, then GROQ_API_KEY2. Groq's rate limits are per organization, so the
 * second key adds capacity only when it belongs to a different organization; in the same one, failover finds the same limit.
 */
/** Features that own a Groq key exclusively: the env variable it reads and the label the Technical log shows. */
export const DEDICATED_GROQ_KEYS: Partial<Record<AiFeature, { env: string; label: string }>> = {
    'recon-suggest': { env: 'GROQ_API_KEY3', label: 'key-3' },
    'finance-chat': { env: 'GROQ_API_KEY4', label: 'key-4' },
    // The AI report tab on /reports runs only on its own key; until it is set, the page shows FinGence's own summaries.
    'report-explain': { env: 'GROQ_API_KEY5', label: 'key-5' },
};
export const dedicatedKey = (feature: AiFeature) => DEDICATED_GROQ_KEYS[feature] ?? null;
/** Whether a feature can make a call: its dedicated key when it has one, otherwise either shared key. */
export function groqConfiguredFor(feature: AiFeature) {
    const dedicated = dedicatedKey(feature);
    return dedicated ? !!process.env[dedicated.env] : groqKeys().length > 0;
}
export function groqKeys(): string[] {
    return [process.env.GROQ_API_KEY, process.env.GROQ_API_KEY2].filter((k): k is string => !!k);
}
/** What Groq offers this key. No model is called and nothing of a person's is sent, so it is not an AI call. */
export async function listGroqModels(key: string, ask: typeof fetch = fetch): Promise<unknown[] | undefined> {
    const r = await ask('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(5_000) });
    return r.ok ? ((await r.json()) as { data?: unknown[] }).data : undefined;
}
let rotation = 0;

type Schema = { type?: string; anyOf?: Schema[]; properties?: Record<string, Schema>; items?: Schema };
const fits = (schema: Schema, value: unknown) => { try { return z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0]).safeParse(value).success; } catch { return false; } };
/** An unknown field that says nothing: empty, or the schema's own word "type" copied into the answer. Any other may matter, so it stays and the answer is refused. */
const idle = (k: string, v: unknown) => v === null || v === '' || (Array.isArray(v) && !v.length) || (k === 'type' && typeof v === 'string' && /^(object|array|string|number|integer|boolean|null)$/.test(v));
/** The value without the idle fields its schema does not know. Nothing is added or changed. */
function known(schema: Schema, value: unknown): unknown {
    if (schema.anyOf) { for (const one of schema.anyOf) { const v = known(one, value); if (fits(one, v)) return v; } return value; }
    if (Array.isArray(value)) return schema.items ? value.map(v => known(schema.items!, v)) : value;
    if (!value || typeof value !== 'object' || !schema.properties) return value;
    return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => k in schema.properties! ? [[k, known(schema.properties![k], v)]] : idle(k, v) ? [] : [[k, v]]));
}
/**
 * Groq turns down a whole reply for one field too many, such as `"period": null` on a lookup that has no period, and sends back what
 * was written. When it fits the schema exactly without such fields, it is used: untrusted, like every reply, until the gates pass.
 */
function turnedDown(json: unknown, schema: Record<string, unknown>): unknown {
    const e = (json as { error?: { code?: unknown; failed_generation?: unknown } } | null)?.error;
    if (e?.code !== 'json_validate_failed' || typeof e.failed_generation !== 'string' || e.failed_generation.length > 32_000) return undefined;
    try { const v = known(schema as Schema, JSON.parse(e.failed_generation)); return fits(schema as Schema, v) ? v : undefined; } catch { return undefined; }
}

export type StructuredRequest = {
    /** Which feature is calling, for the Technical log (lib/ai-calls/features.ts). */
    feature: AiFeature;
    model: string; system: string; user: string; schemaName: string; schema: Record<string, unknown>;
    maxCompletionTokens: number; reasoningEffort: 'low' | 'medium' | 'high'; transport?: GroqTransport;
    /** The model cannot be held to a schema, so it is told the schema in words. What comes back is untrusted either way. */
    looseFormat?: boolean;
};
/** Every call goes through the AI-call door, so it appears on the Technical log with its key, tokens and outcome. */
export function structuredCompletion(req: StructuredRequest): Promise<{ content: unknown; receipt: ModelReceipt }> {
    return withAiCall({ feature: req.feature, model: req.model }, note => completion(req, note));
}
async function completion(req: StructuredRequest, note: { keyLabel?: string | null }): Promise<{ content: unknown; receipt: ModelReceipt }> {
    // A feature with its own key uses only that key and fails closed without it (AI06: key 3; Jason's Finance
    // chatbot: key 4). Every other feature keeps the shared two-key rotation.
    const dedicated = dedicatedKey(req.feature);
    const keys = dedicated ? (process.env[dedicated.env] ? [process.env[dedicated.env] as string] : []) : groqKeys();
    if (!keys.length && (dedicated || !req.transport)) throw new InterpreterUnavailable('NOT_CONFIGURED');
    const body: Record<string, unknown> = {
        model: req.model, temperature: 0, max_completion_tokens: req.maxCompletionTokens,
        messages: [{ role: 'system', content: req.looseFormat ? `${req.system}\n\nReply only with a JSON object that follows this schema:\n${JSON.stringify(req.schema)}` : req.system }, { role: 'user', content: req.user }],
        response_format: req.looseFormat ? { type: 'json_object' } : { type: 'json_schema', json_schema: { name: req.schemaName, strict: true, schema: req.schema } },
        // Each maker has its own settings, and one a model does not know is refused.
        ...(req.model.startsWith('openai/') ? { reasoning_effort: req.reasoningEffort } : req.model.startsWith('qwen/') ? { reasoning_effort: 'none' } : {}),
    };
    const started = Date.now();
    let reply: Awaited<ReturnType<GroqTransport>>;
    // Requests alternate between the configured keys. A 429 is a refusal before processing (never billed), so it moves
    // once to each other key; any other outcome, billed or not, is final. At most one completion is ever produced.
    const slots = keys.length ? keys : [''], first = dedicated ? 0 : rotation++ % slots.length, signal = AbortSignal.timeout(45_000);
    try {
        for (let attempt = 0; ; attempt++) {
            const slot = (first + attempt) % slots.length;
            // Which configured key answered (GROQ_API_KEY is key-1, GROQ_API_KEY2 is key-2); the key itself is never logged.
            if (keys.length) note.keyLabel = dedicated ? dedicated.label : `key-${slot + 1}`;
            reply = await (req.transport ?? defaultTransport)(body, signal, slots[slot]);
            if (reply.status !== 429 || attempt === slots.length - 1) break;
        }
    } catch { throw new InterpreterUnavailable('PROVIDER_UNREACHABLE'); }
    if (reply.status === 429) throw new InterpreterUnavailable('RATE_LIMITED', reply.retryAfterSeconds);
    const written = reply.status === 400 ? turnedDown(reply.json, req.schema) : undefined;
    // Groq gives no token count with it, so the cost stays unknown and the amount reserved for the call stays spent.
    if (written !== undefined) return { content: written, receipt: { provider: 'GROQ', model: req.model, requestId: null, latencyMs: Date.now() - started, mode: 'LIVE', inputTokens: null, outputTokens: null, estimatedUsd: null } };
    if (reply.status !== 200) {
        // Keep only the provider's machine code (e.g. json_validate_failed when strict decoding could not satisfy the
        // schema); its message and any other failed generation are untrusted text and are not surfaced.
        const code = (reply.json as { error?: { code?: unknown } } | null)?.error?.code;
        throw new InterpreterUnavailable(`PROVIDER_HTTP_${reply.status}${typeof code === 'string' && /^[a-z_]{1,40}$/.test(code) ? `_${code.toUpperCase()}` : ''}`);
    }
    const parsed = responseSchema.safeParse(reply.json);
    if (!parsed.success) throw new InterpreterUnavailable('PROVIDER_RESPONSE_INVALID');
    const r = parsed.data, text = r.choices[0].message.content;
    let content: unknown = null;
    if (text && text.length <= 32_000) { try { content = JSON.parse(text); } catch { content = null; } }
    const price = GROQ_PRICES[r.model] ?? GROQ_PRICES[req.model];
    return {
        content,
        receipt: {
            provider: 'GROQ', model: r.model, requestId: r.id ?? null, latencyMs: Date.now() - started, mode: 'LIVE',
            inputTokens: r.usage?.prompt_tokens ?? null, outputTokens: r.usage?.completion_tokens ?? null,
            estimatedUsd: r.usage && price ? (r.usage.prompt_tokens * price[0] + r.usage.completion_tokens * price[1]) / 1_000_000 : null,
        },
    };
}
