import { describe, expect, it } from 'vitest';
import { paymentPatterns, type PatternId } from '../../lib/anomalies/patterns';
import type { SourceRow } from '../../lib/poc-anomalies/source';

import { quickest } from '../fixtures/quickest';

type Row = [id: string, date: string, payee: string, amount: string, description?: string];
const rows = (list: Row[]): SourceRow[] => list.map(([rowId, date, counterparty, amount, description = 'TRANSFER']) => {
    const out = amount.startsWith('-');
    return { rowId, sourceTransactionId: null, businessId: 'B', businessName: 'B', currency: 'MYR', date, period: date.slice(0, 7), description, direction: out ? 'Debit' : 'Credit', amount: amount.replace('-', ''), signedAmount: amount, counterparty, reference: `R${rowId}` };
});
const flags = (now: Row[], before: Row[] = [], books: Record<string, string> = {}) => paymentPatterns(rows(now), rows(before), new Map(Object.entries(books))).map(c => [c.row.rowId, ...c.findings.map(f => f.ruleId)] as [string, ...PatternId[]]);
/** A year of ordinary business before March 2026: rent once a month, two suppliers with invoices, and small costs. */
const YEAR: Row[] = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(2025, 2 + i, 1)).toISOString().slice(0, 7), n = 100 + i * 10; return [
    [`H${i}a`, `${d}-02`, 'Landlord', '-3000.00', 'OFFICE RENTAL'], [`H${i}b`, `${d}-09`, 'Alpha Supplies Sdn Bhd', `-${900 + i * 20}.00`, `PAYMENT FOR INV-${n}`],
    [`H${i}c`, `${d}-17`, 'Beta Trading', `-${1500 - i * 30}.00`, `PAYMENT FOR INV-${n + 5}`], [`H${i}d`, `${d}-21`, 'Sundry payee', '-80.00', 'OFFICE COSTS']] as Row[]; }).flat();

