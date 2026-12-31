import { readFileSync } from 'node:fs';
import { tally } from '../../lib/reconciliation/tally';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { summarizeMonths } from '../../lib/cash-classification/classify';
import { groundingIndex, type GroundingIndex } from '../../lib/grounded-qa/tools';
import type { Fact, Value } from '../../lib/grounded-qa/facts';
import { toCents } from '../../lib/poc-anomalies/source';
import { runFinTool } from '../../lib/fin/tools';

/**
 * The assistant can look at some months inside a longer period. Every expectation is added up here from the verified
 * records themselves, never by the tool being tested.
 */
const doc = (path: string): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(join('public/demo', path))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
let year: GroundingIndex, march: GroundingIndex;
beforeAll(async () => {
    year = groundingIndex(await processDocuments(['bank-statement-2025-fy-myr', 'general-ledger-2025-fy-myr', 'bank-history-2024-01-to-2025-12-myr'].map(n => doc(`full-year/demo-${n}.csv`))))!;
    march = groundingIndex(await processDocuments(['bank-statement-2026-03', 'general-ledger-2026-03', 'bank-history-2025-04-to-2026-03'].map(n => doc(`demo-${n}.csv`))))!;
}, 120_000);

const facts = (index: GroundingIndex, name: string, args: object): Fact[] => {
    const r = runFinTool(index, { name, arguments: args }, []);
    if (!r.ok) throw new Error(r.error);
    return r.facts;
};
const error = (index: GroundingIndex, name: string, args: object) => { const r = runFinTool(index, { name, arguments: args }, []); return r.ok ? null : r.error; };
const cents = (v: Value) => { if (v.kind !== 'MONEY') throw new Error('not money'); return BigInt(v.cents); };
const n = (v: Value) => { if (v.kind !== 'COUNT') throw new Error('not a count'); return v.n; };
const Q2 = { from: '2025-04', to: '2025-06' }, MONTHS = ['2025-04', '2025-05', '2025-06'];
const inQ2 = () => year.rows.filter(r => MONTHS.includes(r.period));
const size = (v: bigint) => v < 0n ? -v : v;

