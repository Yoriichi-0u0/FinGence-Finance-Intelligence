import { describe, expect, it } from 'vitest';
import { paymentPatterns } from '../../lib/anomalies/patterns';
import { business, type Bad, type Style } from './business';

const STYLES: Style[] = ['INVOICES', 'PLAIN', 'BOOKS'], SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
/** Each month of the second year judged on its own, with the twelve months before it as the bank history. */
function months(style: Style, bad: boolean) {
    const found = new Map<Bad, number>(), all = new Map<Bad, number>(), wrong: string[] = []; let judged = 0, right = 0;
    for (const seed of SEEDS) {
        const b = business(seed, style, 24, bad), periods = [...new Set(b.rows.map(r => r.period))].sort();
        for (const [i, p] of periods.entries()) if (i >= 12) {
            const now = b.rows.filter(r => r.period === p), flags = paymentPatterns(now, b.rows.filter(r => r.period < p && r.period >= periods[i - 12]), b.books), kinds = new Set(now.flatMap(r => b.bad.get(r.rowId) ?? []));
            judged++;
            for (const k of kinds) all.set(k, (all.get(k) ?? 0) + 1);
            const hit = new Set<Bad>();
            for (const f of flags) { const k = b.bad.get(f.row.rowId); if (!k) wrong.push(`${f.row.date} ${f.row.counterparty}: ${f.findings.map(x => x.ruleId).join()}`); else if (!hit.has(k)) { hit.add(k); right++; found.set(k, (found.get(k) ?? 0) + 1); } }
        }
    }
    return { judged, right, wrong, found, all, planted: [...all.values()].reduce((a, b) => a + b, 0) };
}

describe('a lifelike business, ten times over', () => {
    const calm = STYLES.map(s => months(s, false)), bad = STYLES.map(s => months(s, true)), sum = (list: ReturnType<typeof months>[], of: (m: ReturnType<typeof months>) => number) => list.reduce((t, m) => t + of(m), 0);
    it.each(STYLES)('raises at most one false alarm in ten ordinary months (%s)', style => {
        const m = calm[STYLES.indexOf(style)];
        expect(m.judged).toBe(120);
        expect(m.wrong.length, m.wrong.join('\n')).toBeLessThanOrEqual(12);
    });
    it('is right in at least 85 of 100 warnings when one payment a month is bad, and in at least 60 when two a year are', () => {
        const right = sum(bad, m => m.right), found = right / sum(bad, m => m.planted), wrongAMonth = sum(calm, m => m.wrong.length) / sum(calm, m => m.judged);
        expect(right / (right + sum(bad, m => m.wrong.length))).toBeGreaterThanOrEqual(.85);
        expect((2 * found) / (2 * found + 12 * wrongAMonth)).toBeGreaterThanOrEqual(.6);
    });
    it.each(STYLES)('finds what was planted, and what it misses is known (%s)', style => {
        const m = bad[STYLES.indexOf(style)], missed = Object.fromEntries([...m.all].flatMap(([k, n]) => { const x = n - (m.found.get(k) ?? 0); return x ? [[k, x]] : []; }));
        expect(m.planted).toBe(120);
        // An invoice paid again after more than a week, when the second payment is not booked and the bank prints no number, looks like the next
        // delivery. Where nothing ever names an invoice, a missing one says nothing. One split is said on an ordinary payment of about its size two days later.
        expect(missed).toEqual({ INVOICES: { SPLIT: 1 }, PLAIN: { STRANGER: 20, INVOICE_TWICE: 8, SPLIT: 1 }, BOOKS: { INVOICE_TWICE: 8, SPLIT: 1 } }[style]);
    });
});
