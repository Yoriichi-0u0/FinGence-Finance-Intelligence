import 'server-only';
import { runAsCaller } from '../../ai-calls/index';
import { agentRequestSchema, modelName, shownAnswer, type AgentEvent, type AgentReply, type AgentRequestBody } from '../../fin/agent-wire';
import { budgetStore } from '../ai/budget';
import { claudeDoes, ClaudeStopped, type ClaudeDeps } from '../ai/claude';
import { boundedJson, noStoreJson as json } from '../ai/request';
import type { HistoryDeps } from '../workspace/history';
import { aiCaller, processingGate } from '../workspace/session';
import { askAgent } from './question';
import { savedPeriod } from './saved-period';
import { agentEnv } from './tools';

/**
 * The assistant's questions, answered by Claude over a saved run. It exists only where the workspace is on and
 * FINGENCE_CLAUDE_TASKS names `assistant`; anywhere else a question is a 404 and the assistant works as before. The caller must be
 * a signed-in member allowed to use AI, and the run must be one they may open. These calls do not go through the shared
 * Groq budget, whose limits would stop a task halfway; one person has one question at a time instead.
 */
export type AgentHttpDeps = HistoryDeps & ClaudeDeps;
const MAX_BODY_BYTES = 16_000;
const notFound = () => new Response('Not found', { status: 404 });
const on = (deps: AgentHttpDeps) => claudeDoes('assistant') && !!deps.store;

/** Asked on every page, so "no" is an answer and not an error in the browser's console. */
export const agentStatus = (deps: AgentHttpDeps) => json({ available: on(deps) });

const WINDOW_MS = 300_000;
/**
 * One question at a time for each person, across tabs and servers, so a double click cannot pay twice. A server that
 * stops halfway never gives its turn back, so turns are counted in five-minute windows: this one and the one before.
 */
async function takeTurn(member: string): Promise<(() => Promise<void>) | 'BUSY' | 'UNAVAILABLE'> {
    const budget = budgetStore();
    if (!budget) return 'UNAVAILABLE';
    const window = Math.floor(Date.now() / WINDOW_MS), key = (w: number) => `fg:agent:turn:${member}:${w}`, ttl = 2 * WINDOW_MS / 1000;
    const giveBack = async () => { await budget.store.add(key(window), -1, ttl).catch(() => undefined); };
    try {
        if (await budget.store.add(key(window), 1, ttl) > 1 || await budget.store.add(key(window - 1), 0, ttl) > 0) { await giveBack(); return 'BUSY'; }
        return giveBack;
    } catch { return 'UNAVAILABLE'; }
}

export async function agentAnswer(request: Request, deps: AgentHttpDeps): Promise<Response> {
    if (!on(deps)) return notFound();
    const read = await boundedJson(request, MAX_BODY_BYTES);
    if ('refusal' in read) return read.refusal;
    const gate = await processingGate(request.headers, { ai: true }, deps.store, deps.transport);
    if ('refusal' in gate) return json({ code: gate.refusal.code }, gate.refusal.status);
    const parsed = agentRequestSchema.safeParse(read.body);
    if (!parsed.success) return json({ code: 'INVALID_REQUEST' }, 400);
    const body = parsed.data, done = await takeTurn(gate.principal!.memberId);
    if (done === 'BUSY') return json({ code: 'BUSY' }, 409);
    if (done === 'UNAVAILABLE') return json({ code: 'BUDGET_UNAVAILABLE' }, 503);
    let streaming = false;
    try {
        const period = await savedPeriod(request.headers, body.run, deps);
        if (!period.ok) return json({ code: period.code, reason: period.reason }, period.status);
        if (period.index.processingId !== body.processingId) return json({ code: 'OTHER_PERIOD', reason: 'The saved run is not the period on screen, so Claude did not read it.' }, 409);
        streaming = true;
        const work = (send: (tools: string[]) => void) => runAsCaller(aiCaller(gate.principal), () => reply(period, body, request.headers, deps, send));
        return new Response(lines(work, done), { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' } });
    } finally { if (!streaming) await done(); }
}

async function reply(period: Parameters<typeof agentEnv>[0], body: AgentRequestBody, headers: Headers, deps: AgentHttpDeps, send: (tools: string[]) => void): Promise<AgentReply> {
    const started = Date.now(), tools: string[] = [], question = body.turns.at(-1)!.text;
    const onStep = (names: string[]) => { tools.push(...names); send(names); };
    const r = await askAgent(agentEnv(period, headers, deps), { question, name: body.name, tone: body.tone, page: body.page, earlier: body.turns.slice(0, -1) }, { client: deps.client, sleep: deps.sleep, onStep });
    if (r.status === 'REFUSED') return { status: 'REFUSED', reply: r.reply, ask: r.ask };
    if (r.status === 'FALL_BACK') return { status: 'FALL_BACK', next: r.next, reason: r.reason, code: r.code };
    return { status: 'ANSWERED', answer: shownAnswer(r.answer), by: modelName(r.run.model ?? ''), switched: r.run.switched, tools: [...new Set(tools)], seconds: Math.round((Date.now() - started) / 100) / 10 };
}

/** The reply as lines of JSON: each step as it starts, then the checked answer. */
function lines(work: (send: (tools: string[]) => void) => Promise<AgentReply>, done: () => Promise<void>): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    let gone = false;
    return new ReadableStream({
        async start(controller) {
            const send = (event: AgentEvent) => { if (!gone) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); };
            let answer: AgentReply;
            // Nobody is reading any more, so the task ends before its next lookup instead of spending on.
            try { answer = await work(tools => { if (gone) throw new ClaudeStopped('LIMIT', 'READER_GONE'); send({ type: 'step', tools }); }); }
            catch { answer = { status: 'FALL_BACK', next: 'RULES', reason: 'CHECK_FAILED', code: 'AGENT_FAILED' }; }
            // The turn is given back before the answer is sent, or a quick next question would be told to wait.
            await done();
            send({ type: 'done', reply: answer });
            if (!gone) controller.close();
        },
        cancel() { gone = true; },
    });
}
