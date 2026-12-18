/**
 * The browser's side of Fin's own review. It starts by itself once for a run processed in this tab, and by a click for a run
 * opened from History. It lives outside the pages, so reading another page neither stops it nor starts (and pays for) a
 * second one, and what it found is kept in this tab with the run.
 */
import { readReply, savedRunId } from './agent-client';
import { REVIEW_VERSION, type ReviewReply, type ReviewRequestBody } from './agent-wire';

export type Reviewed = Extract<ReviewReply, { status: 'REVIEWED' }>;
export type ReviewState =
    | { status: 'IDLE' } | { status: 'RUNNING'; tools: string[] } | { status: 'DONE'; reply: Reviewed }
    /** Nothing to show. `note` says why, in words; FinGence's own results on the page do not depend on it. */
    | { status: 'ENDED'; note: string };
const IDLE: ReviewState = { status: 'IDLE' }, KEY = 'fingence-fin-review-v1', STARTED = 'fingence-fin-review-started-v1', KEPT = 5;
const ENDED = {
    NOT_SAVED: 'This run is not in History with its documents yet, so it cannot be looked into.',
    BUSY: 'Another review is still running, perhaps in another tab.',
    SIGN_IN: 'Please sign in again.', OFF: 'AI is turned off or paused for your organization.',
    UNAVAILABLE: 'Claude cannot be reached right now.', CHECK_FAILED: 'What it wrote did not pass FinGence\'s checks, so it is not shown.',
    LIMIT: 'It took too long.', OTHER: 'It could not be finished.',
} as const;
const ANSWERS: Record<string, keyof typeof ENDED> = { BUSY: 'BUSY', SIGN_IN_REQUIRED: 'SIGN_IN', SESSION_ENDED: 'SIGN_IN', AI_OFF: 'OFF', PROCESSING_PAUSED: 'OFF', UNAVAILABLE: 'UNAVAILABLE', BUDGET_UNAVAILABLE: 'UNAVAILABLE', CHECK_FAILED: 'CHECK_FAILED', LIMIT: 'LIMIT', TOO_LONG: 'LIMIT' };

/** This tab keeps what the last few reviews found, and which runs were ever started: those never start again by themselves. */
type Kept = [processingId: string, reply: Reviewed][];
function list<T>(key: string): T[] { try { const v = JSON.parse(sessionStorage.getItem(key) ?? '[]') as T[]; return Array.isArray(v) ? v : []; } catch { return []; } }
const kept = (): Kept => list(KEY);
const begun = (id: string) => { try { sessionStorage.setItem(STARTED, JSON.stringify([...new Set([...list<string>(STARTED), id])])); } catch { /* known until a reload */ } };
const keep = (id: string, reply: Reviewed) => { try { sessionStorage.setItem(KEY, JSON.stringify([...kept().filter(([k]) => k !== id), [id, reply]].slice(-KEPT))); } catch { /* shown now, not after a reload */ } };

const states = new Map<string, ReviewState>(), listeners = new Set<() => void>();
const put = (id: string, state: ReviewState) => { states.set(id, state); for (const tell of listeners) tell(); };
export const onReview = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
export function reviewOf(id: string): ReviewState {
    const now = states.get(id);
    if (now) return now;
    const reply = typeof window === 'undefined' ? undefined : kept().find(([k]) => k === id)?.[1];
    const state: ReviewState = reply ? { status: 'DONE', reply } : IDLE;
    if (typeof window !== 'undefined') states.set(id, state);
    return state;
}
/** Whether a review of this run was started in this tab before, finished or not. */
export const wasStarted = (id: string) => (states.get(id) ?? IDLE).status !== 'IDLE' || list<string>(STARTED).includes(id);

export async function reviewAvailable(): Promise<boolean> {
    try { const r = await fetch('/api/ai/agent/review', { cache: 'no-store' }); return r.ok && (await r.json() as { available?: unknown }).available === true; }
    catch { return false; }
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
/** `reopened`: the saved run on screen, when it came from History. `wait`: a run that has just finished may still be saving. */
export async function startReview(processingId: string, reopened: { id: string } | null, wait = pause): Promise<void> {
    if (reviewOf(processingId).status === 'RUNNING') return;
    put(processingId, { status: 'RUNNING', tools: [] }); begun(processingId);
    const end = (code: string) => put(processingId, { status: 'ENDED', note: ENDED[ANSWERS[code] ?? 'OTHER'] });
    let run = await savedRunId({ processingId }, reopened);
    // History is asked again only after its own pause for a run it did not have (savedRunId).
    for (let n = 0; !run && n < 2; n++) { await wait(10_500); run = await savedRunId({ processingId }, reopened); }
    if (!run) { put(processingId, { status: 'ENDED', note: ENDED.NOT_SAVED }); return; }
    try {
        const response = await fetch('/api/ai/agent/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: REVIEW_VERSION, run, processingId } satisfies ReviewRequestBody) });
        if (!response.ok || !response.body) { end((await response.json().catch(() => ({})) as { code?: string }).code ?? ''); return; }
        const tools: string[] = [], reply = await readReply<ReviewReply>(response.body, more => { tools.push(...more); put(processingId, { status: 'RUNNING', tools: [...tools] }); });
        if (reply?.status === 'REVIEWED') { keep(processingId, reply); put(processingId, { status: 'DONE', reply }); } else end(reply?.reason ?? '');
    } catch { end('UNAVAILABLE'); }
}
