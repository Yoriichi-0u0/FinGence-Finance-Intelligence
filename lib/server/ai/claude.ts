import 'server-only';
import { unstable_cache } from 'next/cache';
import Anthropic, { APIConnectionError, APIError } from '@anthropic-ai/sdk';
import { withAiCall, type AiCallNote, type AiFeature } from '../../ai-calls/index';
import { claudeUsage } from '../../ai-calls/prices';
import { CLAUDE_ID } from '../../ai-models/index';

/**
 * FinGence's one way to ask Claude. askClaude sends one turn, retries once where a retry can help, and either returns
 * a complete reply or throws ClaudeStopped with the reason, which decides what answers instead (afterClaude). Every
 * request, retries included, is one line on the Technical log. The reply is UNTRUSTED: code still checks every figure.
 */
/** The Opus FinGence is tested with. It answers whenever the newest one is not known or cannot be asked. */
export const CLAUDE_MODEL = CLAUDE_ID;
/** If Claude declines a request for safety, Anthropic passes it to another Claude model chosen by the kind of refusal. */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** Thinking counts towards these. The second is for the one retry after an answer was cut off. */
const MAX_TOKENS = 16_000, MAX_TOKENS_RETRY = 32_000;
const LONGEST_WAIT_MS = 20_000;
/**
 * Fast mode: the same model writes about twice as fast, for twice the price (26 Dec 2026: half the wait, with as many right
 * answers). It has a limit of its own, and an account may not have it, so a request it turns down goes on at normal speed at once.
 * Only a model named here is asked for it. On 31 Dec 2026 Anthropic's own API had none for Opus 5.6: add a model once their Fast mode page lists it.
 */
const FAST_MODE_MODELS = new Set(['claude-opus-5-5']);
const fastMode = (model: string) => FAST_MODE_MODELS.has(model) && process.env.FINGENCE_CLAUDE_SPEED !== 'normal';
const NO_FAST_MODE = new Set([400, 429, 529]);

export type ClaudeMessage = Anthropic.Beta.BetaMessageParam;
export type ClaudeTool = Anthropic.Beta.BetaTool;
export type ClaudeToolCall = Anthropic.Beta.BetaToolUseBlock;
type Reply = Anthropic.Beta.BetaMessage;
type Block = Anthropic.Beta.BetaContentBlock;

// ---------------------------------------------------------------- always the newest Opus

type Listed = { id: string; line?: string | null };
/** The highest version on the Opus line, never older than the tested one. A name may end in a date; a special edition has something else there and is left out. */
export function newestOf(models: Listed[]): string {
    const version = (id: string) => { const m = /^claude-opus-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id); return m ? Number(m[1]) * 100 + Number(m[2] ?? 0) : 0; };
    return models.filter(m => m.line === 'opus').reduce((best, m) => version(m.id) > version(best) ? m.id : best, CLAUDE_MODEL);
}
const HOUR_S = 3_600, KNOWN_MS = 300_000, AGAIN_MS = 600_000;
/** Next keeps the list for every server. Once it is an hour old, the next question still gets it at once while Next asks again. Without Next or a key it fails. */
const listed = () => unstable_cache(async (): Promise<Listed[]> => (await liveClient().models.list({ limit: 100 }, { timeout: 3_000 })).data.map(({ id, line }) => ({ id, line })), ['claude-models'], { revalidate: HOUR_S })();
let known: { until: number; id: string } | null = null;
/** Newer models that Anthropic turned down where the tested one then answered, and until when this server leaves them alone. */
const turnedDown = new Map<string, number>();
export const forgetNewest = () => { known = null; turnedDown.clear(); };
export async function newestOpus(list: () => Promise<Listed[]> = listed): Promise<string> {
    if (!known || Date.now() >= known.until) {
        const id = await list().then(newestOf, () => null);
        known = { id: id ?? known?.id ?? CLAUDE_MODEL, until: Date.now() + (id ? KNOWN_MS : AGAIN_MS) };
    }
    return known.id;
}
/** The Claude that a new task asks. */
export async function usualClaude(newest: () => Promise<string> = newestOpus): Promise<string> { const id = await newest(); return Date.now() < (turnedDown.get(id) ?? 0) ? CLAUDE_MODEL : id; }
/** What Anthropic can answer when a model cannot be used here. It can also mean a wrong request or key, so the tested model has to show that it works. */
const NOT_THIS_MODEL = new Set([400, 403, 404]);

