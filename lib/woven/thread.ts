/**
 * The one thread through a page: it leaves the cloth at its lower left corner and is fastened at the stitch beside each
 * heading, so the parts read as one piece. It comes as a piece for each part, to be pulled when that part is read. Pure.
 */
export type Box = { left: number; top: number; right: number; bottom: number };
/** One part's stitch, where whatever stands above the part ends, and whether the stitch has a gutter to itself. */
export type Fastened = { knot: Box; above: number; gutter: boolean };

/** The space left around a stitch, the shortest piece worth drawing, and how far a piece sways. */
const CLEAR = 7, SHORT = 18, SWAY = 7;
const n = (v: number) => String(Math.round(v * 10) / 10);

/** Each part's piece as an SVG path, or '' where there is no room for one. */
export function threadThrough(cloth: Box, parts: Fastened[]): string[] {
    return parts.map(({ knot, above, gutter }, i) => {
        const x = (knot.left + knot.right) / 2, to = knot.top - CLEAR;
        // Without a gutter the words start under the stitch, so the thread is only seen in the space between two parts.
        const from = !gutter ? above + CLEAR : i ? parts[i - 1].knot.bottom + CLEAR : cloth.bottom - 1, room = to - from;
        if (room < SHORT) return '';
        if (!gutter) return `M${n(x)} ${n(from)}L${n(x)} ${n(to)}`;
        const sway = i % 2 ? SWAY : -SWAY, down = (y: number) => `C${n(x + sway)} ${n(y + (to - y) * 0.35)} ${n(x - sway)} ${n(y + (to - y) * 0.65)} ${n(x)} ${n(to)}`;
        if (i) return `M${n(x)} ${n(from)}${down(from)}`;
        // It is clear of the list under the cloth, which starts at the cloth's left edge, before the list's first line.
        const turn = Math.min(118, room * 0.6), start = cloth.left + 4;
        return `M${n(start)} ${n(from)}C${n(start)} ${n(from + turn * 0.39)} ${n(x)} ${n(from + turn * 0.34)} ${n(x)} ${n(from + turn)}${down(from + turn)}`;
    });
}
