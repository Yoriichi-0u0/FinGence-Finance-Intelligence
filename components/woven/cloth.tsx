'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { DROP, hang, layOut, outline, stitchAt, type Strand } from '@/lib/woven/layout';
import { KIND, monthAway, STITCH_KINDS, type Woven } from '@/lib/woven/stitches';
import { clothSummary, monthNames, spoken, stitchWords } from '@/lib/woven/words';
import { Stitch } from './stitch';

export const colour = (thread: number) => `var(--thread-${thread + 1})`;
/** Share of the thread spacing a thread fills, and how solid it is. */
export const LOOK: Record<Strand['look'], [number, number]> = { strong: [0.76, 1], soft: [0.76, 0.86], draft: [0.5, 0.8], faint: [0.76, 0.35] };
/** The narrowest cloth with its list beside the tags, the room that list takes, and the width of the cloth on an A4 page. */
const BESIDE = 700, LIST = 338, PAPER = 560;
/** The room for the month names over the cloth, and how far the loom goes on under it. */
const MONTHS = 28, UNDER = 30;

/** What hangs under the cloth: the open stitches in order of importance, the tag for each, a line for those that do not fit, and what stands beside them. */
export type Hanging = { ids: string[]; tag: (id: string) => ReactNode; more?: (ids: string[]) => ReactNode; beside: ReactNode };

/**
 * The run as woven cloth: every payment and receipt is one stitch, the bank above and the books below, so a gap is
 * something the two sides do not both hold. It is drawn as SVG in the theme's own colours, so dark mode and paper follow, and on a
 * screen it hangs on a dark loom as wide as the page (`on-loom` in app/globals.css), where the threads are bright.
 * Point at a stitch, tap it, or move through them with the keyboard to read both records.
 */
