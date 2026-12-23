'use client';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Link2, LoaderCircle } from 'lucide-react';
import { arriveAt } from '@/components/arrive';
import { useDemoProcessing } from '@/components/demo/context';
import { button } from '@/components/demo/shared';
import type { DocumentInput } from '@/lib/demo/pipeline';
import type { RestoreBundle } from '@/lib/history/saved-run';
import { whoDid, type Piece, type TeamRun } from '@/lib/history/team';
import { plainMessage, useWorkspace } from './context';

export type Usage = { filesBytes: number; rowsBytes: number; runs: number; filesCap: number; rowsCap: number };
type Listing = { runs: TeamRun[]; usage: Usage };

export const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const monthName = (ym: string, options: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' }) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
export function periodLabel(p: string | null) {
    if (!p) return 'Period not identified';
    const [a, b] = p.split('/');
    if (!b || a === b) return monthName(a);
    return a.slice(0, 4) === b.slice(0, 4) ? `${monthName(a, { month: 'long' })} to ${monthName(b)}` : `${monthName(a)} to ${monthName(b)}`;
}

/** One list for the whole tab, however many parts of a page read it. */
type Listed = { data: Listing | null; error: string | null };
const NOTHING: Listed = { data: null, error: null };
let listed = NOTHING, watching = 0, sitting = 0;
const listeners = new Set<() => void>();
const put = (next: Listed) => { listed = next; for (const tell of listeners) tell(); };
async function reload() {
    const mine = sitting;
    const res = await fetch('/api/workspace/history?scope=all', { cache: 'no-store' }).catch(() => null), body = await res?.json().catch(() => null) as Listing & { code?: string } | null;
    // An answer that comes after the last reader left belongs to whoever was signed in then.
    if (mine === sitting) put(res?.ok && body ? { data: body, error: null } : { ...listed, error: plainMessage(body?.code) });
}
const again = () => void reload();
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };

/** What the whole team has saved, read again whenever the person comes back to the page, so a teammate's new run appears. */
export function useTeamRuns() {
    const { loading, session } = useWorkspace(), signedIn = !loading && !!session, now = useSyncExternalStore(subscribe, () => listed, () => NOTHING);
    useEffect(() => {
        if (!signedIn) return;
        if (watching++ === 0) { queueMicrotask(again); window.addEventListener('focus', again); }
        return () => {
            if (--watching) return;
            window.removeEventListener('focus', again);
            // The next person to sign in on this tab starts with nothing of the last one's. When one page only gives way to another, that page is
            // reading by now and keeps the list: read again, it would be drawn twice and lose the headline a person has just landed on.
            queueMicrotask(() => { if (!watching) { listed = NOTHING; sitting++; } });
        };
    }, [signedIn]);
    return { signedIn, ...(signedIn ? now : NOTHING), reload };
}

/** Opens a saved run, anyone's in the team: its documents are fetched and the same checks run again here. No model is asked. The person starts at the top of `then`, or at the part it names. */
export function useOpenRun() {
    const demo = useDemoProcessing(), router = useRouter(), [busy, setBusy] = useState<string | null>(null), [problem, setProblem] = useState<string | null>(null);
    const { openSaved } = demo;
    const open = useCallback(async (run: Pick<TeamRun, 'id' | 'mine' | 'by'>, then = '/') => {
        setBusy(run.id); setProblem(null);
        try {
            const res = await fetch(`/api/workspace/history/${run.id}`, { cache: 'no-store' });
            const saved = await res.json() as { at: string; documents: { name: string; provenance: DocumentInput['provenance'] }[]; bundle: RestoreBundle; code?: string };
            if (!res.ok) throw Error(saved.code);
            const documents = await Promise.all(saved.documents.map(async (d, i) => {
                const file = await fetch(`/api/workspace/history/${run.id}/document/${i}`, { cache: 'no-store' });
                if (!file.ok) throw Error('FILE');
                return { name: d.name, provenance: d.provenance, bytes: new Uint8Array(await file.arrayBuffer()) };
            }));
            const opened = await openSaved({ processedAt: saved.at, documents, bundle: saved.bundle }, { id: run.id, at: saved.at, by: run.mine ? null : run.by });
            if (!opened) { setProblem('This saved run could not be reproduced by this version of FinGence, so it is not shown.'); return; }
            arriveAt(then); router.push(then);
        } catch { setProblem('The saved run could not be opened. Please try again.'); }
        finally { setBusy(null); }
    }, [openSaved, router]);
    return { open, busy, problem };
}

