import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RisingDrawn } from '../../components/drawn/rising';
import type { RisingSpending } from '../../lib/anomalies/spending';
import { risingMonths, risingWords } from '../../lib/drawn/rising';

/** Someone sees in a second why a category is named, and the drawing holds the figures of the rule and nothing else. */
const month = (i: number) => new Date(Date.UTC(2024, 9 + i, 1)).toISOString().slice(0, 7);
const of = (before: number[], now: number[], usual: number): RisingSpending => { const all = [...before, ...now], months = all.map((_, i) => month(i)); return { category: 'Electricity', months: months.slice(-3), monthlyCents: String([...now].sort((a, b) => a - b)[1]), usualCents: String(usual), percent: 125, beforeMonths: before.length, seen: all.map((cents, i) => ({ month: months[i], cents: String(cents) })) }; };
const year = of([200_000, 210_000, 190_000, 0, 200_000, 640_000, 205_000, 195_000, 200_000, 200_000, 201_000, 199_000], [450_000, 460_000, 440_000], 200_000), short = of([200_000, 210_000, 190_000, 200_000, 205_000, 195_000], [450_000, 460_000, 440_000], 200_000);
const draw = (x: RisingSpending) => renderToStaticMarkup(createElement(RisingDrawn, { rising: x, currency: 'MYR' }));
const bars = (html: string) => [...html.matchAll(/<rect data-month="(NOW|BEFORE)" x="([\d.]+)%" width="([\d.]+)%" y="([\d.]+)" height="([\d.]+)"/g)].map(m => ({ now: m[1] === 'NOW', x: +m[2], wide: +m[3], y: +m[4], high: +m[5] }));

describe('why spending is called high', () => {
    it('shows every month the rule looked at, in order, and a month without any cost is a gap', () => {
        for (const x of [year, short]) { const list = bars(draw(x)), paid = x.seen.filter(s => s.cents !== '0'); expect(list).toHaveLength(paid.length); expect(list.map(b => b.x)).toEqual([...list.map(b => b.x)].sort((a, b) => a - b)); expect(risingMonths(x).months.map(m => [m.month, m.cents.toString()])).toEqual(x.seen.map(s => [s.month, s.cents])); }
        expect(bars(draw(year))).toHaveLength(14); expect(draw(year).match(/<title>/g)).toHaveLength(15); expect(draw(year)).toContain('MYR 0.00');
    });
    it('is true to size from nothing up: twice the money is twice as high, and the dearest month fills it', () => {
        const list = bars(draw(year)), paid = year.seen.filter(s => s.cents !== '0').map(s => Number(s.cents)), most = Math.max(...list.map(b => b.high)); list.forEach((b, i) => { expect(b.high / most).toBeCloseTo(paid[i] / Math.max(...paid), 3); expect(b.y + b.high).toBeCloseTo(list[0].y + list[0].high, 6); });
        const line = Number(/data-usual="" x1="0" x2="100%" y1="([\d.]+)"/.exec(draw(year))![1]), foot = list[0].y + list[0].high; expect((foot - line) / most).toBeCloseTo(200_000 / 640_000, 3);
    });
    it('lets the last three stand out by width and ground, not by colour, and each rises over the usual line', () => {
        const html = draw(year), list = bars(html), now = list.filter(b => b.now), line = Number(/data-usual="" x1="0" x2="100%" y1="([\d.]+)"/.exec(html)![1]); expect(now).toHaveLength(3); expect(list.slice(-3).every(b => b.now)).toBe(true); expect(Math.min(...now.map(b => b.wide))).toBeGreaterThan(Math.max(...list.filter(b => !b.now).map(b => b.wide)) * 1.5); for (const b of now) expect(b.y).toBeLessThan(line);
        const ground = /data-now="" x="([\d.]+)%" width="([\d.]+)%"/.exec(html)!; expect(+ground[1]).toBeCloseTo(80, 6); expect(+ground[1] + +ground[2]).toBeCloseTo(100, 6);
    });
    it('warns of nothing: money out is orange, and nothing is yellow or red', () => { expect(draw(year)).not.toMatch(/--need|--warn|--attention|--bad|#[0-9a-f]{3,6}\b/i); expect(draw(year)).toContain('var(--chart-out)'); });
    it('says the same to somebody who cannot see it, and accuses nobody', () => {
        expect(risingWords(year, 'MYR')).toBe('Electricity, month by month. In the 12 months before, between MYR 0.00 and MYR 6,400.00, and MYR 2,000.00 in a usual month. Then MYR 4,500.00 in October, MYR 4,600.00 in November and MYR 4,400.00 in December 2025.');
        expect(risingWords(of([1, 1, 1, 1, 1, 1, 1], [3, 3, 3], 1), 'SGD')).toMatch(/in May, SGD 0\.03 in June and SGD 0\.03 in July 2025\.$/); const turn = { ...short, seen: short.seen.map((s, i) => ({ ...s, month: new Date(Date.UTC(2025, 4 + i, 1)).toISOString().slice(0, 7) })) }; expect(risingWords({ ...turn, months: turn.seen.slice(-3).map(s => s.month) }, 'MYR')).toContain('in November, MYR 4,600.00 in December 2025 and MYR 4,400.00 in January 2026.'); expect(draw(year)).toContain(risingWords(year, 'MYR')); expect(risingWords(year, 'MYR')).not.toMatch(/fraud|wrong|too much|suspicious/i);
    });
});
