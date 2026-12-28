'use client';
import * as React from 'react';
import { startTransition, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarRange, LayoutGrid, LoaderCircle, Rows3 } from 'lucide-react';
import { button, chip, field } from '@/components/demo/shared';
import { arranged, calendar, companyKey, companyLabel, companyThreads, directionWords, grouped, moveName, PLAIN_THREAD, viewOf, type Group, type GroupBy, type Layout, type SortBy, type View } from '@/lib/history/arrange';
import { monthsOf, whoDid, type BusinessWork, type Piece, type TeamRun } from '@/lib/history/team';
import { monthName, periodLabel, Person, PieceRow, Trust, when } from './team-runs';

/** Today is for carrying on; History holds everything, so the first dozen are enough until someone asks for the rest. */
const FIRST = 12;
const LAYOUT: Record<Layout, [string, typeof LayoutGrid]> = { tiles: ['Tiles', LayoutGrid], list: ['List', Rows3], calendar: ['Calendar', CalendarRange] };
const SORT: Record<SortBy, string> = { worked: 'Date processed', period: 'Period', company: 'Company', person: 'Person', confidence: 'Confidence' };
const GROUP: Record<GroupBy, string> = { none: 'No groups', company: 'By company', person: 'By person' };

/** How this person likes to see the work, kept in this browser only. For a component that is only drawn in the browser. */
const KEY = 'fingence-team-view';
function useTeamView() {
    const [view, setView] = useState<View>(() => { try { return viewOf(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return viewOf(null); } });
    // The last choice made, which a transition may not have drawn yet, so two quick changes both count.
    const last = useRef(view);
    const change = useCallback((next: Partial<View>) => {
        last.current = { ...last.current, ...next };
        setView(last.current);
        try { localStorage.setItem(KEY, JSON.stringify(last.current)); } catch { /* storage unavailable: it lasts for this visit */ }
    }, []);
    return [view, change] as const;
}

/** React's ViewTransition, which Next's own React has; where React lacks it (as in the tests) the work simply rearranges. */
const Moves: typeof React.ViewTransition = React.ViewTransition ?? (({ children }: { children?: React.ReactNode }) => <>{children}</>);
/** One piece of work, the same one in every layout: when the layout or the order changes, it moves to its new place. */
const Mover = ({ piece, children }: { piece: Piece; children: React.ReactNode }) => <Moves name={moveName(piece.run.processingId)} update="team-work" share="team-work" default="none">{children}</Moves>;

type Shown = { handled: (processingId: string) => string | null; busy: string | null; onOpen: (run: TeamRun) => void };
type Threads = Map<string, number>;
const titleOf = (p: Piece) => periodLabel(p.run.period);
const threadOf = (threads: Threads, p: Piece) => `var(--thread-${threads.get(companyKey(p)) ?? PLAIN_THREAD})`;
const Kept = ({ run }: { run: TeamRun }) => run.filesKept ? null : <p className="text-[14px] font-medium text-[var(--warn-ink)]">Its documents were not kept, so it cannot be opened.</p>;
const Company = ({ piece, threads }: { piece: Piece; threads: Threads }) => <span className="inline-flex min-w-0 items-center gap-2 font-medium text-[var(--muted-strong)]"><span aria-hidden="true" className="h-3.5 w-1.5 shrink-0 rounded-full border border-transparent" style={{ background: threadOf(threads, piece) }} /><span className="min-w-0 break-words">{companyLabel(piece)}</span></span>;
const OpenButton = ({ piece: { run }, title, busy, onOpen, className = '' }: { piece: Piece; title: string; busy: string | null; onOpen: Shown['onOpen']; className?: string }) => <button type="button" className={`${button} ${className}`} disabled={!run.filesKept || !!busy} onClick={() => onOpen(run)}>{busy === run.id ? <LoaderCircle aria-hidden="true" size={16} className="animate-spin" /> : null}Open<span className="sr-only"> {title}, {run.businessName}</span></button>;

/** The team's work the way this person last chose to see it. Drawn only once the work has been fetched, so never on the server. */
export function TeamWork(props: { businesses: BusinessWork[] } & Shown) {
    const [view, setView] = useTeamView();
    return <TeamWorkView {...props} view={view} onView={setView} />;
}

/** The team's work on Today, laid out and ordered the way the person likes it. Every layout says the same about a piece. */
export function TeamWorkView({ businesses, view, onView, ...shown }: { businesses: BusinessWork[]; view: View; onView: (next: Partial<View>) => void } & Shown) {
    const [all, setAll] = useState(false), pieces = useMemo(() => businesses.flatMap(b => b.pieces), [businesses]), threads = useMemo(() => companyThreads(businesses), [businesses]);
    const ordered = useMemo(() => arranged(pieces, view.sort, view.reversed), [pieces, view.sort, view.reversed]), whole = new Map(grouped(ordered, view.group).map(g => [g.key, g.pieces.length]));
    const groups = grouped(all ? ordered : ordered.slice(0, FIRST), view.group).map(g => { const of = whole.get(g.key)!; return { ...g, count: of === g.pieces.length ? `${of}` : `${g.pieces.length} of ${of}` }; });
    // Moving more than a few dozen at once is slow and tells nobody anything, so a long list just changes.
    const look = (next: Partial<View>) => (all && pieces.length > 40 ? (go: () => void) => go() : startTransition)(() => onView(next));
    const sorts = view.layout !== 'calendar' && pieces.length > 1, Way = view.reversed ? ArrowUp : ArrowDown;
    return <div>
        <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3">
            <div role="group" aria-label="Layout" className="flex gap-1.5">{(Object.keys(LAYOUT) as Layout[]).map(k => { const [name, Icon] = LAYOUT[k]; return <button key={k} type="button" aria-pressed={view.layout === k} className={`${chip(view.layout === k)} min-h-11`} onClick={() => look({ layout: k })}><Icon aria-hidden="true" size={16} />{name}</button>; })}</div>
            {sorts ? <div className="grid w-full grid-cols-[minmax(0,5fr)_auto_minmax(0,4fr)] items-center gap-2 text-[14px] text-[var(--muted)] sm:ml-auto sm:flex sm:w-auto">
                <label className="flex items-center gap-2"><span className="whitespace-nowrap max-sm:sr-only">Sort by</span><select className={`${field} min-w-0 font-medium max-sm:px-2 max-sm:text-[13px] sm:w-auto`} value={view.sort} onChange={e => look({ sort: e.target.value as SortBy, reversed: false })}>{(Object.keys(SORT) as SortBy[]).map(k => <option key={k} value={k}>{SORT[k]}</option>)}</select></label>
                <button type="button" className={button} onClick={() => look({ reversed: !view.reversed })}><Way aria-hidden="true" size={16} /><span className="max-sm:sr-only">{directionWords(view.sort, view.reversed)}</span><span className="sr-only">, turn the order round</span></button>
                <label className="flex items-center gap-2"><span className="sr-only">Groups</span><select className={`${field} min-w-0 font-medium max-sm:px-2 max-sm:text-[13px] sm:w-auto`} value={view.group} onChange={e => look({ group: e.target.value as GroupBy })}>{(Object.keys(GROUP) as GroupBy[]).map(k => <option key={k} value={k}>{GROUP[k]}</option>)}</select></label>
            </div> : null}
        </div>
        {view.layout === 'calendar' ? <Calendar businesses={businesses} threads={threads} {...shown} /> : <>
            {view.layout === 'list' ? <List groups={groups} view={view} threads={threads} onSort={look} {...shown} />
                // A small group takes only the columns it fills, so groups of one stand side by side.
                : <div className="grid grid-cols-1 items-start gap-x-4 gap-y-9 sm:grid-cols-2 xl:grid-cols-3">{groups.map(g => { const wide = view.group === 'none' ? 3 : Math.min(g.pieces.length, 3); return <section key={g.key} aria-label={g.label ?? 'The team’s work'} className={['', '', 'sm:col-span-2', 'sm:col-span-2 xl:col-span-3'][wide]}>
                    {g.label ? <h2 title={g.label} className="mb-3 flex gap-1.5 text-[20px] font-semibold tracking-[-0.02em]"><span className="truncate">{g.label}</span> <span className="font-normal text-[var(--muted)]">({g.count})</span></h2> : null}
                    <ul className={`grid grid-cols-1 gap-4 ${['', '', 'sm:grid-cols-2', 'sm:grid-cols-2 xl:grid-cols-3'][wide]}`}>{g.pieces.map((p, i) => <Mover key={p.run.processingId} piece={p}><Tile piece={p} heading={g.label ? 'h3' : 'h2'} threads={threads} wide={g.label || i ? 'text-[26px]' : WIDE[Math.min(g.pieces.length, 4)]} {...shown} /></Mover>)}</ul>
                </section>; })}</div>}
            {!all && pieces.length > FIRST ? <button type="button" className={`${button} mt-5`} onClick={() => setAll(true)}>Show all {pieces.length}</button> : null}
        </>}
    </div>;
}

/** Each year a period touches, with the months of it that the period covers. */
function yearsOf(period: string | null) {
    const years = new Map<string, string[]>();
    for (const m of monthsOf(period)) years.set(m.slice(0, 4), [...(years.get(m.slice(0, 4)) ?? []), m]);
    return [...years].map(([year, months]) => ({ year, first: months[0], last: months.at(-1)! }));
}
const LETTERS = [...'JFMAMJJASOND'];

/** The first piece is the one to carry on with, so it is as wide as the others leave room for: by how many there are, up to four and more. */
const WIDE = ['', 'text-[26px] sm:col-span-2 sm:text-[36px] xl:col-span-3', 'text-[26px] sm:col-span-2 sm:text-[36px]', 'text-[26px] sm:col-span-2 sm:max-xl:text-[36px] xl:col-span-1', 'text-[26px] sm:col-span-2 sm:text-[36px]'];
/** A tile is a piece of the cloth: the twelve months of its year on the loom, the ones it covers woven in. */
function Swatch({ piece, threads }: { piece: Piece; threads: Threads }) {
    const years = yearsOf(piece.run.period);
    return <div aria-hidden="true" className="flex flex-col gap-1.5 px-4 pt-5 text-[12px] font-medium text-[var(--muted)] sm:px-5">
        {years.map(y => <div key={y.year} className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-2">
            <span className="tabular-nums">{y.year}</span>
            <span className={`warp grid grid-cols-12 ${years.length > 1 ? 'h-8 sm:h-9' : 'h-14 sm:h-20'}`}><span data-months={`${y.first}/${y.last}`} className="weft weave-in rounded-[5px] border border-transparent" style={{ '--weft': threadOf(threads, piece), gridColumn: `${Number(y.first.slice(5))} / ${Number(y.last.slice(5)) + 1}` } as React.CSSProperties} /></span>
        </div>)}
        <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-2"><span /><span className="grid grid-cols-12 text-center">{LETTERS.map((l, i) => <span key={i}>{l}</span>)}</span></div>
    </div>;
}

function Tile({ piece, heading: Heading, threads, wide, handled, busy, onOpen }: { piece: Piece; heading: 'h2' | 'h3'; threads: Threads; /** How many columns it takes, and the size of its title. */ wide: string } & Shown) {
    const { run, copies } = piece, title = titleOf(piece), work = handled(run.processingId);
    return <li className={`on-loom relative flex min-w-0 flex-col overflow-hidden rounded-3xl bg-[var(--loom)] text-[var(--ink)] print:border print:border-[var(--border)] forced-colors:border ${wide} ${run.filesKept ? 'transition-shadow hover:shadow-[0_0_0_2px_var(--ink)]' : ''}`}>
        <Swatch piece={piece} threads={threads} />
        <div className="flex flex-1 flex-col gap-2 p-4 text-[var(--muted)] sm:p-5 [&>:not(h2,h3)]:text-[14px]">
            <Heading className="text-[length:inherit] font-semibold leading-tight tracking-[-0.025em] text-[var(--ink)]">{title}</Heading>
            <Company piece={piece} threads={threads} />
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1"><Person run={run} /><time dateTime={run.at}>{when(run.at)}</time></p>
            {/* The whole tile opens it, while a keyboard and a screen reader meet one button with its name. */}
            <div className="mt-auto flex items-end justify-between gap-3"><div className="min-w-0 space-y-1.5 pb-1"><p className="flex flex-wrap items-center gap-x-3 gap-y-1"><Trust run={run} />{copies.length > 1 ? <span>Processed {copies.length} times</span> : null}</p>
                {work ? <p className="font-medium text-[var(--brand-ink)]">{work}</p> : null}
                <Kept run={run} /></div><OpenButton piece={piece} title={title} busy={busy} onOpen={onOpen} className={run.filesKept && !busy ? "after:absolute after:inset-0 after:content-['']" : ''} /></div>
        </div>
    </li>;
}

/** The headings that sort, and which way each starts, as a table says it: newest first is falling, A to Z is rising. */
const COLUMNS: [SortBy, 'ascending' | 'descending'][] = [['period', 'descending'], ['company', 'ascending'], ['person', 'ascending'], ['worked', 'descending'], ['confidence', 'ascending']];
/** A table on a wide screen. On a phone the same rows stand as cards, so nothing scrolls sideways; the roles keep it a table there. */
function List({ groups, view, threads, onSort, handled, busy, onOpen }: { groups: (Group & { count: string })[]; view: View; threads: Threads; onSort: (next: Partial<View>) => void } & Shown) {
    const cell = 'min-w-0 md:px-4 md:py-3.5 md:align-middle md:first:pl-5 md:last:pr-5';
    return <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"><table role="table" className="block w-full text-left text-[14px] text-[var(--muted)] md:table">
        <caption className="sr-only">The team’s work</caption>
        <thead role="rowgroup" className="hidden md:table-header-group"><tr role="row" className="border-b-2 border-[var(--ink)] bg-[var(--surface-subtle)]">
            {COLUMNS.map(([k, usual]) => {
                const on = view.sort === k, Icon = !on ? ArrowUpDown : view.reversed ? ArrowUp : ArrowDown;
                return <th key={k} role="columnheader" scope="col" aria-sort={on ? view.reversed ? usual === 'ascending' ? 'descending' : 'ascending' : usual : undefined} className="p-0 first:pl-1.5">
                    <button type="button" className={`inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap px-4 text-[13px] font-semibold hover:text-[var(--brand-ink)] ${on ? 'text-[var(--ink)]' : 'text-[var(--muted-strong)]'}`} onClick={() => onSort(on ? { reversed: !view.reversed } : { sort: k, reversed: false })}>{SORT[k]}<Icon aria-hidden="true" size={14} className={on ? '' : 'opacity-60'} /></button></th>;
            })}
            <th role="columnheader"><span className="sr-only">Open</span></th>
        </tr></thead>
        {groups.map(g => <tbody key={g.key} role="rowgroup" className="block md:table-row-group last:[&>tr:last-child]:border-b-0">
            {g.label ? <tr role="row" className="block border-b border-[var(--border)] bg-[var(--surface-subtle)] md:table-row"><th role="rowheader" scope="rowgroup" colSpan={6} className="block px-4 py-2.5 text-[15px] font-semibold text-[var(--ink)] md:table-cell md:px-5">{g.label} <span className="font-normal text-[var(--muted)]">({g.count})</span></th></tr> : null}
            {g.pieces.map(p => { const { run, copies } = p, work = handled(run.processingId), title = titleOf(p); return <Mover key={run.processingId} piece={p}><tr role="row" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--border)] p-4 hover:bg-[var(--surface-subtle)] md:table-row md:p-0">
                <th role="rowheader" scope="row" className={`${cell} basis-full font-normal`}><span className="text-[16px] font-semibold text-[var(--ink)]">{title}</span>{work ? <p className="mt-0.5 font-medium text-[var(--brand-ink)]">{work}</p> : null}<Kept run={run} /></th>
                <td role="cell" className={`${cell} basis-full`}><Company piece={p} threads={threads} /></td>
                <td role="cell" className={cell}><Person run={run} /></td>
                <td role="cell" className={cell}><time dateTime={run.at} className="whitespace-nowrap">{when(run.at)}</time>{copies.length > 1 ? <span className="ml-3 md:ml-0 md:block">Processed {copies.length} times</span> : null}</td>
                <td role="cell" className={cell}><Trust run={run} /></td>
                <td role="cell" className={`${cell} basis-full md:text-right`}><OpenButton piece={p} title={title} busy={busy} onOpen={onOpen} /></td>
            </tr></Mover>; })}
        </tbody>)}
    </table></div>;
}

