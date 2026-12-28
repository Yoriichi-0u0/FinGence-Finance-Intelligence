import { useMemo } from 'react';
import { WORK_DAYS, type Work } from '@/lib/workspace/fin-work';

const DAY = 86_400_000, keyOf = (t: number) => new Date(t).toLocaleDateString('en-CA'), short = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
/** As many pixels as stand above each other before the rest is a number. */
const STACK = 7;
/** When Fin worked: a pixel for each piece of work, filled when it started by itself. `cut`: the list does not reach back to the first day, so those days say nothing. */
export function FinDays({ works, since, cut, name }: { works: Work[]; since: string; cut: boolean; name: string }) {
    const days = useMemo(() => {
        const by = new Map<string, Work[]>(), start = Date.parse(since), oldest = works.reduce((t, w) => Math.min(t, Date.parse(w.at)), Infinity);
        for (const w of works) { const k = keyOf(Date.parse(w.at)); by.set(k, [...(by.get(k) ?? []), w]); }
        return Array.from({ length: WORK_DAYS + 1 }, (_, i) => { const t = start + i * DAY, k = keyOf(t); return { t, unknown: cut && k < keyOf(oldest), works: [...(by.get(k) ?? [])].sort((a, b) => Number(b.byItself) - Number(a.byItself)) }; });
    }, [works, since, cut]);
    const active = days.filter(d => d.works.length), busiest = active.reduce((a, b) => b.works.length > a.works.length ? b : a, active[0]);
    if (!active.length) return null;
    return <figure className="m-0 mt-6 print:hidden">
        <div aria-hidden="true" className="flex items-end gap-[2px]" style={{ height: Math.min(busiest.works.length, STACK) * 13 + (busiest.works.length > STACK ? 18 : 6) }}>{days.map(d => <span key={d.t} title={d.works.length ? `${short(d.t)}: ${d.works.length}` : undefined} className={`flex h-full min-w-0 flex-1 flex-col justify-end gap-[2px] border-b-2 ${d.unknown ? 'border-dotted border-[var(--border)]' : 'border-[var(--border-strong)]'} pb-[2px]`}>
            {d.works.length > STACK ? <span className="text-center text-[10px] leading-none text-[var(--muted)]">{d.works.length}</span> : null}
            {d.works.slice(0, STACK).map(w => <span key={w.id} className={`mx-auto aspect-square w-full max-w-[11px] shrink-0 ${w.byItself ? 'bg-[var(--fin)]' : 'border-2 border-[var(--fin)]'}`} />)}</span>)}</div>
        <div aria-hidden="true" className="mt-1.5 flex justify-between text-[13px] text-[var(--muted)]"><span>{short(days[0].t)}</span><span>{short(days.at(-1)!.t)}</span></div>
        <div aria-hidden="true" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[var(--muted)]"><span className="flex items-center gap-1.5"><span className="size-2.5 bg-[var(--fin)]" />Started by itself</span><span className="flex items-center gap-1.5"><span className="size-2.5 border-2 border-[var(--fin)]" />Asked for</span></div>
        <figcaption className="sr-only">{name} worked on {active.length} of the last {WORK_DAYS} days, most on {short(busiest.t)}: {busiest.works.length} times.</figcaption>
    </figure>;
}
