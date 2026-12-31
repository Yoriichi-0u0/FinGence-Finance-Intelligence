'use client';
import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Check, X } from 'lucide-react';
import { useDemoProcessing } from '@/components/demo/context';
import { usesOwnDocuments } from '@/components/demo/shared';
import { Fold } from '@/components/fold';
import { useWorkspace } from '@/components/workspace/context';
import type { ProcessingContext } from '@/lib/demo/pipeline';

/** One choice for each person in this browser. The key holds a short fingerprint of the email, never the email itself. */
export function storageKey(email: string | null): string {
    let h = 2166136261;
    for (const c of (email ?? 'nobody').toLowerCase()) h = Math.imul(h ^ c.codePointAt(0)!, 16777619) >>> 0;
    return `fingence-getting-started-hidden:${h.toString(16)}`;
}
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); window.addEventListener('storage', f); return () => { listeners.delete(f); window.removeEventListener('storage', f); }; };
const isHidden = (key: string) => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
const hide = (key: string) => { try { localStorage.setItem(key, '1'); } catch { /* storage unavailable: it comes back on the next visit */ } listeners.forEach(f => f()); };

/** Whether this person still sees the card, for a page that shows its own steps once the card is hidden. */
export function useGettingStarted() {
    const { enabled, loading, session } = useWorkspace(), key = storageKey(session?.email ?? null);
    const hidden = useSyncExternalStore(subscribe, () => isHidden(key), () => true);
    return { key, shown: !hidden && !loading && (!enabled || !!session) };
}

/** Which of the first two steps this run completes. One that was set aside completes neither. */
export function stepsDone(context: ProcessingContext | null) {
    const finished = !!context && context.status !== 'QUARANTINED', own = finished && usesOwnDocuments(context);
    return { sample: finished && !own, own };
}

/** The first steps, on Documents and on an empty Today, until the person hides them. Nothing shows before that choice is known. */
export function GettingStarted({ line = false }: { line?: boolean }) {
    const { session } = useWorkspace(), { context } = useDemoProcessing(), { key, shown } = useGettingStarted();
    if (!shown) return null;
    const done = stepsDone(context);
    return <GettingStartedCard line={line} signedIn={!!session} sampleDone={done.sample} ownDone={done.own} onHide={() => hide(key)} />;
}

/** `line`: behind one line that says how far the person is, on a page that has something more important to show. */
export function GettingStartedCard({ signedIn, sampleDone, ownDone, onHide, line = false }: { line?: boolean; signedIn: boolean; sampleDone: boolean; ownDone: boolean; onHide: () => void }) {
    const steps = [
        { title: 'Process a sample', detail: 'Fictional documents, ready to try.', href: '/data#choose', done: sampleDone },
        { title: 'Try your own documents', detail: 'Fictional or anonymised ones only.', href: '/data#choose', done: ownDone },
        ...(signedIn ? [{ title: 'Find it again in History', detail: 'Every run is saved there, for the whole team.', href: '/history', done: false }] : []),
    ];
    const inside = <>
        <ol className="flex flex-wrap gap-x-5">{steps.map((s, i) => <li key={s.title}>
            <Link href={s.href} title={s.detail} className="inline-flex min-h-11 items-center gap-2 underline-offset-4 hover:underline">
                <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-md text-note font-semibold ${s.done ? 'bg-[var(--good)] text-white' : 'bg-[var(--surface)] text-[var(--muted-strong)]'}`}>{s.done ? <Check size={14} /> : i + 1}</span>
                {s.title}{s.done ? <span className="sr-only"> (done)</span> : null}<span className="sr-only">. {s.detail}</span>
            </Link></li>)}</ol>
        <Link href="/help" className="inline-flex min-h-11 items-center font-medium text-[var(--brand-ink)] underline underline-offset-4">Read the guide</Link>
        <button type="button" onClick={onHide} className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-[14px] font-medium hover:bg-[var(--surface)]"><X aria-hidden="true" size={16} />Hide<span className="sr-only"> getting started</span></button>
    </>, row = 'flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 text-[15px]';
    return line ? <Fold sign="how" title="Getting started" say={`${steps.filter(s => s.done).length} of ${steps.length} done`}><div className={row}>{inside}</div></Fold>
        : <section aria-labelledby="getting-started" className={`card mb-5 rounded-2xl bg-[var(--brand-soft)] ${row}`}><h2 id="getting-started" className="font-semibold">Getting started</h2>{inside}</section>;
}
