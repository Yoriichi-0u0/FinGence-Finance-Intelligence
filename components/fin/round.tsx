'use client';
/**
 * Fin leads someone round: to each thing that needs them, one after the other, also on another page. Nothing moves until they ask for it.
 * Fin then stands on the card, its sentence and the buttons stand in the page above it, so nothing is ever covered, and the order is right
 * for a keyboard and a screen reader. Fin only points: every step that changes something keeps its own button, on the card.
 */
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { button, primaryButton } from '@/components/demo/shared';
import type { Stop } from '@/lib/fin/guide';
import { endsRound, LEADS, nextOf, placeOf, scrollFor, standOf, wayTo, type Spot } from '@/lib/fin/round';
import { useFace, useFin } from './fin';
import { AssistantFace, AssistantLook, type FinMood } from './mascot';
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

/** What Fin can stand at on the page that is open. */
const shown = new Map<string, number>(), listeners = new Set<() => void>();
let changes = 0;
const count = (at: string, by: number) => { shown.set(at, (shown.get(at) ?? 0) + by); changes++; for (const tell of listeners) tell(); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
const has = (at: string | null) => !!at && !!shown.get(at);
function useShown(at: string) { useEffect(() => { count(at, 1); return () => count(at, -1); }, [at]); }

export function RoundProvider({ children }: { children: ReactNode }) {
    const { stops, known } = useStops(), page = usePathname(), router = useRouter(), [leads, setLed] = useState<{ stop: Stop; on: string; passed: string[] } | null>(null);
    // Another period or another morning is on screen now, so what Fin stood at is not there any more: the round has ended by itself.
    const stands = leads && standOf(leads.stop, stops, known), led = stands === 'AWAY' ? null : leads;
    if (stands === 'AWAY') setLed(null);
    const to = useCallback((stop: Stop | null, passed: string[]) => {
        leave(page);
        // A page that shows it already needs no other page.
        const on = stop && !has(stop.at) ? stop.page : page;
        setLed(stop ? { stop, on, passed: [...passed, stop.key] } : null);
        if (on !== page) router.push(on);
    }, [page, router]);
    // Someone who goes elsewhere by themself has ended the round: Fin does not wait on a page nobody is on.
    const wanted = led?.on, came = useRef(false);
    useEffect(() => { if (!wanted) { came.current = false; return; } if (page === wanted) came.current = true; else if (came.current) { came.current = false; setLed(null); } }, [page, wanted]);
    const value = useMemo((): Round => {
        const passed = led?.passed ?? [], next = nextOf(stops, passed), here = led && stops.find(s => s.key === led.stop.key), go = (stop: Stop | null, been: string[]) => { came.current = false; to(stop, been); };
        return { stops, now: led && { ...(here ?? led.stop), on: led.on }, over: stands === 'OVER', taken: !!here && here.why !== led.stop.why, next, place: placeOf(stops, passed), start: () => go(stops[0] ?? null, []), goOn: () => go(next, passed),
            end: () => { go(null, []); requestAnimationFrame(() => (document.querySelector<HTMLElement>('[data-fin-offer]') ?? document.getElementById('ask-fin'))?.focus({ preventScroll: true })); } };
    }, [stops, led, stands, to]);
    const { end } = value, out = !!led;
    useEffect(() => {
        if (!out) return;
        const key = (e: KeyboardEvent) => {
            const at = document.activeElement, on = (what: string) => !!at?.closest(what);
            if (endsRound({ key: e.key, handled: e.defaultPrevented, typing: e.isComposing || on('input:not([type=checkbox], [type=radio], [type=button]), textarea, select, [contenteditable]'), inWindow: on('dialog, [popover]'), windowOpen: !!document.querySelector('dialog[open]'), onNothing: !at || at === document.body })) end();
        };
        window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
    }, [out, end]);
    return <RoundContext.Provider value={value}>{children}</RoundContext.Provider>;
}

/** Fin, standing on the top edge of what it means. Put it right before the card; it takes no room while Fin is elsewhere. */
export function FinStands({ at, className = '' }: { at: string; className?: string }) {
    const round = useRound(), page = usePathname();
    useShown(at);
    return round?.now?.at === at && round.now.on === page ? <Standing key={round.now.key} round={round} className={className} /> : null;
}
const SIZE = 54;
/** Into view, if it is not: the card and not only Fin, with the sentence that stands above it. */
function bring(el: Element, calm: boolean) {
    const by = scrollFor(el.getBoundingClientRect(), new DOMMatrixReadOnly(getComputedStyle(el).transform).m42, document.querySelector(`[${LEADS}]`)?.getBoundingClientRect().top ?? null, window.innerHeight);
    if (by !== null) window.scrollTo({ top: Math.max(0, window.scrollY + by), behavior: calm ? 'instant' : 'smooth' });
}
function Standing({ round, className }: { round: Round; className: string }) {
    const me = useRef<HTMLDivElement>(null), page = usePathname(), here = useRef(page), { character } = useContext(AssistantLook), reads = useFace() === 'reading', [walks, setWalks] = useState(false);
    useLayoutEffect(() => {
        const el = me.current, card = el?.parentElement;
        if (!el || !card) return;
        const calm = still();
        bring(el, calm);
        if (calm || !character) return;
        const stand = centre(el), edge = card.getBoundingClientRect(), button = document.getElementById('ask-fin');
        const from = last?.page === here.current ? { x: last.spot.x, y: last.spot.y - window.scrollY } : button ? centre(button) : null;
        const way = from && wayTo({ x: from.x - stand.x, y: from.y - stand.y }, { left: Math.max(0, stand.x - edge.left - SIZE / 2), right: Math.max(0, edge.right - stand.x - SIZE / 2) });
        if (!way) return;
        const walk = el.animate(way.frames.map(f => ({ transform: `translate(${f.x}px, ${f.y}px)`, offset: f.at, easing: f.y === 0 && f.x !== 0 ? 'linear' : 'ease-out' })), { duration: way.ms });
        setWalks(true); walk.onfinish = () => setWalks(false);
        return () => { walk.onfinish = null; walk.cancel(); setWalks(false); };
    }, [character]);
    // A page that has just opened is still finding its height, and starts at its top. So Fin looks again until it is still, unless the person moves it.
    useEffect(() => {
        const moves = ['wheel', 'touchmove', 'pointerdown', 'keydown'], again = [350, 900, 1500].map(ms => setTimeout(() => { if (me.current) bring(me.current, still()); }, ms)), stop = () => again.forEach(clearTimeout);
        for (const m of moves) window.addEventListener(m, stop, { passive: true, once: true });
        return () => { stop(); for (const m of moves) window.removeEventListener(m, stop); };
    }, []);
    return <div ref={me} data-fin-here="" className={`pointer-events-none relative z-[4] -mb-[3px] w-fit print:hidden ${className}`}><Pet size={SIZE} mood={reads ? 'reading' : round.over ? 'happy' : round.taken ? 'petted' : 'idle'} walks={walks} /></div>;
}

/** Fin itself, to touch: it is pleased for a moment, and nothing else happens. */
function Pet({ size, mood, walks }: { size: number; mood: FinMood; walks: boolean }) {
    const fin = useFin(), [touched, setTouched] = useState(0), { character } = useContext(AssistantLook);
    useEffect(() => { if (!touched) return; const t = setTimeout(() => setTouched(0), 1600); return () => clearTimeout(t); }, [touched]);
    if (!character) return <AssistantFace size={size} />;
    return <button type="button" aria-label={`Pat ${fin?.name ?? 'Fin'}`} onClick={() => setTouched(n => n + 1)} className="pointer-events-auto block rounded-2xl"><AssistantFace key={touched} size={size} mood={touched ? 'petted' : mood} walks={walks} onBand /></button>;
}

/** What Fin says at one of these stops, with the way on. It stands above them in the page. */
export function FinSays({ at, as: As = 'div', tail = '', className = '' }: { at: string[] | null; /** Where its tail points down to Fin, or `hidden`. */ tail?: string; /** Between cards that are a list, it is one of its items. */ as?: 'div' | 'li'; className?: string }) {
    const round = useRound(), fin = useFin(), box = useRef<HTMLDivElement>(null), page = usePathname(), now = round?.now, key = now && now.on === page && (!at || (now.at && at.includes(now.at))) ? now.key : null;
    useEffect(() => { if (key) box.current?.focus({ preventScroll: true }); }, [key]);
    if (!round || !now || !key) return null;
    const { next, over, place } = round;
    return <As className={className}><div ref={box} role="group" aria-label={`${fin?.name ?? 'Fin'} shows you round`} tabIndex={-1} {...{ [LEADS]: '' }}
        className="rounded-2xl border-2 border-[var(--brand-line)] bg-[var(--surface)] relative px-4 py-3.5 text-[var(--ink)] outline-none print:hidden sm:px-5">
        {/* In blocks, as Fin is. */}
        <svg aria-hidden="true" width="24" height="14" viewBox="0 0 12 7" shapeRendering="crispEdges" className={`absolute left-7 top-[calc(100%-1px)] ${tail}`}><path fill="var(--brand-line)" d="M0 0h12v2h-2v2h-2v2h-4v-2h-2v-2h-2z" /><path fill="var(--surface)" d="M1 -1h10v2h-2v2h-2v2h-2v-2h-2v-2h-2z" /></svg>
        <div aria-live="polite"><p className="text-pretty text-[17px] font-semibold leading-snug">{over ? `${now.kind === 'BEGIN' ? 'Your documents are read' : 'That one is looked after'}${next ? '. Shall we go on?' : now.kind === 'BEGIN' ? '.' : ', and it was the last.'}` : now.say}</p>
            {!over && now.why ? <p className="mt-1 text-pretty text-[14px] leading-snug text-[var(--muted)]">{now.why}</p> : null}</div>
        <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-2">
            {next ? <button type="button" onClick={round.goOn} className={primaryButton}>{/* Beside a card, the next stop's own word would read as if it were about this one. */}Next<span className="sr-only">: {next.go}</span><ArrowRight aria-hidden="true" size={16} /></button> : null}
            <button type="button" onClick={round.end} className={button}>{/* Never "Done": beside a payment that would read as the payment being done. */}{next ? 'Stop here' : 'Close'}</button>
            {!over && place.of > 1 ? <span className="ml-auto text-[14px] tabular-nums text-[var(--muted)]">{place.at} of {place.of}</span> : null}
        </div>
    </div></As>;
}

/** A stop with nothing beside it: what Fin says, and Fin under it on the edge of what comes next in the page. */
export function FinStop({ at, edge = true, className = '' }: { at: string; /** Whether a card with an edge comes next, or only words. */ edge?: boolean; className?: string }) {
    return <><FinSays at={[at]} className={`mb-4 max-w-[44rem] ${className}`} /><FinStands at={at} className={edge ? 'ml-3' : 'ml-3 mb-2!'} /></>;
}

/** Where no card stands for the stop, Fin stands under the page's own heading: for a whole page, and for what the page does not show after all. */
export function FinHere() {
    const round = useRound(), page = usePathname(), now = round?.now, [waited, setWaited] = useState<string | null>(null), seen = useSyncExternalStore(subscribe, () => changes, () => 0);
    const key = now?.on === page ? now.key : null, at = now?.at ?? null;
    // A page still being drawn may show the card in a moment.
    useEffect(() => { if (!key) return; const t = setTimeout(() => setWaited(key), at ? 700 : 0); return () => clearTimeout(t); }, [key, at]);
    return round && key && waited === key && seen >= 0 && !has(at) ? <div className="-mt-3 mb-8 print:hidden"><Standing key={key} round={round} className="ml-3" /><FinSays at={null} tail="hidden" className="max-w-[44rem]" /></div> : null;
}

/** Fin's own offer, where it already stands: one button, and nothing moves before it is pressed. Not in quiet mode, unless `always`. */
export function FinOffer({ always = false, onStart, className = '' }: { always?: boolean; onStart?: () => void; className?: string }) {
    const round = useRound(), fin = useFin(), first = round?.stops[0];
    if (!round || round.now || !first || (!always && (fin?.prefs.quiet || first.kind === 'BEGIN'))) return null;
    return <button type="button" data-fin-offer="" onClick={() => { onStart?.(); round.start(); }} className={`${button} print:hidden ${className}`}>{first.go}<ArrowRight aria-hidden="true" size={16} /></button>;
}