describe('payments the books cannot settle', () => {
    it('finds nothing in an ordinary month', () => {
        expect(flags([['1', '2026-03-02', 'Landlord', '-3000.00', 'OFFICE RENTAL'], ['2', '2026-03-10', 'Alpha Supplies Sdn Bhd', '-1190.00', 'PAYMENT FOR INV-901'], ['3', '2026-03-18', 'Beta Trading', '-1400.00', 'PAYMENT FOR INV-902'], ['4', '2026-03-20', 'Customer', '9000.00', 'RECEIPT']], YEAR)).toEqual([]);
    });

    it('the same invoice paid again, also when the first payment lies in an earlier month', () => {
        expect(flags([['1', '2026-03-03', 'Alpha', '-500.00', 'PAYMENT FOR INV829'], ['2', '2026-03-11', 'ALPHA ', '-500.00', 'Invoice no. 829']])).toEqual([['2', 'SAME_INVOICE_AGAIN']]);
        expect(flags([['1', '2026-03-03', 'Beta Trading', '-1170.00', 'PAYMENT FOR INV-215']], YEAR)).toEqual([['1', 'SAME_INVOICE_AGAIN']]);
    });
    it.each<[string, Row[]]>([
        ['another invoice', [['1', '2026-03-03', 'Alpha', '-500.00', 'PAYMENT FOR INV829'], ['2', '2026-03-04', 'Alpha', '-500.00', 'PAYMENT FOR INV830']]],
        ['another amount: the rest of it', [['1', '2026-03-03', 'Alpha', '-500.00', 'PAYMENT FOR INV829'], ['2', '2026-03-11', 'Alpha', '-200.00', 'PAYMENT FOR INV829']]],
        ['an equal instalment', [['1', '2026-03-03', 'Alpha', '-500.00', 'INV829 PART 1'], ['2', '2026-03-11', 'Alpha', '-500.00', 'INV829 PART 2']]],
        ['another payee', [['1', '2026-03-03', 'Alpha', '-500.00', 'INV829'], ['2', '2026-03-11', 'Beta', '-500.00', 'INV829']]],
        ['money back', [['1', '2026-03-03', 'Alpha', '-500.00', 'INV829'], ['2', '2026-03-11', 'Alpha', '500.00', 'INV829']]],
        ['an account number on a new monthly payment', [['1', '2026-02-05', 'Broadband', '-158.00', 'ACC88123456'], ['2', '2026-03-05', 'Broadband', '-158.00', 'ACC88123456']]],
        ['a hire-purchase agreement', [['1', '2026-02-05', 'Bank', '-1250.00', 'HP AGREEMENT HP4471220'], ['2', '2026-03-06', 'Bank', '-1250.00', 'HP AGREEMENT HP4471220']]],
        ['one that came back in between and was sent again', [['1', '2026-03-03', 'Alpha', '-500.00', 'INV829'], ['1r', '2026-03-05', 'Alpha', '500.00', 'RETURNED'], ['2', '2026-03-11', 'Alpha', '-500.00', 'INV829']]],
        ['a contract number that every payment carries', ['2026-01-05', '2026-02-05', '2026-03-05'].map((d, i): Row => [`${i}`, d, 'Alpha', '-500.00', 'LEASE-4471'])],
    ])('does not take for it: %s', (_, now) => { expect(flags(now.filter(r => r[1] >= '2026-03'), now.filter(r => r[1] < '2026-03')).filter(f => f.includes('SAME_INVOICE_AGAIN'))).toEqual([]); });

    it('the same invoice beside an account number, a third time, in the reference, and under a number of the supplier\'s own', () => {
        expect(flags([['1', '2026-03-03', 'Alpha', '-500.00', 'ACC10023 INV829'], ['0', '2026-03-01', 'Alpha', '-70.00', 'ACC10023 INV700'], ['2', '2026-03-11', 'Alpha', '-500.00', 'ACC10023 INV829']])).toEqual([['2', 'SAME_INVOICE_AGAIN']]);
        expect(flags(['03', '11', '19'].map((d, i): Row => [`${i + 1}`, `2026-03-${d}`, 'Alpha', '-500.00', 'INV829']))).toEqual([['2', 'SAME_INVOICE_AGAIN'], ['3', 'SAME_INVOICE_AGAIN']]);
        expect(paymentPatterns(rows([['1', '2026-03-03', 'Alpha', '-500.00', 'IBG'], ['2', '2026-03-21', 'Alpha', '-500.00', 'IBG']]).map(x => ({ ...x, reference: 'INV829' })), []).map(c => c.findings[0].ruleId)).toEqual(['SAME_INVOICE_AGAIN']);
        expect(flags([['1', '2026-03-03', 'Alpha', '-500.00', 'KPS-00123'], ['2', '2026-03-19', 'Alpha', '-500.00', 'KPS-00123']])).toEqual([['2', 'SAME_INVOICE_AGAIN']]);
        expect(flags([['1', '2026-03-31', 'Alpha', '-500.00', 'BILL 829']], [['0', '2026-02-26', 'Alpha', '-500.00', 'BILL 829']])).toEqual([['1', 'SAME_INVOICE_AGAIN']]);
    });
    it('one return excuses one payment, and a credit note excuses none', () => {
        const paid: Row[] = [['1', '2026-03-03', 'Alpha', '-500.00', 'INV829'], ['1r', '2026-03-05', 'Alpha', '500.00', 'RETURNED'], ['2', '2026-03-11', 'Alpha', '-500.00', 'INV829']];
        expect(flags([...paid, ['3', '2026-03-20', 'Alpha', '-500.00', 'INV829']])).toEqual([['3', 'SAME_INVOICE_AGAIN']]);
        expect(flags([paid[0], ['1c', '2026-03-05', 'Alpha', '500.00', 'CN-12 REBATE'], paid[2]])).toEqual([['2', 'SAME_INVOICE_AGAIN']]);
    });
    it('a return on the day of its payment counts, whatever the record IDs, and one on the day of the next payment as well', () => {
        expect(flags([['a-return', '2026-03-03', 'Alpha', '500.00', 'RETURNED'], ['b-paid', '2026-03-03', 'Alpha', '-500.00', 'INV829'], ['c-again', '2026-03-11', 'Alpha', '-500.00', 'INV829']])).toEqual([]);
        for (const id of ['a', 'z']) expect(flags([['m1', '2026-03-03', 'Alpha', '-500.00', 'INV829'], [id, '2026-03-05', 'Alpha', '500.00', 'RETURNED'], ['m2', '2026-03-05', 'Alpha', '-500.00', 'INV829']])).toEqual([]);
        // Part of it back is no return: the rest was paid.
        expect(flags([['1', '2026-03-03', 'Alpha', '-500.00', 'INV829'], ['1r', '2026-03-05', 'Alpha', '200.00', 'RETURNED'], ['2', '2026-03-11', 'Alpha', '-500.00', 'INV829']])).toEqual([['2', 'SAME_INVOICE_AGAIN']]);
    });
    it('the same invoice, when only the books name it', () => {
        const now: Row[] = [['1', '2026-03-03', 'Alpha', '-500.00', 'TRANSFER'], ['2', '2026-03-11', 'Alpha', '-500.00', 'TRANSFER']];
        expect(flags(now)).toEqual([]);
        expect(flags(now, [], { 1: 'Payment for INV829', 2: 'Payment for INV829' })).toEqual([['2', 'SAME_INVOICE_AGAIN']]);
        expect(flags(now, [], { 1: 'Payment for INV829', 2: 'Payment for INV830' })).toEqual([]);
    });
    it('a regular payment made twice', () => {
        expect(flags([['1', '2026-03-02', 'Landlord', '-3000.00', 'OFFICE RENTAL'], ['2', '2026-03-05', 'Landlord', '-3000.00', 'OFFICE RENTAL']], YEAR)).toEqual([['2', 'REGULAR_PAYMENT_TWICE']]);
        // The next month's rent, paid early on the last day of this one, is not a second payment.
        expect(flags([['1', '2026-03-02', 'Landlord', '-3000.00', 'OFFICE RENTAL'], ['2', '2026-03-31', 'Landlord', '-3000.00', 'OFFICE RENTAL']], YEAR)).toEqual([]);
        // The month's name, a trace number and a voucher number of the books' own change every time, and say nothing.
        const rent = (name: (i: number) => string): Row[] => YEAR.filter(r => r[2] === 'Landlord').map((r, i) => [r[0], r[1], r[2], r[3], name(i)]), M = ['MAC', 'APR', 'MEI', 'JUN', 'JUL', 'OGO', 'SEP', 'OKT', 'NOV', 'DIS', 'JAN', 'FEB'];
        const twice = (a: string, b: string): Row[] => [['1', '2026-03-02', 'Landlord', '-3000.00', a], ['2', '2026-03-05', 'Landlord', '-3000.00', b]];
        expect(flags(twice('SEWA KEDAI MAC 2026', 'SEWA KEDAI MAC 2026'), rent(i => `SEWA KEDAI ${M[i]} 2025`))).toEqual([['2', 'REGULAR_PAYMENT_TWICE']]);
        expect(flags(twice('OFFICE RENTAL MBB20260302123', 'OFFICE RENTAL MBB20260305456'), rent(i => `OFFICE RENTAL MBB2025${i}77`))).toEqual([['2', 'REGULAR_PAYMENT_TWICE']]);
        expect(flags(twice('OFFICE RENTAL', 'OFFICE RENTAL'), YEAR, { 1: 'Rent PV-0312', 2: 'Rent PV-0319' })).toEqual([['2', 'REGULAR_PAYMENT_TWICE']]);
        // February's rent paid late and March's on time are two months, whether the text says so or a month is missing before them.
        expect(flags(twice('SEWA FEB 2026', 'SEWA MAC 2026'), rent(i => `SEWA ${M[i]} 2025`))).toEqual([]);
        expect(flags(twice('OFFICE RENTAL', 'OFFICE RENTAL'), YEAR.filter(r => !(r[2] === 'Landlord' && r[1] >= '2026-02')))).toEqual([]);
        // A month's name inside the payee's own name is no month.
        const mac = (name: string): Row[] => YEAR.filter(r => r[2] === 'Landlord').map(r => [r[0], r[1], 'Mac Hardware', r[3], name]);
        expect(flags([['1', '2026-03-02', 'Mac Hardware', '-3000.00', 'MAC HARDWARE RENT FEB'], ['2', '2026-03-05', 'Mac Hardware', '-3000.00', 'RENT FEB']], mac('MAC HARDWARE RENT'))).toEqual([['2', 'REGULAR_PAYMENT_TWICE']]);
        // Wages every week are regular, and not once a month.
        const weekly: Row[] = Array.from({ length: 12 }, (_, i) => [`w${i}`, new Date(Date.UTC(2026, 0, 2 + i * 7)).toISOString().slice(0, 10), 'Crew', '-700.00', 'WAGES']);
        expect(flags(weekly.filter(r => r[1] >= '2026-03'), weekly.filter(r => r[1] < '2026-03'))).toEqual([]);
    });

    it('says when a payment came back in full, and which record brought it, and nothing when only a part or nothing did', () => {
        const back = (list: Row[]) => paymentPatterns(rows(list), []).map(c => [c.row.rowId, c.returned?.rowId, c.returned?.date]), twice: Row[] = [['1', '2026-03-03', 'Alpha', '-500.00', 'INV829'], ['2', '2026-03-05', 'Alpha', '-500.00', 'INV829']];
        expect(back(twice)).toEqual([['2', undefined, undefined]]); expect(back([...twice, ['r', '2026-03-12', 'Alpha', '500.00', 'REFUND INV829']])).toEqual([['2', 'r', '2026-03-12']]);
        for (const other of [['r', '2026-03-12', 'Alpha', '400.00', 'REFUND'], ['r', '2026-03-12', 'Beta', '500.00', 'REFUND'], ['r', '2026-03-20', 'Alpha', '500.00', 'REFUND'], ['r', '2026-03-12', 'Alpha', '500.00', 'CREDIT NOTE']] as Row[]) expect(back([...twice, other]), other.join()).toEqual([['2', undefined, undefined]]);
    });
    it('says what is wrong with a name that is nearly a known one: a letter, or two that changed places', () => {
        const known: Row[] = ['01', '02', '03'].map((m, i) => [`k${i}`, `2026-${m}-05`, 'Beras Demo Trading', `-${700 + i}.10`, 'RICE']), says = (payee: string) => paymentPatterns(rows([['x', '2026-03-10', payee, '-820.40', 'RICE']]), rows(known.map(r => [r[0], r[1].replace('-03-', '-02-'), r[2], r[3], r[4]] as Row))).flatMap(c => c.findings).find(f => f.ruleId === 'NAME_CLOSE_TO_ANOTHER')?.saw;
        expect(says('Beras Demo Tarding')).toBe('two letters are swapped in the name of Beras Demo Trading, paid 3 times before'); expect(says('Beras Demo Tradimg')).toBe('the name is one letter away from Beras Demo Trading, paid 3 times before');
    });
    describe('money that came back is taken for the second payment only when it says so', () => {
        const back = (list: Row[]) => Object.fromEntries(paymentPatterns(rows(list), []).map(c => [c.row.rowId, c.returned?.rowId ?? null]));
        const named: Row[] = [['1', '2026-03-09', 'Alpha', '-500.00', 'INV829'], ['2', '2026-03-13', 'Alpha', '-500.00', 'INV829']], plain: Row[] = [['1', '2026-03-03', 'Alpha', '-512.37'], ['2', '2026-03-05', 'Alpha', '-512.37']];
        it('not when it names another invoice of the same amount', () => {
            expect(back([['0', '2026-03-02', 'Alpha', '-500.00', 'INV700'], ...named, ['r', '2026-03-16', 'Alpha', '500.00', 'REFUND INV700 GOODS RETURNED']])).toEqual({ 2: null });
            expect(back([...named, ['r', '2026-03-16', 'Alpha', '500.00', 'REFUND INV700 GOODS RETURNED']])).toEqual({ 2: null });
        });
        it('and finds the payment whose invoice it names, also when another one of that amount went out since', () => { expect(back([...named, ['3', '2026-03-14', 'Alpha', '-500.00', 'INV901'], ['r', '2026-03-16', 'Alpha', '500.00', 'REFUND INV829']])).toEqual({ 2: 'r' }); });
        it('not when it is a payment from a customer who is also a supplier', () => { for (const said of ['PAYMENT OF OUR SALES INVOICE S-1044 CATERING', 'TRANSFER', 'RETURN TRIP CATERING', 'DUPLICATE RECEIPT', 'NON-REFUNDABLE DEPOSIT']) expect(back([...named, ['r', '2026-03-16', 'Alpha', '500.00', said]]), said).toEqual({ 2: null }); });
        it('in the words a bank and a book-keeper use for it', () => { for (const said of ['REFUND', 'Refunded by supplier', 'PAID TWICE', 'REVERSAL', 'PAYMENT RETURNED', 'RETURNED PAYMENT', 'BAYARAN BALIK']) expect(back([...named, ['r', '2026-03-16', 'Alpha', '500.00', said]]), said).toEqual({ 2: 'r' }); });
        it('not when it could be for another payment of that amount', () => {
            expect(back([...named, ['r', '2026-03-16', 'Alpha', '500.00', 'REFUND']])).toEqual({ 2: 'r' });
            expect(back([['0', '2026-03-06', 'Alpha', '-500.00', 'INV700'], ...named, ['r', '2026-03-16', 'Alpha', '500.00', 'REFUND']])).toEqual({ 2: null });
        });
        it('not when the same amount goes out again after it', () => {
            const paid: Row[] = [...plain, ['r', '2026-03-09', 'Alpha', '512.37', 'REFUND']]; expect(back(paid)).toEqual({ 2: 'r' });
            for (const day of ['2026-03-11', '2026-03-16']) expect(back([...paid, ['3', day, 'Alpha', '-512.37']]), day).toEqual({ 2: null });
        });
        it('and once more after the refund asks about that payment itself, where an invoice or a regular payment tells it, so one question stays and not two', () => {
            expect(back([...named, ['r', '2026-03-16', 'Alpha', '500.00', 'REFUND INV829'], ['3', '2026-03-18', 'Alpha', '-500.00', 'INV829']])).toEqual({ 2: 'r', 3: null });
            const rent: Row[] = [...['2025-12-04', '2026-01-04', '2026-02-04', '2026-03-04'].map((d, i): Row => [`m${i}`, d, 'Landlord', '-3000.00', 'OFFICE RENTAL']), ['2', '2026-03-12', 'Landlord', '-3000.00', 'OFFICE RENTAL'], ['r', '2026-03-16', 'Landlord', '3000.00', 'REFUND OFFICE RENTAL']];
            expect(back(rent)).toEqual({ 2: 'r' }); expect(back([...rent, ['3', '2026-03-18', 'Landlord', '-3000.00', 'OFFICE RENTAL']])).toEqual({ 2: 'r', 3: null });
            // The rent of the next month is no third payment.
            expect(back([...rent, ['3', '2026-04-04', 'Landlord', '-3000.00', 'OFFICE RENTAL']])).toEqual({ 2: 'r' });
        });
        it('also on the last day of the papers, and the day after changes nothing', () => {
            const old: Row[] = [['1', '2026-02-10', 'Alpha', '-500.00', 'INV829']], now: Row[] = [['2', '2026-03-05', 'Alpha', '-500.00', 'INV829'], ['r', '2026-03-05', 'Alpha', '500.00', 'REFUND INV829']];
            for (const later of [[], [['x', '2026-03-06', 'Beta', '-80.00']]] as Row[][]) expect(paymentPatterns(rows([...now, ...later]), rows(old)).map(c => [c.row.rowId, c.returned?.rowId])).toEqual([['2', 'r']]);
        });
    });
    it('a payment far above anything this payee was paid before', () => {
        expect(flags([['1', '2026-03-10', 'Alpha Supplies Sdn Bhd', '-5600.00', 'PAYMENT FOR INV-901']], YEAR)).toEqual([['1', 'FAR_ABOVE_USUAL']]);
        // Just under five times asks for a payee that always gets about the same (./subtle.test.ts). One payment for two invoices is explained.
        expect(flags([['1', '2026-03-10', 'Alpha Supplies Sdn Bhd', '-5599.99', 'PAYMENT FOR INV-901, INV-902']], YEAR)).toEqual([]);
        // What came back in full was never paid, and is no measure.
        expect(flags([['1', '2026-03-02', 'Alpha Supplies Sdn Bhd', '-60000.00', 'INV-900'], ['1r', '2026-03-04', 'Alpha Supplies Sdn Bhd', '60000.00', 'RETURNED'], ['2', '2026-03-10', 'Alpha Supplies Sdn Bhd', '-6000.00', 'INV-901']], YEAR)).toEqual([['1', 'FAR_ABOVE_USUAL'], ['2', 'FAR_ABOVE_USUAL']]);
        // Five times very little is no reason to look.
        expect(flags([['1', '2026-03-10', 'Kiosk', '-60.00']], [...YEAR, ['k1', '2025-10-01', 'Kiosk', '-9.00'], ['k2', '2025-11-01', 'Kiosk', '-9.00'], ['k3', '2025-12-01', 'Kiosk', '-9.00']])).toEqual([]);
        // Three trial orders within a month say too little about what is usual, and so do bank charges about a loan from the same bank.
        expect(flags([['1', '2026-03-10', 'Gamma', '-1500.00', 'INV-4']], [...YEAR, ['g1', '2026-02-01', 'Gamma', '-200.00', 'INV-1'], ['g2', '2026-02-10', 'Gamma', '-300.00', 'INV-2'], ['g3', '2026-02-20', 'Gamma', '-250.00', 'INV-3']])).toEqual([]);
        expect(flags([['1', '2026-03-10', 'Bank', '-5000.00', 'LOAN']], [...YEAR, ...[1, 2, 3, 4, 5, 6, 7].map((n): Row => [`s${n}`, `2025-0${n + 2}-28`, 'Bank', '-10.00', 'SERVICE CHARGE'])])).toEqual([]);
        // Two earlier payments say too little about what is usual.
        expect(flags([['1', '2026-03-10', 'Gamma', '-9000.00', 'INV-3']], [...YEAR, ['g1', '2025-10-01', 'Gamma', '-900.00', 'INV-1'], ['g2', '2025-11-01', 'Gamma', '-900.00', 'INV-2']])).toEqual([]);
    });

    it('a large first payment that names no invoice', () => {
        expect(flags([['1', '2026-03-10', 'Newcomer', '-5000.00', 'PAYMENT ON ACCOUNT']], YEAR)).toEqual([['1', 'FIRST_PAYMENT_NO_INVOICE']]);
        expect(flags([['1', '2026-03-10', 'Newcomer', '-5000.00', 'PAYMENT FOR INV-77']], YEAR)).toEqual([]);
        expect(flags([['1', '2026-03-10', 'Newcomer', '-60.00', 'PARKING']], YEAR)).toEqual([]);
        // The books name the invoice.
        expect(flags([['1', '2026-03-10', 'Newcomer', '-5000.00', 'TRANSFER']], YEAR, { 1: 'Laptops, INV-77' })).toEqual([]);
        // A bank that never prints invoice numbers says nothing by leaving one out.
        expect(flags([['1', '2026-03-10', 'Newcomer', '-5000.00', 'TRANSFER']], YEAR.map(r => [r[0], r[1], r[2], r[3], 'TRANSFER'] as Row))).toEqual([]);
        // A voucher or a cheque number is no invoice, and nor is a month.
        for (const text of ['PAYMENT ON ACCOUNT MAR2026', 'CHQ 000881', 'PV-2031']) expect(flags([['1', '2026-03-10', 'Newcomer', '-5000.00', text]], YEAR)).toEqual([['1', 'FIRST_PAYMENT_NO_INVOICE']]);
        // Nobody sends an invoice for these.
        for (const [who, text] of [['Jabatan Kastam', 'SST PAYMENT'], ['Suruhanjaya Syarikat Malaysia', 'ANNUAL RETURN'], ['Nur Aisyah', 'SALARY SEP 2025'], ['LHDN', 'PCB MAR 2026']]) expect(flags([['1', '2026-03-10', who, '-5000.00', text]], YEAR)).toEqual([]);
        // Words that a stranger can write too, in the bank text, the name or the books, switch nothing off.
        for (const [who, text, memo] of [['Newcomer', 'COMMISSION'], ['Newcomer', 'LOAN TO DIRECTOR'], ['Newcomer', 'REFUND'], ['Newcomer', 'STAFF CLAIM'], ['Hasil Laut Enterprise', 'PAYMENT'], ['Newcomer', 'PAYMENT', 'On account, tax invoice to follow']])
            expect(flags([['1', '2026-03-10', who, '-20000.00', text]], YEAR, memo ? { 1: memo } : {}), text).toEqual([['1', 'FIRST_PAYMENT_NO_INVOICE']]);
        // Five months are too short to call anyone new.
        expect(flags([['1', '2026-03-10', 'Newcomer', '-5000.00', 'PAYMENT ON ACCOUNT']], YEAR.filter(r => r[1] >= '2025-10'))).toEqual([]);
        // Without earlier months everyone is new, so nobody is.
        expect(flags([['1', '2026-03-10', 'Newcomer', '-5000.00', 'PAYMENT ON ACCOUNT']])).toEqual([]);
        expect(flags([['1', '2026-03-10', 'Not stated in source', '-5000.00', 'PAYMENT']], YEAR)).toEqual([]);
        // A customer who gets money back is known.
        expect(flags([['1', '2026-03-10', 'Client', '-5000.00', 'REFUND']], [...YEAR, ['c1', '2025-12-01', 'Client', '7000.00', 'RECEIPT']])).toEqual([]);
    });

    it.each(['Alpha Suppiies Sdn Bhd', 'Alpha Suplies Sdn Bhd', 'Alhpa Supplies Sdn Bhd', 'A1pha Supplies Sdn Bhd', 'Alpha Supp1ies Sdn Bhd'])('a name one letter away from a known supplier: %s', name => {
        const now: Row[] = [['1', '2026-03-10', name, '-950.00', 'PAYMENT FOR INV-901']];
        expect(flags(now, YEAR)).toEqual([['1', 'NAME_CLOSE_TO_ANOTHER']]);
        // Said at the first payment, not at every one.
        expect(flags([...now, ['2', '2026-03-20', name, '-960.00', 'PAYMENT FOR INV-905']], YEAR)).toEqual([['1', 'NAME_CLOSE_TO_ANOTHER']]);
    });
    it('and not a name the bank cut short, another branch, or two people with names alike', () => {
        const known = (name: string, text = 'INV-'): Row[] => [1, 2, 3, 4].map(n => [`k${n}`, `2025-1${n % 3}-0${n}`, name, '-1200.00', `${text}${n}`]);
        expect(flags([['1', '2026-03-10', 'Alpha Supplies Sdn Bh', '-950.00', 'INV-9']], YEAR)).toEqual([]);
        expect(flags([['1', '2026-03-10', 'Branch 2 Trading', '-1000.00', 'INV-9']], [...YEAR, ...known('Branch 1 Trading')])).toEqual([]);
        expect(flags([['1', '2026-03-28', 'Tan Wei Ling', '-2500.00', 'SALARY']], [...YEAR, ...known('Tan Wei Ming', 'SALARY ')])).toEqual([]);
        expect(flags([['1', '2026-03-28', 'Tan Wei Ling', '-900.00', 'TRANSFER']], [...YEAR, ...known('Tan Wei Ming', 'TRANSFER ')])).toEqual([]);
        // A part-timer paid another sum every month is still a person.
        const partTime = Array.from({ length: 12 }, (_, i): Row => [`p${i}`, `${i < 10 ? 2025 : 2026}-${String((i + 2) % 12 + 1).padStart(2, '0')}-26`, 'Mohd Faizal Bin Osman', `-${700 + i * 13}.00`, 'IBG TRANSFER']);
        expect(flags([['1', '2026-03-28', 'Mohd Faizul Bin Osman', '-900.00', 'IBG TRANSFER']], [...YEAR, ...partTime])).toEqual([]);
    });

    it('a look-alike landlord, whatever the text says', () => {
        const rent = YEAR.filter(r => r[2] === 'Landlord').map((r, i): Row => [`q${i}`, r[1], 'Padungan Properties', '-4200.00', 'SEWA']);
        for (const text of ['SEWA', 'COMMISSION']) expect(flags([['1', '2026-03-02', 'Padungan Propertles', '-4200.00', text]], [...YEAR, ...rent])).toEqual([['1', 'NAME_CLOSE_TO_ANOTHER']]);
    });

    it('the same amount to one supplier twice within a week, when nothing says what for', () => {
        const now: Row[] = [['1', '2026-03-03', 'Beta Trading', '-1612.40', 'IBG'], ['2', '2026-03-05', 'Beta Trading', '-1612.40', 'IBG']], plain = YEAR.map(r => [r[0], r[1], r[2], r[3], r[2] === 'Beta Trading' ? 'IBG' : r[4]] as Row);
        expect(flags(now, plain)).toEqual([['2', 'SAME_AMOUNT_AGAIN']]);
        expect(flags(now, plain, { 1: 'INV-901', 2: 'INV-902' })).toEqual([]);
        // Paid once like that months ago: it is still twice now. And a second pair is said as well.
        expect(flags(now, [...plain, ['x1', '2025-11-14', 'Beta Trading', '-1612.40', 'IBG']])).toEqual([['2', 'SAME_AMOUNT_AGAIN']]);
        expect(flags([...now, ['3', '2026-03-16', 'Beta Trading', '-1833.15', 'IBG'], ['4', '2026-03-20', 'Beta Trading', '-1833.15', 'IBG']], plain)).toEqual([['2', 'SAME_AMOUNT_AGAIN'], ['4', 'SAME_AMOUNT_AGAIN']]);
        expect(flags([['1', '2026-03-03', 'Toll Card', '-200.00', 'RELOAD TNG60123456789'], ['2', '2026-03-07', 'Toll Card', '-200.00', 'RELOAD TNG60123456789']], YEAR)).toEqual([]);
        // Longer than a week apart it still says something where this payee was never paid one amount twice (30 December), and nothing where it was.
        expect(flags([now[0], ['2', '2026-03-11', 'Beta Trading', '-1612.40', 'IBG']], plain)).toEqual([['2', 'SAME_AMOUNT_AGAIN']]);
        expect(flags([now[0], ['2', '2026-03-11', 'Beta Trading', '-1612.40', 'IBG']], [...plain, ['x1', '2025-04-20', 'Beta Trading', '-1500.00', 'IBG']])).toEqual([]);
        // Round sums and fixed prices are often the same.
        expect(flags(now.map(r => [r[0], r[1], r[2], '-1600.00', 'IBG'] as Row), plain)).toEqual([]);
        expect(flags(now, [...plain, ['x1', '2025-09-01', 'Beta Trading', '-1612.40', 'IBG'], ['x2', '2025-09-04', 'Beta Trading', '-1612.40', 'IBG']])).toEqual([]);
        expect(flags(now.map(r => [r[0], r[1], 'Crew', r[3], 'WAGES'] as Row), plain)).toEqual([]);
    });

    it('several near-equal payments to one payee within days, once and on the last of them', () => {
        const three: Row[] = [['1', '2026-03-05', 'Beta Trading', '-1480.00', 'PAYMENT FOR INV-901'], ['2', '2026-03-06', 'Beta Trading', '-1490.00', 'PAYMENT FOR INV-902'], ['3', '2026-03-09', 'Beta Trading', '-1475.00', 'PAYMENT FOR INV-903']];
        expect(flags(three, YEAR)).toEqual([['3', 'SEVERAL_AT_ONCE']]);
        expect(flags(three.slice(0, 2), YEAR)).toEqual([]);
        expect(flags([three[0], three[1], ['3', '2026-03-16', 'Beta Trading', '-1475.00', 'INV-903']], YEAR)).toEqual([]);
        expect(flags([three[0], three[1], ['3', '2026-03-09', 'Beta Trading', '-400.00', 'INV-903']], YEAR)).toEqual([]);
        // All of them are counted, also when there are more than three.
        const five = ['02', '04', '06', '08', '10'].map((d, i): Row => [`${i}`, `2026-03-${d}`, 'Beta Trading', '-1500.00', `INV-9${i}`]), [c] = paymentPatterns(rows(five), rows(YEAR));
        expect(c.findings[0].saw).toBe('it is payment number 5 of about the same amount to Beta Trading within 9 days, MYR 7,500.00 together');
        expect(paymentPatterns(rows(three.map(r => [r[0], '2026-03-05', r[2], r[3], r[4]] as Row)), rows(YEAR))[0].findings[0].saw).toContain('payment number 3 of about the same amount to Beta Trading on one day');
        expect(flags(three, YEAR, { 1: 'Tax invoice', 2: 'Tax invoice', 3: 'Tax invoice' })).toEqual([['3', 'SEVERAL_AT_ONCE']]);
        // Just under a limit, for a supplier that gets as much each month.
        const large = YEAR.filter(r => r[2] === 'Beta Trading').map((r, i): Row => [`l${i}`, r[1], 'Gamma Works', `-${8000 + i * 400}.00`, `INV-6${i}`]);
        expect(flags(['05', '05', '06'].map((d, i): Row => [`${i + 1}`, `2026-03-${d}`, 'Gamma Works', '-9900.00', `INV-95${i}`]), [...YEAR, ...large])).toEqual([['3', 'SEVERAL_AT_ONCE']]);
        // Below what this supplier usually gets, they are ordinary deliveries. Salaries go out together.
        expect(flags(three.map(r => [r[0], r[1], r[2], r[3].replace('-1', '-1').replace('1480', '610').replace('1490', '620').replace('1475', '615'), r[4]] as Row), YEAR)).toEqual([]);
        expect(flags(three.map(r => [r[0], '2026-03-28', 'Staff', r[3], 'SALARY'] as Row), YEAR)).toEqual([]);
        // A payee that is always paid like this gives no reason to look.
        const habit = [0, 1].flatMap(m => three.map((r, i): Row => [`h${m}${i}`, r[1].replace('2026-03', `2026-0${m + 1}`), r[2], r[3], `INV-5${m}${i}`]));
        expect(flags(three, [...YEAR, ...habit])).toEqual([]);
    });

    it('says what it saw and what to compare, without a record ID in what a person reads', () => {
        const [c] = paymentPatterns(rows([['BANK-1', '2026-03-03', 'Alpha', '-500.00', 'PAYMENT FOR INV829'], ['BANK-2', '2026-03-11', 'Alpha', '-500.00', 'PAYMENT FOR INV829']]), []);
        expect(c.severity).toBe('HIGH');
        expect(c.findings[0].saw).toBe('the same invoice and amount were already paid on 3 March 2026');
        expect(c.findings[0].check).toBe('Compare it with the payment of 3 March 2026. If one invoice was paid twice, ask Alpha to pay it back.');
        expect(c.findings[0].rationale).toContain('BANK-1');
    });
    it('is not moved by a history that runs on after the statement', () => {
        const end: Row[] = ['27', '30', '31'].map((d, i): Row => [`${i + 1}`, `2026-03-${d}`, 'Beta Trading', '-1480.00', `INV-90${i}`]), later: Row[] = [['x', '2026-04-02', 'Beta Trading', '-1480.00', 'INV-99'], ['y', '2026-04-03', 'Alpha Supplies Sdn Bhd', '-99000.00', 'INV-98']];
        expect(flags(end, YEAR)).toEqual([['3', 'SEVERAL_AT_ONCE']]);
        expect(flags(end, [...YEAR, ...later])).toEqual([['3', 'SEVERAL_AT_ONCE']]);
    });
    it('stays quick with twenty thousand payments, to one payee or to as many', () => {
        const day = (i: number) => new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10), many = (row: (i: number) => Row) => rows(Array.from({ length: 20_000 }, (_, i) => row(i)));
        for (const list of [many(i => [`${i}`, day(Math.floor(i / 10)), 'Alpha Supplies', '-500.00', 'PAYMENT LEASE-4471']), many(i => [`${i}`, day(Math.floor(i / 20)), `Payee ${i.toString(36)} Trading`, `-${1000 + i % 977}.00`, 'PAYMENT'])]) {
            expect(quickest(() => paymentPatterns(list, []))).toBeLessThan(6000);
        }
    }, 60_000);
    it('gives the same answer for a month and for the whole year, in any order', () => {
        const now: Row[] = [['1', '2026-03-10', 'Newcomer', '-5000.00', 'PAYMENT ON ACCOUNT'], ['2', '2026-03-12', 'Alpha Supplies Sdn Bhd', '-6000.00', 'INV-901']], alone = flags(now, YEAR);
        expect(alone).toHaveLength(2);
        expect(flags([...YEAR, ...now].reverse()).filter(f => ['1', '2'].includes(f[0]))).toEqual(alone);
        // The history holds the statement's own months as well: they count once.
        expect(flags(now, [...YEAR, ...now])).toEqual(alone);
    });
});
