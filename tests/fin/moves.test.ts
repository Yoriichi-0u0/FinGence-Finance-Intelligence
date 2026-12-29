import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACTS, gladly, REST, scoreOf, sideOf, wayFor, type Pose, type Score, type Way } from '../../lib/fin/moves';

const WAYS: Way[] = ['hops', 'leap', 'flip', 'paper', 'balloon', 'run'], all = WAYS.flatMap(w => ([1, -1] as const).flatMap(d => [10, 300, 9000].map(far => [`${w} ${d} ${far}`, scoreOf(w, d, far)] as const)));
/** Every number at the end, as the player leaves it. */
const last = (s: Score) => { const p = { ...s.start }; for (const t of [...s.tracks].sort((a, b) => a.at - b.at)) p[t.key] = t.to; return p; };
describe('which way Fin takes', () => {
    it('fits where it has to go', () => {
        expect(wayFor(null, 1)).toBe('run'); expect(wayFor({ x: 1, y: 2 }, 1)).toBeNull(); expect(wayFor({ x: -300, y: 26 }, 2)).toBe('hops'); expect(wayFor({ x: 900, y: 0 }, 2)).toBe('leap'); expect(wayFor({ x: 0, y: 700 }, 2)).toBe('balloon'); expect(wayFor({ x: 40, y: 150 }, 2)).toBe('leap');
    });
    it('is another one from stop to stop, also when the stops lie the same way apart, and the same for the same step', () => {
        const down = [1, 2, 3, 4, 5, 6].map(t => wayFor({ x: 60, y: -400 }, t)); expect(new Set(down).size).toBe(3); down.forEach((w, i) => { if (i) expect(w).not.toBe(down[i - 1]); }); expect(down).toEqual([1, 2, 3, 4, 5, 6].map(t => wayFor({ x: 60, y: -400 }, t)));
        const near = [1, 2, 3].map(t => wayFor({ x: 60, y: -150 }, t)); expect(near).toEqual(['leap', 'flip', 'leap']); expect([1, 2, 3].map(sideOf)).toEqual(['right', 'left', 'right']);
    });
    it('hangs on a sheet only when it goes down, and on a balloon only when it goes up', () => { for (let t = 1; t < 7; t++) for (const y of [-2000, -300, -100, 0, 100, 300, 2000]) { const w = wayFor({ x: 50, y }, t); if (w === 'paper') expect(y).toBeLessThan(0); if (w === 'balloon') expect(y).toBeGreaterThan(0); } });
});
describe('the score of a way', () => {
    it('ends with Fin at rest on the card, however far it was', () => { for (const [name, s] of all) { const p = last(s); expect({ ...p, tilt: p.tilt % 360 + 0 }, name).toEqual(REST); } });
    it('is over in less than two seconds, and its words open before it stands still', () => { for (const [name, s] of all) { expect(s.ms, name).toBeLessThanOrEqual(1500); expect(Math.max(...s.tracks.map(t => t.at + t.ms)), name).toBeLessThanOrEqual(s.ms); expect(s.says, name).toBeLessThan(s.lands); expect(s.says, name).toBeGreaterThan(0); } });
    it('never lets two tracks pull at one number at the same time, so nothing jumps', () => { for (const [name, s] of [...all, ['glad', gladly(false)], ['dance', gladly(true)]] as const) for (const key of Object.keys(REST) as (keyof Pose)[]) { const of = s.tracks.filter(t => t.key === key).sort((a, b) => a.at - b.at); of.forEach((t, i) => { if (i) expect(t.at, `${name} ${key}`).toBeGreaterThanOrEqual(of[i - 1].at + of[i - 1].ms - 0.001); }); } });
    it('brings the page and Fin to their place together', () => { for (const [name, s] of all) { const glide = s.tracks.filter(t => t.key === 'glide'); expect(glide, name).toHaveLength(1); expect(glide[0].at + glide[0].ms, name).toBe(s.lands); } });
    it('leaves it where it stands when it is only glad, and ends within five seconds', () => { for (const s of [gladly(false), gladly(true)]) { expect(last(s)).toEqual(REST); expect(s.tracks.some(t => ['x', 'y', 'glide'].includes(t.key))).toBe(false); expect(s.ms).toBeLessThan(5000); } });
});
it('while it waits it does a few things, each for a moment, and in the end it only sits there', () => {
    ACTS.forEach((a, i) => { if (i) expect(a.at).toBeGreaterThan(ACTS[i - 1].at); }); expect(ACTS.at(-1)!.act).toBe('sits');
    for (const [i, a] of ACTS.entries()) if (a.act === 'looks' || a.act === 'points' || a.act === 'yawns') expect(ACTS[i + 1].at - a.at, a.act).toBeLessThanOrEqual(5000);
});
it('Anime.js is known to the player alone, and the player is asked for only when Fin moves, so no page loads either at first', () => {
    const files = ['app', 'components', 'lib'].flatMap(d => readdirSync(d, { recursive: true }).map(f => join(d, String(f)))).filter(f => /\.tsx?$/.test(f)), read = (f: string) => readFileSync(f, 'utf8');
    expect(files.filter(f => /['"]animejs/.test(read(f)))).toEqual([join('components', 'fin', 'move.ts')]);
    expect(read('components/fin/move.ts')).toContain("from 'animejs/timeline'");
    // Its types may be named anywhere; the code comes only by `import()`.
    const users = files.filter(f => /['"][^'"]*(?:\/fin)?\/move['"]/.test(read(f))); expect(users).toEqual([join('components', 'fin', 'round.tsx')]);
    for (const line of read('components/fin/round.tsx').split('\n').filter(l => /['"]\.\/move['"]/.test(l))) expect(line).toMatch(/^import type |import\('\.\/move'\)/);
    expect(JSON.parse(read('package.json')).dependencies.animejs).toBe('5.1.0');
});
