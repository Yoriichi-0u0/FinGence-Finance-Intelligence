'use client';
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { DemoContext } from '@/components/demo/context';
import { useWorkspace } from '@/components/workspace/context';
import { withExplained } from '@/lib/anomalies/explained';
import { explainedIn, recordNames, type Comment, type LatestComment } from '@/lib/workspace/comments';

/**
 * What the team says about payments, one list for each business in the whole tab, read again when the person comes back and every half minute
 * while they look at it, so a teammate's words appear without a reload.
 */
let lists: ReadonlyMap<string, Comment[]> = new Map(), latest: LatestComment[] | null = null, whose: string | null = null, sitting = 0, timer: ReturnType<typeof setInterval> | undefined;
const watched = new Map<string, number>(), listeners = new Set<() => void>(), LATEST = '';
const tell = () => { for (const l of listeners) l(); }, subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** The same list again changes nothing, so a page is not drawn anew every half minute. */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const put = (business: string, list: Comment[]) => { if (same(lists.get(business), list)) return; lists = new Map(lists).set(business, list); tell(); };
/** How often something was written here. An answer to a question from before that is older than what is on screen. */
const writes = new Map<string, number>(), written = (b: string) => writes.get(b) ?? 0;
export async function read(business: string) {
    const mine = sitting, before = written(business), r = await fetch(`/api/workspace/comments${business === LATEST ? '' : `?business=${encodeURIComponent(business)}`}`, { cache: 'no-store' }).catch(() => null), body = r?.ok ? await r.json().catch(() => null) as { comments?: Comment[]; latest?: LatestComment[] } | null : null;
    // An answer that comes after the person changed belongs to whoever was signed in then.
    if (mine !== sitting || !body || before !== written(business)) return;
    if (body.latest) { if (!same(latest, body.latest)) { latest = body.latest; tell(); } } else if (body.comments) put(business, body.comments);
}
const whenSeen = () => { if (document.visibilityState === 'visible') for (const b of watched.keys()) void read(b); };
function useWatched(business: string | null) {
    const { loading, session } = useWorkspace(), email = !loading && session ? session.email : null;
    useEffect(() => {
        if (!email || business === null) return;
        if (whose !== email) { whose = email; lists = new Map(); latest = null; sitting++; }
        if (!watched.size) { timer = setInterval(whenSeen, 30_000); window.addEventListener('focus', whenSeen); }
        const n = watched.get(business) ?? 0;
        watched.set(business, n + 1);
        if (!n) void read(business);
        return () => { const left = (watched.get(business) ?? 1) - 1; if (left) watched.set(business, left); else watched.delete(business); if (!watched.size) { clearInterval(timer); window.removeEventListener('focus', whenSeen); } };
    }, [email, business]);
    return !!email;
}
/** Of one business; null while it is not known, and where nobody signs in. */
export function useComments(business: string | null): Comment[] | null { const on = useWatched(business), all = useSyncExternalStore(subscribe, () => lists, () => null); return on && business !== null ? all?.get(business) ?? null : null; }
/** The same without a page. */
export const commentsNow = (business: string): Comment[] | null => lists.get(business) ?? null;
/** The last few of the whole team. */
export function useLatestComments(): LatestComment[] | null { const on = useWatched(LATEST), all = useSyncExternalStore(subscribe, () => latest, () => null); return on ? all : null; }

const PROBLEM: Record<string, string> = {
    NOT_NORMAL: 'Bank and books do not agree on this payment, so it stays open.', NOT_YOURS: 'Only the person who wrote it, or an Admin, can remove it.', NOT_FOUND: 'This is no longer there. Open the period again.', TOO_MANY: 'There is no room for more comments here.',
    SIGN_IN_REQUIRED: 'Please sign in again.', SESSION_ENDED: 'Please sign in again.',
};
async function change(business: string, method: 'POST' | 'PATCH' | 'DELETE', query: string, body?: object): Promise<string | null> {
    const mine = sitting, r = await fetch(`/api/workspace/comments${query}`, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }).catch(() => null), got = await r?.json().catch(() => null) as { comments?: Comment[]; code?: string; reason?: string } | null;
    if (!r?.ok || !got?.comments) { if (got?.code === 'NOT_FOUND') void read(business); return PROBLEM[got?.code ?? ''] ?? got?.reason ?? 'That could not be saved. Please try again.'; }
    if (mine === sitting) { for (const b of [business, LATEST]) writes.set(b, written(b) + 1); put(business, got.comments); if (watched.has(LATEST)) void read(LATEST); }
    return null;
}
/** Null when it was kept, otherwise what went wrong. */
export const sayComment = (business: string, about: { run: string; item: string; said: string; normal: boolean }) => change(business, 'POST', '', about);
export const askAgain = (business: string, id: string) => change(business, 'PATCH', `?business=${encodeURIComponent(business)}`, { id });
export const removeComment = (business: string, id: string) => change(business, 'DELETE', `?id=${id}&business=${encodeURIComponent(business)}`);

type Said = { business: string; comments: Comment[]; names: Map<string, string> };
const SaidContext = createContext<Said | null>(null);
/** What was said in the period on screen; null while it is not known. */
export const useSaid = () => useContext(SaidContext);

/** Lays what the team explained over the period on screen, once for the whole app: every page, count, badge and report then says the same. */
export function WithComments({ children }: { children: ReactNode }) {
    const demo = useContext(DemoContext), c = demo?.context ?? null, business = c?.scope?.businessId ?? null, comments = useComments(business);
    const said = useMemo(() => c && business && comments ? { business, comments, names: recordNames(c) } : null, [c, business, comments]);
    const value = useMemo(() => demo && { ...demo, processed: c, context: c && comments ? withExplained(c, explainedIn(c, comments)) : c }, [demo, c, comments]);
    return <DemoContext.Provider value={value}><SaidContext.Provider value={said}>{children}</SaidContext.Provider></DemoContext.Provider>;
}