describe('one quarter inside a year', () => {
    it('cash_summary adds up the records of those months and names them', () => {
        const [f] = facts(year, 'cash_summary', Q2), rows = inQ2().map(r => toCents(r.signedAmount));
        expect(cents(f.fields.moneyIn)).toBe(rows.filter(v => v > 0n).reduce((t, v) => t + v, 0n));
        expect(cents(f.fields.net)).toBe(rows.reduce((t, v) => t + v, 0n));
        expect(n(f.fields.transactions)).toBe(rows.length);
        expect(f.fields.period).toEqual({ kind: 'PERIOD', ym: '2025-04/2025-06' });
    });
    it('transactions and counterparties count only those months', () => {
        const [matching, ...rows] = facts(year, 'transactions', { direction: 'OUT', counterparty: null, sort: 'LARGEST', limit: 8, ...Q2 });
        const out = inQ2().filter(r => toCents(r.signedAmount) < 0n);
        expect(n(matching.fields.matching)).toBe(out.length);
        expect(matching.label).toContain('2025-04/2025-06');
        for (const f of rows) expect(MONTHS).toContain((f.fields.date as { iso: string }).iso.slice(0, 7));
        const paid = new Map<string, bigint>();
        for (const r of out) paid.set(r.counterparty, (paid.get(r.counterparty) ?? 0n) - toCents(r.signedAmount));
        const top = facts(year, 'counterparties', { direction: 'OUT', limit: 10, ...Q2 });
        for (const f of top) expect(cents(f.fields.total)).toBe(paid.get((f.fields.name as { text: string }).text));
        expect(cents(top[0].fields.total)).toBe([...paid.values()].reduce((a, b) => b > a ? b : a, 0n));
    });
    it('a counterparty with no record in those months is nothing found, not an error', () => {
        const seen = new Set(inQ2().map(r => r.counterparty)), absent = year.rows.find(r => !seen.has(r.counterparty))!.counterparty;
        const [f] = facts(year, 'transactions', { direction: 'ANY', counterparty: absent, sort: 'LATEST', limit: 3, ...Q2 });
        expect(n(f.fields.matching)).toBe(0);
    });
    it('categories add up to the same months of the books', () => {
        const [head, ...list] = facts(year, 'categories', { limit: 19, ...Q2 });
        const s = summarizeMonths(year.context.outputs.classification!, year.history, MONTHS)!;
        expect(n(head.fields.categories)).toBe(s.categories.length);
        expect(list.reduce((t, f) => t + cents(f.fields.net), 0n)).toBe(inQ2().reduce((t, r) => t + toCents(r.signedAmount), 0n));
        const rent = list.find(f => (f.fields.category as { text: string }).text === 'Rent')!;
        expect(size(cents(rent.fields.moneyOut))).toBe(size(BigInt(s.categories.find(c => c.category === 'Rent')!.outCents)));
    });
    it('reconciliation and anomalies cover only those months', () => {
        const p = year.context.outputs.periods.filter(x => MONTHS.includes(x.period));
        const [r] = facts(year, 'reconciliation', { status: 'ALL_EXCEPTIONS', ...Q2 });
        expect(cents(r.fields.difference)).toBe(p.reduce((t, x) => t + toCents(x.snapshot.cashMovement.signedDifference), 0n));
        expect(r.fields.reconciledMonths).toEqual({ kind: 'TEXT', text: MONTHS.join(', ') });
        const [a] = facts(year, 'anomalies', { severity: 'ANY', ...Q2 });
        expect(n(a.fields.candidates)).toBe(year.context.outputs.anomalies.filter(x => MONTHS.includes(x.row.period)).length);
        // The months added one by one find every candidate of the year exactly once.
        const all = year.statementMonths.reduce((t, m) => t + n(facts(year, 'anomalies', { severity: 'ANY', from: m, to: m })[0].fields.candidates), 0);
        expect(all).toBe(year.context.outputs.anomalies.length);
    });
    it('an open end runs to the edge of the statement, and the whole statement is the same as no months at all', () => {
        expect(facts(year, 'cash_summary', { from: '2025-10' })[0].fields.period).toEqual({ kind: 'PERIOD', ym: '2025-10/2025-12' });
        expect(facts(year, 'cash_summary', { to: '2025-02' })[0].fields.period).toEqual({ kind: 'PERIOD', ym: '2025-01/2025-02' });
        for (const [name, args] of [['cash_summary', {}], ['transactions', { direction: 'ANY', counterparty: null, sort: 'LARGEST', limit: 8 }], ['counterparties', { direction: 'ANY', limit: 10 }], ['reconciliation', { status: 'ALL_EXCEPTIONS' }], ['anomalies', { severity: 'ANY' }], ['categories', { limit: 19 }]] as const)
            expect(facts(year, name, { ...args, from: '2025-01', to: '2025-12' }), name).toEqual(facts(year, name, args));
    });
});

describe('months before the statement come from the verified history', () => {
    it('for cash, transactions, counterparties and categories', () => {
        const feb = march.history.filter(r => r.period === '2026-02'), range = { from: '2026-02', to: '2026-02' };
        const [cash] = facts(march, 'cash_summary', range);
        expect(cents(cash.fields.net)).toBe(feb.reduce((t, r) => t + toCents(r.signedAmount), 0n));
        expect(cash.sources).toEqual([{ kind: 'HISTORY', id: '2026-02' }]);
        expect(n(facts(march, 'transactions', { direction: 'ANY', counterparty: null, sort: 'LARGEST', limit: 1, ...range })[0].fields.matching)).toBe(feb.length);
        expect(facts(march, 'categories', { limit: 19, ...range }).slice(1).reduce((t, f) => t + cents(f.fields.net), 0n)).toBe(feb.reduce((t, r) => t + toCents(r.signedAmount), 0n));
    });
    it('but nothing was reconciled or checked for unusual records there, and the tool says so', () => {
        expect(error(march, 'reconciliation', { status: 'ALL_EXCEPTIONS', from: '2026-02', to: '2026-02' })).toMatch(/bank statement covers 2026-03/);
        expect(error(march, 'anomalies', { severity: 'ANY', from: '2026-02' })).toMatch(/bank statement covers 2026-03/);
    });
});

describe('months that make no sense are an error the model can read', () => {
    it.each([
        ['a month with no records', { from: '2019-01', to: '2019-02' }, /no verified records for 2019-01/i],
        ['the wrong way round', { from: '2025-06', to: '2025-04' }, /from.*after.*to/i],
        ['not a month', { from: '2025-13' }, /do not fit/],
        ['a month and a range together', { period: '2025-04', from: '2025-04' }, /not both/],
    ])('%s', (_, args, message) => expect(error(year, 'cash_summary', args)).toMatch(message));
});