const short = (ym: string) => monthName(ym, { month: 'short' });
/**
 * Every company on one loom, month by month: a period is a strip over exactly its months, and a month nobody has processed
 * between two that were is a dashed gap. Choosing a strip explains it underneath, where it opens.
 */
function Calendar({ businesses, threads, handled, busy, onOpen }: { businesses: BusinessWork[]; threads: Threads } & Shown) {
    const { months, rows } = useMemo(() => calendar(businesses), [businesses]), pieces = useMemo(() => arranged(businesses.flatMap(b => b.pieces), 'worked', false), [businesses]);
    const [picked, setPicked] = useState<string | null>(null), chosen = pieces.find(p => p.run.processingId === picked) ?? pieces[0];
    const loom = useRef<HTMLDivElement>(null);
    // Where the months do not all fit, start at the newest work rather than at an old January.
    useLayoutEffect(() => { const strip = loom.current?.querySelector<HTMLElement>('[aria-pressed="true"]'); if (loom.current && strip) loom.current.scrollLeft += Math.floor(strip.getBoundingClientRect().left - loom.current.getBoundingClientRect().left - 24); }, []);
    const across = { gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` };
    return <>
        <div ref={loom} role="region" aria-label="The team’s work by month" tabIndex={0} className="on-loom thin-scrollbar relative overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--loom)] py-5 text-[var(--ink)]">
            <div className="px-5" style={{ minWidth: `${months.length * 3 + 2.5}rem` }}>
                <div aria-hidden="true" className="grid text-[13px] text-[var(--muted)]" style={across}>{months.filter((_, i) => i % 12 === 0).map((m, i) => <span key={m} className="mb-1" style={{ gridColumn: `${i * 12 + 1} / span 12` }}><span className="sticky left-5 text-[15px] font-semibold text-[var(--ink)]">{m.slice(0, 4)}</span></span>)}{months.map(m => <span key={m} className="pb-2 text-center">{short(m)}</span>)}</div>
                {rows.map(({ business: b, strips, gaps, lanes }) => <section key={b.key} aria-label={[b.name, b.currency].filter(Boolean).join(', ')} className="border-t border-[var(--warp)] pb-4 pt-3">
                    <h2 className="sticky left-5 w-fit max-w-[78vw] text-[15px] font-semibold">{[b.name, b.currency].filter(Boolean).join(', ')}</h2>
                    <ul className="warp mt-2 grid gap-y-1.5" style={{ ...across, '--months': months.length, gridTemplateRows: `repeat(${lanes}, 2.75rem)` } as React.CSSProperties}>
                        {strips.map(s => { const { run } = s.piece, [from, to] = [months[s.from], months[s.to]]; return <Mover key={run.processingId} piece={s.piece}><li className="min-w-0 px-px" style={{ gridColumn: `${s.from + 1} / ${s.to + 2}`, gridRow: s.lane + 1 }}>
                            <button type="button" aria-pressed={s.piece === chosen} title={titleOf(s.piece)} onClick={() => setPicked(run.processingId)} style={{ background: threadOf(threads, s.piece) }}
                                className="flex h-11 w-full min-w-0 items-center justify-center gap-2 rounded-lg border-2 border-transparent px-1 text-[13px] font-semibold text-[var(--loom)] aria-pressed:shadow-[inset_0_0_0_3px_var(--loom)] hover:brightness-110">
                                <span aria-hidden="true" className="sticky left-6 right-4 truncate">{from === to ? short(from) : `${short(from)} to ${short(to)}`}{s.to - s.from > 4 ? `, ${whoDid(run)}` : ''}</span><span className="sr-only">{titleOf(s.piece)}, {b.name}, {whoDid(run)}</span></button></li></Mover>; })}
                        {gaps.map(({ from, to }) => <li key={from} className="min-w-0 px-px" style={{ gridColumn: `${from + 1} / ${to + 2}`, gridRow: 1 }}><span className="flex h-11 items-center justify-center rounded-lg border-2 border-dashed border-[var(--need)] px-1 text-[13px] font-semibold text-[var(--need)]"><span aria-hidden="true" className="truncate">{from === to ? short(months[from]) : `${short(months[from])} to ${short(months[to])}${to - from > 1 ? ' missing' : ''}`}</span><span className="sr-only">{from === to ? `${monthName(months[from])} is missing` : `${periodLabel(`${months[from]}/${months[to]}`)} are missing`}</span></span></li>)}
                    </ul>
                </section>)}
                {rows.some(r => r.gaps.length) ? <p className="sticky left-5 w-fit max-w-[78vw] text-[14px] text-[var(--muted)]">Dashed months are missing: nobody has processed them, though the months around them are done.</p> : null}
            </div>
        </div>
        <ol aria-label="The chosen period" aria-live="polite" className="mt-4 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]"><PieceRow key={chosen.run.processingId} piece={chosen} business handled={handled(chosen.run.processingId)} busy={busy} onOpen={onOpen} /></ol>
    </>;
}
