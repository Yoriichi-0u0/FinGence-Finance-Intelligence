/**
 * The browser's side of a task Claude does over one run, such as Fin's own review or the month-end check. It lives outside the
 * pages, so reading another page neither stops it nor starts (and pays for) a second one, and what it found is kept in this tab
 * with the run. Before anything is asked, the server is asked what the team already has for the same documents.
 */
import { agentField, chosenName } from '../ai-models/choice';
import { runTask, savedRunId, taskAvailable, type RunTaskName } from './agent-client';
import type { KeptFinding, MonthEndPart } from './agent-wire';

/** `kept`: the team already had it, from whom and when. The server checked every fact behind it again before sending it. */
export type Found = { at: string; by: string | null; mine: boolean };
export type TaskState<R> =
    | { status: 'IDLE' }
    /** `part`: how much of the work was asked for, when it was not all. `shown`: what an earlier part found, which stays on the page. */
    | { status: 'RUNNING'; tools: string[]; steps: string[][]; part?: MonthEndPart; shown?: R }
    /** `note`: why going on from here did not work out. What was found before still holds. */
    | { status: 'DONE'; reply: R; kept?: Found; note?: string }
    /** Nothing to show. `note` says why, in words; FinGence's own results on the page do not depend on it. `part`: what was asked for, so another try asks for no more. */
    | { status: 'ENDED'; note: string; part?: MonthEndPart };
