import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { activityOf, NOT_CLASSIFIED, payeeKey, type CashClassification } from '../../lib/cash-classification/classify';
import { addMonths, NOT_REPEATED, planCash } from '../../lib/cash-forecast/plan';
import { COUNTERPARTY_NOT_STATED, type SourceRow } from '../../lib/poc-anomalies/source';
import { business } from '../anomalies/business';

/** The books of a few months beside a longer bank history: payees that those months do not name have no category. */
type Paid = [month: number, payee: string, amount: number, description?: string];
const FIRST = '2025-04', MONTHS = Array.from({ length: 12 }, (_, i) => addMonths(FIRST, i)), cents = (r: SourceRow) => BigInt(r.signedAmount.replace('.', ''));
const row = ([m, payee, amount, description = 'TRANSFER']: Paid, i: number) => ({ rowId: `B${i}`, period: MONTHS[m], date: `${MONTHS[m]}-10`, counterparty: payee, description, signedAmount: amount.toFixed(2) }) as SourceRow;
function plan(rows: SourceRow[], months: string[], books: number, account: (payee: string, inn: boolean) => string = (_, inn) => inn ? 'Sales' : 'Supplies', numbered = '') {
    const now = months.slice(-books), stated = rows.filter(r => now.includes(r.period)), of = (r: SourceRow) => account(r.counterparty, cents(r) > 0n);
    const classification = {
        booksHaveCategories: true, current: { months: now }, payees: Object.fromEntries(stated.map(r => [payeeKey(r.counterparty, cents(r)), of(r)])),
        rows: stated.map(r => ({ rowId: r.rowId, period: r.period, date: r.date, counterparty: r.counterparty, signedCents: cents(r).toString(), category: of(r), activity: activityOf(of(r)), basis: 'BOOKS', ledgerRecordId: 'L' })),
    } as unknown as CashClassification;
    const p = planCash({ classification, historyRows: rows.map(r => ({ ...r, rowId: `${numbered}${r.rowId}` })), months, currency: 'MYR' });
    if (p.status !== 'AVAILABLE') throw Error(p.reason);
    return p;
}
/** Three suppliers a month out of nine, 1,000.00 each, and one customer: 3,000.00 out and 5,000.00 in, month after month. */
const TURNS: Paid[] = MONTHS.flatMap((_, m): Paid[] => [[m, 'Customer', 5000], ...[0, 1, 2].map((k): Paid => [m, `Supplier ${(m % 3) * 3 + k}`, -1000])]);
const planned = (extra: Paid[], books = 1) => { const p = plan([...TURNS, ...extra].map(row), MONTHS, books); return { ...p, next: [p.projection[0].receipts, p.projection[0].payments] }; };

