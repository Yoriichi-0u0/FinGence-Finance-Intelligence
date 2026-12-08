import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { readFileSync } from 'node:fs';
import { processDocuments } from '../../lib/demo/pipeline';
import { KIND, STITCH_KINDS, weave, type Stitch as Record_, type StitchKind, type Woven } from '../../lib/woven/stitches';
import { layOut, outline, stitchAt } from '../../lib/woven/layout';
import { clothSummary, monthNames, stitchWords } from '../../lib/woven/words';
import { Cloth } from '../../components/woven/cloth';
import { Stitch } from '../../components/woven/stitch';

const picture = (kind: StitchKind, size = 22) => renderToStaticMarkup(createElement(Stitch, { kind, size }));
/** The threads of a drawn stitch, as [left end, right end, height] in its 100 by 100 square. */
const threads = (html: string) => [...html.matchAll(/d="([^"]+)"/g)].flatMap(p => [...p[1].matchAll(/M([\d.-]+) ([\d.-]+)H([\d.-]+)/g)].map(m => [Number(m[1]), Number(m[3]), Number(m[2])]));
const above = (t: number[][]) => t.filter(x => x[2] < 50), below = (t: number[][]) => t.filter(x => x[2] > 50);
const middle = (t: number[][]) => t.reduce((a, x) => a + (x[0] + x[1]) / 2, 0) / t.length;

describe('the stitch as an icon', () => {
    it('is whole only when the bank and the books agree', () => {
        const t = threads(picture('agrees'));
        expect(above(t).length).toBe(below(t).length); expect(above(t).length).toBeGreaterThan(2);
        expect(middle(above(t))).toBeCloseTo(middle(below(t)));
    });
    it('is pulled apart when the two sides have different dates', () => {
        const t = threads(picture('dates'));
        expect(Math.abs(middle(above(t)) - middle(below(t)))).toBeGreaterThan(15);
    });
    it('has no lower half when the books hold nothing, and no upper half when the bank holds nothing', () => {
        expect(below(threads(picture('loose')))).toEqual([]); expect(above(threads(picture('loose'))).length).toBeGreaterThan(2);
        expect(above(threads(picture('waiting')))).toEqual([]); expect(below(threads(picture('waiting'))).length).toBeGreaterThan(2);
    });
    it('is only half sewn below when an entry is prepared but not posted', () => {
        const t = threads(picture('drafted'));
        expect(below(t).length).toBeGreaterThan(0); expect(below(t).length).toBeLessThan(above(t).length);
    });
    it('looks different for every kind, at every size it is used', () => {
        for (const size of [18, 22, 64, 160]) expect(new Set(STITCH_KINDS.map(k => picture(k, size))).size).toBe(STITCH_KINDS.length);
    });
    it('fits its square, so no side is cut off', () => {
        for (const k of STITCH_KINDS) for (const [left, right, y] of threads(picture(k, 160))) { expect(left, k).toBeGreaterThanOrEqual(0); expect(right, k).toBeLessThanOrEqual(100); expect(y).toBeLessThanOrEqual(100); }
    });
    it('uses fewer, thicker threads when small, so it stays sharp', () => {
        expect(threads(picture('agrees', 18)).length).toBeLessThan(threads(picture('agrees', 160)).length);
    });
    it('is decoration beside its name, so a screen reader hears the name once', () => {
        expect(picture('agrees')).toContain('aria-hidden="true"');
    });
});

