import 'server-only';
import { NotStarted, runAsCaller, runByItself } from '../../ai-calls/index';
import type { z } from 'zod';
import { agentRequestSchema, FIRST_ITEMS, modelName, monthEndRequestSchema, reportRequestSchema, reviewRequestSchema, shownAnswer, shownFinding, writtenBy, type AgentReply, type AgentRequestBody, type MonthEndPart, type MonthEndReply, type ReportReply, type ReviewReply } from '../../fin/agent-wire';
import { budgetStore } from '../ai/budget';
import { CLAUDE_ID, GB10_ID } from '../../ai-models/index';
import { claudeDoes, ClaudeStopped, type ClaudeDeps, type ClaudeTaskName } from '../ai/claude';
import { gb10Config, gb10Engine } from '../ai/gb10';
import { usualFor } from '../ai/models';
import { boundedJson, noStoreJson as json } from '../ai/request';
import { needsYou } from '../../demo/attention';
import { itemOf } from '../../workspace/work';
import type { HistoryDeps } from '../workspace/history';
import { aiCaller, byItselfRefusal, processingGate } from '../workspace/session';
import { keep, keptBefore, keptReply } from './kept';
import { checkMonthEnd, notCovered } from './month-end';
import { askAgent } from './question';
import { writeReport } from './report';
import { reviewPeriod } from './review';
import { savedPeriod, type SavedPeriod } from './saved-period';
import { groundingIndex } from '../../grounded-qa/tools';
import { withExplained } from '../../anomalies/explained';
import { explainedIn } from '../../workspace/comments';
import { teamKnows } from '../workspace/told';
import { agentEnv } from './tools';

/**
 * Claude's work over a saved run: the assistant's questions, Fin's own review and the report's commentary. Each exists only where the workspace
 * is on and FINGENCE_CLAUDE_TASKS names it (`assistant`, `review`, `report`); anywhere else it is a 404 and FinGence works as before. The caller
 * must be a signed-in member allowed to use AI, and the run must be one they may open. These calls do not go through the shared
 * Groq budget, whose limits would stop a task halfway; one person has one question, one review and one report at a time instead.
 */
export type AgentHttpDeps = HistoryDeps & ClaudeDeps & { keepMs?: number; gb10Fetch?: typeof fetch };
const MAX_BODY_BYTES = 16_000;
const notFound = () => new Response('Not found', { status: 404 });
const on = (task: ClaudeTaskName, deps: AgentHttpDeps) => !!usualFor(task) && !!deps.store, here = (task: ClaudeTaskName, deps: AgentHttpDeps) => (claudeDoes(task) || !!gb10Config()) && !!deps.store;
/** What the chosen model needs: nothing more for Claude, its own engine for Qwen4, and null for one that is not here. With no choice, Claude where it is on. */
function engineFor(task: ClaudeTaskName, model: string | undefined, deps: AgentHttpDeps): Pick<ClaudeDeps, 'engine'> | null {
    const id = model ?? usualFor(task);
    if (id === CLAUDE_ID) return claudeDoes(task) ? {} : null;
    const engine = id === GB10_ID ? gb10Engine(deps.gb10Fetch) : null;
    return engine ? { engine } : null;
}

/** `available`: with nothing chosen. `inside`: for someone who chose Qwen4, also where Claude is not turned on for the task. */
const status = (task: ClaudeTaskName, deps: AgentHttpDeps) => json({ available: on(task, deps), ...(gb10Config() && deps.store ? { inside: true } : {}) });
/** Asked on every page, so "no" is an answer and not an error in the browser's console. */
export const agentStatus = (deps: AgentHttpDeps) => status('assistant', deps);
export const reviewStatus = (deps: AgentHttpDeps) => status('review', deps);
export const monthEndStatus = (deps: AgentHttpDeps) => status('month-end', deps);
/** With `?run=`, what the team already has for that run, checked again; without it, whether this task is on here. */
const statusOr = (kind: 'REVIEW' | 'MONTH_END', shown: (deps: AgentHttpDeps) => Response) => async (request: Request, deps: AgentHttpDeps) => { const run = new URL(request.url).searchParams.get('run'); return run === null ? shown(deps) : deps.store ? keptReply(request, run, kind, deps) : notFound(); };
export const reviewGet = statusOr('REVIEW', reviewStatus), monthEndGet = statusOr('MONTH_END', monthEndStatus);
export const reportStatus = (deps: AgentHttpDeps) => status('report', deps);

