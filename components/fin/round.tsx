'use client';
/**
 * Fin leads someone round: to each thing that needs them, one after the other, also on another page. Nothing moves until they ask for it.
 * Fin then stands on the card, its sentence and the buttons stand in the page above it, so nothing is ever covered, and the order is right
 * for a keyboard and a screen reader. Fin only points: every step that changes something keeps its own button, on the card.
 */
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { button, primaryButton } from '@/components/demo/shared';
import type { Stop } from '@/lib/fin/guide';
import { ACTS, gladly, scoreOf, sideOf, wayFor, type Act, type Pose, type Score } from '@/lib/fin/moves';
import { endsRound, LEADS, nextOf, placeOf, scrollFor, standOf, type Spot } from '@/lib/fin/round';
import { useFace, useFin } from './fin';
import { AssistantFace, AssistantLook, Dust, Held, type FinMood } from './mascot';
import type { Playing } from './move';
import { RoundContext, useRound, type Round } from './round-context';
import { useStops } from './stops';

const SIZE = 54, /** How far its feet stand from the end of the card, and how far they reach over its edge. */ IN = 12, OVER = 3, /** Longer than the room for it ever takes to close (app/globals.css). After that it is empty and has no height. */ ROOM = 1700;
/** Where Fin was last seen: on which page, and where on it, from its top, so scrolling does not matter. No spot: it was in its button. */
let last: { page: string; spot: Spot | null } | null = null;
/** Until when Fin's picture is still running off a page. There is one Fin, so it comes in after that. */
let away = 0;
const centre = (el: Element): Spot => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom }; };
const STILL = '(prefers-reduced-motion: reduce)';
const still = () => window.matchMedia(STILL).matches || document.documentElement.dataset.assistantMotion === 'off';

type Player = typeof import('./move');
let asked: Promise<Player> | null = null, player: Player | null = null;
/** The player and Anime.js with it, once, when Fin is about to move. Should it not come, Fin is simply there, and the next step asks again. */
const loaded = () => (asked ??= import('./move').then(p => (player = p), e => { asked = null; throw e; }));

/** The stop whose words wait for Fin: they are in the page and can be read and pressed, and open when it lands. */
let awaited: string | null = null;
const hearers = new Set<() => void>(), hear = (tell: () => void) => { hearers.add(tell); return () => { hearers.delete(tell); }; };
const waitFor = (key: string | null) => { if (awaited !== key) { awaited = key; for (const tell of hearers) tell(); } };

/** Keeps where Fin is now, for the way to the next stop. `to`: the page it leaves for, and to which side it runs off. */
function leave(page: string, off: 1 | -1 | null, home: boolean) {
    const out = document.querySelector('[data-fin-here]'), from = out ?? document.querySelector('[data-fin-home]'), seen = !!from?.getClientRects().length;
    last = { page, spot: seen ? { x: centre(from!).x, y: centre(from!).y + window.scrollY } : null };
    if (!player || !seen || still() || !from!.querySelector('.fin-mascot')) return;
    if (off) away = performance.now() + player.leaves(from!, off);
    else if (home && out) { player.leaves(out, null); const root = document.documentElement; root.toggleAttribute('data-fin-back', true); setTimeout(() => root.toggleAttribute('data-fin-back', false), 700); }
}

/** What Fin can stand at on the page that is open. */
const shown = new Map<string, number>(), listeners = new Set<() => void>();
let changes = 0;
const count = (at: string, by: number) => { shown.set(at, (shown.get(at) ?? 0) + by); changes++; for (const tell of listeners) tell(); };
const subscribe = (tell: () => void) => { listeners.add(tell); return () => { listeners.delete(tell); }; };
const has = (at: string | null) => !!at && !!shown.get(at);
function useShown(at: string) { useEffect(() => { count(at, 1); return () => count(at, -1); }, [at]); }

