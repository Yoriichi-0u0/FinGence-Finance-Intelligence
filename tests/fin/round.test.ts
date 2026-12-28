import { describe, expect, it } from 'vitest';
import { after, wayTo, type Stop } from '../../lib/fin/round';

const stop = (key: string): Stop => ({ key, page: '/', at: key, say: 'Check it.', go: 'Show me' }), stops = ['a', 'b', 'c'].map(stop);
describe('the next stop', () => {
    it('is the one after it, and none after the last', () => { expect(after(stops, 'a')?.key).toBe('b'); expect(after(stops, 'c')).toBeNull(); });
    it('is the one that took its place when it is gone, so none is left out and none comes twice', () => { const left = stops.filter(s => s.key !== 'b'); expect(after(left, 'b', 1)?.key).toBe('c'); expect(after(stops.slice(0, 2), 'c', 2)).toBeNull(); expect(after([], 'a', 0)).toBeNull(); });
});
describe('the way there', () => {
    const edge = { left: 20, right: 300 };
    it('jumps onto the card and walks along its edge, and ends where Fin stands', () => {
        const { frames, ms } = wayTo({ x: 500, y: -200 }, edge)!; expect(frames.map(f => [f.x, f.y])).toEqual([[500, -200], [400, -244], [300, 0], [0, 0]]);
        expect(frames.map(f => f.at)).toEqual([...frames.map(f => f.at)].sort((a, b) => a - b)); expect(frames[0].at).toBe(0); expect(frames.at(-1)!.at).toBe(1); expect(ms).toBeLessThanOrEqual(1400);
    });
    it('never walks off the card, in either direction', () => { for (const x of [-900, -20, 0, 80, 900]) for (const f of wayTo({ x, y: 300 }, edge)!.frames.filter(f => f.y === 0)) { expect(f.x).toBeGreaterThanOrEqual(-20); expect(f.x).toBeLessThanOrEqual(300); } });
    it('is short however far it is, and is nothing at all when Fin is there already', () => { expect(wayTo({ x: 9000, y: 9000 }, { left: 0, right: 5000 })!.ms).toBe(1400); expect(wayTo({ x: 1, y: 2 }, edge)).toBeNull(); });
    it('takes a few steps on the card even when it comes from right above, unless the card is too narrow', () => {
        expect(wayTo({ x: 0, y: -200 }, edge)!.frames.at(-2)).toMatchObject({ x: 110, y: 0 }); expect(wayTo({ x: 0, y: -200 }, { left: 0, right: 0 })!.frames.at(-2)!.y).toBeLessThan(0);
    });
    it('only walks when it is on that edge already', () => { expect(wayTo({ x: 200, y: 0 }, edge)!.frames).toHaveLength(2); });
});