type Turn = 'turn' | 'review' | 'report' | 'month-end';
const WINDOW_MS = 300_000;
/**
 * One question, one review and one report at a time for each person, across tabs and servers, so a double click cannot pay twice. A server that
 * stops halfway never gives its turn back, so turns are counted in five-minute windows: this one and the one before, and for a model that may take ten minutes the one before that too.
 */
async function takeTurn(kind: Turn, member: string, long: boolean): Promise<(() => Promise<void>) | 'BUSY' | 'UNAVAILABLE'> {
    const budget = budgetStore();
    if (!budget) return 'UNAVAILABLE';
    const window = Math.floor(Date.now() / WINDOW_MS), key = (w: number) => `fg:agent:${kind}:${member}:${w}`, back = long ? [1, 2] : [1], ttl = (back.length + 1) * WINDOW_MS / 1000;
    const giveBack = async () => { await budget.store.add(key(window), -1, ttl).catch(() => undefined); };
    try {
        if (await budget.store.add(key(window), 1, ttl) > 1) { await giveBack(); return 'BUSY'; }
        for (const n of back) if (await budget.store.add(key(window - n), 0, ttl) > 0) { await giveBack(); return 'BUSY'; }
        return giveBack;
    } catch { return 'UNAVAILABLE'; }
}

type Ready = Extract<SavedPeriod, { ok: true }>;
/**
 * The period with what the team told Fin and wrote beside a payment. `now`: also without what the team explained, as the pages show it, for
 * an answer that is given once. What is kept for the team is checked against the records alone, so a later comment never makes it stale.
 */