export function RoundProvider({ children }: { children: ReactNode }) {
    const { stops, known } = useStops(), page = usePathname(), router = useRouter(), { character } = useContext(AssistantLook), [leads, setLed] = useState<{ stop: Stop; on: string; passed: string[] } | null>(null);
    // Another period or another morning is on screen now, so what Fin stood at is not there any more: the round has ended by itself.
    const stands = leads && standOf(leads.stop, stops, known), led = stands === 'AWAY' ? null : leads;
    if (stands === 'AWAY') setLed(null);
    const to = useCallback((stop: Stop | null, passed: string[]) => {
        // A page that shows it already needs no other page.
        const on = stop && !has(stop.at) ? stop.page : page, been = [...passed, ...(stop ? [stop.key] : [])];
        leave(page, on !== page ? sideOf(been.length) === 'right' ? 1 : -1 : null, !stop);
        waitFor(stop && character && !still() ? stop.key : null);
        setLed(stop ? { stop, on, passed: been } : null);
        if (on !== page) router.push(on);
    }, [page, router, character]);
    // Someone who goes elsewhere by themself has ended the round: Fin does not wait on a page nobody is on.
    const wanted = led?.on, came = useRef(false);
    useEffect(() => { if (!wanted) { came.current = false; return; } if (page === wanted) came.current = true; else if (came.current) { came.current = false; setLed(null); } }, [page, wanted]);
    const value = useMemo((): Round => {
        const passed = led?.passed ?? [], next = nextOf(stops, passed), here = led && stops.find(s => s.key === led.stop.key), go = (stop: Stop | null, been: string[]) => { came.current = false; to(stop, been); };
        return { stops, now: led && { ...(here ?? led.stop), on: led.on }, over: stands === 'OVER', taken: !!here && here.why !== led.stop.why, next, place: placeOf(stops, passed), start: () => go(stops[0] ?? null, []), goOn: () => go(next, passed),
            end: () => { go(null, []); requestAnimationFrame(() => ([...document.querySelectorAll<HTMLElement>('[data-fin-offer]')].find(e => e.getClientRects().length) ?? document.getElementById('ask-fin'))?.focus({ preventScroll: true })); } };
    }, [stops, led, stands, to]);
    const { end } = value, out = !!led, then = led && nextOf(stops, led.passed)?.page, ahead = then && then !== page ? then : null;
    // The next page is fetched while Fin still stands here, so that it does not run into a wait.
    useEffect(() => { if (ahead) router.prefetch(ahead); }, [ahead, router]);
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

/** True for as long as the room for something that has just left is closing. */
function useClosing(here: boolean): boolean {
    const [was, setWas] = useState(here), [closing, setClosing] = useState(false);
    if (was !== here) { setWas(here); setClosing(!here); }
    useEffect(() => { if (!closing) return; const t = setTimeout(() => setClosing(false), ROOM); return () => clearTimeout(t); }, [closing]);
    return closing && !here;
}
/** Fin, standing on the top edge of what it means. Put it right before the card; it takes no room while Fin is elsewhere. */
export function FinStands({ at, edge = true, className = '' }: { at: string; edge?: boolean; className?: string }) {
    const round = useRound(), page = usePathname(), here = round?.now?.at === at && round.now.on === page, closing = useClosing(here);
    useShown(at);
    return here ? <Standing key={round.now!.key} round={round} edge={edge} className={className} /> : closing ? <div aria-hidden="true" className={`fin-place fin-gone ${className}`} style={{ '--fin-high': `${highOf(edge)}px` } as CSSProperties} /> : null;
}
/** Over words without an edge it stands a little higher, so that it is not on them. */
const highOf = (edge: boolean) => SIZE - OVER + (edge ? 0 : 11);

/** What `look` sees once every room in the page has opened or closed. They go on from where they were. */
function settled<T>(look: () => T): T {
    const rooms = [...document.querySelectorAll('.fin-says, .fin-place')].flatMap(e => e.getAnimations()).map(a => ({ a, at: a.currentTime }));
    for (const { a } of rooms) a.currentTime = Number(a.effect?.getComputedTiming().endTime ?? 0) - 0.01;
    const seen = look();
    for (const { a, at } of rooms) a.currentTime = at;
    return seen;
}
/** To where the page has to go so that Fin, its words and the card are in sight, or null when they are. */
const goal = (place: Element): number | null => settled(() => {
    const foot = place.getBoundingClientRect().bottom, by = scrollFor({ top: foot - SIZE, bottom: foot }, 0, document.querySelector(`[${LEADS}]`)?.parentElement?.getBoundingClientRect().top ?? null, window.innerHeight);
    return by === null ? null : Math.max(0, window.scrollY + by);
});
/** Into view without Fin's own way: for somebody who wants no motion, and for a page that has grown since. */
function bring(place: Element) {
    const to = goal(place);
    if (to !== null && Math.abs(to - window.scrollY) > 2) window.scrollTo({ top: to, behavior: still() ? 'instant' : 'smooth' });
}
/** Takes off what the player wrote, and leaves what holds Fin at its end of the card. */
const rest = (m: HTMLElement, b: HTMLElement | null) => { m.style.transform = ''; m.style.removeProperty('--dust'); m.style.removeProperty('--open'); m.removeAttribute('data-steps'); if (b) b.style.transform = ''; };
/** The rooms open and close while the page glides, at the same pace: `ms` null holds them until Fin goes, and nothing at all lets them go at their own. */
function pace(ms?: number | null) {
    const s = document.documentElement.style;
    for (const [k, v] of [['--fin-run', ms === null ? 'paused' : ''], ['--fin-ms', ms ? `${ms}ms` : ''], ['--fin-ease', ms ? 'cubic-bezier(0.37, 0, 0.63, 1)' : '']]) if (v) s.setProperty(k, v); else s.removeProperty(k);
}
const HANDS = ['wheel', 'touchmove', 'pointerdown', 'keydown'];
function Standing({ round, edge, className }: { round: Round; edge: boolean; className: string }) {
    const place = useRef<HTMLDivElement>(null), mover = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), page = usePathname(), here = useRef(page), { character } = useContext(AssistantLook), reads = useFace() === 'reading';
    const [turn] = useState(round.place.at), side = sideOf(turn), key = round.now!.key, [goes, setGoes] = useState<{ faces: 1 | -1; holds: Score['holds'] } | null>(null), [came, setCame] = useState(false), [act, setAct] = useState<Act | null>(null);
    const show = useCallback((p: Pose, dx: number, dy: number) => {
        const m = mover.current, b = body.current;
        if (!m || !b || !player) return;
        m.style.transform = `translate(${dx * p.x + p.sway}px, ${dy * p.y - p.lift}px)`; b.style.transform = player.bodyOf(p); m.style.setProperty('--dust', String(p.dust)); m.style.setProperty('--open', String(p.open));
    }, []);
    useLayoutEffect(() => {
        const el = place.current, m = mover.current;
        if (!el || !m) return;
        let over = false, gave = false, hands = false, playing: Playing | null = null;
        const timers: ReturnType<typeof setTimeout>[] = [], later = (ms: number, what: () => void) => { timers.push(setTimeout(() => { if (!over) what(); }, ms)); }, stop = () => { hands = true; };
        for (const h of HANDS) window.addEventListener(h, stop, { passive: true });
        const arrive = () => {
            pace(); waitFor(null); setGoes(null); setCame(true); rest(m, body.current);
            // A page that has just opened is still finding its height, so Fin looks again, unless the person moves it.
            for (const ms of [0, 350, 900, 1500]) later(ms, () => { if (!hands) bring(el); });
        };
        // Seen from where it stands now, which moves while the rooms open.
        const foot = (): Spot => { const r = el.getBoundingClientRect(); return { x: side === 'right' ? r.right - IN - SIZE / 2 : r.left + IN + SIZE / 2, y: r.bottom + window.scrollY - (edge ? 0 : 11) + OVER }; };
        const button = document.getElementById('ask-fin'), was = last?.page !== here.current ? null : last.spot ?? (button ? { x: centre(button).x, y: centre(button).y + window.scrollY } : null), stand = settled(foot);
        const off = was ? { x: was.x - stand.x, y: was.y - stand.y } : null, way = wayFor(off, turn);
        if (still() || !character || !way) arrive();
        else {
            const from: Spot = was ?? { x: side === 'right' ? -SIZE : document.documentElement.clientWidth + SIZE, y: stand.y }, toward = from.x < stand.x ? 1 : -1, score = scoreOf(way, toward, Math.hypot(from.x - stand.x, from.y - stand.y));
            setGoes({ faces: toward, holds: score.holds });
            // It waits where it was until the player is here, and does not wait long.
            const hold = () => { if (over || gave || playing) return; const now = foot(); m.style.transform = `translate(${from.x - now.x}px, ${from.y - now.y}px)`; requestAnimationFrame(hold); };
            hold();
            waitFor(key); pace(null);
            const late = setTimeout(() => { if (!playing) { gave = true; arrive(); } }, 700 + Math.max(0, away - performance.now())); timers.push(late);
            loaded().then(({ play }) => { const go = () => {
                if (over || gave) return;
                clearTimeout(late);
                const y = window.scrollY, to = hands ? null : goal(el);
                pace(score.lands);
                playing = play(score, p => { const now = foot(); show(p, from.x - now.x, way === 'run' ? 0 : from.y - now.y); if (to !== null && !hands && p.glide > 0) window.scrollTo({ top: y + (to - y) * p.glide, behavior: 'instant' }); }, { steps: on => m.toggleAttribute('data-steps', on), says: () => waitFor(null), ends: arrive });
            }, wait = away - performance.now(); if (wait > 0) later(wait, go); else go(); }, () => { if (!over && !gave) { gave = true; arrive(); } });
        }
        return () => { over = true; pace(); playing?.stop(); for (const t of timers) clearTimeout(t); for (const h of HANDS) window.removeEventListener(h, stop); if (awaited === key) waitFor(null); setGoes(null); };
    }, [character, edge, key, show, side, turn]);
    // When what it stands at has just been looked after it is glad, and it dances only when nothing at all is left.
    const free = !round.next, glad = came && (round.over || (free && round.now!.kind === 'REPORT'));
    useEffect(() => {
        if (!glad || !character || still()) return;
        let over = false, playing: Playing | null = null;
        loaded().then(({ play }) => { if (!over) playing = play(gladly(free), p => show(p, 0, 0)); }, () => undefined);
        return () => { over = true; playing?.stop(); };
    }, [glad, free, character, show]);
    useEffect(() => {
        if (!came || !character || still()) return;
        const timers = ACTS.map(a => setTimeout(() => setAct(a.act), a.at)); return () => { for (const t of timers) clearTimeout(t); };
    }, [came, character]);
    const mood: FinMood = reads ? 'reading' : round.over ? 'happy' : round.taken ? 'petted' : goes ? 'idle' : act ?? 'idle';
    return <div ref={place} className={`fin-place pointer-events-none relative z-[4] print:hidden ${className}`} style={{ '--fin-high': `${highOf(edge)}px` } as CSSProperties}>
        <div ref={mover} data-fin-here="" data-way={goes ? 'on' : undefined} className="absolute w-fit" style={{ [side]: IN, bottom: (edge ? 0 : 11) - OVER }}>
            {goes?.holds ? <span className="fin-held"><Held what={goes.holds} /></span> : null}
            <div ref={body} data-fin-body="" className="origin-bottom"><Pet size={SIZE} mood={mood} walks={!!goes} faces={goes ? goes.faces : act === 'looks' || act === 'points' ? side === 'right' ? -1 : 1 : 0} /></div>
            {character ? <Dust /> : null}
        </div>
    </div>;
}

