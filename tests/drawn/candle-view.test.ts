import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { CandlesDrawn } from '../../components/drawn/candles';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { candlesOf, type Candle } from '../../lib/drawn/candles';
import { candleWords, drawingWords, layOut, named, placed, plannedOf, plannedWords, scaleOf, spanWords, tickWords, turnOf, type Planned } from '../../lib/drawn/candle-view';
import { fromCents } from '../../lib/poc-anomalies/source';

/** What the drawing shows and says is what the candles hold, and the plan looks no steeper than it is. */
const FILES = { march: ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'], year: ['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'] };
type Run = { c: ProcessingContext; weeks: Candle[]; months: Candle[]; planned: Planned[]; last: string }; const runs = {} as Record<keyof typeof FILES, Run>;
beforeAll(async () => { for (const name of ['march', 'year'] as const) { const c = await processDocuments(FILES[name].map(f => ({ name: f.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(`public/demo/${f}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }))), plan = c.outputs.cashPlan!; if (plan.status !== 'AVAILABLE') throw Error('no plan'); runs[name] = { c, weeks: candlesOf(c, 'WEEK')!, months: candlesOf(c, 'MONTH')!, planned: plannedOf(plan.projection), last: c.outputs.history.rows.map(r => r.date).sort().at(-1)! }; } });
const drawn = (r: Run) => renderToStaticMarkup(createElement(CandlesDrawn, { weeks: r.weeks, months: r.months, planned: r.planned, currency: 'MYR', last: r.last })), digits = (v: bigint) => fromCents(v < 0n ? -v : v).replace(/\B(?=(\d{3})+\.)/g, ',');
const DAY = 86_400_000;

describe('where the candles stand', () => {
    it('is a year and the whole plan with the room for it, and half a year of weeks and three planned months on a phone', () => {
        const { weeks, months, planned } = runs.year; expect(planned).toHaveLength(6);
        const at = (room: number, every: 'WEEK' | 'MONTH' = 'WEEK') => { const l = layOut(every === 'WEEK' ? weeks : months, planned, every, room); return [l.shown.length, l.ahead.length]; };
        expect([at(1100), at(290), at(1100, 'MONTH'), at(290, 'MONTH')]).toEqual([[52, 6], [26, 3], [12, 6], [12, 6]]); expect(layOut(weeks, planned, 'WEEK', 290).shown.at(-1)).toBe(weeks.at(-1));
    });
    it('goes on at the same pace in the plan: beside weeks a planned month is as wide as its days', () => {
        for (const room of [1100, 290]) { const { shown, ahead, ends, columns } = layOut(runs.year.weeks, runs.year.planned, 'WEEK', room), from = Date.parse(shown.at(-1)!.to); ahead.forEach((p, i) => { const [y, m] = p.period.split('-').map(Number); expect(ends[i] * 7).toBeCloseTo((Date.UTC(y, m, 0) - from) / DAY, 6); }); expect(columns).toBe(shown.length + ends.at(-1)!); }
        expect(layOut(runs.year.months, runs.year.planned, 'MONTH', 1100).ends).toEqual([1, 2, 3, 4, 5, 6]); expect(layOut(runs.year.weeks, [], 'WEEK', 1100)).toMatchObject({ ends: [], columns: 52 });
    });
    it('has a scale of round steps that holds everything, from zero only when the money came near it', () => {
        for (const [least, most] of [[18_733_110n, 70_302_878n], [4_500_000n, 67_852_814n], [-2_000_000n, 9_000_000n], [100n, 100n], [0n, 0n]] as const) { const s = scaleOf([least, most]); expect(s.from).toBeLessThanOrEqual(Number(least)); expect(s.to).toBeGreaterThanOrEqual(Number(most)); expect(s.to).toBeGreaterThan(s.from); for (const t of s.ticks) { expect(t).toBeGreaterThanOrEqual(s.from); expect(t).toBeLessThanOrEqual(s.to); } expect(s.ticks.length).toBeGreaterThan(0); expect(s.ticks.length).toBeLessThan(9); }
        expect(scaleOf([4_500_000n, 67_852_814n]).from).toBe(0); expect(scaleOf([18_733_110n, 70_302_878n]).from).toBeGreaterThan(0); expect(scaleOf([-2_000_000n, 9_000_000n]).ticks).toContain(0);
        expect([20_000_000, 60_050_000, -2_000_000, 125_000_000, 0, 5_000].map(tickWords)).toEqual(['200K', '600.5K', '−20K', '1.25M', '0', '50']);
    });
    it('puts no words over others', () => {
        const marks = [{ x: 20, y: 200, wide: 190 }, { x: 60, y: 195, wide: 190 }, { x: 300, y: 190, wide: 190 }, { x: 320, y: 100, wide: 190 }], out = placed(marks, { left: 0, right: 400 });
        for (const a of out) { expect(a.at - a.wide / 2).toBeGreaterThanOrEqual(0); expect(a.at + a.wide / 2).toBeLessThanOrEqual(400); for (const b of out) if (a !== b) expect(Math.abs(a.at - b.at) >= (a.wide + b.wide) / 2 || Math.abs(a.y + a.down - b.y - b.down) >= 17).toBe(true); } expect(out[0]).toMatchObject({ y: 200, down: 0 });
        expect(named([0, 30, 60, 100, 170].map(x => ({ x })), 52).map(t => t.x)).toEqual([0, 60, 170]);
    });
});

describe('what the candles say', () => {
    it('names a week by its days and never one after the papers end', () => { const w = (from: string, to: string, last = '2026-12-31') => spanWords({ from, to }, 'WEEK', last); expect([w('2025-05-05', '2025-05-11'), w('2025-04-28', '2025-05-04'), w('2025-12-29', '2026-01-04'), w('2025-12-29', '2026-01-04', '2025-12-30'), w('2025-12-29', '2026-01-04', '2025-12-29')]).toEqual(['5 to 11 May 2025', '28 April to 4 May 2025', '29 December 2025 to 4 January 2026', '29 to 30 December 2025', '29 December 2025']); expect(spanWords({ from: '2025-05-01', to: '2025-05-31' }, 'MONTH', '2026-01-01')).toBe('May 2025'); });
    it('tells every figure of a candle, and a new low only where there is one', () => { for (const r of Object.values(runs)) for (const k of r.weeks) { const words = candleWords(k, 'WEEK', 'MYR', r.last); for (const v of [k.open, k.close, k.high, k.low, k.in, k.out]) expect(words).toContain(`MYR ${digits(v)}`); expect(words).toContain({ GREW: 'Grew by', FELL: 'Fell by', SAME: 'Ended as it began' }[turnOf(k)]); expect(words.includes('Lower than in the 8 weeks before.')).toBe(k.newLow); expect(words.includes('Average of 8 weeks')).toBe(k.average !== null); } });
    it('gives a planned month its range where it was tested, and never a highest or lowest', () => { const [tested, not] = [runs.march.planned[0], runs.march.planned.at(-1)!]; expect(plannedWords(tested, 'MYR')).toMatch(/^April 2026, planned\. MYR 502,374\.14 at the end of the month, likely between MYR 498,585\.46 and MYR 506,162\.82\./); expect(plannedWords(not, 'MYR')).not.toContain('likely'); for (const p of runs.march.planned) expect(plannedWords(p, 'MYR')).not.toMatch(/highest|lowest/i); });
    it('says the whole drawing in a few sentences', () => { const { shown } = layOut(runs.year.weeks, [], 'WEEK', 1100), words = drawingWords(shown, runs.year.planned, 'WEEK', 'MYR', runs.year.last); expect(words).toContain(`over 52 weeks: from MYR ${digits(shown[0].open)} to MYR 417,143.16.`); expect(words).toContain(`It fell in ${shown.filter(k => k.close < k.open).length} of them.`); expect(words).toContain('MYR 187,331.10'); expect(words).toContain('Planned for the end of June 2026: MYR 662,102.12.'); });
});

describe('the drawing', () => {
    it('holds a solid candle for each week, with its money in and out, and none for a planned month', () => {
        for (const r of Object.values(runs)) { const html = drawn(r), { shown, ahead } = layOut(r.weeks, r.planned, 'WEEK', 760 - 64); expect(html.match(/data-candle="/g)).toHaveLength(shown.length); expect(html.match(/data-low=""/g)?.length ?? 0).toBe(shown.filter(k => k.newLow).length); expect(html.match(/data-flow="in"/g)).toHaveLength(shown.filter(k => k.in).length); expect(html.match(/data-flow="out"/g)).toHaveLength(shown.filter(k => k.out).length);
            const plan = html.split('data-plan=""')[1]; expect(plan.match(/<circle/g)).toHaveLength(ahead.length); expect(plan).not.toContain('data-candle'); for (const [, turn, fill] of html.matchAll(/data-candle="(\w+)">.*?<path d="[^"]+" fill="([^"]+)"/g)) expect(fill).toBe({ GREW: 'var(--chart-in)', FELL: 'var(--chart-out)', SAME: 'var(--muted)' }[turn]); }
    });
    it('is no warning: nothing in it is yellow, and no colour is its own', () => { const html = drawn(runs.year); expect(html).not.toMatch(/--need|--warn|--attention|#[0-9a-f]{3,6}\b/i); });
    it('is read by the arrow keys as one stop, with the newest candle first and all its figures as words', () => {
        const html = drawn(runs.year), slider = /<div role="slider"[^>]*>/.exec(html)![0], { shown, ahead } = layOut(runs.year.weeks, runs.year.planned, 'WEEK', 760 - 64);
        expect(html.match(/role="slider"/g)).toHaveLength(1); expect(slider).toContain('tabindex="0"'); expect(slider).toContain(`aria-valuemax="${shown.length + ahead.length}"`); expect(slider).toContain(`aria-valuenow="${shown.length}"`); expect(slider).toContain('aria-valuetext="29 to 30 December 2025. Grew by MYR 131.37, from MYR 417,011.79 to MYR 417,143.16.');
    });
    it('says where the highest and lowest come from, and that its scale does not begin at zero where it does not', () => { const html = drawn(runs.year); expect(html).toContain('taken from the balance at the end of each day'); expect(html).toContain('The scale does not begin at zero.'); });
});