describe('the cloth', () => {
    let w: Woven, html: string, text: string;
    beforeAll(async () => {
        const files = ['demo-bank-statement-2025-fy-myr.csv', 'demo-general-ledger-2025-fy-myr.csv', 'demo-bank-history-2024-01-to-2025-12-myr.csv'];
        w = weave(await processDocuments(files.map(name => ({ name, bytes: new TextEncoder().encode(readFileSync(`public/demo/full-year/${name}`, 'utf8')), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }))))!;
        html = renderToStaticMarkup(createElement(Cloth, { woven: w })); text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    });

    it('says what the picture shows, for anyone who cannot see it', () => {
        expect(clothSummary(w)).toBe('635 payments and receipts from January 2025 to December 2025. Agrees: 608. Different dates: 7. Entry prepared: 16. Needs you: 2. On its way: 2.');
        expect(html).toContain(`role="img" aria-label="${clothSummary(w)}"`);
    });
    it('explains each kind of stitch it contains, with its count, and none it does not', () => {
        for (const k of STITCH_KINDS) {
            if (w.counts[k]) expect(text).toContain(`${KIND[k].title} ${w.counts[k]}`); else expect(text).not.toContain(KIND[k].title);
        }
    });
    it('names every thread colour it uses', () => {
        for (const g of w.groups) { expect(text).toContain(g.name); expect(html).toContain(`var(--thread-${g.thread + 1})`); }
    });
    it('takes every colour from the theme, so dark mode and paper follow', () => {
        expect(html).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i);
    });
    it('names the months under it, shorter when there is less room', () => {
        expect(monthNames(w.months, 1200).map(m => m.text).slice(0, 3)).toEqual(['January', 'February', 'March']);
        expect(monthNames(w.months, 400).map(m => m.text).slice(0, 3)).toEqual(['Jan', 'Feb', 'Mar']);
        expect(monthNames(w.months, 343).map(m => m.text).slice(0, 3)).toEqual(['J', 'F', 'M']);
        expect(monthNames(['2026-03'], 300)).toEqual([{ month: '2026-03', text: 'March 2026' }]);
    });
    it('gives each category room for its name, even when one dwarfs the rest', () => {
        const stitch = (id: string, cents: bigint, thread: number): Record_ => ({ id, kind: 'agrees', bank: { id, date: '2026-03-02', cents }, books: [{ id, date: '2026-03-02', cents }], payee: id, what: id, thread });
        const uneven: Woven = { stitches: [stitch('a', 900000000n, 0), ...[1, 2, 3, 4, 5].map(i => stitch(`p${i}`, 100n, i))], groups: ['a', 'p1', 'p2', 'p3', 'p4', 'p5'].map((p, i) => ({ name: p, thread: i, payees: [p] })), counts: w.counts, months: ['2026-03'], currency: 'MYR' };
        const l = layOut(uneven, 600), y = l.groups.map(g => g.y);
        for (let i = 1; i < y.length; i++) expect(y[i] - y[i - 1]).toBeGreaterThanOrEqual(18);
        expect(y.at(-1)! + 8).toBeLessThanOrEqual(l.height);
    });
});