/** Fin itself, to touch: it is pleased for a moment, and nothing else happens. */
function Pet({ size, mood, walks, faces }: { size: number; mood: FinMood; walks: boolean; faces: -1 | 0 | 1 }) {
    const fin = useFin(), [touched, setTouched] = useState(0), { character } = useContext(AssistantLook);
    useEffect(() => { if (!touched) return; const t = setTimeout(() => setTouched(0), 1600); return () => clearTimeout(t); }, [touched]);
    if (!character) return <AssistantFace size={size} />;
    return <button type="button" aria-label={`Pat ${fin?.name ?? 'Fin'}`} onClick={() => setTouched(n => n + 1)} className="pointer-events-auto block rounded-2xl"><AssistantFace key={touched} size={size} mood={touched ? 'petted' : mood} walks={walks} faces={faces} onBand /></button>;
}

/** What Fin says at one of these stops, with the way on. It stands above them in the page, and opens there when Fin has come. */
export function FinSays({ at, as: As = 'div', tail = '', room = true, className = '' }: { at: string[] | null; /** Where its tail points down to Fin, or `hidden`. */ tail?: string; /** Between cards that are a list, it is one of its items. */ as?: 'div' | 'li'; /** Whether room for it opens in the page. Not where it takes the place of other words. */ room?: boolean; className?: string }) {
    const round = useRound(), fin = useFin(), box = useRef<HTMLDivElement>(null), page = usePathname(), now = round?.now, key = now && now.on === page && (!at || (now.at && at.includes(now.at))) ? now.key : null;
    const waits = useSyncExternalStore(hear, () => awaited, () => null), closing = useClosing(!!key), high = useRef(0), [was, setWas] = useState(0);
    useEffect(() => { if (key) box.current?.focus({ preventScroll: true }); }, [key]);
    // What the room was high, for as long as it closes.
    useLayoutEffect(() => { if (key) { high.current = box.current?.offsetHeight ?? 0; return () => setWas(high.current); } }, [key]);
    if (!round || !now || !key) return closing && room ? <As aria-hidden="true" className={`fin-says fin-gone ${className}`}><div><div style={{ height: was }} /></div></As> : null;
    const { next, over, place } = round, side = sideOf(place.at);
    return <As className={`${room ? 'fin-says' : ''} ${className}`}><div key={key}><div ref={box} role="group" aria-label={`${fin?.name ?? 'Fin'} shows you round`} tabIndex={-1} {...{ [LEADS]: '' }} style={{ '--fin-side': side === 'right' ? 'calc(100% - 39px)' : '39px' } as CSSProperties}
        className={`fin-words ${waits === key ? 'fin-waits' : ''} rounded-2xl border-2 border-[var(--brand-line)] bg-[var(--surface)] relative px-4 py-3.5 text-[var(--ink)] outline-none print:hidden sm:px-5`}>
        {/* In blocks, as Fin is. */}
        <svg aria-hidden="true" width="24" height="14" viewBox="0 0 12 7" shapeRendering="crispEdges" className={`absolute ${side === 'right' ? 'right-7' : 'left-7'} top-[calc(100%-1px)] ${tail}`}><path fill="var(--brand-line)" d="M0 0h12v2h-2v2h-2v2h-4v-2h-2v-2h-2z" /><path fill="var(--surface)" d="M1 -1h10v2h-2v2h-2v2h-2v-2h-2v-2h-2z" /></svg>
        <div aria-live="polite"><p className="text-pretty text-[17px] font-semibold leading-snug">{over ? `${now.kind === 'BEGIN' ? 'Your documents are read' : 'That one is looked after'}${next ? '. Shall we go on?' : now.kind === 'BEGIN' ? '.' : ', and it was the last.'}` : now.say}</p>
            {!over && now.why ? <p className="mt-1 text-pretty text-[14px] leading-snug text-[var(--muted)]">{now.why}</p> : null}</div>
        <div className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-2">
            {next ? <button type="button" onClick={round.goOn} className={primaryButton}>{/* Beside a card, the next stop's own word would read as if it were about this one. */}Next<span className="sr-only">: {next.go}</span><ArrowRight aria-hidden="true" size={16} /></button> : null}
            <button type="button" onClick={round.end} className={button}>{/* Never "Done": beside a payment that would read as the payment being done. */}{next ? 'Stop here' : 'Close'}</button>
            {!over && place.of > 1 ? <span className="ml-auto text-[14px] tabular-nums text-[var(--muted)]">{place.at} of {place.of}</span> : null}
        </div>
    </div></div></As>;
}

