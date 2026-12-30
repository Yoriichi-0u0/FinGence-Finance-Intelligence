import { describe, expect, it } from 'vitest';
import { PATTERNS, paymentPatterns, type PatternId } from '../../lib/anomalies/patterns';
import type { SourceRow } from '../../lib/poc-anomalies/source';

/** Payments that stand out only a little: what the first rules missed (30 December 2026). Every name is invented. */
type Row = [id: string, date: string, payee: string, amount: string, description?: string];
const rows = (list: Row[]): SourceRow[] => list.map(([rowId, date, counterparty, amount, description = 'TRANSFER']) => {
    const out = amount.startsWith('-');
    return { rowId, sourceTransactionId: null, businessId: 'B', businessName: 'B', currency: 'MYR', date, period: date.slice(0, 7), description, direction: out ? 'Debit' : 'Credit', amount: amount.replace('-', ''), signedAmount: amount, counterparty, reference: `R${rowId}` };
});
const flags = (now: Row[], before: Row[] = [], books: Record<string, string> = {}) => paymentPatterns(rows(now), rows(before), new Map(Object.entries(books))).map(c => [c.row.rowId, ...c.findings.map(f => f.ruleId)] as [string, ...PatternId[]]);
const monthly = (key: string, payee: string, day: string, amount: (i: number) => number, text: (i: number) => string): Row[] => Array.from({ length: 12 }, (_, i) => [`${key}${i}`, `${new Date(Date.UTC(2025, 2 + i, 1)).toISOString().slice(0, 7)}-${day}`, payee, `-${amount(i).toFixed(2)}`, text(i)]);
/** A year before March 2026: rent, a steady supplier (900 to 1,120), an uneven one (150 to 1,470), and small costs. */
const STEADY = monthly('s', 'Alpha Supplies Sdn Bhd', '09', i => 900 + i * 20, i => `PAYMENT FOR INV-${100 + i * 10}`);
const UNEVEN = monthly('u', 'Beta Trading', '17', i => (i % 4 === 3 ? 1350 + i * 11 : 150 + i * 9), i => `PAYMENT FOR INV-${105 + i * 10}`);
const YEAR = [...monthly('r', 'Landlord', '02', () => 3000, () => 'OFFICE RENTAL'), ...STEADY, ...UNEVEN, ...monthly('c', 'Kiosk Enterprise', '21', i => 80 + i, i => `INV-${800 + i}`)];