describe('a cash plan with the books of one month', () => {
    it('plans the suppliers that this month does not name, and says that they have no category', () => {
        const p = planned([]);
        // The three suppliers of March are due every third month; the other six stand together, two thirds of the money.
        const none = p.categories.find(c => c.category === NOT_CLASSIFIED)!;
        expect(none).toMatchObject({ direction: 'OUT', pattern: 'IRREGULAR', committed: false });
        expect(p.projection.slice(0, 3).reduce((t, m) => t + Number(m.payments), 0)).toBe(-9000);
        expect(p.projection.map(m => m.receipts)).toEqual(Array(6).fill('5000.00'));
        expect(p.oneOffs).toEqual([]);
        expect(p.commitments.items.map(c => c.category)).not.toContain(NOT_CLASSIFIED);
    });

    it('leaves out a loan, shares or equipment seen once or twice, by the bank\'s words or the payee\'s name', () => {
        const usual = planned([]).next;
        for (const [extra, total, months] of [
            [[[4, 'Bank Contoh', 3000, 'TERM LOAN DRAWDOWN']], '3000.00', [4]], [[[4, 'Pengarah', -2500, 'DIVIDEND 2025'], [8, 'Pengarah', -2500, 'DIVIDEND 2025']], '-5000.00', [4, 8]], [[[4, 'Teknik CNC Machinery', -2900, 'ROUTER PURCHASE']], '-2900.00', [4]],
            [[[4, COUNTERPARTY_NOT_STATED, 3000, 'LOAN 88123 DRAWDOWN']], '3000.00', [4]],
        ] as [Paid[], string, number[]][]) {
            const p = planned(extra);
            expect(p.oneOffs, extra[0][3]).toEqual([{ category: NOT_REPEATED, direction: total.startsWith('-') ? 'OUT' : 'IN', total, months: months.map(m => MONTHS[m]) }]);
            expect(p.next, extra[0][3]).toEqual(usual);
        }
        // The director's claims come every month, the dividend does not.
        expect(planned([...MONTHS.slice(0, 11).map((_, m): Paid => [m, 'Pengarah', -50, 'CLAIM']), [4, 'Pengarah', -2500, 'DIVIDEND 2025']]).oneOffs).toMatchObject([{ category: NOT_REPEATED, total: '-2500.00' }]);
        // What is repaid every month is no one-off, and a customer is not equipment because of its name.
        expect(planned(MONTHS.slice(0, 11).map((_, m): Paid => [m, 'Bank Contoh', -500, 'LOAN REPAYMENT'])).oneOffs).toEqual([]);
        expect(planned([[4, 'Plant Nursery', 900], [6, 'Plant Nursery', 900], [8, 'Kedai', 900]]).oneOffs).toEqual([]);
    });

    it('leaves out one amount far above all the money of any other month, and keeps a large customer who comes back', () => {
        const usual = planned([]).next;
        // One that is only the largest of its kind is a customer like any other.
        expect(planned([[2, 'Project A', 6000], [5, 'Project B', 7000], [8, 'Project C', 9000]]).oneOffs).toEqual([]);
        for (const who of ['Pemilik', COUNTERPARTY_NOT_STATED]) {
            const p = planned([[4, who, 500000, 'FUND TRANSFER 7781'], ...[1, 5, 7].map((m): Paid => [m, who === 'Pemilik' ? 'Other' : who, 300, 'SALE 4411'])]);
            expect(p.oneOffs, who).toMatchObject([{ category: NOT_REPEATED, direction: 'IN', total: '500000.00' }]);
            // The small sales stay in the plan: 300.00 of them in the last six months, which are planned by their average.
            expect(p.next).toEqual(['5050.00', usual[1]]);
        }
        expect(planned([[2, 'Big Customer', 60000], [5, 'Big Customer', 60000], [8, 'Big Customer', 60000]]).oneOffs).toEqual([]);
    });

    it('counts nothing twice, however many months of books there are', () => {
        // Half of the customers and suppliers are seen once only: 50,000.00 in and 20,000.00 out, every month.
        const flat = MONTHS.flatMap((_, m): Paid[] => [[m, 'Regular', 30000], [m, 'Landlord', -8000], ...Array.from({ length: 4 }, (_, i): Paid => [m, `Walk-in ${m}-${i}`, 5000]), ...Array.from({ length: 4 }, (_, i): Paid => [m, `Repair ${m}-${i}`, -3000])]);
        for (let books = 1; books <= 12; books++) {
            const p = plan(flat.map(row), MONTHS, books);
            for (const x of p.projection) expect([x.receipts, x.payments].map(v => Math.round(Number(v))), `${books} months of books`).toEqual([50000, -20000]);
        }
    });

    describe('with earlier months that are only partly known by category', () => {
        const from = (n: number) => Array.from({ length: n }, (_, i) => addMonths('2023-01', i)), late = (m: number) => m % 12 > 5 ? 2 : 1;
        type Who = [payee: string, amount: (m: number) => number];
        const rowsOf = (months: string[], who: (m: number) => Who[]) => months.flatMap((p, m) => who(m).map(([payee, much], i) => ({ ...row([0, payee, much(m)], m * 40 + i), period: p, date: `${p}-10` })));
        const once = (m: number, n: number, name: string, much: (m: number) => number): Who[] => Array.from({ length: n }, (_, i) => [`${name} ${m}-${i}`, much]);
        const next = (n: number, books: number, who: (m: number) => Who[], account?: (payee: string, inn: boolean) => string) => plan(rowsOf(from(n), who), from(n), books, account);
        const sums = (n: number, who: (m: number) => Who[], sign: 1 | -1) => Array.from({ length: 6 }, (_, h) => who(n + h).reduce((t, [, much]) => t + Math.max(0, sign * much(n + h)), 0));
        const near = (got: string[], want: number[], share: number, what: string) => got.forEach((g, i) => expect(Math.abs(Math.abs(Number(g)) / want[i] - 1), `${what}, month ${i + 1}: ${g} for ${want[i]}`).toBeLessThan(share));

        it('takes no growth from customers whom the year before does not name', () => {
            // Flat years, twice as much from July on: 30,000.00 from a regular customer and 20,000.00 from others who come once.
            const who = (m: number): Who[] => [['Regular', x => 30000 * late(x)], ...once(m, 4, 'Walk-in', x => 5000 * late(x))];
            for (const n of [24, 27, 30, 36]) for (const books of [1, 6, 12]) if (n - books >= 15 || books === 12) near(next(n, books, who).projection.map(x => x.receipts), sums(n, who, 1), .02, `${n} months, ${books} of books`);
            for (const n of [24, 36]) near(next(n, 12, who).projection.map(x => x.receipts), sums(n, who, 1), .02, `${n} months, a year of books`);
        });
        it('leaves the trend of a category alone whose payees were all known before', () => {
            const grow = (rate: number) => (x: number) => rate ** (x / 12) * late(x), who = (m: number): Who[] => [['Customer A', x => 30000 * grow(1.3)(x)], ['Customer B', x => 30000 * grow(.7)(x)], ...once(m, 1, 'Walk-in', () => 1000)];
            for (const [n, books] of [[36, 3], [30, 6]]) near(next(n, books, who, p => p === 'Customer B' ? 'Sales B' : 'Sales A').projection.map(x => x.receipts), sums(n, who, 1), .06, `${n} months, ${books} of books`);
        });
        it('keeps salaries apart from suppliers who come and go', () => {
            const who = (m: number): Who[] => [['Payroll', x => -20000 * (x % 12 === 11 ? 2 : 1)], ['Big Supplier', x => -20000 * 1.4 ** (x / 12)], ...once(m, 4, 'Supplier', x => -5000 * 1.4 ** (x / 12))];
            for (const [n, books] of [[36, 6], [30, 6], [36, 12]]) {
                const p = next(n, books, who, x => x === 'Payroll' ? 'Salaries' : 'Suppliers'), pay = p.categories.find(c => c.category === 'Salaries')!.forecasts.map(Number);
                expect(pay.map(Math.round), `${n} months, ${books} of books`).toEqual(Array.from({ length: 6 }, (_, h) => -20000 * ((n + h) % 12 === 11 ? 2 : 1)));
                near(p.projection.map(x => x.payments), sums(n, who, -1), .12, `${n} months, ${books} of books`);
            }
        });
        it('tests itself on what was known at the time, never on payees that only later books name', () => {
            // The same money every month. Only who paid in the last one differs: all from the regular customer, or part from new ones. The
            // regular one is steady and the others come mostly in the second half, so a share given to the category changes how it is planned.
            const much = (x: number) => 4 * Math.round(5000 * (x % 12 > 5 ? 3 : 1) * 1.3 ** (x / 12)), who = (fresh: boolean) => (m: number): Who[] => m === 35 && !fresh ? [['Regular', x => 30000 + much(x)]] : [['Regular', () => 30000], ...once(m, 4, 'Walk-in', x => much(x) / 4)];
            const tested = (books: number, fresh: boolean) => next(36, books, who(fresh)).accuracy;
            for (const books of [1, 3]) expect(tested(books, true), `${books} months of books`).toEqual(tested(books, false));
        });
        it('changes nothing for a category once the books cover the whole history', () => {
            const who = (): Who[] => [['Customer A', x => 30000 * 1.3 ** (x / 12) * late(x)], ['Payer', () => 2000]], of = (p: string) => p === 'Payer' ? NOT_CLASSIFIED : 'Sales A';
            const a = next(36, 36, who, of).categories.find(c => c.category === 'Sales A')!, alone = next(36, 36, () => who().slice(0, 1), of).categories.find(c => c.category === 'Sales A')!;
            expect(a).toEqual(alone);
        });
    });

    it('leaves out owner money that comes twice, or without a payee and with the same words as sales', () => {
        const small = MONTHS.flatMap((_, m): Paid[] => [[m, 'Regular', 50000], ...(m < 11 ? [[m, COUNTERPARTY_NOT_STATED, 1500, `IBG CREDIT 88${m}`], [m, COUNTERPARTY_NOT_STATED, 1500, `IBG CREDIT 99${m}`]] as Paid[] : [])]);
        const usual = plan(small.map(row), MONTHS, 1).projection[0].receipts;
        expect(Number(usual)).toBeCloseTo(52500, 0);
        // Every other month is much the same, so less than double is far out of the ordinary too.
        for (const extra of [[[4, 'Pemilik', 100000]], [[4, 'Pemilik', 200000], [8, 'Pemilik', 200000]], [[6, COUNTERPARTY_NOT_STATED, 500000, 'IBG CREDIT 1234']], [[6, COUNTERPARTY_NOT_STATED, 500000, 'IBG CREDIT 1234'], [8, COUNTERPARTY_NOT_STATED, 400000, 'IBG CREDIT 77']]] as Paid[][]) {
            const p = plan([...small, ...extra].map(row), MONTHS, 1);
            expect(p.projection[0].receipts).toBe(usual);
            expect(p.oneOffs).toMatchObject([{ category: NOT_REPEATED, direction: 'IN' }]);
        }
    });

    it('never plans more without a category than its largest month of the last year', () => {
        const { rows } = business(4, 'PLAIN', 36), months = [...new Set(rows.map(r => r.period))].sort(), account = (who: string, inn: boolean) => inn ? 'Sales' : /Tan |Nur |Mohd |Lim |Dayang |Crew|KWSP/.test(who) ? 'Staff' : /Laut|Kampung|Sayur|Kotak|Gas Biru|Paku|Cetak/.test(who) ? 'Supplies' : `Services ${who.length % 3}`;
        for (const books of [1, 3, 6, 9, 12]) for (let i = 24; i < 36; i += 3) {
            const past = rows.filter(r => r.period < months[i]), now = months.slice(i - books, i), stated = new Set(past.filter(r => now.includes(r.period)).map(r => r.counterparty)), year = months.slice(i - 12, i);
            const most = Math.max(...year.map(m => past.filter(r => r.period === m && !stated.has(r.counterparty)).reduce((t, r) => t - Number(r.signedAmount), 0))), line = plan(past, months.slice(0, i), books, account).categories.find(c => c.category === NOT_CLASSIFIED);
            expect(-Number(line?.forecasts[0] ?? 0), `${books} months of books before ${months[i]}`).toBeLessThanOrEqual(most + .01);
        }
    });

    it('leaves out a loan that the books hold without a category', () => {
        const rows = [...TURNS, [2, 'Bank Contoh', 40], [5, 'Bank Contoh', 6000, 'TERM LOAN DRAWDOWN'], [9, 'Bank Contoh', 40]].map((x, i) => row(x as Paid, i));
        // The history may number its records in its own way.
        for (const own of ['', 'H-']) {
            const p = plan(rows, MONTHS, 12, (payee, inn) => payee === 'Bank Contoh' ? NOT_CLASSIFIED : inn ? 'Sales' : 'Supplies', own);
            expect(p.projection[0].receipts).toBe('5000.00');
            expect(p.oneOffs).toContainEqual({ category: NOT_REPEATED, direction: 'IN', total: '6000.00', months: [MONTHS[5]] });
        }
    });

    it('reads the words of each statement record, also of two with one payee, month and amount', () => {
        for (const words of [['SERVICE', 'TERM LOAN DRAWDOWN'], ['TERM LOAN DRAWDOWN', 'SERVICE']]) for (const own of ['', 'H-']) {
            const rows = [...TURNS, [2, 'Bank Contoh', 40], ...words.map(w => [5, 'Bank Contoh', 600, w]), [9, 'Bank Contoh', 40]].map((x, i) => row(x as Paid, i));
            const p = plan(rows, MONTHS, 12, (payee, inn) => payee === 'Bank Contoh' ? NOT_CLASSIFIED : inn ? 'Sales' : 'Supplies', own);
            expect(p.oneOffs, `${words[0]} first, ${own || 'same'} ids`).toEqual([{ category: NOT_REPEATED, direction: 'IN', total: '600.00', months: [MONTHS[5]] }]);
        }
    });

    it('keeps the suppliers of a workshop, whose names all sound like equipment', () => {
        const parts = MONTHS.flatMap((_, m): Paid[] => [[m, 'Customer', 50000], ...Array.from({ length: 3 }, (_, i): Paid => [m, `Kedai ${(m * 3 + i) % 18} Motor Parts`, -10000])]);
        const p = plan(parts.map(row), MONTHS, 1);
        expect(p.oneOffs).toEqual([]);
        expect(p.projection.reduce((t, x) => t + Number(x.payments), 0) / 6).toBeCloseTo(-30000, -4);
    });

    it('comes within 5% of the year for a lifelike business, as with twelve months of books', () => {
        const account = (who: string, inn: boolean) => inn ? 'Sales' : /Padungan/.test(who) ? 'Rent' : /KWSP|PERKESO|Crew|Tan |Nur |Mohd |Lim |Dayang /.test(who) ? 'Staff' : /LHDN|Kastam/.test(who) ? 'Taxes' : /Laut|Kampung|Sayur|Kotak|Gas Biru|Paku|Cetak/.test(who) ? 'Supplies' : 'Services';
        for (const books of [1, 4, 6, 9, 12]) for (const seed of [1, 2]) {
            const { rows } = business(seed, 'PLAIN', 36), months = [...new Set(rows.map(r => r.period))].sort(), out = (rs: SourceRow[]) => rs.reduce((t, r) => t + Math.min(0, Number(r.signedAmount)), 0);
            const year = months.slice(24), said = year.reduce((t, m, i) => t + Number(plan(rows.filter(r => r.period < m), months.slice(0, 24 + i), books, account).projection[0].payments), 0);
            expect(Math.abs(said / out(rows.filter(r => year.includes(r.period))) - 1), `business ${seed}, ${books} months of books`).toBeLessThan(.05);
        }
    });
});