/** A stop with nothing beside it: what Fin says, and Fin under it on the edge of what comes next in the page. */
export function FinStop({ at, edge = true, className = '' }: { at: string; /** Whether a card with an edge comes next, or only words. */ edge?: boolean; className?: string }) {
    return <><FinSays at={[at]} className={`mb-4 max-w-[44rem] ${className}`} /><FinStands at={at} edge={edge} className="max-w-[44rem]" /></>;
}

/** Where no card stands for the stop, Fin stands under the page's own heading: for a whole page, and for what the page does not show after all. */
export function FinHere() {
    const round = useRound(), page = usePathname(), now = round?.now, [waited, setWaited] = useState<string | null>(null), seen = useSyncExternalStore(subscribe, () => changes, () => 0);
    const key = now?.on === page ? now.key : null, at = now?.at ?? null;
    // A page still being drawn may show the card in a moment.
    useEffect(() => { if (!key) return; const t = setTimeout(() => setWaited(key), at ? 700 : 0); return () => clearTimeout(t); }, [key, at]);
    return round && key && waited === key && seen >= 0 && !has(at) ? <div className="-mt-3 mb-8 print:hidden"><Standing key={key} round={round} edge className="max-w-[44rem]" /><FinSays at={null} tail="hidden" className="max-w-[44rem]" /></div> : null;
}

