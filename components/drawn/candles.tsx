'use client';
import { useCallback, useId, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { ChevronRight, TrendingDown, TrendingUp } from 'lucide-react';
import { chip, monthTick } from '@/components/demo/shared';
import { BEFORE, type Candle, type Every } from '@/lib/drawn/candles';
import { candleWords, drawingWords, layOut, moneyWords, monthWords, NAME, named, placed, plannedWords, scaleOf, spanWords, tickWords, turnOf, turnWords, type Planned } from '@/lib/drawn/candle-view';

const STRIP = 34, GAP = 26, FOOT = 24, TOP = 12;
/**
 * The balance at the bank as solid candles, with the plan going on from the last one. A line from month end to month end hides how low the money
 * went in between. Money in and out stands under the same candle. One of them is read at a time, above the drawing, so no finger covers it.
 */
export function CandlesDrawn({ weeks, months, planned, currency, last }: { weeks: Candle[]; months: Candle[]; planned: Planned[]; currency: string; /** The day the papers end. */ last: string }) {
    const [every, setEvery] = useState<Every>('WEEK'), [average, setAverage] = useState(true), [before, setBefore] = useState(true), [at, setAt] = useState<number | null>(null), [over, setOver] = useState<number | null>(null), [wide, setWide] = useState(760), id = useId().replace(/:/g, '');
    // Drawn at its real width, so its words stay as large on a phone. Measured on the element that is there, and never while it is hidden, when it has no width.
    const frame = useCallback((el: HTMLDivElement | null) => { if (!el) return; const o = new ResizeObserver(([e]) => { if (e.contentRect.width) setWide(Math.max(240, Math.round(e.contentRect.width))); }); o.observe(el); return () => o.disconnect(); }, []);
    const small = wide < 560, left = small ? 40 : 52, right = wide - (small ? 6 : 12), { shown: list, ahead, ends, columns } = layOut(every === 'WEEK' ? weeks : months, planned, every, right - left), n = list.length, step = (right - left) / columns, cut = left + n * step, body = Math.max(2, Math.min(28, step - Math.max(2, step * .3)));
    // Beside weeks a planned balance stands at the end of its month, and beside months in the middle, as a candle does.
    const from = (i: number) => i < n ? left + i * step : cut + (ends[i - n - 1] ?? 0) * step, to = (i: number) => i < n ? left + (i + 1) * step : cut + ends[i - n] * step, xOf = (i: number) => i >= n && every === 'WEEK' ? to(i) : (from(i) + to(i)) / 2, total = n + ahead.length, now = Math.min(over ?? at ?? n - 1, total - 1);
    const high = small ? 250 : 360, scale = scaleOf([...list.flatMap(k => [k.high, k.low, ...(k.before ? [k.before.high, k.before.low] : []), ...(k.average === null ? [] : [k.average])]), ...ahead.flatMap(p => [p.balance, ...(p.low === null ? [] : [p.low, p.high!])])], small ? 4 : 5), y = (v: bigint | number) => TOP + (1 - (Number(v) - scale.from) / (scale.to - scale.from)) * high;
    // Money in and out of a planned month stands beside months only: beside weeks it would look four times as much.
    const flows = every === 'MONTH' ? ahead : [], most = Math.max(1, ...[...list, ...flows].flatMap(k => [Number(k.in), Number(k.out)])), tall = (v: bigint) => v ? Math.max(1, Number(v) / most * STRIP) : 0, zero = TOP + high + GAP + STRIP, bottom = zero + STRIP + 2;
    const { one, more } = NAME[every], back = BEFORE[every], lows = list.flatMap((k, i) => k.newLow ? [{ i, x: xOf(i), y: y(k.low), k, words: `Lowest in ${back} ${more}: ${moneyWords(currency, k.low).replace(`${currency} `, '')}` }] : []), said = placed(lows.map(l => ({ ...l, wide: l.words.length * 6.9 })), { left, right });
    const line = (points: [number, number][]) => points.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('');
    const mean = line(list.flatMap((k, i): [number, number][] => k.average === null ? [] : [[xOf(i), y(k.average)]]));
    const edge = (side: 'high' | 'low') => list.map((k, i) => k.before ? `${i && list[i - 1].before ? 'L' : 'M'}${(left + i * step).toFixed(1)} ${y(k.before[side]).toFixed(1)}H${(left + (i + 1) * step).toFixed(1)}` : '').join('');
    const start: [number, number] = [xOf(n - 1), y(list[n - 1].close)], tested = ahead.filter(p => p.low !== null);
    // A week carries the name of the month that begins in it. The plan's own names come first where the two meet.
    const name = 52, spots = [...list.flatMap((k, i) => { const to = k.to > last ? last : k.to, begins = !i || k.from.endsWith('-01') || k.from.slice(0, 7) !== to.slice(0, 7); return begins ? [{ x: xOf(i), period: i || every === 'MONTH' ? to.slice(0, 7) : k.from.slice(0, 7) }] : []; }), ...ahead.map((p, i) => ({ x: every === 'WEEK' ? from(n + i) + name / 2 : xOf(n + i), period: p.period }))].map(t => ({ period: t.period, x: Math.max(left + 18, Math.min(right - 18, t.x)), name: monthTick(t.period) })), future = named(spots.slice(-ahead.length || spots.length), name), names = ahead.length ? [...named(spots.slice(0, -ahead.length), name).filter(t => t.x + name / 2 < future[0].x - name / 2), ...future] : future;
    const find = (e: PointerEvent<HTMLElement>) => { const x = e.clientX - e.currentTarget.getBoundingClientRect().left; const i = Array.from({ length: total }, (_, i) => i).find(i => x < to(i)); return i ?? total - 1; };
    const keys = (e: KeyboardEvent) => { if (e.altKey || e.ctrlKey || e.metaKey) return; const by = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 4, PageDown: -4 } as Record<string, number>)[e.key], to = e.key === 'Home' ? 0 : e.key === 'End' ? total - 1 : by ? Math.max(0, Math.min(total - 1, now + by)) : null; if (to === null) return; e.preventDefault(); setOver(null); setAt(to); };
    const choose = (v: Every) => { setEvery(v); setAt(null); setOver(null); }, words = now < n ? candleWords(list[now], every, currency, last) : plannedWords(ahead[now - n], currency);

    return <figure className="m-0" data-candles={every}>
        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-[var(--muted)] sm:gap-x-5 sm:text-[14px]">
            <div role="group" aria-label="One candle for each" className="mr-1 flex gap-2 print:hidden">{(['WEEK', 'MONTH'] as const).map(v => <button key={v} type="button" aria-pressed={every === v} onClick={() => choose(v)} className={`${chip(every === v)} pointer-coarse:min-h-11`}>{v === 'WEEK' ? 'Weeks' : 'Months'}</button>)}</div>
            <span className="flex items-center gap-3.5"><span className="flex items-center gap-1.5"><Sign turn="GREW" />Grew</span><span className="flex items-center gap-1.5"><Sign turn="FELL" />Fell</span></span>
            <Show on={average} set={setAverage} sample={<line x1="0" x2="20" y1="6" y2="6" stroke="var(--ink)" strokeWidth="2.5" />}>{back}-{one} average</Show>
            <Show on={before} set={setBefore} sample={<><line x1="0" x2="20" y1="2" y2="2" {...DOTS} /><line x1="0" x2="20" y1="10" y2="10" {...DOTS} /></>}>{back}-{one} high and low</Show>
        </div>
        <Reading candle={list[now]} plan={ahead[now - n]} pairs={small && ([...list.map(k => k.high), ...ahead.map(p => p.high ?? p.balance)].some(v => tooWide(v, wide)))} {...{ every, currency, last, back, more }} />
        <div ref={frame} className="mt-3">
            <div role="slider" tabIndex={0} aria-label={`Read one ${one}`} aria-orientation="horizontal" aria-valuemin={1} aria-valuemax={total} aria-valuenow={now + 1} aria-valuetext={words} onKeyDown={keys} onPointerMove={e => { if (e.pointerType === 'mouse') setOver(find(e)); else setAt(find(e)); }} onPointerDown={e => { setOver(null); setAt(find(e)); }} onPointerLeave={() => setOver(null)} className="cursor-crosshair touch-pan-y rounded-lg">
                <svg aria-hidden="true" viewBox={`0 0 ${wide} ${bottom + FOOT}`} width={wide} height={bottom + FOOT} className="block h-auto max-w-full overflow-visible">
                    <defs>{(['in', 'out'] as const).map(k => <pattern key={k} id={`${id}${k}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="5" fill={`var(--chart-${k})`} /></pattern>)}</defs>
                    {scale.ticks.map(t => <g key={t}><line x1={left} x2={right} y1={y(t)} y2={y(t)} stroke="var(--chart-grid)" strokeWidth="1" /><text x={left - 7} y={y(t) + 4} textAnchor="end" fontSize="12" fill="var(--muted)">{tickWords(t)}</text></g>)}
                    {/* What is read, from the candle down to its money in and out. */}
                    <rect data-read={now} x={from(now)} width={to(now) - from(now)} y={TOP - 6} height={bottom - TOP + 8} fill="var(--ink)" opacity=".1" className="print:hidden" />
                    {names.map(t => <text key={t.period} x={t.x} y={bottom + 17} textAnchor="middle" fontSize="12" fill="var(--muted)">{t.name}</text>)}
                    <g key={every} className="flow-in">
                        {before ? <g data-before=""><path d={edge('high')} fill="none" {...DOTS} /><path d={edge('low')} fill="none" {...DOTS} /></g> : null}
                        {list.map((k, i) => <Body key={k.from} k={k} x={xOf(i)} wide={body} y={y} />)}
                        {average && mean ? <g data-average=""><path d={mean} fill="none" stroke="var(--surface)" strokeWidth={small ? 3.5 : 4.5} strokeLinejoin="round" /><path d={mean} fill="none" stroke="var(--ink)" strokeWidth={small ? 2 : 2.5} strokeLinejoin="round" strokeLinecap="round" /></g> : null}
                        {lows.map(l => <path key={l.i} data-low="" d={`M${l.x} ${l.y + 5}l5.5 9h-11z`} fill="var(--ink)" stroke="var(--surface)" strokeWidth="1.5" />)}
                        {said.map(l => <text key={l.i} x={l.at} y={l.y + 28 + l.down} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--ink)" stroke="var(--surface)" strokeWidth="4" strokeLinejoin="round" paintOrder="stroke">{l.words}</text>)}
                        {list.map((k, i) => <Flows key={k.from} k={k} x={xOf(i)} wide={body} {...{ zero, tall }} />)}
                    </g>
                    {ahead.length ? <g data-plan="">
                        <line x1={cut} x2={cut} y1={TOP - 6} y2={bottom} stroke="var(--border-strong)" strokeWidth="1.5" strokeDasharray="4 4" /><text x={cut + 6} y={ahead.at(-1)!.balance > list[n - 1].close ? TOP + high - 6 : TOP + 5} fontSize={small ? 12 : 13} fontWeight="600" fill="var(--ink)" stroke="var(--surface)" strokeWidth="4" paintOrder="stroke">{ahead.length < planned.length && right - cut > 89 ? `Next ${ahead.length} planned` : 'Planned'}</text>
                        {tested.length ? <path d={`${line([start, ...tested.map((p): [number, number] => [xOf(n + ahead.indexOf(p)), y(p.high!)])])}${line([...tested].reverse().map((p): [number, number] => [xOf(n + ahead.indexOf(p)), y(p.low!)])).replace('M', 'L')}Z`} fill="var(--ink)" opacity=".16" /> : null}
                        <path d={line([start, ...ahead.map((p, i): [number, number] => [xOf(n + i), y(p.balance)])])} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeDasharray="1 6" strokeLinecap="round" />
                        {ahead.map((p, i) => <circle key={p.period} cx={xOf(n + i)} cy={y(p.balance)} r={small ? 3 : 4} fill="var(--surface)" stroke="var(--ink)" strokeWidth="2" />)}
                        {flows.map((p, i) => <Flows key={p.period} k={p} x={xOf(n + i)} wide={body} {...{ zero, tall }} pattern={id} />)}
                    </g> : null}
                    <line x1={left} x2={every === 'MONTH' ? right : cut} y1={zero} y2={zero} stroke="var(--ink)" strokeWidth="1.5" />
                    {(['In', 'Out'] as const).map(w => <text key={w} x={left - 7} y={zero + (w === 'In' ? -STRIP / 2 + 4 : STRIP / 2 + 5)} textAnchor="end" fontSize="12" fill="var(--muted)">{w}</text>)}
                </svg>
            </div>
        </div>
        <details data-fold="" className="mt-1 text-[14px] leading-relaxed text-[var(--muted)]"><summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 hover:text-[var(--ink)]"><ChevronRight aria-hidden="true" size={15} className="disclosure-chevron -ml-1 shrink-0 transition-transform" />How to read a candle</summary>
            <p className="max-w-[80ch] text-pretty pb-1">Its body runs from what the {one} began with to what it ended with, and points the way the balance went. The thin line reaches the highest and the lowest, taken from the balance at the end of each day. The dotted lines are the highest and the lowest of the {back} {more} before. {scale.from > 0 ? 'The scale does not begin at zero. ' : ''}Candles are only for what happened: nobody knows the highest and the lowest of a planned month.{ahead.length < planned.length ? ` All ${planned.length} planned months stand under Months.` : ''}</p></details>
        <figcaption className="sr-only">{drawingWords(list, planned, every, currency, last)}</figcaption>
    </figure>;
}
/** Whether a figure needs more than a third of the box, at the size it has on a phone. */
const tooWide = (v: bigint, wide: number) => moneyWords('', v).trim().length * 8.6 + 12 > (wide - 28) / 3;
const DOTS = { stroke: 'var(--muted)', strokeWidth: 1.5, strokeDasharray: '2 4' } as const;

/** Solid, as wide as its place allows. The end it moved to is a blunt point, so whether it grew or fell can be seen without its colour. One that hardly moved is a flat piece, and its figures say the rest. */
function shape(x: number, wide: number, a: number, b: number, turn: ReturnType<typeof turnOf>): string {
    const l = x - wide / 2, r = x + wide / 2, top = Math.min(a, b), low = Math.max(Math.max(a, b), top + 2), tip = low - top < 9 ? 0 : Math.min(wide * .3, (low - top) * .3, 5);
    return turn === 'GREW' ? `M${l} ${low}V${top + tip}L${x} ${top}L${r} ${top + tip}V${low}Z` : turn === 'FELL' ? `M${l} ${top}V${low - tip}L${x} ${low}L${r} ${low - tip}V${top}Z` : `M${l} ${top}H${r}V${low}H${l}Z`;
}
function Body({ k, x, wide, y }: { k: Candle; x: number; wide: number; y: (v: bigint) => number }) {
    const turn = turnOf(k), color = turn === 'FELL' ? 'var(--chart-out)' : turn === 'GREW' ? 'var(--chart-in)' : 'var(--muted)';
    return <g data-candle={turn}><line x1={x} x2={x} y1={y(k.high)} y2={y(k.low)} stroke={color} strokeWidth={wide < 7 ? 1.5 : 2} /><path d={shape(x, wide, y(k.open), y(k.close), turn)} fill={color} /></g>;
}
function Flows({ k, x, wide, zero, tall, pattern }: { k: { in: bigint; out: bigint }; x: number; wide: number; zero: number; tall: (v: bigint) => number; pattern?: string }) {
    return <>{(['in', 'out'] as const).map(w => { const h = tall(k[w]); return h ? <rect key={w} data-flow={w} x={x - wide / 2} width={wide} y={w === 'in' ? zero - 1.5 - h : zero + 1.5} height={h} fill={pattern ? `url(#${pattern}${w})` : `var(--chart-${w})`} stroke={pattern ? `var(--chart-${w})` : 'none'} strokeWidth="1.5" /> : null; })}</>;
}
const Sign = ({ turn }: { turn: 'GREW' | 'FELL' }) => <svg aria-hidden="true" width="12" height="20" className="shrink-0"><line x1="6" x2="6" y1="0" y2="20" stroke={turn === 'GREW' ? 'var(--chart-in)' : 'var(--chart-out)'} strokeWidth="2" /><path d={shape(6, 11, turn === 'GREW' ? 17 : 3, turn === 'GREW' ? 3 : 17, turn)} fill={turn === 'GREW' ? 'var(--chart-in)' : 'var(--chart-out)'} /></svg>;
/** What a line is called, and the way to put it away. */
const Show = ({ on, set, sample, children }: { on: boolean; set: (on: boolean) => void; sample: ReactNode; children: ReactNode }) => <button type="button" aria-pressed={on} onClick={() => set(!on)} className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg text-left leading-snug underline decoration-[var(--border-strong)] underline-offset-4 hover:text-[var(--ink)] pointer-coarse:min-h-11 print:no-underline ${on ? '' : 'line-through print:hidden'}`}><svg aria-hidden="true" width="20" height="12" className={`shrink-0 ${on ? '' : 'opacity-30'}`}>{sample}</svg><span>{children}</span></button>;

/** One candle in figures. It always has the same height, so nothing under it moves while somebody reads along. */
function Reading({ candle: k, plan: p, pairs, every, currency, last, back, more }: { candle?: Candle; plan?: Planned; /** Two beside each other instead of three, where the figures are long for the screen. */ pairs: boolean; every: Every; currency: string; last: string; back: number; more: string }) {
    const amount = (v: bigint) => moneyWords(currency, v).replace(`${currency} `, ''), turn = k && turnOf(k), Icon = turn === 'FELL' ? TrendingDown : TrendingUp;
    const cells: [string, string | null][] = k ? [['Began with', amount(k.open)], ['Ended with', amount(k.close)], ['Highest', amount(k.high)], ['Lowest', amount(k.low)], ['Money in', amount(k.in)], ['Money out', amount(k.out)]] : p ? [['At its end', amount(p.balance)], ['', null], ...(p.low === null ? [['', null], ['', null]] as [string, null][] : [['Likely up to', amount(p.high!)], ['Likely down to', amount(p.low)]] as [string, string][]), ['Money in', amount(p.in)], ['Money out', amount(p.out)]] : [];
    return <div data-reading="" aria-hidden="true" className="rounded-xl border border-[var(--border)] px-3.5 py-3 sm:flex sm:items-center sm:gap-8 sm:px-4 print:hidden">
        <p className="min-w-0 sm:w-[17rem] sm:shrink-0"><span className="block text-[16px] font-semibold leading-snug">{k ? spanWords(k, every, last) : p ? monthWords(p.period) : ''}</span>
            <span className="mt-0.5 flex items-center gap-1.5 text-[15px] leading-snug">{k ? <>{turn === 'SAME' ? null : <Icon size={17} strokeWidth={2.6} className={turn === 'FELL' ? 'text-[var(--chart-out)]' : 'text-[var(--chart-in)]'} />}{turnWords(k, currency)}</> : 'Planned, not happened yet'}</span>
            <span className="mt-0.5 block min-h-[1.25em] text-[13px] leading-tight text-[var(--muted)]">{k ? k.newLow ? `Lower than in the ${back} ${more} before` : k.average === null ? '' : `Average of ${back} ${more}: ${amount(k.average)}` : p?.low === null ? 'Not tested this far ahead' : ''}</span></p>
        <dl className={`mt-2.5 grid grow gap-x-3 gap-y-2 sm:mt-0 ${pairs ? 'grid-cols-2' : 'grid-flow-col grid-cols-3 grid-rows-2'}`}>{cells.map(([name, v], i) => <div key={i} className="min-w-0"><dt className="min-h-[1.25em] text-[12px] leading-tight text-[var(--muted)] sm:text-[13px]">{name}</dt><dd className="m-0 min-h-[1.3em] text-[14px] font-semibold leading-snug tabular-nums sm:text-[16px]">{v ?? ''}</dd></div>)}</dl>
    </div>;
}
