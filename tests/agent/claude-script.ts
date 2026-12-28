import Anthropic from '@anthropic-ai/sdk';

/**
 * Scripted Claude replies for tests. The real SDK runs, with its own streaming and error handling; only `fetch` is
 * replaced, so nothing here can reach the network or spend anything.
 */
type Usage = { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; speed?: 'fast' | 'standard' };
type Iteration = Usage & { type: 'message' | 'fallback_message'; model: string };
export type Reply = {
    model?: string; content: Record<string, unknown>[]; stop?: string | null; category?: string | null;
    usage?: Usage; iterations?: Iteration[];
    /** Ends the stream after the content: 'cut' closes it with no ending, or an error event of this type arrives. */
    breaks?: 'cut' | { error: string };
};
export type Step = Reply | { status: number; type?: string; headers?: Record<string, string> } | { drop: true } | { hang: true };

const zero = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const full = (u: Usage = {}) => ({ ...zero, ...u });

function events(reply: Reply): string {
    const out: [string, unknown][] = [], usage = full(reply.usage);
    out.push(['message_start', { type: 'message_start', message: { id: 'msg_script', type: 'message', role: 'assistant', model: reply.model ?? 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, stop_details: null, usage: { ...usage, output_tokens: 1 } } }]);
    reply.content.forEach((block, index) => {
        const start = block.type === 'text' ? { ...block, text: '' } : block.type === 'tool_use' ? { ...block, input: {} } : block;
        out.push(['content_block_start', { type: 'content_block_start', index, content_block: start }]);
        if (block.type === 'text') out.push(['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: block.text } }]);
        if (block.type === 'tool_use') out.push(['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: typeof block.input === 'string' ? block.input : JSON.stringify(block.input) } }]);
        out.push(['content_block_stop', { type: 'content_block_stop', index }]);
    });
    if (reply.breaks && reply.breaks !== 'cut') out.push(['error', { type: 'error', error: { type: reply.breaks.error, message: 'scripted' } }]);
    if (!reply.breaks) {
        const stop = reply.stop ?? (reply.content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn');
        out.push(['message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null, stop_details: stop === 'refusal' ? { type: 'refusal', category: reply.category ?? null, explanation: null } : null },
            usage: { ...usage, ...(reply.iterations ? { iterations: reply.iterations.map(i => ({ ...full(i), type: i.type, model: i.model })) } : {}) } }]);
        out.push(['message_stop', { type: 'message_stop' }]);
    }
    return out.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('');
}

export type Sent = { body: Record<string, unknown> & { messages: { role: string; content: unknown }[]; max_tokens: number }; betas: string | null };
/** A client that answers each request with the next step, and keeps exactly what was sent. */
export function scriptedClaude(steps: (Step | ((sent: Sent) => Step | Promise<Step>))[]) {
    const sent: Sent[] = [], queue = [...steps];
    const fetch = async (_url: unknown, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)), request = { body, betas: new Headers(init?.headers).get('anthropic-beta') };
        sent.push(request);
        const next = queue.shift();
        if (!next) throw new Error('The script has no more replies');
        const step = typeof next === 'function' ? await next(request) : next;
        if ('drop' in step) throw new TypeError('fetch failed');
        if ('hang' in step) return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
        if ('status' in step) {
            return new Response(JSON.stringify({ type: 'error', error: { type: step.type ?? 'api_error', message: 'scripted' } }),
                { status: step.status, headers: { 'content-type': 'application/json', 'request-id': 'req_error', ...step.headers } });
        }
        return new Response(events(step), { status: 200, headers: { 'content-type': 'text/event-stream', 'request-id': `req_${sent.length}` } });
    };
    const client = new Anthropic({ apiKey: 'scripted-not-a-key', fetch: fetch as typeof globalThis.fetch, maxRetries: 0, logLevel: 'off' });
    return { client, sent, left: () => queue.length };
}
