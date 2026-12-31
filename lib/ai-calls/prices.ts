/**
 * Published per-token prices, USD per million tokens [input, output], for the cost estimate on every logged call.
 * Groq prices as of 25 Dec 2026, from Groq's own list of models. A model missing here is logged with no estimate (never a guess): add it when you use it.
 */
export const MODEL_PRICES: Record<string, [number, number]> = {
    'openai/gpt-oss-120b': [0.33, 0.71],
    'openai/gpt-oss-20b': [0.17, 0.36],
    'qwen/qwen3.8-27b': [0.8, 4],
};

export function estimateUsd(model: string, inputTokens: number | null, outputTokens: number | null): number | null {
    const price = MODEL_PRICES[model];
    if (!price || inputTokens === null || outputTokens === null) return null;
    return (inputTokens * price[0] + outputTokens * price[1]) / 1_000_000;
}

/** In fast mode every kind of token of these models costs twice as much. A model that takes over after a refusal has no fast mode. */
const FAST = { models: ['claude-opus-5-6', 'claude-opus-5-5'], times: 2 };
/** Claude prices, USD per million tokens, as of 31 Dec 2026. A cache write is the five-minute kind, the only one FinGence uses. */
const CLAUDE_PRICES: Record<string, { input: number; cacheWrite: number; cacheRead: number; output: number }> = {
    'claude-opus-5-6': { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
    // The models a declined Opus 5.6 request can move to.
    'claude-opus-5-5': { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
    'claude-opus-5': { input: 5, cacheWrite: 6.25, cacheRead: 0.5, output: 25 },
    'claude-opus-4-8': { input: 5, cacheWrite: 6.25, cacheRead: 0.5, output: 25 },
};

/** The highest price known for either side: what a model without a price is assumed to cost when money is reserved for it. */
export const DEAREST_PRICE: [number, number] = [0, 1].map(side => Math.max(...Object.values(MODEL_PRICES).map(p => p[side]),
    ...Object.values(CLAUDE_PRICES).map(p => side ? p.output : p.input))) as [number, number];

type ClaudeTokens = { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null };
/** The parts of a Claude reply that decide its cost. */
export type ClaudeReply = {
    model: string; stop_reason?: string | null; stop_details?: { category?: string | null } | null; content?: readonly { type: string; trigger?: unknown }[];
    usage: ClaudeTokens & { /** The speed it really ran at. */ speed?: string | null; iterations?: readonly (Partial<ClaudeTokens> & { type: string; model?: string | null })[] | null };
};
/** A model that declined before writing anything is billed only for these categories. */
const BILLED_REFUSALS = new Set(['bio', 'frontier_llm', 'reasoning_extraction']);

/**
 * What one Claude request used and cost. When a declined request moved to another Claude model, the reply lists one
 * entry per model tried, and each is priced at its own model's rate. The cost is null if any billed model has no price.
 */
export function claudeUsage(reply: ClaudeReply): { inputTokens: number; outputTokens: number; estimatedUsd: number | null } {
    const listed = reply.usage.iterations?.filter(i => i.type === 'message' || i.type === 'fallback_message') ?? [];
    const tries = listed.length ? listed : [{ ...reply.usage, model: reply.model }];
    // One `fallback` block per model that declined and handed over, in order; a final refusal is the last try itself.
    const declined = (reply.content ?? []).filter(b => b.type === 'fallback').map(b => (b.trigger as { category?: string | null } | null)?.category ?? null);
    let inputTokens = 0, outputTokens = 0, estimatedUsd: number | null = 0;
    tries.forEach((t, i) => {
        const input = t.input_tokens ?? 0, write = t.cache_creation_input_tokens ?? 0, read = t.cache_read_input_tokens ?? 0, output = t.output_tokens ?? 0;
        inputTokens += input + write + read; outputTokens += output;
        const last = i === tries.length - 1;
        const category = last && reply.stop_reason === 'refusal' ? reply.stop_details?.category ?? null : !last && i < declined.length ? declined[i] : undefined;
        if (category !== undefined && output === 0 && !BILLED_REFUSALS.has(category ?? '')) return;
        const model = t.model ?? reply.model, price = CLAUDE_PRICES[model], times = reply.usage.speed === 'fast' && FAST.models.includes(model) ? FAST.times : 1;
        estimatedUsd = price && estimatedUsd !== null ? estimatedUsd + times * (input * price.input + write * price.cacheWrite + read * price.cacheRead + output * price.output) / 1_000_000 : null;
    });
    return { inputTokens, outputTokens, estimatedUsd };
}
