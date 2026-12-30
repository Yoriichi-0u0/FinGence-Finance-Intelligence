import { expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { risingSpending } from '../../lib/anomalies/spending';
import { payeeKey, type CashClassification } from '../../lib/cash-classification/classify';
import type { SourceRow } from '../../lib/poc-anomalies/source';
import { companies, type Company } from './spending-companies';

/** What the rule names for a company whose books cover the last twelve months. Earlier payments are known by their payee only, as in a real run. */
function named(co: Company): Set<string> {
    const now = new Set(co.months.slice(-12)), rows = co.rows.map((r, i) => ({ rowId: `r${i}`, period: r.month, date: `${r.month}-${String(r.day).padStart(2, '0')}`, counterparty: r.payee, description: 'x', signedAmount: `-${Math.floor(r.cents / 100)}.${String(r.cents % 100).padStart(2, '0')}`, cents: -BigInt(r.cents), category: r.category }));
    const stated = rows.filter(r => now.has(r.period)), of = new Map<string, Set<string>>();
    for (const r of stated) { const key = payeeKey(r.counterparty, r.cents); of.set(key, (of.get(key) ?? new Set()).add(r.category)); }
    const k = { booksHaveCategories: true, current: { months: [...now] }, payees: Object.fromEntries([...of].filter(([, c]) => c.size === 1).map(([key, c]) => [key, [...c][0]])), rows: stated.map(r => ({ rowId: r.rowId, period: r.period, date: r.date, counterparty: r.counterparty, signedCents: r.cents.toString(), category: r.category, activity: 'OPERATING', basis: 'BOOKS', ledgerRecordId: 'L' })) } as unknown as CashClassification;
    return new Set(risingSpending(k, rows as unknown as SourceRow[], co.months).map(x => x.category));
}
it('is right in 85 of 100 warnings or more, on companies full of things that only look like a rise', () => {
    let right = 0, wrong = 0, planted = 0;
    for (const co of companies('guard', 1000)) { const rises = new Set(co.rises.map(r => r.category)); planted += rises.size; for (const c of named(co)) if (rises.has(c)) right++; else wrong++; }
    expect(planted).toBeGreaterThan(250); expect(right / (right + wrong)).toBeGreaterThanOrEqual(0.85); expect(right / planted).toBeGreaterThanOrEqual(0.42);
}, 30_000);
