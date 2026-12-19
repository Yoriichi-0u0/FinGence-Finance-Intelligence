import 'server-only';
import { budgetStore, type CounterStore } from './ai/budget';
import { rpc, workspaceStore, type Store } from './workspace/store';

/**
 * Whether the live site works, for a check that runs on a schedule (.github/workflows/live-check.yml). It answers with yes
 * or no only: no names, numbers or messages, because anyone may ask.
 */
export const STORAGE_WARNING_PERCENT = 85;
const HOUR = 3_600_000, KEEP_SECONDS = 6 * 3600;
const errorsKey = (hour: number) => `fg:errors:h:${hour}`;

/** One failed request on the server, counted by the hour. Nothing about the request is kept; the message is in Vercel's log. */
export async function countServerError(counters: CounterStore | undefined = budgetStore()?.store, now = Date.now()) {
    try { await counters?.add(errorsKey(Math.floor(now / HOUR)), 1, KEEP_SECONDS); } catch { /* the counter being down must not add another error */ }
}

/** One answer for a minute: the address is open to anyone, and asking it often must not use up the database's or the counters' allowance. */
export function recentHealth(work: () => Promise<Health> = health) {
    let last: { at: number; answer: Promise<Health> } | null = null;
    return (now = Date.now()) => { if (!last || now - last.at >= 60_000) last = { at: now, answer: work().catch(() => ({ ok: false, database: false, counters: false, errors: false, storage: false })) }; return last.answer; };
}
export type Health = { ok: boolean; database: boolean; counters: boolean; errors: boolean; storage: boolean };
export async function health(deps: { store?: Store | null; transport?: typeof fetch; counters?: CounterStore } = {}, now = Date.now()): Promise<Health> {
    const store = deps.store === undefined ? workspaceStore() : deps.store, counters = deps.counters ?? budgetStore()?.store, hour = Math.floor(now / HOUR);
    const database = store ? await rpc<{ storagePercent: number }>('fingence_workspace_health', {}, store, deps.transport ?? fetch).catch(() => null) : null;
    // This hour and the three before, so at least three full hours: longer than the time between two checks, even when one starts late.
    const errors = await Promise.all([0, 1, 2, 3].map(async ago => counters ? counters.add(errorsKey(hour - ago), 0, KEEP_SECONDS) : NaN)).then(n => n.reduce((a, b) => a + b, 0), () => NaN);
    const state = { database: !!database?.ok, counters: !Number.isNaN(errors), errors: !(errors > 0), storage: !database?.ok || database.value.storagePercent < STORAGE_WARNING_PERCENT };
    return { ok: Object.values(state).every(Boolean), ...state };
}
