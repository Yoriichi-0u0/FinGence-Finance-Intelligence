'use client';
/**
 * Fin leads someone round: to each thing that needs them, one after the other, also on another page. Nothing moves until they ask for it.
 * Fin then stands on the card, its sentence and the buttons stand in the page above it, so nothing is ever covered, and the order is right
 * for a keyboard and a screen reader. Fin only points: every step that changes something keeps its own button, on the card.
 */
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { button, primaryButton } from '@/components/demo/shared';
import { after, wayTo, type Spot, type Stop } from '@/lib/fin/round';
import { useFin, useFinOpen } from './fin';
import { AssistantFace, AssistantLook } from './mascot';
import { RoundContext, useRound, type Round } from './round-context';
import { useStops } from './stops';

/** Where Fin was last seen: on the page (from its top, so scrolling does not matter), and on which. */
let last: { page: string; spot: Spot } | null = null;
const centre = (el: Element): Spot => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom }; };
function leave(page: string) {
    const from = document.querySelector('[data-fin-here]') ?? document.querySelector('[data-fin-home]');
    last = from && from.getClientRects().length ? { page, spot: { x: centre(from).x, y: centre(from).y + window.scrollY } } : null;
}
const STILL = '(prefers-reduced-motion: reduce)';
const still = () => window.matchMedia(STILL).matches || document.documentElement.dataset.assistantMotion === 'off';

export function RoundProvider({ children }: { children: ReactNode }) {
    const stops = useStops(), page = usePathname(), router = useRouter(), [at, setAt] = useState<{ stop: Stop; was: number } | null>(null);
    const i = at ? stops.findIndex(s => s.key === at.stop.key) : -1, over = !!at && i < 0, now = at ? stops[i] ?? at.stop : null, next = at ? after(stops, at.stop.key, at.was) : stops[0] ?? null;
    const to = useCallback((stop: Stop | null) => {
        leave(page);
        setAt(stop ? { stop, was: stops.indexOf(stop) } : null);
        if (stop && stop.page !== page) router.push(stop.page);
    }, [page, router, stops]);
    // Someone who goes elsewhere by themself has ended the round: Fin does not wait on a page nobody is on.
    const wanted = now?.page, came = useRef(false);
    useEffect(() => { if (!wanted) { came.current = false; return; } if (page === wanted) came.current = true; else if (came.current) { came.current = false; setAt(null); } }, [page, wanted]);
    const value = useMemo((): Round => ({ stops, now, over, next, count: i, start: () => to(stops[0] ?? null), goOn: () => { came.current = false; to(next); }, end: () => { to(null); requestAnimationFrame(() => (document.querySelector<HTMLElement>('[data-fin-offer]') ?? document.getElementById('ask-fin'))?.focus({ preventScroll: true })); } }), [stops, now, over, next, i, to]);
    return <RoundContext.Provider value={value}>{children}</RoundContext.Provider>;
}

/** Fin, standing on the top edge of what it means. Put it right before the card; it takes no room while Fin is elsewhere. */
export function FinStands({ at, className = '' }: { at: string; className?: string }) {
    const round = useRound();
    return round?.now?.at === at ? <Standing key={at} over={round.over} className={className} /> : null;
}
const SIZE = 54;
function Standing({ over, className }: { over: boolean; className: string }) {
    const me = useRef<HTMLDivElement>(null), page = usePathname(), here = useRef(page), { character } = useContext(AssistantLook), [walks, setWalks] = useState(false);
    useLayoutEffect(() => {
        const el = me.current, card = el?.parentElement;
        if (!el || !card) return;
        // The card, not only Fin, is what one should see. The sentence stands above it and is in view with it.
        const says = document.querySelector('[data-fin-says]')?.getBoundingClientRect(), top = says?.top ?? el.getBoundingClientRect().top, bottom = el.getBoundingClientRect().bottom + 180, calm = still();
        if (top < 90 || bottom > window.innerHeight - 90) window.scrollBy({ top: top - 104, behavior: calm ? 'instant' : 'smooth' });
        if (calm || !character) return;
        const stand = centre(el), edge = card.getBoundingClientRect(), button = document.getElementById('ask-fin');
        const from = last?.page === here.current ? { x: last.spot.x, y: last.spot.y - window.scrollY } : button ? centre(button) : null;
        const way = from && wayTo({ x: from.x - stand.x, y: from.y - stand.y }, { left: Math.max(0, stand.x - edge.left - SIZE / 2), right: Math.max(0, edge.right - stand.x - SIZE / 2) });
        if (!way) return;
        const walk = el.animate(way.frames.map(f => ({ transform: `translate(${f.x}px, ${f.y}px)`, offset: f.at, easing: f.y === 0 && f.x !== 0 ? 'linear' : 'ease-out' })), { duration: way.ms });
        setWalks(true); walk.onfinish = () => setWalks(false);
        return () => { walk.onfinish = null; walk.cancel(); };
    }, [character]);
    return <div ref={me} data-fin-here="" className={`pointer-events-none relative z-[4] -mb-[3px] w-fit print:hidden ${className}`}><Pet size={SIZE} over={over} walks={walks} /></div>;
}

