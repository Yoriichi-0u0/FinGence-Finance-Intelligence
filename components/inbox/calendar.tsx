'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { DAY_WORDS, weeksOf, type Day, type DayState } from '@/lib/drawn/mornings';
import type { InboxView, MorningView } from '@/lib/workspace/inbox';

const asDay = (iso: string, how: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...how, timeZone: 'UTC' });
/** Told apart by its pattern and its edge as well as by its colour. */
const LOOK: Record<DayState, string> = {
    need: 'weft border-2 border-[var(--need-edge)] text-[var(--on-need)] [--loom:var(--on-need)] [--weft:var(--need)]', found: 'weft border-2 border-transparent text-[#0b0b0f] [--loom:#0b0b0f] [--weft:#52d8f2]',
    quiet: 'border-2 border-transparent bg-[var(--surface-sunken)] text-[var(--ink)]', failed: 'border-2 border-dashed border-[var(--border-strong)] text-[var(--ink)]', running: 'animate-pulse border-2 border-[var(--brand)] text-[var(--ink)]', none: 'text-[var(--muted)]',
};
const Key = ({ of }: { of: DayState }) => <li className="flex items-center gap-2"><span aria-hidden="true" className={`size-[18px] rounded-[5px] ${LOOK[of]}`} />{DAY_WORDS[of]}</li>;

/** The mornings of a day that do not stand on the page already: only those have something to open. */
export const besides = (d: Day, shown: MorningView | null) => d.mornings.filter(m => m !== shown);
/**
 * Every morning as a day of its week: which still need somebody, on which something was found, and which were quiet, read in one look. Choosing a
 * day shows what was said, under the calendar. `shown` is the morning that stands on the page already.
 */
export function Mornings({ data, shown, children }: { data: InboxView; shown: MorningView | null; /** What came of the mornings of the chosen day. */ children: (mornings: MorningView[]) => ReactNode }) {
    const { days, weeks } = useMemo(() => weeksOf(data), [data]), all = weeks.flat().filter((d): d is Day => !!d?.mornings.length), others = all.filter(d => besides(d, shown).length);
    const [picked, setPicked] = useState<string | null>(null), chosen = others.find(d => d.date === picked), kinds = (Object.keys(LOOK) as DayState[]).filter(k => k !== 'none' && all.some(d => d.state === k));
    if (!all.length) return null;
    const across = { gridTemplateColumns: `2.25rem repeat(${days}, minmax(0, 1fr))` };
    return <div className="print:hidden">
        <div aria-hidden="true" className="grid gap-1.5 pb-1.5 text-center text-[13px] text-[var(--muted)]" style={across}><span />{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].slice(0, days).map(d => <span key={d}>{d}</span>)}</div>
        <ol className="grid gap-1.5">{weeks.map((week, w) => { const first = week.find(Boolean)!, month = asDay(first.date, { month: 'short' }), before = weeks[w - 1]?.find(Boolean); return <li key={first.date} className="grid items-center gap-1.5" style={across}>
            <span aria-hidden="true" className="text-[13px] text-[var(--muted)]">{!before || asDay(before.date, { month: 'short' }) !== month ? month : ''}</span>
            {week.map((d, i) => {
                if (!d) return <span key={i} />;
                const here = d.mornings.includes(shown!), look = `flex h-11 w-full items-center justify-center rounded-[10px] text-[15px] font-semibold tabular-nums ${LOOK[d.state]}`, said = <><span aria-hidden="true">{Number(d.date.slice(8))}</span><span className="sr-only">{asDay(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}: {DAY_WORDS[d.state]}{here ? ', shown on this page' : ''}</span></>;
                return besides(d, shown).length ? <button key={d.date} type="button" data-day={d.state} aria-pressed={d === chosen} onClick={() => setPicked(d === chosen ? null : d.date)} className={`${look} hover:brightness-110 aria-pressed:outline-[3px] aria-pressed:outline-offset-2 aria-pressed:outline-[var(--ink)]`}>{said}</button>
                    : <span key={d.date} data-day={d.state} className={look}>{said}</span>;
            })}
        </li>; })}</ol>
        <ul aria-label="What the days show" className="mt-3.5 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-[var(--muted)]">{kinds.map(k => <Key key={k} of={k} />)}</ul>
        <div aria-live="polite" className="mt-4 border-t border-[var(--border)] pt-3.5">{chosen ? <><h3 className="text-[17px] font-bold leading-snug">{asDay(chosen.date, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>{children(besides(chosen, shown))}</> : <p className="text-[15px] text-[var(--muted)]">Choose a day to read what was said.</p>}</div>
    </div>;
}
