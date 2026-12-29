import { describe, expect, it } from 'vitest';
import { CASES, storyOf } from '../../lib/cases';
import { RECORDED } from '../../lib/cases/words';
import { SETTLED_ALONE } from '../../lib/inbox/company';

/** Claude's own words stand on a page that is shown to others, so nothing in them may be told by the papers otherwise. */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
describe('what Claude said about the cases', () => {
    it('is recorded for each one that reaches a person, by a named model on a real day, and for no other', () => {
        expect(Object.keys(RECORDED).sort()).toEqual(CASES.filter(c => !SETTLED_ALONE.has(c.kind)).map(c => c.kind).sort());
        for (const [kind, r] of Object.entries(RECORDED)) { expect(r.by, kind).toMatch(/^Claude /); expect(r.on).toMatch(/^2026-12-\d\d$/); expect(r.sentences.length, kind).toBeGreaterThan(0); for (const s of r.sentences) expect(s, kind).toMatch(/[.!?”]$/); }
    });
    it.each(Object.keys(RECORDED) as (keyof typeof RECORDED)[])('%s: every amount and every date in it stands in the papers of that morning', async kind => {
        const s = await storyOf(kind), said = RECORDED[kind]!.sentences.join(' '), rows = [...s.context.outputs.bankRows, ...s.context.outputs.history.rows], ledger = s.context.outputs.reconciliation!.rows.ledger;
        const amounts = new Set([...rows.map(r => r.amount), ...ledger.map(l => (Math.abs(Number(l.signedCents)) / 100).toFixed(2))].map(a => Number(a).toFixed(2))), days = new Set([...rows.map(r => r.date), ...ledger.map(l => l.date)]);
        // What all payments to this payee come to may be said as well.
        const paid = rows.filter(r => r.counterparty === s.payee && r.direction === 'Debit'), once = [...new Map(paid.map(r => [`${r.date}|${r.amount}|${r.description}`, r])).values()]; amounts.add(once.reduce((n, r) => n + Number(r.amount), 0).toFixed(2));
        for (const [, a] of said.matchAll(/MYR ([\d,]+\.\d\d)/g)) expect(amounts.has(a.replaceAll(',', '')), `${kind}: MYR ${a}`).toBe(true);
        for (const [, d, m, y] of said.matchAll(/\b(\d{1,2}) ([A-Z][a-z]+) (20\d\d)\b/g)) expect(days.has(`${y}-${String(MONTHS.indexOf(m) + 1).padStart(2, '0')}-${d.padStart(2, '0')}`), `${kind}: ${d} ${m} ${y}`).toBe(true);
        // An amount with its day is one record, and the latest payment before this one really is the latest.
        const iso = (d: string, m: string, y: string) => `${y}-${String(MONTHS.indexOf(m) + 1).padStart(2, '0')}-${d.padStart(2, '0')}`, records = new Set([...rows.map(r => `${Number(r.amount).toFixed(2)}|${r.date}`), ...ledger.map(l => `${(Math.abs(Number(l.signedCents)) / 100).toFixed(2)}|${l.date}`)]);
        for (const [all, a, d, m, y] of said.matchAll(/MYR ([\d,]+\.\d\d) (?:on|dated) (\d{1,2}) ([A-Z][a-z]+) (20\d\d)/g)) expect(records.has(`${a.replaceAll(',', '')}|${iso(d, m, y)}`), `${kind}: ${all}`).toBe(true);
        for (const [, a, d, m, y] of said.matchAll(/latest earlier payment to this payee(?: was|,) MYR ([\d,]+\.\d\d) on (\d{1,2}) ([A-Z][a-z]+) (20\d\d)/g)) { const before = once.filter(r => r.date < s.day).map(r => r.date).sort().at(-1); expect(`${kind} ${iso(d, m, y)}`).toBe(`${kind} ${before}`); expect(a).toMatch(/\d/); }
        // It says of an open one never that it is settled, and is short enough for one screen.
        expect(said.length, kind).toBeLessThanOrEqual(240); expect(said).not.toMatch(/\b(settled|resolved|cleared)\b/);
    });
});
