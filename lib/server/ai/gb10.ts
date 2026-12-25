import 'server-only';
import { readFileSync } from 'node:fs';
import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { GB10_ID } from '../../ai-models/index';
import type { Engine } from './claude';

/**
 * Qwen4 on the GB10 at SAIC, in Claude's place: the same rules, tools, answer format and checks. This file only translates one
 * request into the words of an OpenAI-style server and its reply back. It is called by askClaude alone, inside withAiCall: one line
 * on the Technical log a turn, with the tokens of both requests when an answer had to be asked for in the format.
 *
 * It exists only where FINGENCE_GB10_URL names a link on this same computer (an SSH tunnel to the GB10), never on Vercel. The point
 * of choosing it is that nothing leaves SAIC, so when it fails, FinGence's fixed rules answer and no other provider is asked.
 */
type Config = { url: string; token: string | null };
export function gb10Config(): Config | null {
    const url = process.env.FINGENCE_GB10_URL?.replace(/\/+$/, '');
    if (!url || process.env.VERCEL || !URL.canParse(url)) return null;
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) return null;
    let token = process.env.FINGENCE_GB10_TOKEN || null;
    // A file keeps the token in one place, instead of a copy in this project's settings.
    if (!token && process.env.FINGENCE_GB10_TOKEN_FILE) { try { token = readFileSync(process.env.FINGENCE_GB10_TOKEN_FILE, 'utf8').trim() || null; } catch { return null; } }
    return { url, token };
}
const headers = (c: Config) => ({ 'Content-Type': 'application/json', ...(c.token ? { 'X-GB10-Token': c.token } : {}) });
export async function gb10Answers(ask: typeof fetch = fetch): Promise<boolean> {
    const c = gb10Config();
    if (!c) return false;
    try { return (await ask(`${c.url}/models`, { headers: headers(c), redirect: 'error', signal: AbortSignal.timeout(3_000) })).ok; } catch { return false; }
}

/** Node gives up on a reply that has not begun after 300 seconds, and says only that the connection broke. This ends it first, with the reason. */
const ONE_REQUEST_MS = 280_000;

type Params = Omit<Anthropic.Beta.MessageCreateParamsNonStreaming, 'stream'>;
type Call = { id?: string; function: { name: string; arguments?: string } };
type Reply = { id?: string; choices: { finish_reason?: string | null; message: { content?: string | null; reasoning?: string | null; tool_calls?: Call[] | null } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
const wanted = (p: Params) => p.output_config?.format?.schema as Record<string, unknown> | undefined;

function conversation(p: Params) {
    const system = typeof p.system === 'string' ? p.system : (p.system ?? []).map(b => b.text).join('\n'), schema = wanted(p), out: Record<string, unknown>[] = [];
    out.push({ role: 'system', content: schema ? `${system}\n\nTHE JSON FORMAT\nWhen you have what you need, reply only with a JSON object that follows this schema: no other text, no code fence.\n${JSON.stringify(schema)}` : system });
    for (const m of p.messages) {
        if (typeof m.content === 'string') { out.push({ role: m.role, content: m.content }); continue; }
        if (m.role === 'assistant') {
            const said = m.content.flatMap(b => b.type === 'text' ? [b.text] : []).join(''), thought = m.content.flatMap(b => b.type === 'thinking' ? [b.thinking] : []).join('');
            const calls = m.content.flatMap(b => b.type === 'tool_use' ? [{ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input) } }] : []);
            out.push({ role: 'assistant', content: said, ...(thought ? { reasoning: thought } : {}), ...(calls.length ? { tool_calls: calls } : {}) });
            continue;
        }
        for (const b of m.content ?? []) {
            if (b.type === 'tool_result') out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: `${b.is_error ? 'ERROR: ' : ''}${typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? '')}` });
            else if (b.type === 'text') out.push({ role: 'user', content: b.text });
        }
    }
    return out;
}
const bare = (text: string) => text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
function fits(text: string, schema: Record<string, unknown>) { try { return z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0]).safeParse(JSON.parse(text)).success; } catch { return false; } }
function input(raw: string | undefined): unknown { try { return JSON.parse(raw || '{}'); } catch { return {}; } }

/** Just enough of Anthropic's client for askClaude: one streamed message, of which only the end is used. */
function client(c: Config, ask: typeof fetch): Anthropic {
    const stream = (p: Params, options?: { signal?: AbortSignal }) => {
        const send = async (more: object): Promise<Reply> => {
            const r = await ask(`${c.url}/chat/completions`, { method: 'POST', redirect: 'error', signal: AbortSignal.any([...(options?.signal ? [options.signal] : []), AbortSignal.timeout(ONE_REQUEST_MS)]), headers: headers(c), body: JSON.stringify({ model: process.env.FINGENCE_GB10_MODEL || 'qwen4-1m', stream: false, max_tokens: p.max_tokens, reasoning_effort: 'high', messages: conversation(p), ...more }) });
            if (!r.ok) throw new Error(`GB10_HTTP_${r.status}`);
            const j = await r.json() as Reply;
            if (!j?.choices?.[0]?.message) throw new Error('GB10_RESPONSE_INVALID');
            return j;
        };
        const self = {
            request_id: null, on: () => self,
            async finalMessage() {
                const tools = (p.tools ?? []).flatMap(t => 'input_schema' in t ? [{ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }] : []), schema = wanted(p);
                let reply = await send(tools.length ? { tools } : {});
                const used = { input_tokens: reply.usage?.prompt_tokens ?? 0, output_tokens: reply.usage?.completion_tokens ?? 0 }, first = reply.choices[0];
                // The server cannot hold a reply to a format while tools are offered, so an answer in another shape is asked for once more.
                if (schema && !first.message.tool_calls?.length && first.finish_reason !== 'length' && !fits(bare(first.message.content ?? ''), schema)) {
                    reply = await send({ response_format: { type: 'json_schema', json_schema: { name: 'answer', schema } } });
                    used.input_tokens += reply.usage?.prompt_tokens ?? 0; used.output_tokens += reply.usage?.completion_tokens ?? 0;
                }
                const { message: m, finish_reason } = reply.choices[0], calls = m.tool_calls ?? [];
                return {
                    id: reply.id ?? 'gb10', type: 'message', role: 'assistant', model: GB10_ID, usage: used, stop_reason: calls.length ? 'tool_use' : finish_reason === 'length' ? 'max_tokens' : 'end_turn',
                    content: [...(m.reasoning ? [{ type: 'thinking', thinking: m.reasoning, signature: '' }] : []), ...(m.content ? [{ type: 'text', text: bare(m.content) }] : []),
                        ...calls.map((t, i) => ({ type: 'tool_use', id: t.id ?? `call_${i}`, name: t.function.name, input: input(t.function.arguments) }))],
                };
            },
        };
        return self;
    };
    return { beta: { messages: { stream } } } as unknown as Anthropic;
}

/** Slower than Claude and free of charge, so it gets more time and one more correction. */
export function gb10Engine(ask: typeof fetch = fetch): Engine | null {
    const c = gb10Config();
    return c ? { model: GB10_ID, provider: 'GB10', keyLabel: 'gb10', client: client(c, ask), moreCorrections: 1, limits: { ms: 600_000, requests: 16 } } : null;
}