// ---------------------------------------------------------------- which parts use Claude, and what comes after it

/** The parts that can use Claude, each turned on by naming it in FINGENCE_CLAUDE_TASKS. Empty means none. */
export const CLAUDE_TASKS = ['assistant', 'report', 'review', 'month-end', 'papers', 'proactive'] as const;
export type ClaudeTaskName = typeof CLAUDE_TASKS[number];
export const claudeDoes = (task: ClaudeTaskName) => (process.env.FINGENCE_CLAUDE_TASKS ?? '').split(',').some(t => t.trim().toLowerCase() === task);

/**
 * Why Claude gave no usable answer. UNAVAILABLE: an outage, a rate limit, no credit or no key. REFUSED: every Claude
 * model declined. TOO_LONG: cut off twice. LIMIT: the task's requests or time ran out. CHECK_FAILED: the answer failed
 * FinGence's own check twice.
 */
export type ClaudeStopReason = 'UNAVAILABLE' | 'REFUSED' | 'TOO_LONG' | 'LIMIT' | 'CHECK_FAILED';
export class ClaudeStopped extends Error {
    constructor(readonly reason: ClaudeStopReason, readonly code: string) { super(`${reason}: ${code}`); }
}
/** `suggestions`: bank and ledger match suggestions. `notes`: item notes, the forecast note, the brief and the morning check. */
export type ClaudePart = 'assistant' | 'report' | 'papers' | 'suggestions' | 'notes';
/**
 * What answers when Claude did not. Groq takes over only when Claude is unavailable. A refusal, a limit or a failed check
 * goes to the rule-based answer: another model must not be asked until one says yes.
 */
export function afterClaude(part: ClaudePart, reason: ClaudeStopReason): 'GROQ' | 'RULES' | 'NOTHING' {
    if (part === 'notes') return 'NOTHING';
    if (reason === 'UNAVAILABLE') return 'GROQ';
    return part === 'suggestions' ? 'NOTHING' : 'RULES';
}

// ---------------------------------------------------------------- one task's limits and cost

/** One task's requests, time and spend. The limits stop a loop that goes nowhere; the spend is only counted, never blocked. */
export class ClaudeTask {
    requests = 0; inputTokens = 0; outputTokens = 0; usd = 0;
    /** Chosen at the first request and kept, because another model has a cache of its own and may not read this one's thinking. It changes only when Anthropic turns it down. */
    model: string | null = null;
    /** Fast mode turned this task down once. It stays at normal speed, because each speed has a cache of its own. */
    normalSpeed = false;
    /** Requests whose cost is unknown, so `usd` is at least this much short of complete. */
    unpriced = 0;
    private readonly maxRequests: number;
    private readonly deadline: number;
    constructor(limits: { requests?: number; ms?: number } = {}) {
        this.maxRequests = limits.requests ?? 12;
        this.deadline = Date.now() + (limits.ms ?? 240_000);
    }
    remainingMs() { return Math.max(0, this.deadline - Date.now()); }
    /** Counts one request, or stops the task. */
    begin() {
        if (this.requests >= this.maxRequests) throw new ClaudeStopped('LIMIT', 'REQUEST_LIMIT');
        if (this.remainingMs() === 0) throw new ClaudeStopped('LIMIT', 'TIME_LIMIT');
        this.requests++;
    }
    spent(used: { inputTokens: number; outputTokens: number; estimatedUsd: number | null }) {
        this.inputTokens += used.inputTokens; this.outputTokens += used.outputTokens;
        if (used.estimatedUsd === null) this.unpriced++; else this.usd += used.estimatedUsd;
    }
}

