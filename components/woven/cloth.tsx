'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { discOf, layOut, outline, stitchAt, strandsOf, type Strand } from '@/lib/woven/layout';
import { dateOf, KIND, monthAway, STITCH_KINDS, type Woven } from '@/lib/woven/stitches';
import { byEntries, clothSummary, monthNames, spoken, stitchWords } from '@/lib/woven/words';
import { Stitch } from './stitch';

export const colour = (thread: number) => `var(--thread-${thread + 1})`;
/** Share of the thread spacing a thread fills, and how solid it is. */
export const LOOK: Record<Strand['look'], [number, number]> = { strong: [0.76, 1], soft: [0.76, 0.86], draft: [0.5, 0.8], faint: [0.76, 0.35] };
/** The width of the cloth on an A4 page, and the room for the month names over it. */
const PAPER = 560, MONTHS = 28;

/**
 * The run as woven cloth: every payment and receipt is one stitch, the bank above and the books below, so a gap is
 * something the two sides do not both hold. It is drawn as SVG in the theme's own colours, so dark mode and paper follow. What is
 * open lies on a yellow disc and its month is yellow, so it is found by somebody who comes to it from the figures.
 * Point at a stitch, tap it, or move through them with the keyboard to read both records.
 */
export function Cloth({ woven, open = [], about: how, legend, className = '' }: { woven: Woven; /** The stitches that need a person. */ open?: string[]; /** How to read it, in a few words before it. */ about?: string; /** What stands under it, in place of its own list. */ legend?: ReactNode; className?: string }) {
    const frame = useRef<HTMLDivElement>(null), about = useId(), [width, setWidth] = useState(960), [at, setAt] = useState<number | null>(null), [held, setHeld] = useState(0);
    useLayoutEffect(() => {
        const element = frame.current;
        if (!element) return;
        const fit = () => { setAt(null); setWidth(Math.max(240, Math.round(element.getBoundingClientRect().width))); };
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    // A finger leaves as soon as it lifts, so after a tap the note stays until the next tap, here or anywhere else.
    useEffect(() => {
        const elsewhere = (e: globalThis.PointerEvent) => { if (!frame.current?.contains(e.target as Node)) setAt(null); };
        document.addEventListener('pointerdown', elsewhere);
        return () => document.removeEventListener('pointerdown', elsewhere);
    }, []);
    const cloth = useMemo(() => layOut(woven, width), [woven, width]), last = woven.stitches.length - 1, reading = Math.min(held, last);
    const show = (i: number) => { setHeld(i); setAt(i); };
    const point = (e: PointerEvent<HTMLDivElement>) => { const box = e.currentTarget.getBoundingClientRect(), mark = stitchAt(cloth, e.clientX - box.left, e.clientY - box.top); if (mark) show(cloth.marks.indexOf(mark)); else setAt(null); };
    const key = (e: KeyboardEvent) => {
        // Used here, so it ends nothing else on the page as well.
        if (e.key === 'Escape' && at !== null) { e.preventDefault(); setAt(null); }
        if (e.key !== 'PageUp' && e.key !== 'PageDown') return;
        e.preventDefault(); show(monthAway(woven, reading, e.key === 'PageUp' ? 1 : -1));
    };
    const mark = at === null ? null : cloth.marks[at] ?? null, words = mark && stitchWords(mark.stitch, woven.currency), above = mark ? mark.y - mark.half > 132 : false;
    const months = cloth.months.map(m => m.month), names = monthNames(months, width), onPaper = monthNames(months, Math.min(width, PAPER));
    const needs = cloth.marks.filter(m => open.includes(m.stitch.id)), marked = new Set(needs.map(m => dateOf(m.stitch).slice(0, 7)));
    // A share of the width, not pixels: paper is narrower than the screen this was measured on.
    const share = (x: number) => `${(x / cloth.width) * 100}%`;
    const picture = { 'aria-hidden': true, width: '100%', height: cloth.height, viewBox: `0 0 ${cloth.width} ${cloth.height}`, preserveAspectRatio: 'none', fill: 'none' } as const;

    const colours = <ul aria-label="Thread colours" className="flex flex-wrap gap-x-3.5 gap-y-1 text-note text-[var(--muted-strong)] sm:hidden">{woven.groups.map(g => <li key={g.name} className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-md" style={{ background: colour(g.thread) }} />{g.name}</li>)}</ul>;

    return <figure className={`relative isolate m-0 min-w-0 ${className}`}>
        {/* How to read it, and on a phone what each colour is: before the picture. */}
        {how ? <p className="text-[14px] leading-snug text-[var(--muted)] sm:text-[15px]">{how}</p> : null}
        {legend ? <div className="mb-2 mt-1.5 sm:mb-0">{colours}</div> : null}
        <div className="relative flex gap-4">
            <div aria-hidden="true" className="relative mt-7 hidden w-32 shrink-0 text-note leading-4 text-[var(--muted)] sm:block">
                {cloth.groups.map(g => <span key={g.name} title={g.name} data-of={g.name} data-kind={g.thread} className="absolute inset-x-0 flex -translate-y-1/2 items-center justify-end gap-2" style={{ top: g.y }}><span className="truncate">{g.name}</span><span className="h-3 w-1 shrink-0 rounded-md" style={{ background: colour(g.thread) }} /></span>)}
            </div>
            <div className="min-w-0 flex-1">
                <div aria-hidden="true" className="pointer-events-none relative text-note text-[var(--muted)]" style={{ height: MONTHS }}>{cloth.months.map((m, i) => <span key={m.month} className="absolute text-center" style={{ left: share(m.x), width: share(m.width) }}><span className={`${marked.has(m.month) ? 'rounded-md bg-[var(--need)] px-1.5 py-0.5 font-semibold text-[var(--on-need)] ring-1 ring-[var(--need-edge)] ' : ''}print:hidden`}>{names[i].text}</span><span className={`hidden ${marked.has(m.month) ? 'font-bold text-[var(--ink)] ' : ''}print:inline`}>{onPaper[i].text}</span></span>)}</div>
                <div ref={frame} data-cloth="" className="relative" style={{ height: cloth.height }} onPointerMove={point} onPointerDown={point} onPointerLeave={e => { if (e.pointerType === 'mouse') setAt(null); }}>
                    <p id={about} className="sr-only">{clothSummary(woven)} Arrow keys move one record at a time, Page Up and Page Down one month.</p>
                    <input type="range" min={1} max={last + 1} value={reading + 1} aria-label="Every payment and receipt, by date" aria-valuetext={spoken(woven.stitches[reading], woven.currency)} aria-describedby={about}
                        onChange={e => show(Number(e.target.value) - 1)} onFocus={() => setAt(reading)} onBlur={() => setAt(null)} onKeyDown={key} className="peer pointer-events-none absolute inset-0 size-full opacity-0" />
                    <span aria-hidden="true" className="pointer-events-none absolute -inset-1.5 rounded-lg peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--brand)]" />
                    <svg {...picture} className="absolute inset-0"><path d={cloth.warp} stroke="var(--warp)" strokeWidth={cloth.pitch * 0.4} /></svg>
                    <svg {...picture} className="absolute inset-0">
                        {cloth.strands.map(s => <path key={`${s.thread}${s.look}`} d={s.d} stroke={colour(s.thread)} strokeWidth={cloth.pitch * LOOK[s.look][0]} opacity={LOOK[s.look][1]} />)}
                    </svg>
                    {/* What is open lies on a yellow disc, drawn once more in dark, so it is found among the hundreds that are fine. */}
                    {needs.length ? <svg {...picture} className="pointer-events-none absolute inset-0 overflow-visible">
                        {needs.map(m => { const { x, y, r } = discOf(m); return <g key={m.stitch.id}><circle cx={x} cy={y} r={r} fill="var(--need)" stroke="var(--need-edge)" strokeWidth={2} className="print:fill-none print:stroke-[var(--ink)] forced-colors:stroke-[var(--ink)]" />
                            {strandsOf([m]).map(s => <path key={`${s.thread}${s.look}`} d={s.d} stroke="var(--on-need)" strokeWidth={cloth.pitch * LOOK[s.look][0]} opacity={LOOK[s.look][1]} className="print:hidden" />)}</g>; })}
                    </svg> : null}
                    {mark ? <svg {...picture} className="pointer-events-none absolute inset-0 overflow-visible"><path d={outline(mark)} stroke="var(--ink)" strokeWidth={1.5} strokeLinejoin="round" /></svg> : null}
                    {mark && words ? <div aria-hidden="true" className="pointer-events-none absolute z-10 w-[288px] -translate-x-1/2 rounded-xl bg-[var(--tone-section)] px-3.5 py-2.5 text-note leading-snug text-[var(--muted-strong)] shadow-[var(--shadow-raise)] ring-1 ring-[var(--border-strong)]"
                        style={{ left: Math.min(Math.max(mark.x, 144), Math.max(144, width - 144)), ...(above ? { bottom: cloth.height - mark.y + mark.half + 12 } : { top: mark.y + mark.half + 12 }) }}>
                        <p className="font-semibold text-[var(--ink)]">{words.payee}</p>
                        {words.sides.map((s, i) => <p key={i} className="tabular-nums">{s}</p>)}
                        <p className="mt-1.5 flex items-start gap-2"><Stitch kind={mark.stitch.kind} size={18} thread={mark.stitch.thread} /><span><b className="text-[var(--ink)]">{words.kind}.</b> {words.detail}</span></p>
                    </div> : null}
                </div>
            </div>
        </div>
        {legend ? <figcaption className="mt-4 sm:mt-5 sm:pl-32">{legend}</figcaption> : <figcaption className="mt-4 text-note text-[var(--muted-strong)]">
            {colours}<ul aria-label="What each stitch means" className="mt-3 flex flex-wrap gap-x-5 gap-y-2 sm:mt-0">{STITCH_KINDS.filter(k => woven.counts[k] && !(k === 'dates' && woven.counts.agrees)).map(k => <li key={k} className="flex items-center gap-2"><Stitch kind={k} />{k === 'agrees' || k === 'dates' ? <span>On both sides <b className="tabular-nums text-[var(--ink)]">{woven.counts.agrees + woven.counts.dates}</b>{woven.counts.dates ? `, ${woven.counts.dates} of them on different dates` : ''}</span> : <>{KIND[k].title} <b className="tabular-nums text-[var(--ink)]">{woven.counts[k]}</b>{k === 'drafted' ? byEntries(woven) : ''}</>}</li>)}</ul>
        </figcaption>}
    </figure>;
}
