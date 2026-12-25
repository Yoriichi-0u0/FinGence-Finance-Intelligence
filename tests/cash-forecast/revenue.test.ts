import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { addMonths, isRevenue, planCash, type CashForecastPlan } from '../../lib/cash-forecast/plan';
import type { CashClassification } from '../../lib/cash-classification/classify';
import { toCents, type SourceRow } from '../../lib/poc-anomalies/source';

const doc = (name: string): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(join('public/demo/full-year', name))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
describe('revenue in the cash plan', () => {
    let c: ProcessingContext, plan: Extract<CashForecastPlan, { status: 'AVAILABLE' }>;
    beforeAll(async () => { c = await processDocuments(['demo-bank-statement-2025-fy-myr.csv', 'demo-general-ledger-2025-fy-myr.csv', 'demo-bank-history-2024-01-to-2025-12-myr.csv'].map(doc)); plan = c.outputs.cashPlan as typeof plan; });

    it('is what customers pay, planned and tested on its own', () => {
        const r = plan.revenue!;
        expect(r.categories.filter(x => x !== 'Not classified')).toEqual(['Sales receipts', 'Trade receipts']);
        r.months.forEach((m, i) => expect(toCents(m.amount)).toBe(plan.categories.filter(isRevenue).reduce((t, x) => t + toCents(x.forecasts[i]), 0n)));
        // The year's own bank records, added up here from the statement.
        const year = c.outputs.classification!.rows.filter(x => ['Sales receipts', 'Trade receipts'].includes(x.category) && BigInt(x.signedCents) > 0n).reduce((t, x) => t + BigInt(x.signedCents), 0n);
        expect(r.history.slice(-12).reduce((t, m) => t + toCents(m.amount), 0n)).toBe(year);
        expect(r.accuracy!.tests).toBe(12);
        expect(Number(r.accuracy!.wape)).toBeLessThan(Number(r.accuracy!.baseline));
    });
    it('says when a few receipts carry the year, because one that comes late then moves the forecast', () => {
        expect(plan.fewReceipts).toBeNull();
        const months = Array.from({ length: 12 }, (_, i) => addMonths('2025-01', i)), make = (big: number) => months.flatMap((period, m) => [...(m < 10 ? [[`big-${m}`, big]] : []), ...Array.from({ length: 5 }, (_, i) => [`small-${m}-${i}`, 1000])].map(([rowId, amount]) => ({ rowId, period, date: `${period}-10`, counterparty: 'Customer', description: 'x', signedAmount: (amount as number).toFixed(2) })));
        const look = (big: number) => { const rows = make(big), k = { booksHaveCategories: true, current: { months: months.slice(-1) }, payees: { 'Customer · in': 'Sales' }, rows: rows.filter(r => r.period === months[11]).map(r => ({ ...r, signedCents: r.signedAmount.replace('.', ''), category: 'Sales', activity: 'OPERATING', basis: 'BOOKS', ledgerRecordId: 'L' })) }; const p = planCash({ classification: k as unknown as CashClassification, historyRows: rows as unknown as SourceRow[], months, currency: 'MYR' }); return p.status === 'AVAILABLE' ? p.fewReceipts : undefined; };
        // Ten of 6,000.00 beside sixty of 1,000.00: half of the year. Ten of 2,000.00 are a quarter.
        expect(look(6000)).toEqual({ receipts: 10, share: 50 }); expect(look(2000)).toBeNull();
    });
    it('never holds more than the receipts, and leaves out what is not from customers', () => {
        plan.projection.forEach((p, i) => expect(toCents(plan.revenue!.months[i].amount)).toBeLessThanOrEqual(toCents(p.receipts)));
        const of = (category: string, activity: 'OPERATING' | 'FINANCING' | 'INVESTING' = 'OPERATING', direction: 'IN' | 'OUT' = 'IN') => isRevenue({ category, activity, direction });
        expect(['Sales receipts', 'Customer receipts', 'Service income', 'Not classified'].map(x => of(x))).toEqual([true, true, true, true]);
        expect(['Interest received', 'Supplier refunds', 'Deposits', 'Government grant', 'Tax refund', 'Insurance claim', 'Transfers', 'Other income', 'Not in your books'].map(x => of(x))).toEqual(Array(9).fill(false));
        expect([of('Loan', 'FINANCING'), of('Sales receipts', 'OPERATING', 'OUT')]).toEqual([false, false]);
    });
});
