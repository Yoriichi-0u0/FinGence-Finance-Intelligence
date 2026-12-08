'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { threadThrough, type Box } from '@/lib/woven/thread';

/**
 * A page held together by one thread: from `[data-cloth]` to the `[data-knot]` beside each heading. It is pale where you have
 * not been and pulled tight as far as you have read, so it only ever moves as you go on.
 */
export function PageThread({ children, className = '' }: { children: ReactNode; className?: string }) {
    const root = useRef<HTMLDivElement>(null), [pieces, setPieces] = useState<string[]>([]), [read, setRead] = useState(0);
    useLayoutEffect(() => {
        const page = root.current;
        if (!page) return;
        const cloth = page.querySelector('[data-cloth]'), knots = [...page.querySelectorAll<HTMLElement>('[data-knot]')];
        if (!cloth || !knots.length) return;
        const draw = () => {
            const origin = page.getBoundingClientRect(), place = (e: Element): Box => { const r = e.getBoundingClientRect(); return { left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top }; };
            setPieces(threadThrough(place(cloth), knots.map(k => {
                const knot = place(k), part = k.closest('section'), before = part?.previousElementSibling, words = part?.querySelector('h2');
                return { knot, above: before ? place(before).bottom : knot.top, gutter: !!words && place(words).left - knot.right > 40 };
            })));
        };
        draw();
        const size = new ResizeObserver(draw);
        size.observe(page);
        // A part is being read once its stitch is in the upper two thirds of the window, and the last one at the end of the page.
        const seen = new IntersectionObserver(entries => {
            const passed = entries.filter(e => e.isIntersecting || e.boundingClientRect.top < 0).map(e => knots.indexOf(e.target as HTMLElement) + 1);
            if (passed.length) setRead(r => Math.max(r, ...passed));
        }, { rootMargin: '0px 0px -30% 0px' });
        for (const e of knots) seen.observe(e);
        const end = new IntersectionObserver(([e]) => { if (e.isIntersecting) setRead(knots.length); });
        if (page.lastElementChild) end.observe(page.lastElementChild);
        return () => { size.disconnect(); seen.disconnect(); end.disconnect(); };
    }, []);
    return <div ref={root} className={`relative ${className}`}>
        <svg aria-hidden="true" fill="none" stroke="var(--brand)" strokeWidth={2.5} strokeLinecap="round" className="pointer-events-none absolute inset-0 size-full overflow-visible print:hidden">
            {pieces.map((d, i) => d ? <g key={i}>
                <path d={d} opacity={0.28} />
                <path d={d} pathLength={1} strokeDasharray="1 1" strokeDashoffset={i < read ? 0 : 1} opacity={i < read ? 1 : 0} className="transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none" />
            </g> : null)}
        </svg>
        {children}
    </div>;
}