// ---------------------------------------------------------------- one turn

export type ClaudeRequest = {
    feature: AiFeature;
    /** The fixed rules. The caller marks the end of the fixed part for the cache. */
    system: Anthropic.Beta.BetaTextBlockParam[];
    tools?: ClaudeTool[];
    messages: ClaudeMessage[];
    /** The answer's JSON schema, when the final answer must follow one. */
    answerSchema?: Record<string, unknown>;
    /** The caller's verdict on the reply, for the Technical log. */
    judge?: (turn: ClaudeTurn) => { verdict?: 'ACCEPTED' | 'QUARANTINED' | 'ANSWERED' | 'WITHHELD' | null; reasonCode?: string | null } | null;
};
export type ClaudeTurn = {
    stop: 'end_turn' | 'tool_use';
    /** What to add to the conversation before the next request. */
    echo: { role: 'assistant'; content: Anthropic.Beta.BetaContentBlockParam[] };
    /** The tool calls to run: never one started by a model that then declined. */
    toolCalls: ClaudeToolCall[];
    /** The ways to read the written answer, each complete by itself: all of it, what came after a switch in mid-answer, and the last piece, because an earlier one can hold an unfinished answer. */
    texts: string[];
    /** The model that answered, and whether it was not the one asked. */
    servedBy: string; switched: boolean;
};
/**
 * Another model in Claude's place, with the same rules, tools, format and checks (lib/server/ai/gb10.ts). `limits` and
 * `moreCorrections` are what one task gets beyond Claude's.
 */
export type Engine = { model: string; provider: string; keyLabel: string; client: Anthropic; moreCorrections: number; limits: { ms: number; requests: number } };
export type ClaudeDeps = { client?: Anthropic; engine?: Engine; sleep?: (ms: number) => Promise<void>; /** The newest Opus, for tests. */ newest?: () => Promise<string> };

/** Why one request failed. `status` is the HTTP status (or its equal for an error that arrived in mid-answer). */
class RequestFailed extends Error {
    constructor(readonly kind: 'RETRY' | 'WAIT' | 'GIVE_UP' | 'TOO_LONG' | 'REFUSED' | 'LIMIT', readonly code: string | undefined, readonly status?: number, readonly waitMs?: number) { super(code ?? `HTTP_${status}`); }
    get label() { return this.code ?? `HTTP_${this.status}`; }
}
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** One turn: sends the conversation and returns Claude's complete reply, or throws ClaudeStopped. */
export async function askClaude(req: ClaudeRequest, task: ClaudeTask, deps: ClaudeDeps = {}): Promise<ClaudeTurn> {
    const client = deps.engine?.client ?? deps.client ?? liveClient();
    let retried = false, maxTokens = MAX_TOKENS, refused: string | null = null;
    if (!deps.engine) task.model ??= await usualClaude(deps.newest);
    for (;;) {
        task.begin();
        const model = deps.engine?.model ?? task.model ?? CLAUDE_MODEL, fast = fastMode(model) && !task.normalSpeed && !deps.engine;
        try {
            const turn = await request(client, req, task, model, maxTokens, fast, deps.engine);
            if (refused) turnedDown.set(refused, Date.now() + HOUR_S * 1_000);
            return turn;
        }
        catch (error) {
            if (!(error instanceof RequestFailed)) throw error;
            if (fast && error.status !== undefined && NO_FAST_MODE.has(error.status)) { task.normalSpeed = true; continue; }
            if (!deps.engine && model !== CLAUDE_MODEL && error.status !== undefined && NOT_THIS_MODEL.has(error.status)) {
                // Later in a task a 400 can be about what was sent so far. At its first request it is about the model or the settings, which are the same for everyone.
                if (error.status !== 400 || task.requests === 1) refused = model;
                task.model = CLAUDE_MODEL; continue;
            }
            switch (error.kind) {
                case 'REFUSED': throw new ClaudeStopped('REFUSED', error.label);
                case 'LIMIT': throw new ClaudeStopped('LIMIT', error.label);
                case 'TOO_LONG':
                    if (error.code !== 'MAX_TOKENS' || maxTokens === MAX_TOKENS_RETRY) throw new ClaudeStopped('TOO_LONG', error.label);
                    maxTokens = MAX_TOKENS_RETRY;
                    continue;
                case 'GIVE_UP': throw new ClaudeStopped('UNAVAILABLE', error.label);
                case 'WAIT':
                case 'RETRY': {
                    const wait = error.waitMs ?? 0;
                    if (retried || wait >= task.remainingMs()) throw new ClaudeStopped('UNAVAILABLE', error.label);
                    retried = true;
                    if (wait) await (deps.sleep ?? pause)(wait);
                }
            }
        }
    }
}

