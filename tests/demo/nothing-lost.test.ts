import { readFileSync } from 'node:fs';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { money } from '../../components/demo/shared';

/** The pages may fold and group, but everything they said is still in them: every entry, record, reason and check. */
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const doc = (name: string): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(`public/demo/full-year/${name}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('the full year, page by page', () => {
    let c: ProcessingContext;
    beforeAll(async () => { c = await processDocuments(['demo-bank-statement-2025-fy-myr.csv', 'demo-general-ledger-2025-fy-myr.csv', 'demo-bank-history-2024-01-to-2025-12-myr.csv'].map(doc)); }, 60_000);
    const page = (view: 'reconciliation' | 'forecasting' | 'analytics' | 'transactions' | 'reports') => {
        if (!isReady(c)) throw Error('sample did not process');
        return words(renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoModule, { view, context: c }))));
    };

    it('Reconciliation: every entry with its date, accounts and amount', () => {
        const text = page('reconciliation'), { entries } = c.outputs.resolution!;
        expect(entries).toHaveLength(18);
        for (const e of entries) for (const said of [e.description, e.date, e.debit.account, e.credit.account, money('MYR', e.debit.amount)]) expect(text).toContain(said);
        for (const date of new Set(entries.map(e => e.date))) expect(text.split(date).length - 1, date).toBeGreaterThanOrEqual(entries.filter(e => e.date === date).length);
    });
    it('Reconciliation: every resolved difference with its reason, the rules, and every check', () => {
        const text = page('reconciliation'), o = c.outputs.resolution!;
        for (const i of o.periods.flatMap(p => p.items).filter(i => i.resolution !== 'MATCHED_LATE' || i.bankRecordId)) for (const said of [i.summary, i.rule]) expect(text).toContain(said.replace(/\s+/g, ' '));
        for (const rule of o.rules) expect(text).toContain(rule.replace(/\s+/g, ' ')); for (const k of o.checks) expect(text).toContain(k.label);
    });
    it('Reconciliation: the statement shown first, line by line, both adjusted figures, and a way to every month', () => {
        const text = page('reconciliation'), s = c.outputs.periods.at(-1)!.statement;
        for (const i of [...s.bank.items, ...s.ledger.items, ...s.other]) for (const said of [i.date, i.description, i.rule]) expect(text).toContain(said.replace(/\s+/g, ' '));
        for (const v of [s.bank.adjusted, s.ledger.adjusted]) expect(text).toContain(money('MYR', v));
        for (const m of ['January', 'June', 'December']) expect(text).toContain(`${m} 2025`);
    });
    it('Reconciliation: the outcome of every record is one step away', () => {
        const text = page('reconciliation');
        for (const said of ['Every record, matched', 'Matcher exceptions', 'All outcomes', 'Exact match 608', 'Bank only 25', 'Ledger only 9', 'Matcher rule:', 'Inspect']) expect(text).toContain(said);
    });
    it('Forecasting: every planned month and category, the payments, the one-offs and the test', () => {
        const text = page('forecasting'), plan = c.outputs.cashPlan!; if (plan.status !== 'AVAILABLE') throw Error('no plan');
        for (const m of plan.projection) for (const v of [m.receipts, m.balance!, m.range!]) expect(text).toContain(money('MYR', v));
        for (const said of [...plan.categories.map(x => x.category), 'Tested accuracy', 'Left out as one-offs', 'How the plan is made', 'No AI or trained model produces these figures']) expect(text).toContain(said);
    });
    it('Analytics: every category of the statement, the ratios, the changes, the payers and the rules', () => {
        const text = page('analytics');
        for (const said of ['Statement of cash flows', 'Net increase in cash, equal to the bank movement', 'Key cash ratios', 'What changed against 2024', 'Customer concentration', 'Largest counterparties', 'How FinGence classifies cash']) expect(text).toContain(said);
        for (const k of new Set(c.outputs.classification!.rows.map(r => r.category))) expect(text).toContain(k);
    });
    it('Transactions: the first page of records in full', () => {
        const text = page('transactions');
        for (const r of c.outputs.bankRows.slice(0, 20)) for (const said of [r.date, r.rowId, r.description, r.counterparty, money(r.currency, r.signedAmount)]) expect(text).toContain(said.replace(/\s+/g, ' '));
    });
    it('Reports: every section of the report', () => {
        const text = page('reports');
        for (const said of ['Report scope and purpose', 'Processing confidence', 'Sources', 'Bank cash movement', 'Monthly cash breakdown and period total', 'Equal-length previous-period comparison', 'Reconciliation statement (proposed) · January 2025', 'Unusual bank records and their disposition', 'Forecast', 'Verification and processing evidence', 'Limitations']) expect(text).toContain(said);
    });
});