describe('payments that stand out only a little', () => {
    it('two and a half times the most ever paid, to a supplier that always gets about the same', () => {
        const pay = (amount: string): Row[] => [['1', '2026-03-10', 'Alpha Supplies Sdn Bhd', amount, 'PAYMENT FOR INV-901']];
        expect(flags(pay('-2800.00'), YEAR)).toEqual([['1', 'FAR_ABOVE_USUAL']]);
        expect(flags(pay('-2799.99'), YEAR)).toEqual([]);
        expect(paymentPatterns(rows(pay('-3024.00')), rows(YEAR))[0].findings[0].saw).toBe('it is 2.7 times the most FinGence has seen paid to Alpha Supplies Sdn Bhd before (MYR 1,120.00)');
    });
    it('but not where amounts jump about, where little is known, or where nobody sends an invoice', () => {
        // A supplier with small and large orders gets one that is larger still: only five times the most says something.
        const most = Math.max(...UNEVEN.map(r => -Number(r[3])));
        expect(flags([['1', '2026-03-20', 'Beta Trading', `-${(most * 4.9).toFixed(2)}`, 'INV-902']], YEAR)).toEqual([]);
        expect(flags([['1', '2026-03-20', 'Beta Trading', `-${(most * 5).toFixed(2)}`, 'INV-902']], YEAR)).toEqual([['1', 'FAR_ABOVE_USUAL']]);
        expect(flags([['1', '2026-03-10', 'Alpha Supplies Sdn Bhd', '-3000.00', 'INV-901']], YEAR.filter(r => r[0] !== 's0'))).toEqual([]);
        const tax = STEADY.map(r => [`t${r[0]}`, r[1], 'LHDN', r[3], 'PCB'] as Row);
        expect(flags([['1', '2026-03-10', 'LHDN', '-3000.00', 'PCB']], [...YEAR, ...tax])).toEqual([]);
        // Little money for this business.
        expect(flags([['1', '2026-03-10', 'Kiosk Enterprise', '-270.00', 'INV-990']], YEAR)).toEqual([]);
    });
    it('a round first payment without an invoice, a little above what suppliers usually get', () => {
        expect(flags([['1', '2026-03-10', 'Newcomer Resources', '-1500.00', 'PAYMENT ON ACCOUNT']], YEAR)).toEqual([['1', 'FIRST_PAYMENT_NO_INVOICE']]);
        // An uneven sum is what a bill looks like, a small one is no reason to look, and an invoice answers it.
        expect(flags([['1', '2026-03-10', 'Newcomer Resources', '-1487.35', 'PAYMENT ON ACCOUNT']], YEAR)).toEqual([]);
        expect(flags([['1', '2026-03-10', 'Newcomer Resources', '-200.00', 'PAYMENT ON ACCOUNT']], YEAR)).toEqual([]);
        expect(flags([['1', '2026-03-10', 'Newcomer Resources', '-1500.00', 'PAYMENT FOR INV-77']], YEAR)).toEqual([]);
        // Where nothing ever names an invoice, a missing one says nothing.
        expect(flags([['1', '2026-03-10', 'Newcomer Resources', '-1500.00', 'TRANSFER']], YEAR.map(r => [r[0], r[1], r[2], r[3], 'TRANSFER'] as Row))).toEqual([]);
    });
    it('three payments just under one round limit, also to a supplier that gets larger sums', () => {
        const large = monthly('g', 'Gamma Works', '12', i => 14000 + i * 900, i => `INV-${600 + i}`);
        const three = (amounts: string[], days = ['05', '05', '06']): Row[] => amounts.map((a, i) => [`${i + 1}`, `2026-03-${days[i]}`, 'Gamma Works', `-${a}`, `INV-95${i}`]);
        expect(flags(three(['9900.00', '9750.00', '9620.50']), [...YEAR, ...large])).toEqual([['3', 'SEVERAL_AT_ONCE']]);
        // The same three a little lower are under no limit: ordinary orders of this supplier.
        expect(flags(three(['8300.00', '8150.00', '8020.50']), [...YEAR, ...large])).toEqual([]);
        expect(flags(three(['9900.00', '9750.00', '10050.00']), [...YEAR, ...large])).toEqual([]);
        expect(flags(three(['9900.00', '9750.00', '9620.50'], ['05', '12', '19']), [...YEAR, ...large])).toEqual([]);
    });

    it('the same paper paid again, in whatever way the supplier numbers it, weeks later as well', () => {
        for (const n of ['T-80134', '2025/7972', '080180', 'KPS26-103']) {
            const past = monthly('k', 'Delta Bakery Supplies', '06', i => 700 + i * 13.37, i => n.replace(/\d{3}$/, String(200 + i))), now: Row[] = [['1', '2026-03-02', 'Delta Bakery Supplies', '-1890.00', n], ['2', '2026-03-31', 'Delta Bakery Supplies', '-1890.00', n]];
            expect(flags(now, [...YEAR, ...past]), n).toEqual([['2', 'SAME_INVOICE_AGAIN']]);
            // Two papers are two payments, also of one amount, and so is the second part of one.
            expect(flags([now[0], ['2', '2026-03-04', 'Delta Bakery Supplies', '-1890.40', n.replace(/\d$/, '9')]], [...YEAR, ...past]), n).toEqual([]);
            expect(flags(now, [...YEAR, ...past], { 1: 'Part payment 1', 2: 'Part payment 2' }), n).toEqual([]);
        }
        // An account number that every payment carries, a date and a cheque number are no papers.
        for (const text of ['ACC 4471220', '2026-03', '17/03/2026', 'CHQ 000881']) expect(flags([['1', '2026-03-02', 'Newcomer Resources', '-1500.00', `PAYMENT ${text}`]], YEAR), text).toEqual([['1', 'FIRST_PAYMENT_NO_INVOICE']]);
    });
    it('a regular payment made twice, when the bank prints nothing but the name', () => {
        const lease = monthly('l', 'Tanjung Copier', '21', () => 587.5, () => 'Tanjung Copier');
        expect(flags([['1', '2026-03-21', 'Tanjung Copier', '-587.50', 'Tanjung Copier'], ['2', '2026-03-25', 'Tanjung Copier', '-587.50', 'Tanjung Copier']], [...YEAR, ...lease])).toEqual([['2', 'REGULAR_PAYMENT_TWICE']]);
        // Two weeks later it is mostly the next one, paid early.
        expect(flags([['1', '2026-03-21', 'Tanjung Copier', '-587.50', 'Tanjung Copier'], ['2', '2026-04-07', 'Tanjung Copier', '-587.50', 'Tanjung Copier']], [...YEAR, ...lease])).toEqual([]);
        // Rent is owed on a fixed day, so two within three weeks are two.
        expect(flags([['1', '2026-03-02', 'Landlord', '-3000.00', 'OFFICE RENTAL'], ['2', '2026-03-17', 'Landlord', '-3000.00', 'OFFICE RENTAL']], YEAR)).toEqual([['2', 'REGULAR_PAYMENT_TWICE']]);
        // Wages of a crew every week fall on one amount now and then, and are not monthly.
        const crew: Row[] = Array.from({ length: 40 }, (_, i) => [`w${i}`, new Date(Date.UTC(2025, 4, 24 + i * 7)).toISOString().slice(0, 10), 'Crew', i % 5 === 4 ? '-700.00' : `-${650 + (i % 5) * 10}.00`, 'WEEKLY PAY']);
        expect(flags(crew.filter(r => r[1] >= '2026-02'), [...YEAR, ...crew.filter(r => r[1] < '2026-02')])).toEqual([]);
    });
    it('the same exact amount weeks later, but not a standard price', () => {
        const fuel = (amount: (i: number) => number): Row[] => monthly('f', 'Pump Station', '05', amount, () => 'FUEL'), now: Row[] = [['1', '2026-03-04', 'Pump Station', '-1348.95', 'FUEL'], ['2', '2026-03-31', 'Pump Station', '-1348.95', 'FUEL']];
        expect(flags(now, [...YEAR, ...fuel(i => 1210.4 + i * 17.13)])).toEqual([['2', 'SAME_AMOUNT_AGAIN']]);
        expect(flags(now, [...YEAR, ...fuel(i => (i % 3 ? 1348.95 : 899.3))])).toEqual([]);
        expect(flags([now[0], ['2', '2026-04-12', 'Pump Station', '-1348.95', 'FUEL']], [...YEAR, ...fuel(i => 1210.4 + i * 17.13)])).toEqual([]);
    });
    it('a first payment whose text says what was bought is no stranger, and vague words say nothing', () => {
        const pay = (text: string, memo?: string) => flags([['1', '2026-03-10', 'Newcomer Resources', '-1500.00', text]], YEAR, memo ? { 1: memo } : {});
        for (const text of ['SIGNBOARD', 'WIRING WORKS', 'HALL BOOKING DEPOSIT']) expect(pay(text), text).toEqual([]);
        expect(pay('TRANSFER', 'Gate repair')).toEqual([]);
        for (const text of ['COMMISSION', 'AS INSTRUCTED', 'SPECIAL PROJECT', 'CONSULTANCY FEE', 'IBG NEWCOMER RESOURCES', 'LOAN TO DIRECTOR']) expect(pay(text), text).toEqual([['1', 'FIRST_PAYMENT_NO_INVOICE']]);
    });

    it('says it in few enough words for the assistant, which takes no text over 400 characters', () => {
        // One payment to a known payee that breaks two rules at once names ten earlier payments.
        const long = Array.from({ length: 5 }, (_, i): Row => [`BANK-DEMO-000${i}`, `2026-03-0${2 + (i >> 1)}`, 'Alpha Supplies Sdn Bhd', `-${2990 - i * 10}.00`, `INV-90${i}`]);
        for (const c of paymentPatterns(rows(long), rows(YEAR))) for (const f of c.findings) expect(f.rationale.length, f.rationale).toBeLessThanOrEqual(400);
        for (const [id, { basis }] of Object.entries(PATTERNS)) expect(basis.length, id).toBeLessThanOrEqual(210);
    });
});