describe('a category by name', () => {
    it('finds one category however many there are, and lists what exists when it is not there', () => {
        const [head, rent, ...none] = facts(year, 'categories', { limit: 5, category: 'rent' });
        expect(none).toEqual([]);
        expect(rent.fields.category).toEqual({ kind: 'TEXT', text: 'Rent' });
        expect(n(head.fields.categories)).toBe(year.context.outputs.classification!.current.categories.length);
        expect(error(year, 'categories', { limit: 5, category: 'Yacht' })).toMatch(/No category called Yacht.*Rent/);
    });
});

describe('cash ratios', () => {
    const only = (label: RegExp, index = year) => facts(index, 'cash_ratios', {}).find(f => label.test(f.label))!;
    it('money in against money out, and the largest payer and payee, from the bank records', () => {
        const amounts = year.rows.map(r => toCents(r.signedAmount)), moneyIn = amounts.filter(v => v > 0n).reduce((t, v) => t + v, 0n), moneyOut = -amounts.filter(v => v < 0n).reduce((t, v) => t + v, 0n);
        const f = only(/Money in against money out/);
        expect([cents(f.fields.moneyIn), cents(f.fields.moneyOut)]).toEqual([moneyIn, moneyOut]);
        expect(f.fields.inAsShareOfOut).toEqual({ kind: 'PERCENT', tenths: Math.round(Number(moneyIn) / Number(moneyOut) * 1000) });
        const paid = new Map<string, bigint>();
        for (const r of year.rows) { const v = toCents(r.signedAmount); if (v < 0n) paid.set(r.counterparty, (paid.get(r.counterparty) ?? 0n) - v); }
        const [name, total] = [...paid].sort((a, b) => Number(b[1] - a[1]))[0], payee = only(/Largest payee/);
        expect([payee.fields.name, cents(payee.fields.total)]).toEqual([{ kind: 'TEXT', text: name }, total]);
        expect(payee.fields.share).toEqual({ kind: 'PERCENT', tenths: Math.round(Number(total) / Number(moneyOut) * 1000) });
    });
    it('months of cash left uses the verified closing balance, and says when there is none', () => {
        const f = only(/Months of cash left/), plan = year.context.outputs.cashPlan!;
        if (plan.status !== 'AVAILABLE') throw new Error('the full-year sample has a plan');
        const balance = toCents(plan.history.find(h => h.period === '2025-12')!.balance!), out = -year.rows.map(r => toCents(r.signedAmount)).filter(v => v < 0n).reduce((t, v) => t + v, 0n);
        expect(cents(f.fields.closingBalance)).toBe(balance);
        expect(f.fields.months).toEqual({ kind: 'TEXT', text: (Math.round(Number(balance) * 12 / Number(out) * 10) / 10).toFixed(1) });
        const without: GroundingIndex = { ...year, context: { ...year.context, outputs: { ...year.context.outputs, cashPlan: null } } };
        expect(only(/Months of cash left/, without).fields.status).toEqual({ kind: 'TEXT', text: 'Not available: these documents have no closing balance that FinGence could verify.' });
    });
    it('share of bank records that are in the books as well, by the number of every page', () => {
        const { both, bank } = tally(year.context)!, f = only(/Bank records that are in the books as well/);
        expect([n(f.fields.onBothSides), n(f.fields.bankRecords)]).toEqual([both, bank]); expect([both, bank]).toEqual([615, 633]);
        expect(f.fields.share).toEqual({ kind: 'PERCENT', tenths: Math.round(both / bank * 1000) });
    });
    it('says which ratios bank and cash records cannot give', () => {
        expect((only(/cannot be worked out/).fields.note as { text: string }).text).toMatch(/Profit margin, current ratio and debt ratio/);
    });
});

describe('record_source: the document and line a record came from', () => {
    it('points at the very line of the file that holds the record', () => {
        for (const [id, file] of [['BANK-DEMO-0003', 'demo-bank-statement-2026-03.csv'], ['GL-DEMO-0003', 'demo-general-ledger-2026-03.csv']]) {
            const f = facts(march, 'record_source', { recordId: id }).find(x => (x.fields.document as { text: string }).text === file)!;
            const line = readFileSync(join('public/demo', file), 'utf8').split(/\r?\n/)[n(f.fields.line) - 1];
            expect(line, id).toContain(id);
        }
    });
    it('says plainly when the record is not in this run', () => {
        expect(error(march, 'record_source', { recordId: 'NOPE-1' })).toBe('No record NOPE-1 in this run.');
    });
});