/** Fin itself, to touch: it is pleased for a moment, and nothing else happens. */
export function Pet({ size, over = false, walks = false, className = '' }: { size: number; over?: boolean; walks?: boolean; className?: string }) {
    const fin = useFin(), [touched, setTouched] = useState(0), { character } = useContext(AssistantLook);
    useEffect(() => { if (!touched) return; const t = setTimeout(() => setTouched(0), 1600); return () => clearTimeout(t); }, [touched]);
    if (!character) return <AssistantFace size={size} className={className} />;
    return <button type="button" aria-label={`Pat ${fin?.name ?? 'Fin'}`} onClick={() => setTouched(n => n + 1)} className={`pointer-events-auto block rounded-2xl ${className}`}><AssistantFace key={touched} size={size} mood={touched ? 'petted' : over ? 'happy' : 'idle'} walks={walks} onBand /></button>;
}

/** What Fin says at one of these stops, with the way on. It stands above them in the page. */
export function FinSays({ at, as: As = 'div', tail = '', className = '' }: { at: string[]; /** Where its tail points down to Fin, or `hidden`. */ tail?: string; /** Between cards that are a list, it is one of its items. */ as?: 'div' | 'li'; className?: string }) {
    const round = useRound(), fin = useFin(), box = useRef<HTMLDivElement>(null), now = round?.now, key = now?.at && at.includes(now.at) ? now.key : null;
    useEffect(() => { if (key) box.current?.focus({ preventScroll: true }); }, [key]);
    if (!round || !now || !key) return null;
    const { next, over, count, stops } = round;
    return <As className={className}><div ref={box} role="group" aria-label={`${fin?.name ?? 'Fin'} shows you round`} tabIndex={-1} data-fin-says="" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); round.end(); } }}
        className="rounded-2xl border-2 border-[var(--brand-line)] bg-[var(--surface)] relative px-4 py-3.5 text-[var(--ink)] outline-none print:hidden sm:px-5">
        {/* In blocks, as Fin is. */}
        <svg aria-hidden="true" width="24" height="14" viewBox="0 0 12 7" shapeRendering="crispEdges" className={`absolute left-7 top-[calc(100%-1px)] ${tail}`}><path fill="var(--brand-line)" d="M0 0h12v2h-2v2h-2v2h-4v-2h-2v-2h-2z" /><path fill="var(--surface)" d="M1 -1h10v2h-2v2h-2v2h-2v-2h-2v-2h-2z" /></svg>
        <div aria-live="polite"><p className="text-pretty text-[17px] font-semibold leading-snug">{over ? next ? 'That one is looked after. Shall we go on?' : 'That one is looked after, and it was the last.' : now.say}</p>
            {!over && now.why ? <p className="mt-1 text-pretty text-[14px] leading-snug text-[var(--muted)]">{now.why}</p> : null}</div>
        <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-2">
            {next ? <button type="button" onClick={round.goOn} className={primaryButton}>{next.go}<ArrowRight aria-hidden="true" size={16} /></button> : null}
            <button type="button" onClick={round.end} className={button}>{next ? 'Stop here' : 'Done'}</button>
            {!over && stops.length > 1 ? <span className="ml-auto text-[14px] tabular-nums text-[var(--muted)]">{count + 1} of {stops.length}</span> : null}
        </div>
    </div></As>;
}

/** Fin's own offer, where it already stands: one button, and nothing moves before it is pressed. Not in quiet mode. */
export function FinOffer({ className = '' }: { className?: string }) {
    const round = useRound(), fin = useFin(), { covers } = useFinOpen();
    if (!round || round.now || !round.stops.length || fin?.prefs.quiet || covers) return null;
    return <button type="button" data-fin-offer="" onClick={round.start} className={`${button} print:hidden ${className}`}>{round.stops[0].go}<ArrowRight aria-hidden="true" size={16} /></button>;
}