function request(client: Anthropic, req: ClaudeRequest, task: ClaudeTask, model: string, maxTokens: number, fast: boolean, engine?: Engine): Promise<ClaudeTurn> {
    const run = async (note: AiCallNote): Promise<ClaudeTurn> => {
        const signal = AbortSignal.timeout(task.remainingMs());
        const count = (reply: Reply) => {
            // A model on SAIC's own machine is not paid for by the request.
            const used = { ...claudeUsage(reply), ...(engine ? { estimatedUsd: 0 } : {}) };
            task.spent(used);
            Object.assign(note, used, { model: servedBy(reply) });
        };
        const stream = client.beta.messages.stream({
            model, max_tokens: maxTokens, system: req.system, messages: req.messages, ...(req.tools?.length ? { tools: req.tools } : {}),
            output_config: { effort: 'high', ...(req.answerSchema ? { format: { type: 'json_schema', schema: req.answerSchema } } : {}) },
            // Caches the conversation so far, so each turn pays in full only for what is new.
            cache_control: { type: 'ephemeral' },
            ...(fast ? { speed: 'fast' as const } : {}),
            fallbacks: 'default', betas: [FALLBACK_BETA],
        }, { signal, maxRetries: 0 });
        let reply: Reply, partial: Reply | null = null;
        stream.on('streamEvent', (_, snapshot) => { partial = snapshot; });
        try { reply = await stream.finalMessage(); }
        catch (error) {
            // What a broken answer had used by then. Its output is undercounted, because the final count never arrived.
            note.requestId = stream.request_id ?? (error instanceof APIError ? error.requestID : null) ?? null;
            if (partial) count(partial);
            // An engine has a limit of its own on one request. Sent again, it would only take as long once more.
            throw signal.aborted || (engine && error instanceof Error && error.name === 'TimeoutError') ? new RequestFailed('LIMIT', 'TIME_LIMIT') : asFailure(error);
        }
        note.requestId = stream.request_id ?? reply.id;
        count(reply);
        // From Opus 5.6 on, an answer that never fitted its format ends like this, perhaps cut off. The SDK has no name for it yet.
        if ((reply.stop_reason as string | null) === 'schema_enforcement_failed') throw new RequestFailed('RETRY', 'SCHEMA_ENFORCEMENT_FAILED');
        switch (reply.stop_reason) {
            case 'end_turn': case 'tool_use': return asTurn(reply, reply.stop_reason);
            case 'refusal': throw new RequestFailed('REFUSED', `SAFETY_REFUSAL${reply.stop_details?.category ? `_${reply.stop_details.category.toUpperCase()}` : ''}`);
            case 'max_tokens': throw new RequestFailed('TOO_LONG', 'MAX_TOKENS');
            case 'model_context_window_exceeded': throw new RequestFailed('TOO_LONG', 'CONTEXT_WINDOW');
            case null: throw new RequestFailed('RETRY', 'CONNECTION_DROPPED');
            default: throw new RequestFailed('GIVE_UP', `STOP_${reply.stop_reason.toUpperCase()}`);
        }
    };
    return withAiCall({ feature: req.feature, model, provider: engine?.provider ?? 'ANTHROPIC', keyLabel: engine?.keyLabel ?? 'claude' }, run, req.judge);
}

