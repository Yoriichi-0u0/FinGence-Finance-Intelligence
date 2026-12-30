import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { readFileSync } from 'node:fs';
import { processDocuments } from '../../lib/demo/pipeline';
import { dateOf, KIND, monthAway, STITCH_KINDS, weave, type Stitch as Record_, type StitchKind, type Woven } from '../../lib/woven/stitches';
import { hang, HOLE, layOut, MONTHS, RISE, notePlace, outline, stitchAt, strandsOf } from '../../lib/woven/layout';
import { clothSummary, monthNames, spoken, stitchWords } from '../../lib/woven/words';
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
        expect(clothSummary(w)).toBe('635 payments and receipts from January 2025 to December 2025. Agrees: 608. Different dates: 7. Entry prepared: 17. No explanation: 1. On its way: 2.');
        expect(text).toContain(clothSummary(w));
    });
    it('is one stop on the keyboard, not 635, and reads out the record it is on', () => {
        // A real range control, so a phone's screen reader can move it too.
        expect(html.match(/<input/g)).toHaveLength(1); expect(html).not.toMatch(/tabindex/i);
        const control = html.match(/<input[^>]*>/)![0];
        for (const part of ['type="range"', 'aria-label="Every payment and receipt, by date"', 'min="1"', 'max="635"', 'value="1"', `aria-valuetext="${spoken(w.stitches[0], 'MYR')}"`]) expect(control).toContain(part);
        const described = /aria-describedby="([^"]+)"/.exec(control)![1];
        expect(html).toContain(`id="${described}"`);
        expect(text).toContain('Arrow keys move one record at a time, Page Up and Page Down one month.');
    });
    it('moves by month, and stays inside the year', () => {
        const kilat = w.stitches.findIndex(s => s.id === 'bank:BANK-FY-0496'), month = (i: number) => dateOf(w.stitches[i]).slice(0, 7);
        expect([monthAway(w, kilat, 1), monthAway(w, kilat, -1)].map(month)).toEqual(['2025-11', '2025-09']);
        expect([monthAway(w, kilat, 1) - 1, monthAway(w, kilat, -1) - 1].map(month)).toEqual(['2025-10', '2025-08']);
        expect([monthAway(w, 0, -1), monthAway(w, 9, -1), monthAway(w, 634, 1), monthAway(w, 630, 1)]).toEqual([0, 0, 634, 634]);
    });
    it('says a record as one sentence after another, the same facts the note shows', () => {
        const kilat = w.stitches.find(s => s.id === 'bank:BANK-FY-0496')!;
        expect(spoken(kilat, 'MYR')).toBe('Kilat Demo Trading. Bank: 21 October 2025, MYR\u00a0-7,450.00. Books: no record. No explanation. Nothing in your books says what it was for.');
    });
    it('names every thread colour it uses', () => {
        for (const g of w.groups) { expect(text).toContain(g.name); expect(html).toContain(`var(--thread-${g.thread + 1})`); }
    });
    it('takes every colour from the theme, so dark mode and paper follow', () => {
        expect(html).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i);
    });
    it('names the months above it, shorter when there is less room', () => {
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

describe('what is tied to the cloth', () => {
    let w: Woven;
    beforeAll(async () => {
        const files = ['demo-bank-statement-2025-fy-myr.csv', 'demo-general-ledger-2025-fy-myr.csv'];
        w = weave(await processDocuments(files.map(name => ({ name, bytes: new TextEncoder().encode(readFileSync(`public/demo/full-year/${name}`, 'utf8')), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }))))!;
    });
    /** Records spread over the year, the first and last day included, so a tag has to make room at both edges. */
    const some = (n: number) => Array.from({ length: n }, (_, i) => w.stitches[n === 1 ? 300 : Math.round((i * (w.stitches.length - 1)) / (n - 1))].id);

    const NONE = { left: 0, right: 0 }, WIDE = { left: 148, right: 20 };
    it('hangs nothing when nothing is open', () => { expect(hang(layOut(w, 900), [], NONE)).toEqual([]); });
    it.each([300, 343, 720, 980, 1200])('fills the row over a cloth %i px wide with the tags, as far as its card reaches on both sides', width => {
        for (const n of [1, 2, 3, 24]) for (const [left, right] of [[16, 16], [148, 20]]) {
            const l = layOut(w, width), tags = hang(l, some(n), { left, right });
            expect(tags.length, `${n} open`).toBeGreaterThan(0); expect(tags.length).toBeLessThanOrEqual(Math.min(n, 3));
            const across = [...tags].sort((a, b) => a.left - b.left);
            expect(across[0].left).toBe(-left); expect(across.at(-1)!.left + across.at(-1)!.width).toBeCloseTo(width + right, 0);
            for (const t of tags) { expect(t.width).toBeGreaterThanOrEqual(140); expect(t.width).toBeCloseTo(tags[0].width, 1); }
            for (let i = 1; i < across.length; i++) expect(across[i].left - across[i - 1].left - across[i - 1].width).toBeGreaterThanOrEqual(11.5);
        }
    });
    it('ties each string to its own tag, over the cloth, and lets it fall straight to its own stitch', () => {
        const l = layOut(w, 1200);
        for (const n of [1, 2, 3]) for (const t of hang(l, some(n), WIDE)) {
            const m = l.marks.find(x => x.stitch.id === t.id)!, [, x, y] = /^M([\d.-]+) ([\d.-]+)/.exec(t.string)!, [, over, across, end] = /([\d.-]+) ([\d.-]+)V([\d.-]+)$/.exec(t.string)!;
            expect(Number(x)).toBe(t.tie); expect(t.tie).toBeGreaterThanOrEqual(t.left + 39); expect(t.tie).toBeLessThanOrEqual(t.left + t.width - 39); expect(Number(y)).toBe(-(MONTHS + RISE + HOLE));
            expect(Number(over)).toBeCloseTo(m.x, 0); expect(Number(across)).toBeLessThan(-MONTHS); expect(Number(end)).toBeCloseTo(m.y - t.ring.r, 0);
            expect(t.ring).toMatchObject({ x: expect.closeTo(m.x, 0), y: expect.closeTo(m.y, 0) }); expect(t.ring.r).toBeGreaterThan(m.wide);
        }
    });
    it('leads only as far as the month on a phone, where a string over the narrow cloth hid it and ran on into the menu below', () => {
        for (const t of hang(layOut(w, 326), some(2), { left: 16, right: 16 })) { const end = Number(/V([\d.-]+)$/.exec(t.string)![1]); expect(end).toBeLessThan(-MONTHS + 1); expect(t.ring.y).toBeGreaterThan(0); }
    });
    it('says what the shapes are before them, marks the month and the stitch in yellow, and reaches both however high the words over the cloth are', () => {
        const html = renderToStaticMarkup(createElement(Cloth, { woven: w, hang: { title: 'All payments and receipts', about: 'A bigger shape is more money.', ids: ['bank:BANK-FY-0496'], tag: () => createElement('a', { href: '/reconciliation' }, 'Open'), words: null } }));
        const places = ['All payments and receipts', 'A bigger shape is more money.', 'aria-label="Thread colours"', 'data-cloth'].map(x => html.indexOf(x)); expect(places[0]).toBeGreaterThan(-1); expect(places).toEqual([...places].sort((a, b) => a - b));
        expect(/<span class="[^"]*bg-\[var\(--need\)\][^"]*">October<\/span>/.test(html)).toBe(true); expect(html).not.toMatch(/bg-\[var\(--need\)\][^"]*">September/); 
        // The disc lies over the weave with the open payment drawn on it once more, dark: its own colour can be as pale as the yellow.
        const disc = html.slice(html.indexOf('<circle')); expect(disc).toMatch(/^<circle[^>]*fill="var\(--need\)"/); expect(html.match(/<circle/g)).toHaveLength(1); expect(html.indexOf('<circle')).toBeGreaterThan(html.lastIndexOf('stroke="var(--thread-'));
        const own = strandsOf(layOut(w, 1000).marks.filter(m => m.stitch.id === 'bank:BANK-FY-0496')); expect(disc.match(/<path[^>]*stroke="var\(--on-need\)"/g)).toHaveLength(own.length); expect(own.length).toBeGreaterThan(0);
        const [t] = hang(layOut(w, 1200), some(1), WIDE, 150); expect(Number(/^M[\d.-]+ ([\d.-]+)/.exec(t.string)![1])).toBe(-(MONTHS + 150 + HOLE));
    });
    it('never crosses two strings, also when all their stitches are far from the tags', () => {
        // They go sideways at the same heights, so keeping their order at both ends keeps it all the way.
        const l = layOut(w, 1200), early = w.stitches.filter((_, i) => [4, 9, 30].includes(i)).map(x => x.id);
        for (const ids of [some(3), early]) {
            const tags = hang(l, ids, WIDE), order = (key: (t: (typeof tags)[number]) => number) => [...tags].sort((a, b) => key(a) - key(b)).map(t => t.id);
            expect(order(t => t.ring.x)).toEqual(order(t => t.tie)); expect(new Set(tags.map(t => t.string.replace(/[\d.-]+ (?=[\d.-]+)/g, '').replace(/V.*/, ''))).size).toBe(1);
        }
    });
    it('puts the words and the tags on the band before the cloth, and how to read it after, outside the picture so a keyboard reaches them', () => {
        const ids = ['bank:BANK-FY-0496'], html = renderToStaticMarkup(createElement(Cloth, { woven: w, hang: { ids, tag: id => createElement('a', { href: '/reconciliation' }, `Open ${id}`), words: createElement('p', null, 'FinGence checked'), legend: createElement('p', null, 'How to read it') } }));
        expect(html.match(/<a /g)).toHaveLength(1);
        const places = ['FinGence checked', 'aria-label="Needs you"', 'Open bank:BANK-FY-0496', '<input', 'How to read it'].map(x => html.indexOf(x));
        expect(places[0]).toBeGreaterThan(-1); expect(places).toEqual([...places].sort((x, y) => x - y));
        // The page names each kind with its count, so the cloth's own list would say it twice.
        expect(html).not.toContain('What each stitch means');
    });
    it('names the months on paper for the width of paper', () => {
        const html = renderToStaticMarkup(createElement(Cloth, { woven: w }));
        expect(html).toContain('<span class="bg-[var(--loom)] print:hidden">September</span><span class="hidden print:inline">Sep</span>');
    });
    it('places tags as a share of the width, so they stay on the page when paper is narrower than the screen', () => {
        const html = renderToStaticMarkup(createElement(Cloth, { woven: w, hang: { ids: [w.stitches.at(-1)!.id], tag: () => createElement('a', { href: '/reconciliation' }, 'Open'), words: createElement('p', null, 'Words') } }));
        const [, wide, from] = /<li[^>]*style="width:([\d.]+)%;margin-left:(-[\d.]+)%"/.exec(html) ?? [];
        expect(Number(from)).toBeCloseTo(-100 * 148 / 960, 1); expect(Number(wide) + Number(from)).toBeCloseTo(100 + 100 * 20 / 960, 1);
    });
    it('puts what needs a person on the band and the cloth in a section under it, and never cuts a tag at a page break', () => {
        const html = renderToStaticMarkup(createElement(Cloth, { woven: w, hang: { ids: some(5), tag: () => createElement('a', { href: '/reconciliation' }, 'Open'), more: () => createElement('p', null, 'More'), words: createElement('p', null, 'Words') } }));
        const band = html.slice(html.indexOf('data-needs-band'), html.indexOf('class="card ')); expect(band).toContain('aria-label="Needs you"'); expect(band).toContain('More'); expect(band).not.toContain('data-cloth');
        expect(html.slice(html.indexOf('class="card '))).toContain('data-cloth');
        expect(/<div class="([^"]*)"[^>]*><ul aria-label="Needs you"/.exec(html)?.[1]).toContain('print:break-inside-avoid');
    });
    it('still shows the words when nothing is open', () => {
        const html = renderToStaticMarkup(createElement(Cloth, { woven: w, hang: { ids: [], tag: () => null, words: createElement('p', null, 'Nothing hangs loose.') } }));
        expect(html).toContain('Nothing hangs loose.'); expect(html).not.toContain('<circle');
    });
    it('keeps the most serious ones when there is no room for all', () => {
        const ids = some(24);
        expect(hang(layOut(w, 343), ids, NONE).map(t => t.id).sort()).toEqual(ids.slice(0, 2).sort());
        expect(hang(layOut(w, 1200), ids, NONE).map(t => t.id).sort()).toEqual(ids.slice(0, 3).sort());
    });
});

describe('a note beside a point on a chart', () => {
    it.each([240, 288, 343, 620])('stays on a chart %i px wide, wherever the point is', width => {
        for (let x = 0; x <= width; x += 1) {
            const { maxWidth, left, right } = notePlace(x, width);
            expect(maxWidth).toBeGreaterThanOrEqual(108); expect(maxWidth).toBeLessThanOrEqual(220);
            if (left !== undefined) { expect(left).toBeGreaterThan(x); expect(left + maxWidth).toBeLessThanOrEqual(width); }
            else { expect(width - right!).toBeLessThan(x); expect(width - right! - maxWidth).toBeGreaterThanOrEqual(0); }
        }
    });
});
