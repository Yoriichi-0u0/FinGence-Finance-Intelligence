/**
 * Fin's round: which stop comes next, how it stands, and what has to be in sight. Pure, so it can be tested without a page.
 * How Fin gets there is in lib/fin/moves.ts.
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
