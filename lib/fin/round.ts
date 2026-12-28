/**
 * Fin's round: which stop comes next, and the way Fin takes to it. Pure, so both can be tested without a page.
 * What the stops are, their order and their words come from lib/fin/guide.ts.
 */
import type { FinPage } from './contracts';

/** One place Fin leads to. `at` is the element it stands on (data-fin-stop), null for the page itself; `go` is the word on the button that leads there. */
export type Stop = { key: string; page: FinPage; at: string | null; say: string; why?: string | null; go: string };

/** The stop after this one. One that is gone (settled, taken, put away) is not passed twice: `was` is where it stood in the list. */
export function after(stops: Stop[], key: string, was = 0): Stop | null {
    const i = stops.findIndex(s => s.key === key);
    return stops[i < 0 ? was : i + 1] ?? null;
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
