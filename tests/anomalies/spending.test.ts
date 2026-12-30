import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { risingSpending } from '../../lib/anomalies/spending';
import { NOT_CLASSIFIED, payeeKey, type CashClassification } from '../../lib/cash-classification/classify';
import { addMonths } from '../../lib/cash-forecast/plan';
import type { SourceRow } from '../../lib/poc-anomalies/source';

type Of = (m: number) => number;
/** Rent, wages and one more category, each from one payee; the books cover the last months. `unnamed` is earlier money of nobody the books know. */
function rises(months: number, books: number, power: Of, unnamed: Of = () => 0) {
    const list = Array.from({ length: months }, (_, i) => addMonths('2024-01', i)), now = new Set(list.slice(-books));
    const rows = list.flatMap((period, m) => ([['Landlord', 'Rent', 5000], ['Staff', 'Wages', 20000], ['Power', 'Electricity', power(m)], ['Somebody', NOT_CLASSIFIED, unnamed(m)]] as const).filter(x => x[2]).map(([counterparty, category, much], i) => ({ rowId: `${m}-${i}`, period, date: `${period}-10`, counterparty, description: 'x', signedAmount: (-much).toFixed(2), category })));
    const cents = (r: { signedAmount: string }) => BigInt(r.signedAmount.replace('.', '')), stated = rows.filter(r => now.has(r.period) && r.category !== NOT_CLASSIFIED);
    const k = { booksHaveCategories: true, current: { months: [...now] }, payees: Object.fromEntries(stated.map(r => [payeeKey(r.counterparty, cents(r)), r.category])), rows: stated.map(r => ({ rowId: r.rowId, period: r.period, date: r.date, counterparty: r.counterparty, signedCents: cents(r).toString(), category: r.category, activity: 'OPERATING', basis: 'BOOKS', ledgerRecordId: 'L' })) } as unknown as CashClassification;
    return risingSpending(k, rows as unknown as SourceRow[], list);
}
const look = (...of: Parameters<typeof rises>) => rises(...of).map(x => [x.category, x.monthlyCents, x.usualCents, x.percent, x.months.length]);
describe('spending that runs high', () => {
    it('names the category, what it costs now and what it used to', () => {
        for (const books of [1, 3, 12]) expect(look(12, books, m => m < 9 ? 2000 : 4500)).toEqual([['Electricity', '450000', '200000', 125, 3]]);
    });
    it('needs three months in a row, 35% more in each, and an amount that matters', () => {
        expect(look(12, 3, m => [9, 10].includes(m) ? 9000 : 2000)).toEqual([]);
        expect(look(12, 3, m => m < 9 ? 2000 : 2690)).toEqual([]); expect(look(12, 3, m => m < 9 ? 2000 : 2710)).toHaveLength(1);
        expect(look(12, 3, m => m < 9 ? 100 : 220)).toEqual([]); expect(look(12, 3, m => m < 9 ? 100 : 400)).toHaveLength(1);
        expect(look(8, 3, m => m < 5 ? 2000 : 4500)).toEqual([]);
    });
    it('is not fooled by one very large bill, whichever of the three months it fell in', () => {
        for (const bill of [9, 10, 11]) expect(look(12, 3, m => m === bill ? 30000 : m < 9 ? 2000 : 2100), `month ${bill}`).toEqual([]);
        expect(look(24, 12, m => m === 21 ? 30000 : m > 21 ? 2200 : 2000)).toEqual([]);
    });
    it('still sees a rise when a very large bill came before it', () => {
        expect(look(12, 3, m => m === 4 ? 30000 : m < 9 ? 2000 : 4500)).toEqual([['Electricity', '450000', '200000', 125, 3]]);
        expect(look(24, 12, m => m === 14 ? 30000 : m < 21 ? 2000 : 4500)).toEqual([['Electricity', '450000', '200000', 125, 3]]);
    });
    it('sees a rise that began up to six months ago, because the months after it are no usual ones', () => { expect(look(24, 12, m => m < 18 ? 2000 : 4500)).toHaveLength(1); });
    it('asks more of a category that swings than of one that never moves', () => {
        // Both cost 60% more than their middle month. Repairs between 1,400 and 2,600 do that by chance; a rent of 2,000 does not.
        const swings = [2000, 1400, 2600, 1700, 2300, 2000, 1500, 2500, 1600, 2400, 1900, 2100];
        expect(look(24, 12, m => m < 21 ? swings[m % 12] : 3200)).toEqual([]); expect(look(24, 12, m => m < 21 ? 2000 : 3200)).toHaveLength(1);
        expect(look(24, 12, m => m < 21 ? swings[m % 12] : 4200)).toHaveLength(1);
    });
    it('leaves alone what goes up and down anyway', () => { expect(look(24, 12, m => [2000, 5000, 1500, 4800][m % 4] + (m > 20 ? 1500 : 0))).toEqual([]); });
    it('is no season that last year had as well, but a season that is much dearer', () => {
        const season = (m: number) => m % 12 > 8 ? 4500 : 2000;
        expect(look(24, 12, season)).toEqual([]);
        expect(look(24, 12, m => season(m) * (m > 20 ? 1.6 : 1))).toHaveLength(1);
    });
    it('stands only if it would with all earlier money that has no category', () => {
        expect(look(12, 1, m => m < 9 ? 2000 : 4500, m => m < 9 ? 1500 : 0)).toEqual([]);
        expect(look(12, 1, m => m < 9 ? 2000 : 4500, m => m < 9 ? 500 : 0)).toEqual([['Electricity', '450000', '200000', 125, 3]]);
    });
    it('hands over the months it looked at, so that a page can show why', () => {
        const [x] = rises(24, 12, m => m < 21 ? 2000 + m : 4500);
        expect(x.seen.map(s => s.month)).toEqual(Array.from({ length: 15 }, (_, i) => addMonths('2024-10', i))); expect(x.seen.slice(-3).map(s => s.month)).toEqual(x.months);
        expect(x.seen.map(s => s.cents)).toEqual([...Array.from({ length: 12 }, (_, i) => `${2009 + i}00`), '450000', '450000', '450000']);
        expect(rises(10, 3, m => m < 7 ? 2000 : 4500)[0].seen).toHaveLength(10);
    });
    it('says nothing without categories in the books', () => { expect(risingSpending(null, [], [])).toEqual([]); });
});