export function Cloth({ woven, hang: hanging, still = false, className = '' }: { woven: Woven; hang?: Hanging; still?: boolean; className?: string }) {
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
        if (e.key === 'Escape') setAt(null);
        if (e.key !== 'PageUp' && e.key !== 'PageDown') return;
        e.preventDefault(); show(monthAway(woven, reading, e.key === 'PageUp' ? 1 : -1));
    };
    const mark = at === null ? null : cloth.marks[at] ?? null, words = mark && stitchWords(mark.stitch, woven.currency), above = mark ? mark.y - mark.half > 132 : false;
    const months = cloth.months.map(m => m.month), names = monthNames(months, width), onPaper = monthNames(months, Math.min(width, PAPER)), beside = width >= BESIDE, hung = hanging ? hang(cloth, hanging.ids, beside ? LIST : 0) : [], left = hanging?.ids.filter(id => !hung.some(t => t.id === id)) ?? [];
    // A share of the width, not pixels: paper is narrower than the screen this was measured on.
    const share = (x: number) => `${(x / cloth.width) * 100}%`;
    const picture = { 'aria-hidden': true, width: '100%', height: cloth.height, viewBox: `0 0 ${cloth.width} ${cloth.height}`, preserveAspectRatio: 'none', fill: 'none' } as const;

    return <figure className={`m-0 min-w-0 ${className}`}>
        <ul aria-label="Thread colours" className="on-loom wide-ground flex flex-wrap gap-x-4 gap-y-1.5 pb-4 pt-10 text-[13px] text-[var(--muted-strong)] [--ground:var(--loom)] sm:hidden">{woven.groups.map(g => <li key={g.name} className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: colour(g.thread) }} />{g.name}</li>)}</ul>
        <div className="relative isolate flex gap-4 sm:mt-12 print:mt-0">
            <span aria-hidden="true" data-loom="" className="wide-ground pointer-events-none absolute! inset-x-0 top-0 -z-10 h-[var(--loom-height)] [--ground:var(--loom)] sm:-top-12 sm:h-[calc(var(--loom-height)+3rem)] print:hidden" style={{ '--loom-height': `${MONTHS + cloth.height + UNDER}px` } as CSSProperties} />
            <div aria-hidden="true" className="on-loom relative mt-7 hidden w-28 shrink-0 text-[13px] leading-4 text-[var(--muted)] sm:block">
                {cloth.groups.map(g => <span key={g.name} title={g.name} className="absolute inset-x-0 flex -translate-y-1/2 items-center justify-end gap-2" style={{ top: g.y }}><span className="truncate">{g.name}</span><span className="h-3 w-1 shrink-0 rounded-full" style={{ background: colour(g.thread) }} /></span>)}
            </div>
            <div className="min-w-0 flex-1">
                <div aria-hidden="true" className="on-loom relative h-7 text-[13px] text-[var(--muted)]">{cloth.months.map((m, i) => <span key={m.month} className="absolute text-center" style={{ left: `${(m.x / cloth.width) * 100}%`, width: `${(m.width / cloth.width) * 100}%` }}><span className="print:hidden">{names[i].text}</span><span className="hidden print:inline">{onPaper[i].text}</span></span>)}</div>
                <div ref={frame} data-cloth="" className="relative" style={{ height: cloth.height }} onPointerMove={point} onPointerDown={point} onPointerLeave={e => { if (e.pointerType === 'mouse') setAt(null); }}>
                    <p id={about} className="sr-only">{clothSummary(woven)} Arrow keys move one record at a time, Page Up and Page Down one month.</p>
                    <input type="range" min={1} max={last + 1} value={reading + 1} aria-label="Every payment and receipt, by date" aria-valuetext={spoken(woven.stitches[reading], woven.currency)} aria-describedby={about}
                        onChange={e => show(Number(e.target.value) - 1)} onFocus={() => setAt(reading)} onBlur={() => setAt(null)} onKeyDown={key} className="peer pointer-events-none absolute inset-0 size-full opacity-0" />
                    <span aria-hidden="true" className="on-loom pointer-events-none absolute -inset-1.5 rounded-lg peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--brand)]" />
                    <svg {...picture} className="on-loom absolute inset-0"><path d={cloth.warp} stroke="var(--warp)" strokeWidth={cloth.pitch * 0.4} /></svg>
                    <svg {...picture} className={`on-loom absolute inset-0 ${still ? '' : 'weave-in'}`}>
                        {cloth.strands.map(s => <path key={`${s.thread}${s.look}`} d={s.d} stroke={colour(s.thread)} strokeWidth={cloth.pitch * LOOK[s.look][0]} opacity={LOOK[s.look][1]} />)}
                    </svg>
                    {hung.length ? <svg {...picture} className={`pointer-events-none absolute inset-0 z-[2] overflow-visible ${still ? '' : 'hang-in'}`}>
                        {hung.map(t => <g key={t.id} stroke="var(--need)" strokeWidth={2.6} className="print:stroke-[var(--ink)] forced-colors:stroke-[var(--ink)]"><path d={t.string} stroke="var(--on-need)" strokeWidth={6} /><path d={t.string} /><circle cx={t.ring.x} cy={t.ring.y} r={t.ring.r} /></g>)}
                    </svg> : null}
                    {mark ? <svg {...picture} className="on-loom pointer-events-none absolute inset-0 overflow-visible"><path d={outline(mark)} stroke="var(--ink)" strokeWidth={1.5} strokeLinejoin="round" /></svg> : null}
                    {mark && words ? <div aria-hidden="true" className="pointer-events-none absolute z-10 w-[288px] -translate-x-1/2 rounded-xl bg-[var(--surface)] px-3.5 py-2.5 text-[13px] leading-snug text-[var(--muted-strong)] shadow-[var(--shadow-raise)] ring-1 ring-[var(--border)]"
                        style={{ left: Math.min(Math.max(mark.x, 144), Math.max(144, width - 144)), ...(above ? { bottom: cloth.height - mark.y + mark.half + 12 } : { top: mark.y + mark.half + 12 }) }}>
                        <p className="font-semibold text-[var(--ink)]">{words.payee}</p>
                        {words.sides.map((s, i) => <p key={i} className="tabular-nums">{s}</p>)}
                        <p className="mt-1.5 flex items-start gap-2"><Stitch kind={mark.stitch.kind} size={18} thread={mark.stitch.thread} /><span><b className="text-[var(--ink)]">{words.kind}.</b> {words.detail}</span></p>
                    </div> : null}
                </div>
                {hanging ? <div className="grid">
                    {/* Each tag keeps its place by its margin, so the row is as tall as its tallest tag and nothing under it can be covered.
                        On paper the list goes under the tags, because beside them it would be too narrow to read, and no tag is cut by a page break. */}
                    {hung.length ? <div className={`pointer-events-none z-[1] col-start-1 min-w-0 print:break-inside-avoid ${still ? '' : 'hang-in'} ${beside ? 'row-start-1' : ''}`} style={{ paddingTop: DROP }}>
                        <ul aria-label="Needs you" className="flex items-start">{hung.map((t, i) => <li key={t.id} className="pointer-events-auto shrink-0" style={{ width: share(t.width), marginLeft: share(t.left - (i ? hung[i - 1].left + hung[i - 1].width : 0)) }}>{hanging.tag(t.id)}</li>)}</ul>
                        {left.length ? <div className="pointer-events-auto" style={{ marginLeft: beside ? share(LIST) : 0 }}>{hanging.more?.(left)}</div> : null}
                    </div> : null}
                    <div className={`col-start-1 min-w-0 ${beside ? 'row-start-1 print:row-start-auto print:w-auto!' : ''}`} style={beside && hung.length ? { width: share(LIST - 26) } : undefined}>{hanging.beside}</div>
                </div> : null}
            </div>
        </div>
        {hanging ? null : <figcaption className="mt-4 text-[13px] text-[var(--muted-strong)]">
            <ul aria-label="What each stitch means" className="flex flex-wrap gap-x-5 gap-y-2">{STITCH_KINDS.filter(k => woven.counts[k]).map(k => <li key={k} className="flex items-center gap-2"><Stitch kind={k} />{KIND[k].title} <b className="tabular-nums text-[var(--ink)]">{woven.counts[k]}</b></li>)}</ul>
        </figcaption>}
    </figure>;
}
