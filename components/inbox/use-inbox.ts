'use client';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useComments } from '@/components/comments/store';
import { plainMessage, useWorkspace } from '@/components/workspace/context';
import { withReasons, type InboxView } from '@/lib/workspace/inbox';

/** One inbox for the whole tab, read again whenever the person comes back to it. */
type Read = { data: InboxView | null; failed: boolean };
const NOTHING: Read = { data: null, failed: false };
let now = NOTHING, watching = 0, sitting = 0;
const listeners = new Set<() => void>();
const put = (next: Read) => { now = next; for (const tell of listeners) tell(); };
async function reload() {
    const mine = sitting, r = await fetch('/api/workspace/inbox', { cache: 'no-store' }).catch(() => null), body = r?.ok ? await r.json().catch(() => null) as InboxView | null : null;
    // An answer that comes after the last reader left belongs to whoever was signed in then.
    if (mine === sitting) put(body ? { data: body, failed: false } : { ...now, failed: true });
}
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
const again = () => { if (document.visibilityState === 'visible') void reload(); };

const PROBLEM: Record<string, string> = { BUSY: 'A teammate asked for the same thing a moment ago. It shows here when it is done.', INBOX_OFF: 'An Admin has turned the inbox off.' };
export type Change = { action: 'TURN'; on: boolean } | { action: 'LOOK' } | { action: 'USEFUL'; id: string; useful: boolean };
export function useInbox() {
    const { loading, session } = useWorkspace(), signedIn = !loading && !!session, seen = useSyncExternalStore(subscribe, () => now, () => NOTHING), [busy, setBusy] = useState<Change['action'] | null>(null), [problem, setProblem] = useState<string | null>(null);
    useEffect(() => {
        if (!signedIn) return;
        if (watching++ === 0) { queueMicrotask(() => void reload()); window.addEventListener('focus', again); }
        return () => { if (--watching) return; window.removeEventListener('focus', again); queueMicrotask(() => { if (!watching) { now = NOTHING; sitting++; } }); };
    }, [signedIn]);
    const change = useCallback(async (body: Change) => {
        setBusy(body.action); setProblem(null);
        const mine = sitting, r = await fetch('/api/workspace/inbox', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null), said = await r?.json().catch(() => null) as InboxView & { code?: string } | null;
        if (mine === sitting) { if (r?.ok && said) put({ data: said, failed: false }); else { setProblem(PROBLEM[said?.code ?? ''] ?? plainMessage(said?.code)); void reload(); } }
        setBusy(null);
    }, []);
    const comments = useComments(signedIn ? seen.data?.inbox?.company ?? null : null), data = useMemo(() => seen.data && comments ? withReasons(seen.data, comments) : seen.data, [seen.data, comments]);
    return { signedIn, ...(signedIn ? { ...seen, data } : NOTHING), busy, problem, change, reload };
}