const KEPT = 5;
const ENDED = {
    NOT_SAVED: 'This run is not in History with its documents yet, so it cannot be looked into.',
    BUSY: 'Another one is still running, perhaps in another tab.',
    SIGN_IN: 'Please sign in again.', OFF: 'AI is turned off or paused for your organization.',
    UNAVAILABLE: 'Claude cannot be reached right now.', DATABASE: 'FinGence cannot reach its database right now.', NOT_HERE: 'The AI model you chose is not offered here right now.', CHECK_FAILED: 'What it wrote did not pass FinGence\'s checks, so it is not shown.',
    LIMIT: 'It took too long.', PAUSED: 'Your team paused what starts by itself, so this waits for your click.', OTHER: 'It could not be finished.',
} as const;
const ANSWERS: Record<string, keyof typeof ENDED> = { MODEL_NOT_AVAILABLE: 'NOT_HERE', BUSY: 'BUSY', SIGN_IN_REQUIRED: 'SIGN_IN', SESSION_ENDED: 'SIGN_IN', AI_OFF: 'OFF', PROCESSING_PAUSED: 'OFF', FIN_PAUSED: 'PAUSED', PAUSED: 'PAUSED', UNAVAILABLE: 'UNAVAILABLE', WORKSPACE_UNAVAILABLE: 'DATABASE', BUDGET_UNAVAILABLE: 'UNAVAILABLE', CHECK_FAILED: 'CHECK_FAILED', LIMIT: 'LIMIT', TOO_LONG: 'LIMIT' };
function list<T>(key: string): T[] { try { const v = JSON.parse(sessionStorage.getItem(key) ?? '[]') as T[]; return Array.isArray(v) ? v : []; } catch { return []; } }
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** `good`: the reply statuses that are a result. Anything else says why there is none. `leftIn`: how much a result does not cover, for work done in parts. */
export function runTaskStore<R extends { status: string }, G extends R>(task: RunTaskName, version: string, good: (reply: R) => reply is G, leftIn: (reply: G) => number = () => 0) {
    type State = TaskState<G>;
    const KEY = `fingence-fin-${task}-v1`, STARTED = `fingence-fin-${task}-started-v1`, LEFT = `fingence-fin-${task}-left-v1`, IDLE: State = { status: 'IDLE' };
    /** This tab keeps what the last few found, and which runs were ever started: those never start again by themselves. */
    const tab = () => list<[processingId: string, reply: G, kept?: Found]>(KEY);
    const remember = (key: string, id: string) => { try { sessionStorage.setItem(key, JSON.stringify([...new Set([...list<string>(key), id])])); } catch { /* known until a reload */ } }, begun = (id: string) => remember(STARTED, id);
    const keep = (id: string, reply: G, kept?: Found) => { try { sessionStorage.setItem(KEY, JSON.stringify([...tab().filter(([k]) => k !== id), [id, reply, ...(kept ? [kept] : [])]].slice(-KEPT))); } catch { /* shown now, not after a reload */ } };
    const states = new Map<string, State>(), listeners = new Set<() => void>(), asked = new Set<string>();
    /** Results that came back with a reload of this tab: shown at once, and checked with the server by `look`. */
    const restored = new Set<string>();
    const put = (id: string, state: State) => { states.set(id, state); for (const tell of listeners) tell(); };
    const done = (id: string, reply: G, kept?: Found) => { keep(id, reply, kept); put(id, { status: 'DONE', reply, ...(kept ? { kept } : {}) }); };
    function of(id: string): State {
        const now = states.get(id);
        if (now) return now;
        const found = typeof window === 'undefined' ? undefined : tab().find(([k]) => k === id), state: State = found ? { status: 'DONE', reply: found[1], ...(found[2] ? { kept: found[2] } : {}) } : IDLE;
        if (typeof window !== 'undefined') { states.set(id, state); if (found) restored.add(id); }
        return state;
    }
    const forget = (id: string) => { try { sessionStorage.setItem(KEY, JSON.stringify(tab().filter(([k]) => k !== id))); } catch { /* gone with the tab */ } put(id, IDLE); };
    /** What the team has for a saved run, or null when the server could not say. */
    async function team(run: string): Promise<{ kept: KeptFinding<R> | null; stale: boolean } | null> {
        try { const r = await fetch(`/api/ai/agent/${task}?run=${run}`, { cache: 'no-store' }); if (!r.ok) return null; const b = await r.json() as { kept?: KeptFinding<R> | null; stale?: boolean }; return { kept: b.kept ?? null, stale: b.stale === true }; } catch { return null; }
    }
    /** What the team already has for this run, once for each run in this tab. Nothing is started and nothing is paid for. */
    async function look(id: string, reopened: { id: string } | null, wait = pause): Promise<void> {
        const before = of(id);
        if (asked.has(id) || !(before.status === 'IDLE' || (before.status === 'DONE' && restored.has(id)))) return;
        asked.add(id);
        const run = await saved(id, reopened, wait), had = run ? await team(run) : null;
        // Not saved yet, or the server could not say: it may be asked again later, and what is shown stays.
        if (!had) { asked.delete(id); return; }
        // Something was started here meanwhile, and its result is newer.
        if (of(id) !== before) return;
        restored.delete(id);
        if (had.kept && good(had.kept.reply)) done(id, had.kept.reply, { at: had.kept.at, by: had.kept.by, mine: had.kept.mine });
        // One paid for in this tab stays when the server never kept it. A teammate's that is gone, or one with a changed fact, does not.
        else if (before.status === 'DONE' && (had.stale || before.kept)) forget(id);
    }
    /** The saved run behind a processing. One that has just finished may still be saving, and History is asked again only after its own pause. */
    async function saved(id: string, reopened: { id: string } | null, wait: (ms: number) => Promise<void>) {
        let run = await savedRunId({ processingId: id }, reopened);
        for (let n = 0; !run && n < 2; n++) { await wait(10_500); run = await savedRunId({ processingId: id }, reopened); }
        return run;
    }
    /** `reopened`: the saved run on screen, when it came from History. `wait`: a run that has just finished may still be saving. `part`: not all of the work. `asked`: a person clicked. */
    async function start(id: string, reopened: { id: string } | null, wait = pause, part?: MonthEndPart, asked = false): Promise<void> {
        const now = of(id), before = part === 'REST' && now.status === 'DONE' ? now : null;
        if (now.status === 'RUNNING') return;
        const works = { status: 'RUNNING' as const, ...(part ? { part } : {}), ...(before ? { shown: before.reply } : {}) };
        put(id, { ...works, tools: [], steps: [] }); begun(id);
        // Read once: saving the run can take twenty seconds, and a choice changed meanwhile is for the next task.
        const name = chosenName(), { model } = agentField(), stop = (note: string) => put(id, before ? { ...before, note } : { status: 'ENDED', note, ...(part ? { part } : {}) }), end = (code: string) => stop(ENDED[ANSWERS[code] ?? 'OTHER'].replace('Claude', name));
        const run = await saved(id, reopened, wait);
        if (!run) { stop(ENDED.NOT_SAVED); return; }
        const had = (await team(run))?.kept;
        // Going on from a finding asks for what it leaves out, unless a teammate had more of it done meanwhile.
        if (had && good(had.reply) && (part !== 'REST' || leftIn(had.reply) < (before ? leftIn(before.reply) : Infinity))) { done(id, had.reply, { at: had.at, by: had.by, mine: had.mine }); return; }
        const steps: string[][] = [];
        const r = await runTask<R>(task, { version, run, processingId: id, model, ...(part ? { part } : {}), ...(asked ? { asked } : {}) }, (tools, latest) => { steps.push(latest); put(id, { ...works, tools, steps: [...steps] }); });
        if (!('reply' in r)) end(r.code);
        else if (good(r.reply)) done(id, r.reply);
        // The code is the more exact one where it has words of its own, such as AI that was turned off halfway.
        else end('code' in r.reply && ANSWERS[String(r.reply.code)] ? String(r.reply.code) : 'reason' in r.reply ? String(r.reply.reason) : 'OTHER');
    }
    return {
        on: (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; }, of, look, start,
        /** A pause held it back: never by itself from now on, only on a click. */
        leave: (id: string) => { begun(id); remember(LEFT, id); },
        /** Whether a pause held it back in this tab, also when that pause has ended since. */
        wasLeft: (id: string) => list<string>(LEFT).includes(id),
        /** Whether it was started for this run in this tab before, finished or not. */
        wasStarted: (id: string) => (states.get(id) ?? IDLE).status !== 'IDLE' || list<string>(STARTED).includes(id),
        available: () => taskAvailable(task),
    };
}