/** An error that arrives after the answer has started has no HTTP status, only a type. */
const STATUS_OF: Record<string, number> = { invalid_request_error: 400, authentication_error: 401, billing_error: 402, permission_error: 403, not_found_error: 404, request_too_large: 413, rate_limit_error: 429, api_error: 500, timeout_error: 504, overloaded_error: 529 };
function asFailure(error: unknown): RequestFailed {
    if (error instanceof APIConnectionError || !(error instanceof APIError)) {
        // No key and no sign-in: nothing was sent. Anything else here is a connection that broke or an unreadable reply.
        return error instanceof Error && error.name === 'CredentialsError' ? new RequestFailed('GIVE_UP', 'NOT_CONFIGURED') : new RequestFailed('RETRY', 'CONNECTION_DROPPED');
    }
    const status = error.status ?? STATUS_OF[error.type ?? ''];
    if (status === undefined) return new RequestFailed('RETRY', 'CONNECTION_DROPPED');
    if (status >= 500) return new RequestFailed('RETRY', undefined, status);
    if (status === 429) {
        const ms = Number(error.headers?.get('retry-after-ms') ?? NaN), seconds = Number(error.headers?.get('retry-after') ?? NaN), wait = Number.isFinite(ms) ? ms : seconds * 1000;
        if (wait >= 0 && wait <= LONGEST_WAIT_MS) return new RequestFailed('WAIT', undefined, 429, wait);
    }
    return new RequestFailed('GIVE_UP', undefined, status);
}

// ---------------------------------------------------------------- reading a reply, with or without a model switch

const servedBy = (reply: Reply) => reply.usage.iterations?.findLast(i => i.type === 'fallback_message')?.model ?? reply.model;
const textOf = (blocks: Block[]) => blocks.flatMap(b => b.type === 'text' ? [b.text] : []).join('');

function asTurn(reply: Reply, stop: ClaudeTurn['stop']): ClaudeTurn {
    const marker = reply.content.findLastIndex(b => b.type === 'fallback'), after = reply.content.slice(marker + 1);
    // Anthropic's rule: from before the last marker, thinking and tool calls belong to the model that declined and are
    // left out. The marker itself must stay exactly where it was.
    const before = reply.content.slice(0, marker + 1).filter(b => b.type === 'text' || b.type === 'fallback');
    return {
        stop, echo: { role: 'assistant', content: [...before, ...after] as Anthropic.Beta.BetaContentBlockParam[] },
        toolCalls: after.filter((b): b is ClaudeToolCall => b.type === 'tool_use'),
        texts: [...new Set([textOf([...before, ...after]), textOf(after), textOf(after.filter(b => b.type === 'text').slice(-1))])],
        servedBy: servedBy(reply), switched: marker >= 0 || !!reply.usage.iterations?.some(i => i.type === 'fallback_message'),
    };
}

let shared: Anthropic | null = null;
/** Reads ANTHROPIC_API_KEY, or on a developer's machine the `ant auth login` sign-in. Never inside a test run, which must not spend. */
function liveClient(): Anthropic {
    if (process.env.VITEST) throw new ClaudeStopped('UNAVAILABLE', 'NOT_CONFIGURED');
    // The SDK's own log can print reply text when a stream breaks, so it stays off.
    return shared ??= new Anthropic({ maxRetries: 0, logLevel: 'off' });
}
