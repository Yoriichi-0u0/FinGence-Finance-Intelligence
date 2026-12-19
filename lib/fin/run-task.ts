/**
 * The browser's side of a task Claude does over one run, such as Fin's own review or the month-end check. It lives outside the
 * pages, so reading another page neither stops it nor starts (and pays for) a second one, and what it found is kept in this tab
 * with the run. Before anything is asked, the server is asked what the team already has for the same documents.
 */
import { runTask, savedRunId, taskAvailable, type RunTaskName } from './agent-client';
import type { KeptFinding } from './agent-wire';

/** `kept`: the team already had it, from whom and when. The server checked every fact behind it again before sending it. */
export type Found = { at: string; by: string | null };
export type TaskState<R> =
    | { status: 'IDLE' } | { status: 'RUNNING'; tools: string[]; steps: string[][] } | { status: 'DONE'; reply: R; kept?: Found }
    /** Nothing to show. `note` says why, in words; FinGence's own results on the page do not depend on it. */
    | { status: 'ENDED'; note: string };
const KEPT = 5;
const ENDED = {
    NOT_SAVED: 'This run is not in History with its documents yet, so it cannot be looked into.',
    BUSY: 'Another one is still running, perhaps in another tab.',
    SIGN_IN: 'Please sign in again.', OFF: 'AI is turned off or paused for your organization.',
    UNAVAILABLE: 'Claude cannot be reached right now.', CHECK_FAILED: 'What it wrote did not pass FinGence\'s checks, so it is not shown.',
    LIMIT: 'It took too long.', OTHER: 'It could not be finished.',
} as const;
const ANSWERS: Record<string, keyof typeof ENDED> = { BUSY: 'BUSY', SIGN_IN_REQUIRED: 'SIGN_IN', SESSION_ENDED: 'SIGN_IN', AI_OFF: 'OFF', PROCESSING_PAUSED: 'OFF', UNAVAILABLE: 'UNAVAILABLE', BUDGET_UNAVAILABLE: 'UNAVAILABLE', CHECK_FAILED: 'CHECK_FAILED', LIMIT: 'LIMIT', TOO_LONG: 'LIMIT' };
function list<T>(key: string): T[] { try { const v = JSON.parse(sessionStorage.getItem(key) ?? '[]') as T[]; return Array.isArray(v) ? v : []; } catch { return []; } }
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** `good`: the reply statuses that are a result. Anything else says why there is none. */
export function runTaskStore<R extends { status: string }, G extends R>(task: RunTaskName, version: string, good: (reply: R) => reply is G) {
    type State = TaskState<G>;
    const KEY = `fingence-fin-${task}-v1`, STARTED = `fingence-fin-${task}-started-v1`, IDLE: State = { status: 'IDLE' };
    /** This tab keeps what the last few found, and which runs were ever started: those never start again by themselves. */
    const tab = () => list<[processingId: string, reply: G, kept?: Found]>(KEY);
    const begun = (id: string) => { try { sessionStorage.setItem(STARTED, JSON.stringify([...new Set([...list<string>(STARTED), id])])); } catch { /* known until a reload */ } };
    const keep = (id: string, reply: G, kept?: Found) => { try { sessionStorage.setItem(KEY, JSON.stringify([...tab().filter(([k]) => k !== id), [id, reply, ...(kept ? [kept] : [])]].slice(-KEPT))); } catch { /* shown now, not after a reload */ } };
    const states = new Map<string, State>(), listeners = new Set<() => void>(), asked = new Set<string>();
    const put = (id: string, state: State) => { states.set(id, state); for (const tell of listeners) tell(); };
    const done = (id: string, reply: G, kept?: Found) => { keep(id, reply, kept); put(id, { status: 'DONE', reply, ...(kept ? { kept } : {}) }); };
    function of(id: string): State {
        const now = states.get(id);
        if (now) return now;
        const found = typeof window === 'undefined' ? undefined : tab().find(([k]) => k === id), state: State = found ? { status: 'DONE', reply: found[1], ...(found[2] ? { kept: found[2] } : {}) } : IDLE;
        if (typeof window !== 'undefined') states.set(id, state);
        return state;
    }
    async function team(run: string): Promise<KeptFinding<R> | null> {
        try { const r = await fetch(`/api/ai/agent/${task}?run=${run}`, { cache: 'no-store' }); return r.ok ? (await r.json() as { kept?: KeptFinding<R> | null }).kept ?? null : null; } catch { return null; }
    }
    /** What the team already has for this run, once for each run in this tab. Nothing is started and nothing is paid for. */
    async function look(id: string, reopened: { id: string } | null): Promise<void> {
        if (of(id).status !== 'IDLE' || asked.has(id)) return;
        asked.add(id);
        const run = await savedRunId({ processingId: id }, reopened), had = run ? await team(run) : null;
        if (had && good(had.reply) && of(id).status === 'IDLE') done(id, had.reply, { at: had.at, by: had.by });
    }
    /** `reopened`: the saved run on screen, when it came from History. `wait`: a run that has just finished may still be saving. */
    async function start(id: string, reopened: { id: string } | null, wait = pause): Promise<void> {
        if (of(id).status === 'RUNNING') return;
        put(id, { status: 'RUNNING', tools: [], steps: [] }); begun(id);
        const end = (code: string) => put(id, { status: 'ENDED', note: ENDED[ANSWERS[code] ?? 'OTHER'] });
        let run = await savedRunId({ processingId: id }, reopened);
        // History is asked again only after its own pause for a run it did not have (savedRunId).
        for (let n = 0; !run && n < 2; n++) { await wait(10_500); run = await savedRunId({ processingId: id }, reopened); }
        if (!run) { put(id, { status: 'ENDED', note: ENDED.NOT_SAVED }); return; }
        const had = await team(run);
        if (had && good(had.reply)) { done(id, had.reply, { at: had.at, by: had.by }); return; }
        const steps: string[][] = [];
        const r = await runTask<R>(task, { version, run, processingId: id }, (tools, latest) => { steps.push(latest); put(id, { status: 'RUNNING', tools, steps: [...steps] }); });
        if (!('reply' in r)) end(r.code);
        else if (good(r.reply)) done(id, r.reply);
        else end('reason' in r.reply ? String(r.reply.reason) : 'OTHER');
    }
    return {
        on: (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; }, of, look, start,
        /** Whether it was started for this run in this tab before, finished or not. */
        wasStarted: (id: string) => (states.get(id) ?? IDLE).status !== 'IDLE' || list<string>(STARTED).includes(id),
        available: () => taskAvailable(task),
    };
}
