/**
 * Fin's round: which stop comes next, and the way Fin takes to it. Pure, so both can be tested without a page.
 * What the stops are, their order and their words come from lib/fin/guide.ts.
 */
import type { Stop } from './guide';

/** The first stop nobody was led to yet. By name, not by place: a payment someone takes on the way moves to the front of the list. */
export const nextOf = (stops: Stop[], passed: string[]): Stop | null => stops.find(s => !passed.includes(s.key)) ?? null;
/** Which stop this is and of how many, counting those that are looked after by now. */
export const placeOf = (stops: Stop[], passed: string[]) => ({ at: passed.length, of: passed.length + stops.filter(s => !passed.includes(s.key)).length });

/** What is known at the moment, to tell a stop that is looked after from one that only cannot be seen just now. */
export type Known = { /** The period that is open. */ period: string | null; /** Whether the team's answers to Fin's questions are read. */ answers: boolean; /** What Fin said on the newest morning; null while the inbox is not read. */ morning: string[] | null };
/**
 * How the stop stands that Fin is at. OVER: somebody looked after it. AWAY: it belongs to a period or a morning that is no longer the one on
 * screen, so the round has ended. What is not known yet leaves it as it was: Fin never says that something is done because a list was still loading.
 */
export function standOf(stop: Pick<Stop, 'key' | 'kind'>, stops: Pick<Stop, 'key'>[], known: Known): 'HERE' | 'OVER' | 'AWAY' {
    if (stops.some(s => s.key === stop.key)) return 'HERE';
    if (stop.kind === 'BEGIN') return known.period ? 'OVER' : 'AWAY';
    if (stop.kind === 'MORNING') return known.period ? 'AWAY' : !known.morning ? 'HERE' : known.morning.includes(stop.key.slice('morning:'.length)) ? 'OVER' : 'AWAY';
    if (!known.period || stop.key.split(':')[1] !== known.period) return 'AWAY';
    return stop.kind === 'REPORT' ? 'AWAY' : stop.kind === 'QUESTION' && !known.answers ? 'HERE' : 'OVER';
}

export type Spot = { x: number; y: number };
/** How far a card's edge reaches to the left and to the right of where Fin comes to stand on it. */
export type Edge = { left: number; right: number };
export type Way = { frames: { x: number; y: number; at: number }[]; ms: number };

const JUMP = 460, PACE = 0.2, LONGEST = 1400, HIGH = 44, /** So many steps it takes on the card at least, where the card has the room: one sees that it came by itself. */ STEPS = 110;
/**
 * From where Fin was, seen from where it will stand: one jump onto the nearest point of the card's edge, then a walk along it. Never longer
 * than a second and a half, however far it is, and then Fin stands still.
 */
export function wayTo(from: Spot, edge: Edge): Way | null {
    if (Math.hypot(from.x, from.y) < 4) return null;
    const near = Math.max(-edge.left, Math.min(edge.right, from.x)), flat = Math.abs(from.y) < 4 && near === from.x, land = flat || Math.abs(near) >= STEPS ? near : Math.min(edge.right, STEPS);
    const walk = Math.min(Math.abs(land) / PACE, LONGEST - JUMP), jump = flat ? 0 : JUMP, ms = Math.round(jump + walk);
    const start = { x: from.x, y: from.y, at: 0 }, stand = { x: 0, y: 0, at: 1 };
    if (flat) return { frames: [start, stand], ms };
    const up = { x: (from.x + land) / 2, y: Math.min(from.y, 0) - HIGH, at: (jump * 0.5) / ms }, down = { x: land, y: 0, at: jump / ms };
    return { frames: walk ? [start, up, down, stand] : [start, up, stand], ms };
}

/** The mark of what Fin says on the round. What it answers beside a comment has another (`data-fin-says`), so the two are never taken for each other. */
export const LEADS = 'data-fin-leads';
/**
 * Whether Escape, pressed anywhere on the page, ends the round. `inWindow`: the focus is in a dialog, such as Fin's own panel. `onNothing`:
 * nothing has the focus, so an open window beside the page takes the key first.
 */
export const endsRound = (e: { key: string; handled: boolean; typing: boolean; inWindow: boolean; windowOpen: boolean; onNothing: boolean }) => e.key === 'Escape' && !e.handled && !e.typing && !e.inWindow && !(e.windowOpen && e.onNothing);

/** Room that the top bar takes, and the phone's bar at the bottom. */
const BAR = 90;
/**
 * How far to scroll so that Fin, its words and the start of the card are in sight; null when they are. `off`: how far above or below its place
 * Fin is on its way there, because what counts is where it comes to stand. `says` is null where it says nothing.
 */
export function scrollFor(fin: { top: number; bottom: number }, off: number, says: number | null, high: number): number | null {
    const top = Math.min(fin.top - off, says ?? Infinity);
    return top < BAR || fin.bottom - off + 180 > high - BAR ? top - 104 : null;
}