/** A teammate at a glance: their first letter, filled for your own work. The name always stands beside it. */
export function Person({ run }: { run: TeamRun }) {
    const name = whoDid(run);
    return <span className="inline-flex min-w-0 items-center gap-1.5" title={run.by ?? undefined}>
        <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold uppercase ${run.mine ? 'bg-[var(--brand-solid)] text-[var(--on-brand)]' : 'bg-[var(--surface-sunken)] text-[var(--muted-strong)]'}`}>{name[0]}</span>
        <span className="truncate font-medium text-[var(--muted-strong)]">{name}</span>
    </span>;
}

/** How far the figures can be trusted. Only one that falls short is coloured: a good one is the normal case. */
export function Trust({ run }: { run: TeamRun }) {
    const c = run.confidence;
    if (c.status !== 'MEASURED') return <span className="whitespace-nowrap">No confidence figure</span>;
    return c.band === 'HIGH' ? <span className="whitespace-nowrap tabular-nums">{c.percent}% confidence</span>
        : <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[13px] font-semibold tabular-nums ${c.band === 'LOW' ? 'bg-[var(--bad-soft)] text-[var(--bad-ink)]' : 'bg-[var(--warn-soft)] text-[var(--warn-ink)]'}`}>{c.percent}% confidence, {c.band === 'LOW' ? 'low' : 'check advised'}</span>;
}

/** One piece of work on one line: the period, who did it and when, and Open. Everything else waits under Details. */
export function PieceRow({ piece, business = false, handled = null, inside = null, busy, onOpen, details }: { piece: Piece; business?: boolean; handled?: string | null; inside?: { run: TeamRun; without: string[] } | null; busy: string | null; onOpen: (run: TeamRun) => void; details?: React.ReactNode }) {
    const [shown, setShown] = useState(false), { run, copies } = piece, title = run.businessName ? periodLabel(run.period) : run.documents.map(d => d.name).join(', ');
    return <li id={`work-${run.processingId}`} className="scroll-mt-24 border-t border-[var(--border)] first:border-t-0 target:bg-[var(--brand-soft)]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-5">
            <div className="min-w-0 flex-1 basis-56">
                <p className="truncate text-[17px] font-semibold" title={title}>{title}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-[var(--muted)]">
                    {business && run.businessName ? <span className="font-medium text-[var(--muted-strong)]">{run.businessName}, {run.currency}</span> : null}
                    <Person run={run} /><time dateTime={run.at}>{when(run.at)}</time>{run.businessName ? <Trust run={run} /> : null}{copies.length > 1 ? <span>Processed {copies.length} times</span> : null}{handled ? <span className="font-medium text-[var(--brand-ink)]">{handled}</span> : null}
                </p>
                {inside ? <p className="mt-1.5 flex items-start gap-1.5 text-[14px] text-[var(--muted-strong)]"><Link2 aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-[var(--brand)]" /><span className="min-w-0">Also part of <a href={`#work-${inside.run.processingId}`} className="font-semibold text-[var(--brand-ink)] underline decoration-[var(--brand-line)] underline-offset-4">{periodLabel(inside.run.period)}</a>{inside.without.length ? <span className="break-words">, which does not use {inside.without.join(', ')}</span> : null}</span></p> : null}
                {run.filesKept ? null : <p className="mt-1 text-[14px] font-medium text-[var(--warn-ink)]">Its documents were not kept, so it cannot be opened.</p>}
            </div>
            <div className="flex items-center gap-1">
                {details ? <button type="button" aria-expanded={shown} aria-controls={`details-${run.id}`} onClick={() => setShown(v => !v)} className="inline-flex min-h-11 items-center gap-1 rounded-xl px-3 text-sm font-medium text-[var(--muted)] hover:bg-[var(--press)] hover:text-[var(--ink)]">Details<span className="sr-only"> of {title}</span><ChevronDown aria-hidden="true" size={16} className={`transition-transform ${shown ? 'rotate-180' : ''}`} /></button> : null}
                <button type="button" className={button} disabled={!run.filesKept || !!busy} onClick={() => onOpen(run)}>{busy === run.id ? <LoaderCircle aria-hidden="true" size={16} className="animate-spin" /> : null}Open<span className="sr-only"> {title}</span></button>
            </div>
        </div>
        {details ? <div id={`details-${run.id}`} hidden={!shown} className="px-4 pb-5 sm:px-5">{details}</div> : null}
    </li>;
}
