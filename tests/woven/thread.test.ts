import { describe, expect, it } from 'vitest';
import { threadThrough, type Box, type Fastened } from '../../lib/woven/thread';

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });
const numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
const points = (d: string) => numbers(d).reduce<[number, number][]>((all, n, i, ns) => (i % 2 ? all : [...all, [n, ns[i + 1]]]), []);
const cloth = box(128, 300, 980, 400);
/** Parts on a wide page: each stitch in the gutter, its words from 128 on. */
const wide: Fastened[] = [box(24, 1300, 30, 22), box(24, 1660, 30, 34), box(24, 2240, 30, 14)].map(knot => ({ knot, above: knot.top - 112, gutter: true }));
/** The same parts on a phone: each stitch beside its heading, with the words right under it. */
const narrow: Fastened[] = [box(0, 1400, 30, 22), box(0, 2100, 30, 34)].map(knot => ({ knot, above: knot.top - 80, gutter: false }));

describe('the thread through the page', () => {
    it('has one piece for each part, so each can be pulled when it is read', () => {
        expect(threadThrough(cloth, wide)).toHaveLength(3); expect(threadThrough(cloth, narrow)).toHaveLength(2); expect(threadThrough(cloth, [])).toEqual([]);
    });
    it('leaves the lower left corner of the cloth and ends just above the first stitch', () => {
        const p = points(threadThrough(cloth, wide)[0]);
        expect(p[0][0]).toBeGreaterThanOrEqual(cloth.left); expect(p[0][0]).toBeLessThan(cloth.left + 20); expect(Math.abs(p[0][1] - cloth.bottom)).toBeLessThan(4);
        expect(p.at(-1)![0]).toBe(39); expect(p.at(-1)![1]).toBeLessThan(wide[0].knot.top); expect(p.at(-1)![1]).toBeGreaterThan(wide[0].knot.top - 12);
    });
    it('goes on from under one stitch to just above the next, and never through a stitch', () => {
        const pieces = threadThrough(cloth, wide).map(points);
        for (const i of [1, 2]) {
            expect(pieces[i][0][1]).toBeGreaterThan(wide[i - 1].knot.bottom); expect(pieces[i][0][1]).toBeLessThan(wide[i - 1].knot.bottom + 12);
            expect(pieces[i].at(-1)![1]).toBeLessThan(wide[i].knot.top);
        }
    });
    it('stays in the gutter, clear of the words', () => {
        const [first, ...rest] = threadThrough(cloth, wide).map(points);
        for (const [x] of rest.flat()) { expect(x).toBeGreaterThan(20); expect(x).toBeLessThan(60); }
        // The first piece crosses over from the cloth within the space above the list, which starts at the cloth's left edge.
        for (const [x, y] of first) if (y > cloth.bottom + 130) expect(x).toBeLessThan(60);
    });
    it('shows only in the space between two parts when there is no gutter, so it never crosses the words', () => {
        threadThrough(cloth, narrow).forEach((d, i) => { for (const [x, y] of points(d)) { expect(x).toBe(15); expect(y).toBeGreaterThan(narrow[i].above); expect(y).toBeLessThan(narrow[i].knot.top); } });
    });
    it('draws nothing where there is no room for it', () => {
        expect(threadThrough(cloth, [{ ...narrow[0], above: narrow[0].knot.top - 10 }])).toEqual(['']);
        expect(threadThrough(cloth, [{ ...wide[0], knot: box(24, cloth.bottom + 10, 30, 22) }])).toEqual(['']);
    });
});
