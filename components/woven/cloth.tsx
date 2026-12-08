'use client';

import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { layOut, stitchAt, type Mark, type Strand } from '@/lib/woven/layout';
import { KIND, STITCH_KINDS, type Woven } from '@/lib/woven/stitches';
import { clothSummary, monthNames, stitchWords } from '@/lib/woven/words';
import { Stitch } from './stitch';

const colour = (thread: number) => `var(--thread-${thread + 1})`;
/** Share of the thread spacing a thread fills, and how solid it is. */
const LOOK: Record<Strand['look'], [number, number]> = { strong: [0.76, 1], soft: [0.76, 0.86], draft: [0.5, 0.8], faint: [0.76, 0.35] };

/**
 * The run as woven cloth: every payment and receipt is one stitch, the bank above and the books below, so a gap is
 * something the two sides do not both hold. It is drawn as SVG in the theme's own colours, so dark mode and paper follow.
 * Point at a stitch, or tap it, to read both records.
 */
export function Cloth({ woven, className = '' }: { woven: Woven; className?: string }) {
    const frame = useRef<HTMLDivElement>(null), [width, setWidth] = useState(960), [at, setAt] = useState<Mark | null>(null);
    useEffect(() => {
        const element = frame.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => { setAt(null); setWidth(Math.max(240, Math.round(entry.contentRect.width))); });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    // A finger leaves as soon as it lifts, so after a tap the note stays until the next tap, here or anywhere else.
    useEffect(() => {
        const elsewhere = (e: globalThis.PointerEvent) => { if (!frame.current?.contains(e.target as Node)) setAt(null); };
        document.addEventListener('pointerdown', elsewhere);
        return () => document.removeEventListener('pointerdown', elsewhere);
    }, []);
    const cloth = useMemo(() => layOut(woven, width), [woven, width]);
    const point = (e: PointerEvent<HTMLDivElement>) => { const box = e.currentTarget.getBoundingClientRect(); setAt(stitchAt(cloth, e.clientX - box.left, e.clientY - box.top)); };
    const names = monthNames(cloth.months.map(m => m.month), width), words = at && stitchWords(at.stitch, woven.currency), above = at ? at.y - at.half > 132 : false;
    const picture = { width: '100%', height: cloth.height, viewBox: `0 0 ${cloth.width} ${cloth.height}`, preserveAspectRatio: 'none', fill: 'none' } as const;

    return <figure className={`m-0 min-w-0 ${className}`}>
        <div className="flex gap-4">
            <div aria-hidden="true" className="relative hidden w-28 shrink-0 text-[13px] leading-4 text-[var(--muted)] sm:block">
                {cloth.groups.map(g => <span key={g.name} title={g.name} className="absolute inset-x-0 flex -translate-y-1/2 items-center justify-end gap-2" style={{ top: g.y }}><span className="truncate">{g.name}</span><span className="h-3 w-1 shrink-0 rounded-full" style={{ background: colour(g.thread) }} /></span>)}
            </div>
            <div className="min-w-0 flex-1">
                <div ref={frame} role="img" aria-label={clothSummary(woven)} className="relative" style={{ height: cloth.height }} onPointerMove={point} onPointerDown={point} onPointerLeave={e => { if (e.pointerType === 'mouse') setAt(null); }}>
                    <svg {...picture} className="absolute inset-0"><path d={cloth.warp} stroke="var(--warp)" strokeWidth={cloth.pitch * 0.4} /></svg>
                    <svg {...picture} className="weave-in absolute inset-0">
                        {cloth.strands.map(s => <path key={`${s.thread}${s.look}`} d={s.d} stroke={colour(s.thread)} strokeWidth={cloth.pitch * LOOK[s.look][0]} opacity={LOOK[s.look][1]} />)}
                    </svg>
                    {at ? <svg {...picture} className="pointer-events-none absolute inset-0 overflow-visible"><path d={`M${at.x - at.wide - 5} ${at.y}L${at.x} ${at.y - at.half - 5}L${at.x + at.wide + 5} ${at.y}L${at.x} ${at.y + at.half + 5}Z`} stroke="var(--ink)" strokeWidth={1.5} strokeLinejoin="round" /></svg> : null}
                    {at && words ? <div className="pointer-events-none absolute z-10 w-[288px] -translate-x-1/2 rounded-xl bg-[var(--surface)] px-3.5 py-2.5 text-[13px] leading-snug text-[var(--muted-strong)] shadow-[var(--shadow-raise)] ring-1 ring-[var(--border)]"
                        style={{ left: Math.min(Math.max(at.x, 144), Math.max(144, width - 144)), ...(above ? { bottom: cloth.height - at.y + at.half + 12 } : { top: at.y + at.half + 12 }) }}>
                        <p className="font-semibold text-[var(--ink)]">{words.payee}</p>
                        {words.sides.map((s, i) => <p key={i} className="tabular-nums">{s}</p>)}
                        <p className="mt-1.5 flex items-start gap-2"><Stitch kind={at.stitch.kind} size={18} thread={at.stitch.thread} /><span><b className="text-[var(--ink)]">{words.kind}.</b> {words.detail}</span></p>
                    </div> : null}
                </div>
                <div aria-hidden="true" className="relative mt-2 h-5 text-[13px] text-[var(--muted)]">{cloth.months.map((m, i) => <span key={m.month} className="absolute text-center" style={{ left: `${(m.x / cloth.width) * 100}%`, width: `${(m.width / cloth.width) * 100}%` }}>{names[i].text}</span>)}</div>
            </div>
        </div>
        <figcaption className="mt-4 space-y-3 text-[13px] text-[var(--muted-strong)]">
            <ul aria-label="Thread colours" className="flex flex-wrap gap-x-4 gap-y-1.5 sm:hidden">{woven.groups.map(g => <li key={g.name} className="flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full" style={{ background: colour(g.thread) }} />{g.name}</li>)}</ul>
            <ul aria-label="What each stitch means" className="flex flex-wrap gap-x-5 gap-y-2">{STITCH_KINDS.filter(k => woven.counts[k]).map(k => <li key={k} className="flex items-center gap-2"><Stitch kind={k} />{KIND[k].title} <b className="tabular-nums text-[var(--ink)]">{woven.counts[k]}</b></li>)}</ul>
        </figcaption>
    </figure>;
}
