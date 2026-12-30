import { useMemo } from 'react';
import { daysOf } from '@/lib/drawn/days';
import type { Work } from '@/lib/workspace/fin-work';

const short = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** As many pixels as stand above each other before the rest is a number. */
const STACK = 7;
/** When Fin worked: a pixel for each piece of work, filled when it started by itself. `cut`: the list does not reach back to the first day, so those days say nothing. */
export function FinDays({ works, since, cut, name }: { works: Work[]; since: string; cut: boolean; name: string }) {
    const days = useMemo(() => daysOf(works, since, cut), [works, since, cut]);
    const active = days.filter(d => d.works.length), busiest = active.reduce((a, b) => b.works.length > a.works.length ? b : a, active[0]);
    if (!active.length) return null;
    return <figure className="m-0 mt-6 print:hidden">
        <div aria-hidden="true" className="flex items-end gap-[2px]" style={{ height: Math.min(busiest.works.length, STACK) * 13 + (busiest.works.length > STACK ? 18 : 6) }}>{days.map(d => <span key={d.day} title={d.works.length ? `${short(d.day)}: ${d.works.length}` : undefined} className={`flex h-full min-w-0 flex-1 flex-col justify-end gap-[2px] border-b-2 ${d.unknown ? 'border-dotted border-[var(--border)]' : 'border-[var(--border-strong)]'} pb-[2px]`}>
            {d.works.length > STACK ? <span className="text-center text-[10px] leading-none text-[var(--muted)]">{d.works.length}</span> : null}
            {d.works.slice(0, STACK).map(w => <span key={w.id} className={`mx-auto aspect-square w-full max-w-[11px] shrink-0 ${w.byItself ? 'bg-[var(--fin)]' : 'border-2 border-[var(--fin)]'}`} />)}</span>)}</div>
        <div aria-hidden="true" className="mt-1.5 flex justify-between text-[13px] text-[var(--muted)]"><span>{short(days[0].day)}</span><span>{short(days.at(-1)!.day)}</span></div>
        <div aria-hidden="true" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[var(--muted)]"><span className="flex items-center gap-1.5"><span className="size-2.5 bg-[var(--fin)]" />Started by itself</span><span className="flex items-center gap-1.5"><span className="size-2.5 border-2 border-[var(--fin)]" />Asked for</span></div>
        <figcaption className="sr-only">{name} worked on {active.length} {active.length === 1 ? 'day' : 'days'} between {short(days[0].day)} and {short(days.at(-1)!.day)}, most on {short(busiest.day)}: {busiest.works.length} {busiest.works.length === 1 ? 'time' : 'times'}.</figcaption>
    </figure>;
}