async function knownEnv(period: Ready, headers: Headers, deps: AgentHttpDeps, now = false) {
    const base = period.index.context, { instructions, comments, explained } = await teamKnows(headers, deps, base), context = now ? withExplained(base, explainedIn(base, comments)) : base;
    return agentEnv(context === base ? period : { ...period, index: groundingIndex(context) ?? period.index }, headers, deps, instructions, explained);
}
const STREAM = { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' };
/** Everything one task needs before Claude is asked: the setting, the person, a free turn, and the run that is on screen. */
async function overRun<B extends { run: string; processingId: string; model?: string }, R>(request: Request, deps: AgentHttpDeps, task: { name: ClaudeTaskName; turn: Turn; body: z.ZodType<B>; /** What to say when it broke off, and why it did. */ broken: (error: unknown) => R; /** Whether nobody clicked for it. Only then does the team's pause hold. */ byItself?: (body: B) => boolean; work: (period: Ready, body: B, send: (tools: string[]) => void, deps: AgentHttpDeps) => Promise<R> }): Promise<Response> {
    if (!here(task.name, deps)) return notFound();
    const read = await boundedJson(request, MAX_BODY_BYTES);
    if ('refusal' in read) return read.refusal;
    const gate = await processingGate(request.headers, { ai: true }, deps.store, deps.transport);
    if ('refusal' in gate) return json({ code: gate.refusal.code }, gate.refusal.status);
    const parsed = task.body.safeParse(read.body);
    if (!parsed.success) return json({ code: 'INVALID_REQUEST' }, 400);
    const byItself = !!task.byItself?.(parsed.data);
    if (byItself && gate.principal?.fin?.paused) return json({ code: 'FIN_PAUSED' }, 423);
    const engine = engineFor(task.name, parsed.data.model, deps);
    if (!engine) return json({ code: 'MODEL_NOT_AVAILABLE' }, 400);
    const chosen = { ...deps, ...engine };
    const body = parsed.data, done = await takeTurn(task.turn, gate.principal!.memberId, !!engine.engine);
    if (done === 'BUSY') return json({ code: 'BUSY' }, 409);
    if (done === 'UNAVAILABLE') return json({ code: 'BUDGET_UNAVAILABLE' }, 503);
    let streaming = false;
    try {
        const period = await savedPeriod(request.headers, body.run, deps);
        if (!period.ok) return json({ code: period.code, reason: period.reason }, period.status);
        if (period.index.processingId !== body.processingId) return json({ code: 'OTHER_PERIOD', reason: 'The saved run is not the period on screen, so Claude did not read it.' }, 409);
        streaming = true;
        const who = aiCaller(gate.principal), about = { processingId: body.processingId };
        return new Response(lines(send => { const work = () => task.work(period, body, send, chosen); return byItself ? runByItself(who, byItselfRefusal(request.headers, deps.store, deps.transport), work, about) : runAsCaller(who, work, about); }, done, task.broken), { headers: STREAM });
    } finally { if (!streaming) await done(); }
}

/** Work that broke off. One that started by itself and may not go on says so; anything else is a fault of FinGence's own. */
const brokeOff = (error: unknown) => error instanceof NotStarted ? { status: 'STOPPED' as const, reason: error.code === 'FIN_PAUSED' ? 'PAUSED' as const : 'UNAVAILABLE' as const, code: error.code } : { status: 'STOPPED' as const, reason: 'CHECK_FAILED' as const, code: 'AGENT_FAILED' };
export const agentAnswer = (request: Request, deps: AgentHttpDeps): Promise<Response> => overRun<AgentRequestBody, AgentReply>(request, deps, {
    name: 'assistant', turn: 'turn', body: agentRequestSchema, broken: () => ({ status: 'FALL_BACK', next: 'RULES', reason: 'CHECK_FAILED', code: 'AGENT_FAILED' }),
    work: (period, body, send, deps) => reply(period, body, request.headers, deps, send),
});
/** Fin looks into a run, by itself or on a click. No question is asked; what it found is kept for the team. */
export const reviewRun = (request: Request, deps: AgentHttpDeps): Promise<Response> => overRun<z.infer<typeof reviewRequestSchema>, ReviewReply>(request, deps, {
    name: 'review', turn: 'review', body: reviewRequestSchema, broken: brokeOff, byItself: body => !body.asked,
    work: (period, body, send, deps) => review(period, body.run, request.headers, deps, send),
});
/** Every open item of a run, one by one. With nothing open, Claude is not asked. */
export const monthEndRun = (request: Request, deps: AgentHttpDeps): Promise<Response> => overRun<z.infer<typeof monthEndRequestSchema>, MonthEndReply>(request, deps, {
    name: 'month-end', turn: 'month-end', body: monthEndRequestSchema, broken: brokeOff, byItself: body => !body.asked,
    work: (period, body, send, deps) => monthEnd(period, body.run, body.part, request.headers, deps, send),
});
/** The report's commentary. The report's statements, notes and tables are FinGence's own and are not touched. */
export const reportRun = (request: Request, deps: AgentHttpDeps): Promise<Response> => overRun<z.infer<typeof reportRequestSchema>, ReportReply>(request, deps, {
    name: 'report', turn: 'report', body: reportRequestSchema, broken: () => ({ status: 'STOPPED', reason: 'CHECK_FAILED', code: 'AGENT_FAILED' }),
    work: (period, _, send, deps) => report(period, request.headers, deps, send),
});
const since = (started: number) => Math.round((Date.now() - started) / 100) / 10;

async function review(period: Ready, run: string, headers: Headers, deps: AgentHttpDeps, send: (tools: string[]) => void): Promise<ReviewReply> {
    const started = Date.now(), tools = new Set<string>();
    const env = await knownEnv(period, headers, deps), r = await reviewPeriod(env, { client: deps.client, engine: deps.engine, sleep: deps.sleep, onStep: names => { for (const n of names) tools.add(n); send(names); } });
    if (r.status === 'STOPPED') return { status: 'STOPPED', reason: r.reason, code: r.code };
    const reply: ReviewReply = { status: 'REVIEWED', findings: r.findings.map(shownFinding), nextStep: r.nextStep, partial: r.partial, by: modelName(r.run.model ?? ''), switched: r.run.switched, tools: [...tools], lookups: r.lookups, seconds: since(started) };
    // The same knowledge, and nothing opened yet: keeping it goes through the lookups again.
    await keep({ ...env, opened: new Set() }, headers, deps, { ...period, run }, 'REVIEW', reply, r.run.calls, r.findings.flatMap(f => f.cited));
    return reply;
}

type Checked = Extract<MonthEndReply, { status: 'CHECKED' }>;
async function monthEnd(period: Ready, run: string, part: MonthEndPart | undefined, headers: Headers, deps: AgentHttpDeps, send: (tools: string[]) => void): Promise<MonthEndReply> {
    const started = Date.now(), env = await knownEnv(period, headers, deps);
    // The rest goes on from what the team already paid for. When that no longer holds, it starts from the beginning.
    const before = part === 'REST' ? await keptBefore(env, headers, run, 'MONTH_END', deps) : null, had = before ? before.reply as Checked : null, covered = had?.items.map(i => i.item) ?? [];
    if (had && !notCovered(period.index, covered, env.explained).more) return had;
    const tools = new Set<string>(had?.tools);
    const r = await checkMonthEnd(env, { client: deps.client, engine: deps.engine, sleep: deps.sleep, onStep: names => { for (const n of names) tools.add(n); send(names); }, ...(part === 'FIRST' ? { atMost: FIRST_ITEMS } : {}), ...(before ? { before: { items: covered, facts: before.facts } } : {}) });
    if (r.status === 'NOTHING_OPEN') return r;
    if (r.status === 'STOPPED') return { status: 'STOPPED', reason: r.reason, code: r.code };
    const now = r.items.map(i => ({ item: i.item, title: i.title, ...shownFinding(i.part), end: i.end })), model = modelName(r.run.model ?? '');
    // In the order of the page, also when an item that was left out before comes in now.
    const order = needsYou(period.index.context).map(itemOf), items = [...(had?.items ?? []), ...now].sort((a, b) => order.indexOf(a.item) - order.indexOf(b.item));
    const reply: Checked = { status: 'CHECKED', items, ...notCovered(period.index, items.map(i => i.item), env.explained), by: writtenBy(had?.by, model), switched: r.run.switched || !!had?.switched, tools: [...tools], lookups: r.lookups + (had?.lookups ?? 0), seconds: Math.round((since(started) + (had?.seconds ?? 0)) * 10) / 10 };
    await keep(env, headers, deps, { ...period, run }, 'MONTH_END', reply, r.run.calls, r.items.flatMap(i => i.part.cited), before?.content);
    return reply;
}

async function report(period: Ready, headers: Headers, deps: AgentHttpDeps, send: (tools: string[]) => void): Promise<ReportReply> {
    const started = Date.now(), tools = new Set<string>();
    const r = await writeReport(await knownEnv(period, headers, deps, true), { client: deps.client, engine: deps.engine, sleep: deps.sleep, onStep: names => { for (const n of names) tools.add(n); send(names); } });
    if (r.status === 'STOPPED') return { status: 'STOPPED', reason: r.reason, code: r.code };
    return { status: 'WRITTEN', sections: r.sections.map(p => ({ id: p.about, ...shownFinding(p) })), by: modelName(r.run.model ?? ''), switched: r.run.switched, tools: [...tools], lookups: r.lookups, seconds: since(started) };
}

async function reply(period: Ready, body: AgentRequestBody, headers: Headers, deps: AgentHttpDeps, send: (tools: string[]) => void): Promise<AgentReply> {
    const started = Date.now(), tools: string[] = [], question = body.turns.at(-1)!.text;
    const onStep = (names: string[]) => { tools.push(...names); send(names); };
    const r = await askAgent(await knownEnv(period, headers, deps, true), { question, name: body.name, tone: body.tone, page: body.page, earlier: body.turns.slice(0, -1) }, { client: deps.client, engine: deps.engine, sleep: deps.sleep, onStep });
    if (r.status === 'REFUSED') return { status: 'REFUSED', reply: r.reply, ask: r.ask };
    if (r.status === 'FALL_BACK') return { status: 'FALL_BACK', next: r.next, reason: r.reason, code: r.code };
    return { status: 'ANSWERED', answer: shownAnswer(r.answer), by: modelName(r.run.model ?? ''), switched: r.run.switched, tools: [...new Set(tools)], seconds: since(started) };
}

/** The reply as lines of JSON: each step as it starts, then the checked answer. */
function lines<R>(work: (send: (tools: string[]) => void) => Promise<R>, done: () => Promise<void>, broken: (error: unknown) => R): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    let gone = false;
    return new ReadableStream({
        async start(controller) {
            const send = (event: { type: 'step'; tools: string[] } | { type: 'done'; reply: R }) => { if (!gone) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); };
            let answer: R;
            // Nobody is reading any more, so the task ends before its next lookup instead of spending on.
            try { answer = await work(tools => { if (gone) throw new ClaudeStopped('LIMIT', 'READER_GONE'); send({ type: 'step', tools }); }); }
            catch (error) { answer = broken(error); }
            // The turn is given back before the answer is sent, or a quick next question would be told to wait.
            await done();
            send({ type: 'done', reply: answer });
            if (!gone) controller.close();
        },
        cancel() { gone = true; },
    });
}
