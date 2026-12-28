import { describe, expect, it } from 'vitest';
import type { Stop } from '../../lib/fin/guide';
import { nextOf, placeOf, wayTo } from '../../lib/fin/round';

const stops = ['a', 'b', 'c'].map(key => ({ key })) as Stop[];
describe('the next stop', () => {
    it('is the first one that nobody was led to, and none after the last', () => { expect(nextOf(stops, [])?.key).toBe('a'); expect(nextOf(stops, ['a'])?.key).toBe('b'); expect(nextOf(stops, ['a', 'b', 'c'])).toBeNull(); });
    it('leaves none out and comes to none twice when one is looked after, or moves to the front because someone took it', () => { expect(nextOf(stops.slice(1), ['a'])?.key).toBe('b'); expect(nextOf([stops[1], stops[0], stops[2]], ['a', 'b'])?.key).toBe('c'); });
    it('is counted with those that are looked after by now', () => { expect(placeOf(stops, ['a'])).toEqual({ at: 1, of: 3 }); expect(placeOf(stops.slice(1), ['a', 'b'])).toEqual({ at: 2, of: 3 }); });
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
