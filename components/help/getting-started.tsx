'use client';
import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Check, X } from 'lucide-react';
import { useDemoProcessing } from '@/components/demo/context';
import { usesOwnDocuments } from '@/components/demo/shared';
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
export function GettingStarted() {
    const { session } = useWorkspace(), { context } = useDemoProcessing(), { key, shown } = useGettingStarted();
    if (!shown) return null;
    const done = stepsDone(context);
    return <GettingStartedCard signedIn={!!session} sampleDone={done.sample} ownDone={done.own} onHide={() => hide(key)} />;
}

export function GettingStartedCard({ signedIn, sampleDone, ownDone, onHide }: { signedIn: boolean; sampleDone: boolean; ownDone: boolean; onHide: () => void }) {
    const steps = [
        { title: 'Process a sample', detail: 'Fictional documents, ready to try.', href: '/data#choose', done: sampleDone },
        { title: 'Try your own documents', detail: 'Fictional or anonymised ones only.', href: '/data#choose', done: ownDone },
        ...(signedIn ? [{ title: 'Find it again in History', detail: 'Every run is saved there, for the whole team.', href: '/history', done: false }] : []),
    ];
    return <section aria-labelledby="getting-started" className="mb-6 rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-soft)] p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
            <div><h2 id="getting-started" className="text-base font-semibold">Getting started</h2><p className="mt-0.5 text-sm text-[var(--muted-strong)]">New here? <Link href="/help" className="font-semibold text-[var(--brand-ink)] underline underline-offset-2">Read the guide</Link>, or begin with these.</p></div>
            <button type="button" onClick={onHide} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm font-medium hover:bg-[var(--surface)]"><X aria-hidden="true" size={16} />Hide<span className="sr-only"> getting started</span></button>
        </div>
        <ol className={`mt-4 grid gap-2.5 ${steps.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>{steps.map((s, i) => <li key={s.title}>
            <Link href={s.href} className="flex h-full min-h-11 items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm hover:border-[var(--brand-line)]">
                <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${s.done ? 'bg-[var(--good)] text-white' : 'bg-[var(--surface-sunken)] text-[var(--muted-strong)]'}`}>{s.done ? <Check size={14} /> : i + 1}</span>
                <span className="min-w-0"><span className="block font-semibold">{s.title}{s.done ? <span className="sr-only"> (done)</span> : null}</span><span className="block text-[13px] text-[var(--muted-strong)]">{s.detail}</span></span>
            </Link></li>)}</ol>
    </section>;
}