describe('pointing at a stitch', () => {
    const side = (id: string, date: string) => ({ id, date, cents: -500000n });
    const stitch = (id: string, kind: StitchKind, bank: string, books: string[]): Record_ => ({ id, kind, bank: side(`${id}-bank`, bank), books: books.map((d, i) => side(`${id}-books${i}`, d)), payee: 'Payee', what: id, thread: 0 });
    const cloth = (...stitches: Record_[]) => layOut({ stitches, groups: [{ name: 'Payee', thread: 0, payees: ['Payee'] }], counts: { agrees: 0, dates: 0, drafted: 0, loose: 0, waiting: 0, apart: 0 }, months: ['2026-01', '2026-02'], currency: 'MYR' }, 960);
    /** Where the threads above or below the row's middle are drawn: the middle of the part the eye sees. */
    const seen = (l: ReturnType<typeof cloth>, y: number, below: boolean) => { const t = l.strands.flatMap(s => [...s.d.matchAll(/M([\d.-]+) ([\d.-]+)H([\d.-]+)/g)]).map(m => ({ x: (Number(m[1]) + Number(m[3])) / 2, y: Number(m[2]) })).filter(p => below ? p.y > y + 2 : p.y < y - 2); return { x: t.reduce((a, p) => a + p.x, 0) / t.length, y: t.reduce((a, p) => a + p.y, 0) / t.length }; };

    it('finds it from either half, when the bank and the books have different dates', () => {
        const l = cloth(stitch('late', 'dates', '2026-02-07', ['2026-01-31'])), y = l.marks[0].y, top = seen(l, y, false), bottom = seen(l, y, true);
        expect(top.x - bottom.x).toBeGreaterThan(80);
        expect(stitchAt(l, top.x, top.y)?.stitch.id).toBe('late');
        expect(stitchAt(l, bottom.x, bottom.y)?.stitch.id).toBe('late');
    });
    it('finds both entries when the books hold a payment twice', () => {
        const l = cloth(stitch('twice', 'dates', '2026-02-07', ['2026-01-10', '2026-01-31'])), m = l.marks[0];
        for (const x of m.halves.filter(h => h.side === 1).map(h => h.x)) expect(stitchAt(l, x, m.y + m.half / 2)?.stitch.id).toBe('twice');
        expect(m.halves).toHaveLength(3);
    });
    it('gives a place to the record drawn there, not to one whose other half is nearby', () => {
        const l = cloth(stitch('late', 'dates', '2026-02-07', ['2026-01-31']), stitch('whole', 'agrees', '2026-01-31', ['2026-01-31'])), m = l.marks[1];
        expect(stitchAt(l, m.x, m.y - m.half / 2)?.stitch.id).toBe('whole');
    });
    it('finds nothing in the empty cloth', () => {
        expect(stitchAt(cloth(stitch('late', 'dates', '2026-02-07', ['2026-01-31'])), 60, 10)).toBeNull();
    });
    it('rings both halves, so the ring is where you point', () => {
        const l = cloth(stitch('late', 'dates', '2026-02-07', ['2026-01-31'])), m = l.marks[0], xs = [...outline(m).matchAll(/[ML]([\d.-]+) /g)].map(p => Number(p[1]));
        for (const h of m.halves) { expect(Math.min(...xs)).toBeLessThan(h.x - m.wide); expect(Math.max(...xs)).toBeGreaterThan(h.x + m.wide); }
    });
});

describe('what a stitch says when you point at it', () => {
    // The currency and its amount are joined by a space that cannot break, so they stay on one line.
    const joined = (lines: string[]) => lines.map(l => l.replace(/([A-Z]{3}) (?=-?\d)/, '$1\u00a0'));
    const side = (id: string, date: string, cents: bigint) => ({ id, date, cents });
    const make = (x: Partial<Record_>): Record_ => ({ id: 'x', kind: 'agrees', bank: null, books: [], payee: 'Kilat Demo Trading', what: 'x', thread: 5, ...x });
    it('gives each side its own date and exact amount', () => {
        expect(stitchWords(make({ kind: 'dates', bank: side('b', '2025-04-03', -524809n), books: [side('l', '2025-04-01', -524809n)] }), 'MYR')).toEqual({
            payee: 'Kilat Demo Trading', sides: joined(['Bank: 3 April 2025, MYR -5,248.09', 'Books: 1 April 2025, MYR -5,248.09']), kind: 'Different dates', detail: KIND.dates.detail,
        });
    });
    it('says so when a side has nothing, instead of leaving it out', () => {
        expect(stitchWords(make({ kind: 'loose', bank: side('b', '2025-10-21', -745000n) }), 'MYR').sides).toEqual(joined(['Bank: 21 October 2025, MYR -7,450.00', 'Books: no record']));
        expect(stitchWords(make({ kind: 'waiting', books: [side('l', '2025-12-31', 120050n)] }), 'MYR').sides).toEqual(joined(['Bank: no record', 'Books: 31 December 2025, MYR 1,200.50']));
    });
    it('does not call a month the books never covered a missing record', () => {
        expect(stitchWords(make({ kind: 'apart', bank: side('b', '2026-03-02', -100n) }), 'SGD').sides[1]).toBe('Books: this month is not covered');
    });
    it('lists both entries when the books hold a payment twice', () => {
        expect(stitchWords(make({ kind: 'drafted', bank: side('b', '2025-04-03', -100n), books: [side('l', '2025-04-03', -100n), side('m', '2025-04-04', -100n)] }), 'SGD').sides).toEqual(joined(['Bank: 3 April 2025, SGD -1.00', 'Books: 3 April 2025, SGD -1.00', 'Books: 4 April 2025, SGD -1.00']));
    });
});
