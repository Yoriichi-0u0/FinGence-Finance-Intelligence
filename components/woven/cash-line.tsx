'use client';

import { flushSync } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { Cash, Planned, Point } from '@/lib/today';
import { notePlace } from '@/lib/woven/layout';

const TALL = 290, LOW = 230, TOP = 26, FOOT = 30, SIDE = 8;
const amount = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** A step of 1, 2, 2.5 or 5 times a power of ten that gives about three lines. */
const stepFor = (span: number) => { const raw = span / 3 || 1, power = 10 ** Math.floor(Math.log10(raw)); return ([1, 2, 2.5, 5, 10].find(m => m * power >= raw) ?? 10) * power; };

/** Cash as one thread: what the bank held, sewn down to the base, then the plan as loose stitches with the range it usually misses by. */
export function CashLine({ line }: { line: Cash['line'] }) {
    const frame = useRef<HTMLDivElement>(null), id = useId().replace(/:/g, ''), [{ width, tall }, setSize] = useState({ width: 620, tall: 0 }), [at, setAt] = useState<number | null>(null);
    useLayoutEffect(() => {
        const element = frame.current;
        if (!element) return;
        const fit = () => { const box = element.getBoundingClientRect(); setSize({ width: Math.max(240, Math.round(box.width)), tall: Math.round(box.height) }); };
        fit();
        const observer = new ResizeObserver(fit);
        observer.observe(element);
        // On paper it stands under its words, so there it is drawn as low as it may be, before the browser takes the page.
        const paper = () => flushSync(() => setSize(s => ({ ...s, tall: 0 })));
        window.addEventListener('beforeprint', paper); window.addEventListener('afterprint', fit);
        return () => { observer.disconnect(); window.removeEventListener('beforeprint', paper); window.removeEventListener('afterprint', fit); };
    }, []);
    // As on the cloth, a note opened by a finger stays until the next tap, here or anywhere else.
    useEffect(() => {
        const elsewhere = (e: globalThis.PointerEvent) => { if (!frame.current?.contains(e.target as Node)) setAt(null); };
        document.addEventListener('pointerdown', elsewhere);
        return () => document.removeEventListener('pointerdown', elsewhere);
    }, []);
    const LEAST = width < 520 ? LOW : TALL, HEIGHT = Math.max(LEAST, tall), { observed, planned } = line, all: (Point | Planned)[] = [...observed, ...planned], now = observed.length - 1, last = observed[now];
    if (!last) return null;
    const values = all.flatMap(p => [p.value, ...('low' in p ? [p.low ?? p.value, p.high ?? p.value] : [])]), low = Math.min(0, ...values), high = Math.max(0, ...values), span = high - low || 1, step = stepFor(span);
    const x = (i: number) => SIDE + (all.length === 1 ? 0.5 : i / (all.length - 1)) * (width - 2 * SIDE), y = (v: number) => TOP + (1 - (v - low) / span) * (HEIGHT - TOP - FOOT), p = (i: number, v: number) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    const path = observed.map((o, i) => p(i, o.value)).join('L'), ahead = [last, ...planned].map((o, i) => p(now + i, o.value)).join('L'), untested = planned.findIndex(o => o.low === null);
    // A short history tests the first months of the plan only, so the range ends where the tests do.
    const tested = untested < 0 ? planned : planned.slice(0, untested);
    const band = tested.length ? `M${p(now, last.value)}L${tested.map((o, i) => p(now + 1 + i, o.high!)).join('L')}L${tested.map((o, i) => p(now + 1 + i, o.low!)).reverse().join('L')}Z` : '';
    const ticks = Array.from({ length: Math.floor(high / step) - Math.ceil(low / step) + 1 }, (_, i) => (Math.ceil(low / step) + i) * step).filter(Boolean);
    const room = width < 520, named = (o: Point, i: number) => {
        if (line.by === 'day') {
            const [day, month] = o.label.split(' '), months = Math.ceil(all.length / 31);
            return months < 2 ? (i % (room ? 14 : 7) ? null : o.label) : day !== '1' || Math.round(i / 30.4) % Math.ceil(months / (room ? 4 : 8)) ? null : month.slice(0, 3);
        }
        const month = new Date(`1 ${o.label} UTC`).getUTCMonth();
        return month % (all.length <= 8 ? 1 : room ? 6 : 3) ? null : month ? o.label.slice(0, 3) : o.label.slice(-4);
    };
    const what = line.of === 'balance' ? 'Month-end cash' : line.by === 'day' ? 'Running net movement by day' : 'Running net movement by month';
    const point = (e: PointerEvent<HTMLDivElement>) => { const box = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(all.length - 1, Math.round(((e.clientX - box.left - SIDE) / (width - 2 * SIDE)) * (all.length - 1))))); };
    const here = at === null ? null : all[at], plan = at !== null && at > now ? planned[at - now - 1] : null, before = x(now) > 130;

    // Beside its words it is as tall as they are; its drawing lies over the frame and never stretches it.
    return <figure className="m-0 h-full min-w-0">
        <div ref={frame} className="relative h-full touch-pan-y" style={{ minHeight: LEAST }} onPointerMove={point} onPointerDown={point} onPointerLeave={e => { if (e.pointerType === 'mouse') setAt(null); }}>
            <svg role="img" aria-label={`${what} from ${observed[0].label} to ${last.label}, ${amount(last.value)}${planned.length ? `, then planned to ${planned.at(-1)!.label}, ${amount(planned.at(-1)!.value)}` : ''}.`} width="100%" height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} fill="none" className="absolute inset-0 h-full text-note">
                <defs>
                    <pattern id={`${id}sewn`} width="8" height="5" patternUnits="userSpaceOnUse"><path d="M0 2.5H8" stroke="var(--brand)" strokeWidth="1" opacity="0.4" /></pattern>
                    <pattern id={`${id}loose`} width="9" height="5" patternUnits="userSpaceOnUse"><path d="M0 2.5H5" stroke="var(--brand)" strokeWidth="1" opacity="0.5" /></pattern>
                </defs>
                {ticks.map(v => <g key={v}><path d={`M0 ${y(v).toFixed(1)}H${width}`} stroke="var(--border)" /><text x={0} y={y(v) - 6} fill="var(--muted)" stroke="var(--here)" strokeWidth={4} paintOrder="stroke">{v.toLocaleString('en-US').replace('-', '−')}</text></g>)}
                <path d={`M${path}L${p(now, 0)}L${p(0, 0)}Z`} fill={`url(#${id}sewn)`} />
                {band ? [<path key="tint" d={band} fill="var(--brand)" opacity="0.12" />, <path key="loose" d={band} fill={`url(#${id}loose)`} />] : null}
                <path d={`M0 ${y(0).toFixed(1)}H${width}`} stroke="var(--border-strong)" />
                <path d={`M${path}`} stroke="var(--brand)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
                {planned.length ? <><path d={`M${ahead}`} stroke="var(--brand)" strokeWidth={2.5} strokeDasharray="1 6" strokeLinecap="round" />
                    <path d={`M${x(now).toFixed(1)} ${TOP - 14}V${y(0).toFixed(1)}`} stroke="var(--ink)" />
                    {before ? <text x={x(now) - 9} y={TOP - 8} textAnchor="end" fill="var(--ink)" fontWeight={600}>{last.label}</text> : null}<text x={x(now) + 9} y={TOP - 8} fill="var(--muted)">planned</text></> : null}
                <circle cx={x(now)} cy={y(last.value)} r={5.5} fill="var(--brand)" stroke="var(--here)" strokeWidth={2} />
                {all.map((o, i) => { const name = named(o, i); return name ? <text key={i} x={x(i)} y={HEIGHT - 8} textAnchor={i === 0 ? 'start' : i === all.length - 1 ? 'end' : 'middle'} fill="var(--muted)">{name}</text> : null; })}
                {here ? <><path d={`M${x(at!).toFixed(1)} ${TOP}V${HEIGHT - FOOT}`} stroke="var(--border-strong)" /><circle cx={x(at!)} cy={y(here.value)} r={5} fill="var(--here)" stroke="var(--brand)" strokeWidth={2.5} /></> : null}
            </svg>
            {here ? <div aria-hidden="true" className="pointer-events-none absolute top-8 z-10 w-max rounded-xl bg-[var(--surface)] px-3.5 py-2.5 text-note leading-snug text-[var(--muted-strong)] shadow-[var(--shadow-raise)] ring-1 ring-[var(--border)]" style={notePlace(x(at!), width)}>
                <p className="font-semibold text-[var(--ink)]">{here.label}</p>
                <p className="tabular-nums">{plan ? 'Planned' : line.of === 'balance' ? 'Month end' : 'Since the start'} {amount(here.value)}</p>
                {plan && plan.low !== null ? <p className="tabular-nums">Usually within {amount(plan.value - plan.low)}</p> : null}
            </div> : null}
        </div>
    </figure>;
}
