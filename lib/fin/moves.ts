/**
 * How Fin gets from one stop to the next. Which way fits is decided here, by where Fin is, where it has to be and which stop it is, never by
 * chance: the same step always looks the same. Each way is written down as a score, numbers over time, that components/fin/move.ts plays.
 * Pure, so all of it can be tested without a page.
 */
import type { Spot } from './round';

export type Side = 'left' | 'right';
/** The end of the card on which Fin comes to stand: the other one each time, so it does not always walk the same way. */
export const sideOf = (turn: number): Side => turn % 2 ? 'right' : 'left';

/** `hops`: small ones beside each other. `leap`: one arc. `flip`: a somersault. `paper`: down, hanging on a sheet. `balloon`: up. `run`: in from the side of a page that has just opened. */
export type Way = 'hops' | 'leap' | 'flip' | 'paper' | 'balloon' | 'run';
const LEVEL = 90, FAR = 240;
/** `from`: where Fin was, seen from where it will stand; null when it comes from another page. Null: it is there already. */
export function wayFor(from: Spot | null, turn: number): Way | null {
    if (!from) return 'run';
    if (Math.hypot(from.x, from.y) < 4) return null;
    if (Math.abs(from.y) <= LEVEL) return Math.abs(from.x) <= 460 ? 'hops' : 'leap';
    if (from.y > 0) return from.y > FAR ? 'balloon' : 'leap';
    return -from.y > FAR ? (['flip', 'leap', 'paper'] as const)[turn % 3] : turn % 2 ? 'leap' : 'flip';
}

/** Fin at one moment. */
export type Pose = {
    /** How much of the way is still ahead, across and down: 1 at the start, 0 on the card. */ x: number; y: number;
    /** Above that way, and beside it, in pixels. */ lift: number; sway: number;
    /** Degrees, and how wide and tall it is squeezed. */ tilt: number; wide: number; tall: number;
    /** How far the sheet or the balloon is open. */ open: number; /** The dust at its feet, from 0, just risen, to 1, gone. */ dust: number;
    /** How far the page has glided to its place. */ glide: number;
};
export const REST: Pose = { x: 0, y: 0, lift: 0, sway: 0, tilt: 0, wide: 1, tall: 1, open: 0, dust: 1, glide: 1 };
export type Ease = 'linear' | 'inQuad' | 'outQuad' | 'inOutQuad' | 'inOutSine' | 'outSine' | 'outBack';
export type Track = { key: keyof Pose; at: number; ms: number; to: number; ease: Ease };
export type Score = {
    start: Pose; tracks: Track[]; holds: 'paper' | 'balloon' | null; /** While its feet run. */ steps: [number, number] | null;
    /** When it touches the card, when its words open, and when it stands still. */ lands: number; says: number; ms: number;
};

