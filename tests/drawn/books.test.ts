import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { laid } from '../../components/drawn/river';
import { across, SidesDrawn } from '../../components/drawn/sides';
import { riverOf, shareOf, type Branch } from '../../lib/drawn/river';
import { sidesOf } from '../../lib/drawn/sides';
import { papersThrough } from '../../lib/inbox/company';
import { tally } from '../../lib/reconciliation/tally';
import { settledDifferences, unidentifiedItems, waitingEntries, withEntries } from '../../lib/reconciliation/identify';
import { readToday } from '../../lib/today';

/** The two sides and the river hold every record and every cent, and count what the pages count. */
const files = (list: string[]) => list.map(f => ({ name: f.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(`public/demo/${f}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }));
const runs: Record<string, ProcessingContext> = {};
beforeAll(async () => {
    runs.march = await processDocuments(files(['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv']));
    runs.year = await processDocuments(files(['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv']));
    runs.inbox = await processDocuments(papersThrough('2026-12-25').map(f => ({ name: f.name, bytes: new TextEncoder().encode(f.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const })));
}, 60_000);
const each = (check: (c: ProcessingContext, name: string) => void) => { for (const [name, c] of Object.entries(runs)) check(c, name); };

describe('bank and books as two sides', () => {
    it('hold every record of both once', () => each((c, name) => { const s = sidesOf(c)!, n = (side: 'bank' | 'books') => s.threads.reduce((t, x) => t + (x[side] === null ? 0 : x.n), 0); expect([n('bank'), n('books')], name).toEqual([c.outputs.reconciliation!.rows.bank.length, c.outputs.reconciliation!.rows.ledger.length]); }));
    it('count as many threads as the page says are matched, and as many loose ends as need somebody', () => each((c, name) => { const s = sidesOf(c)!, r = c.outputs.resolution!; expect(s.counts.agrees, name).toBe(r.totals.transactions); expect(s.counts.late, name).toBe(r.totals.timing - r.totals.resolutions.TIMING_OPEN); expect(s.counts.need, name).toBe(new Set([...r.attention, ...unidentifiedItems(r)].map(i => i.id)).size); }));
    it('count as settled what the page counts as settled', () => each((c, name) => { const s = sidesOf(c)!; expect(s.counts.waits + s.counts.late, name).toBe(settledDifferences(c.outputs.resolution!)); expect(s.counts.unsaid, name).toBe(0); }));
    it('tie a thread at both ends, and stay within the period', () => each((c, name) => { const s = sidesOf(c)!; for (const t of s.threads) { if (t.kind === 'agrees' || t.kind === 'late') expect([t.bank, t.books], name).not.toContain(null); for (const d of [t.bank, t.books]) if (d !== null) { expect(d).toBeGreaterThanOrEqual(0); expect(d).toBeLessThanOrEqual(s.days); } } }));
});
describe('a bank record against two entries in the books', () => {
    const swapped = async () => { const [bank, books, past] = files(['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv']); return processDocuments([bank, { ...books, bytes: new TextEncoder().encode(new TextDecoder().decode(books.bytes).replaceAll('2569.94', '2560.00')) }, past]); };
    it('is one thing that needs somebody, as the page counts it, with a thread to each entry and no record left out', async () => {
        const c = await swapped(), r = c.outputs.resolution!, s = sidesOf(c)!, need = s.threads.filter(t => t.kind === 'need'); expect(r.attention).toHaveLength(1); expect(r.attention[0].ledgerRecordIds).toHaveLength(2);
        expect(s.counts.need).toBe(1); expect(need).toHaveLength(2); expect(need.every(t => t.books !== null && (t.bank !== null || t.tied !== undefined))).toBe(true);
        for (const [side, rows] of [['bank', c.outputs.reconciliation!.rows.bank], ['books', c.outputs.reconciliation!.rows.ledger]] as const) expect(s.threads.reduce((n, t) => n + (t[side] === null ? 0 : t.n), 0)).toBe(rows.length);
    });
});
it('a month stands where its first day is on the loom', () => each((c, name) => {
    const s = sidesOf(c)!, html = renderToStaticMarkup(createElement(SidesDrawn, { context: c, whole: true, bank: '1', books: '2', difference: '' })), labels = [...html.matchAll(/style="left:([\d.]+)%"/g)].map(m => Number(m[1])), day = (iso: string) => (Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${s.from}T00:00:00Z`)) / 86_400_000, firsts = [...new Set([...Array(s.days + 1).keys()].map(d => new Date(Date.parse(`${s.from}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10)).filter(d => d.endsWith('-01')))];
    expect(labels.length, name).toBeGreaterThan(0); for (const f of firsts) expect(labels.some(l => Math.abs(l - across(day(f), s.days)) < 0.001), `${name} ${f}`).toBe(true); expect(Math.min(...labels)).toBeGreaterThanOrEqual(across(0, s.days));
}));
it('one payment that the books hold in two parts agrees once, and both parts hang from it', async () => {
    const [bank, books, past] = files(['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv']), text = new TextDecoder().decode(books.bytes), rent = text.split('\n').find(l => /JALAN DEMO PROPERTIES/i.test(l))!, parts = ['4000.00', '200.00'].map((v, i) => rent.replace(/^[^,]+/, `GL-PART-${i}`).replaceAll('4200.00', v)).join('\n');
    const c = await processDocuments([bank, { ...books, bytes: new TextEncoder().encode(text.replace(rent, parts)) }, past]), item = c.outputs.resolution!.periods[0].items.find(i => i.category === 'ENTRIES_ADD_UP')!, s = sidesOf(c)!; expect(item.ledgerRecordIds).toHaveLength(2);
    expect(s.counts).toEqual(sidesOf(runs.march)!.counts); const tied = s.threads.filter(t => t.tied !== undefined && t.kind === 'agrees'); expect(tied).toHaveLength(1); expect(tied[0].bank).toBeNull(); expect(tied[0].books).not.toBeNull();
    expect(s.threads.filter(t => t.kind === 'agrees' && t.bank === null && t.tied === undefined)).toEqual([]);
});
it('a record that nothing speaks of is never called explained by a rule, and then the drawing does not say that nothing needs anybody', () => {
    const c = runs.march, r = c.outputs.resolution!, waiting = r.periods[0].items.filter(i => !i.link && i.bankRecordId === null || i.ledgerRecordIds.length === 0), without = { ...c, outputs: { ...c.outputs, resolution: { ...r, periods: r.periods.map(p => ({ ...p, items: p.items.filter(i => i !== waiting[0]) })) } } } as ProcessingContext;
    expect(sidesOf(c)!.counts.unsaid).toBe(0); expect(sidesOf(without)!.counts).toMatchObject({ unsaid: 1, waits: sidesOf(c)!.counts.waits - 1 });
    const words = (x: ProcessingContext) => renderToStaticMarkup(createElement(SidesDrawn, { context: x, whole: true, bank: '1', books: '2', difference: '' })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); expect(words(c)).toContain('Nothing here needs your attention'); expect(words(without)).toContain('1 not explained yet'); expect(words(without)).not.toContain('Nothing here needs');
});
it('says that an entry is ready, never that FinGence settled anything: a prepared entry is entered by Finance', () => each((c, name) => {
    const said = renderToStaticMarkup(createElement(SidesDrawn, { context: c, whole: true, bank: '1', books: '2', difference: '' })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const t = tally(c)!; expect(sidesOf(c)!.counts.waits, name).toBe(t.corrected + t.notAtBank); expect(said, name).toContain(t.corrected === t.entries ? `${t.corrected} corrected by a ready entry` : `${t.corrected} corrected by ${t.entries} ready entries`); if (t.notAtBank) expect(said, name).toContain(`${t.notAtBank} not at the bank yet`); expect(said, name).not.toMatch(/settle/i);
}));
it('says how many of the prepared entries wait until somebody knows what they were for, in the words of Today', () => {
    each((c, name) => { const r = c.outputs.resolution!, today = readToday(c)!.entries; expect(waitingEntries(r), name).toBe(r.entries.length - (today?.count ?? 0)); if (today) expect(waitingEntries(r), name).toBe(today.waiting); });
    expect(waitingEntries(runs.inbox.outputs.resolution!)).toBeGreaterThan(0);
    expect(withEntries(1, 0)).toBe('With the entry FinGence prepared, they agree.'); expect(withEntries(1, 1)).toBe('With the entry FinGence prepared, they agree. It waits until you know what it was for.');
    expect(withEntries(4, 0)).toBe('With the 4 entries FinGence prepared, they agree.'); expect(withEntries(18, 1)).toBe('With the 18 entries FinGence prepared, they agree. 1 of them waits until you know what it was for.');
    expect(withEntries(4, 3)).toBe('With the 4 entries FinGence prepared, they agree. 3 of them wait until you know what they were for.'); expect(withEntries(2, 2)).toBe('With the 2 entries FinGence prepared, they agree. All of them wait until you know what they were for.');
});
describe('the river of money', () => {
    it('is never wider than what flows through it, however many small ones there are, and tells a category from the balance by more than its name', () => {
        const tiny = (n: number): Branch[] => [{ name: 'Stays in the bank', cents: 1_000_000n, kind: 'category', of: 1 }, ...Array.from({ length: n }, (_, i): Branch => ({ name: `T${i}`, cents: 1n, kind: 'category', of: 1 })), { name: 'Stays in the bank', cents: 5n, kind: 'balance', of: 1 }], list = tiny(6), total = list.reduce((s, b) => s + b.cents, 0n), { branches } = laid(list, total);
        expect(branches.reduce((s, b) => s + b.thick, 0)).toBeCloseTo(190, 6); expect(Math.min(...branches.map(b => b.thick))).toBe(1); expect(branches.at(-1)!.start + branches.at(-1)!.thick).toBeCloseTo(190, 6); expect(new Set(branches.map(b => b.key)).size).toBe(branches.length);
    });
    it('is as wide on both sides, and what stays is the net movement', () => each((c, name) => {
        const k = c.outputs.classification!, r = riverOf(k)!, sum = (l: { cents: bigint }[]) => l.reduce((s, b) => s + b.cents, 0n), net = BigInt(k.current.netCents);
        expect(sum(r.from), name).toBe(sum(r.to)); expect(sum(r.from)).toBe(r.total); expect((net > 0n ? r.to : r.from).find(b => b.kind === 'balance')?.cents ?? 0n).toBe(net < 0n ? -net : net);
    }));
    it('says each share rounded, not cut, and never calls a small one nothing', () => {
        expect(shareOf(2_265_138n, 11_991_312n)).toBe('18.9%'); expect(shareOf(2_604_043n, 11_991_312n)).toBe('21.7%'); expect(shareOf(1n, 2n)).toBe('50.0%'); expect(shareOf(5n, 5n)).toBe('100.0%'); expect(shareOf(2_585n, 6_863_332n)).toBe('under 0.1%');
        each((c, name) => { const r = riverOf(c.outputs.classification!)!; for (const side of [r.from, r.to]) for (const b of side) { const said = shareOf(b.cents, r.total), exact = Number(b.cents) / Number(r.total) * 100; if (said.startsWith('under')) expect(exact, name).toBeLessThan(0.05); else expect(Math.abs(Number(said.slice(0, -1)) - exact), `${name} ${b.name}`).toBeLessThanOrEqual(0.0501); } });
    });
    it('puts the smallest together when there are many, and loses none of them', () => { const k = runs.year.outputs.classification!, out = k.current.categories.filter(c => BigInt(c.outCents) < 0n), r = riverOf(k)!; expect(r.to.filter(b => b.kind !== 'balance').reduce((n, b) => n + b.of, 0)).toBe(out.length); expect(r.to.length).toBeLessThanOrEqual(8); });
    it('takes from the balance what more went out than came in, and is not drawn when it does not add up', () => {
        const k = runs.march.outputs.classification!, cats = [{ ...k.current.categories[0], category: 'In', inCents: '100', outCents: '0' }, { ...k.current.categories[0], category: 'Out', inCents: '0', outCents: '-250' }];
        expect(riverOf({ ...k, current: { ...k.current, categories: cats, netCents: '-150' } })!.from.at(-1)).toMatchObject({ kind: 'balance', cents: 150n }); expect(riverOf({ ...k, current: { ...k.current, categories: cats, netCents: '-149' } })).toBeNull();
    });
});