/** Fin's own offer, where it already stands: one button, and nothing moves before it is pressed. Not in quiet mode, unless `always`. `keeps`: its room stays while Fin is out, so nothing beside it jumps. */
/** Whether Fin has something to lead to, so a page can keep a place for the button (`FinOffer`), also while Fin is on its way. */
export function useFinOffers() {
    const round = useRound(), fin = useFin(), first = round?.stops[0];
    return !!round && !!first && (!!round.now || !(fin?.prefs.quiet || first.kind === 'BEGIN'));
}
export function FinOffer({ always = false, keeps = false, onStart, className = '' }: { always?: boolean; keeps?: boolean; onStart?: () => void; className?: string }) {
    const round = useRound(), fin = useFin(), { character } = useContext(AssistantLook), first = round?.stops[0];
    if (!round || (round.now && !keeps) || !first || (!always && (fin?.prefs.quiet || first.kind === 'BEGIN'))) return null;
    if (round.now) return <span aria-hidden="true" className={`${button} invisible print:hidden ${className}`}>{first.go}<ArrowRight size={16} /></span>;
    // Whoever is about to press it soon sees Fin go, so the player is asked for now. Nobody else ever loads it.
    const soon = () => { if (character && !still()) void loaded().catch(() => undefined); };
    return <button type="button" data-fin-offer="" onPointerEnter={soon} onFocus={soon} onClick={() => { onStart?.(); round.start(); }} className={`${button} print:hidden ${className}`}>{first.go}<ArrowRight aria-hidden="true" size={16} /></button>;
}