const READY = 130, SETTLE = 300;
/** `toward`: 1 to the right, -1 to the left. `far`: the length of the way in pixels. */
export function scoreOf(way: Way, toward: 1 | -1, far: number): Score {
    const tracks: Track[] = [], put = (key: keyof Pose, at: number, ms: number, to: number, ease: Ease) => { tracks.push({ key, at, ms, to, ease }); };
    const squeeze = (at: number, ms: number, wide: number, tall: number, ease: Ease = 'outQuad') => { put('wide', at, ms, wide, ease); put('tall', at, ms, tall, ease); };
    const end = (lands: number, holds: Score['holds'] = null, steps: Score['steps'] = null): Score => {
        // It gives way, comes up again, and a little dust rises. The page is in its place when Fin is.
        squeeze(lands, 90, 1.18, 0.78); squeeze(lands + 90, SETTLE - 90, 1, 1, 'outBack');
        put('dust', lands, 1, 0, 'linear'); put('dust', lands + 1, SETTLE - 1, 1, 'outQuad'); put('glide', 40, lands - 40, 1, 'inOutSine');
        return { start: { ...REST, x: 1, y: 1, glide: 0 }, tracks, holds, steps, lands, says: lands - 110, ms: lands + SETTLE };
    };
    // It crouches first, so one sees that it is about to go.
    if (way !== 'run') squeeze(0, READY, 1.14, 0.8);
    if (way === 'hops') {
        const n = Math.max(2, Math.min(4, Math.round(far / 90))), each = 215;
        for (let i = 0; i < n; i++) {
            const at = READY + i * each, left = 1 - (i + 1) / n;
            put('x', at, each, left, 'inOutSine'); put('y', at, each, left, 'inOutSine'); put('lift', at, each / 2, 20, 'outQuad'); put('lift', at + each / 2, each / 2, 0, 'inQuad');
            squeeze(at, each / 2, 0.94, 1.08); if (i < n - 1) squeeze(at + each / 2, each / 2, 1.08, 0.9);
        }
        return end(READY + n * each);
    }
    if (way === 'leap' || way === 'flip') {
        const air = way === 'flip' ? 660 : 580, up = air * 0.4;
        put('x', READY, air, 0, 'linear'); put('y', READY, air, 0, 'inQuad'); put('lift', READY, up, way === 'flip' ? 74 : 56, 'outQuad'); put('lift', READY + up, air - up, 0, 'inQuad'); squeeze(READY, 110, 0.9, 1.14);
        if (way === 'flip') put('tilt', READY + 60, air - 110, 360 * toward, 'inOutQuad'); else { put('tilt', READY, up, 13 * toward, 'outQuad'); put('tilt', READY + up, air - up, 0, 'inOutQuad'); }
        squeeze(READY + 110, air - 110, 1, 1, 'inOutQuad');
        return end(READY + air);
    }
    if (way === 'run') {
        const ms = Math.round(Math.max(480, Math.min(900, far * 1.15)));
        put('y', 0, 1, 0, 'linear'); put('x', 0, ms, 0, 'outSine'); put('tilt', 0, 120, 9 * toward, 'outQuad'); put('tilt', ms - 190, 130, -9 * toward, 'outQuad'); put('tilt', ms - 60, 60, 0, 'inQuad');
        return end(ms, null, [0, ms]);
    }
    // Hanging on something: a small jump, then slowly, swinging to both sides.
    const hang = 820, from = READY + 150;
    squeeze(READY, 110, 0.92, 1.1); squeeze(READY + 110, 150, 1, 1, 'inOutQuad'); put('open', READY + 20, 190, 1, 'outBack');
    put('lift', READY, 150, 30, 'outQuad'); put('x', READY, hang + 150, 0, 'inOutSine'); put('y', from, hang, 0, way === 'paper' ? 'outSine' : 'inOutSine');
    for (const [i, s] of [1, -1, 0].entries()) { put('sway', from + i * (hang / 3), hang / 3, s * 13, 'inOutSine'); put('tilt', from + i * (hang / 3), hang / 3, s * -9, 'inOutSine'); }
    put('lift', from + hang - 130, 130, 0, 'inQuad'); put('open', from + hang - 90, 130, 0, 'inQuad');
    return end(from + hang, way);
}
/** On the spot: when what it stood at has just been looked after, and a dance when nothing at all is left. */
export function gladly(nothingLeft: boolean): Score {
    const tracks: Track[] = [], put = (key: keyof Pose, at: number, ms: number, to: number, ease: Ease) => { tracks.push({ key, at, ms, to, ease }); }, hops = nothingLeft ? 4 : 1, each = 260;
    put('wide', 0, READY, 1.14, 'outQuad'); put('tall', 0, READY, 0.8, 'outQuad'); put('wide', READY, 120, 1, 'outQuad'); put('tall', READY, 120, 1, 'outQuad');
    for (let i = 0; i < hops; i++) { const at = READY + i * each; put('lift', at, each / 2, nothingLeft ? 14 : 26, 'outQuad'); put('lift', at + each / 2, each / 2, 0, 'inQuad'); put('tilt', at, each, i === hops - 1 ? 0 : i % 2 ? -12 : 12, 'inOutSine'); }
    const lands = READY + hops * each; put('dust', lands, 1, 0, 'linear'); put('dust', lands + 1, 300, 1, 'outQuad');
    return { start: REST, tracks, holds: null, steps: null, lands, says: 0, ms: lands + 301 };
}

/** What it does while it stands there and nobody presses anything: each for a moment, and after the last it only sits. Milliseconds since it came. */
export type Act = 'looks' | 'points' | 'sits' | 'yawns';
export const ACTS: { at: number; act: Act | null }[] = [{ at: 700, act: 'looks' }, { at: 1900, act: null }, { at: 3000, act: 'points' }, { at: 4300, act: null }, { at: 16_000, act: 'sits' }, { at: 30_000, act: 'yawns' }, { at: 31_500, act: 'sits' }];
