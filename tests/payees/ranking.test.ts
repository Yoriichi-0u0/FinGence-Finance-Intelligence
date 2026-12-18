import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Papa from 'papaparse';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
import { customerConcentration } from '../../lib/cash-classification/insights';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { runFinTool } from '../../lib/fin/tools';
import { groundingIndex, runQueries } from '../../lib/grounded-qa/tools';
import { rankPayees } from '../../lib/payees';
import { COUNTERPARTY_NOT_STATED, toCents } from '../../lib/poc-anomalies/source';
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const { cashSentence } = await import('../../components/ai-report/ai-report');

// The public full-year sample, read in memory with payroll, statutory, tax and bank-charge payees blanked (#191). Together
// those rows are the most money paid, so a ranking that takes them for one payee puts "Not stated in source" first.
const DIR = 'public/demo/full-year/', UNNAMED = new Set(['Staff Payroll', 'EPF SOCSO Contributions', 'SST Payment', 'Demo Bank Malaysia']);
function doc(name: string, blank = false): DocumentInput {
    const raw = readFileSync(DIR + name, 'utf8');
    if (!blank) return { name, bytes: new TextEncoder().encode(raw), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' };
    const parsed = Papa.parse<Record<string, string>>(raw, { header: true, skipEmptyLines: 'greedy' });
    const csv = Papa.unparse(parsed.data.map(r => UNNAMED.has(r.Counterparty) ? { ...r, Counterparty: '' } : r), { columns: parsed.meta.fields, newline: '\n' }) + '\n';
    return { name, bytes: new TextEncoder().encode(csv), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' };
}
const BANK = 'demo-bank-statement-2025-fy-myr.csv', LEDGER = 'demo-general-ledger-2025-fy-myr.csv';
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const text = (child: ReactNode) => renderToStaticMarkup(createElement(Provider, { enabled: true }, child)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const paid = (c: ProcessingContext) => c.outputs.bankRows.filter(r => r.direction === 'Debit');
const sum = (rows: { signedAmount: string }[]) => rows.reduce((t, r) => t + toCents(r.signedAmount), 0n);

let c: ProcessingContext, named: ProcessingContext;
beforeAll(async () => { c = await processDocuments([doc(BANK, true), doc(LEDGER)]); named = await processDocuments([doc(BANK), doc(LEDGER)]); });

describe('ranking payees when some rows name none', () => {
    it('ranks only real payees and keeps the rest as one total, so no money disappears', () => {
        const r = rankPayees(c.outputs.bankRows, 'OUT'), without = paid(c).filter(x => x.counterparty === COUNTERPARTY_NOT_STATED);
        expect(r.unnamed!.volume).toBeGreaterThan(r.payees[0].volume); // It would have ranked first.
        expect(r.payees.map(p => p.name)).not.toContain(COUNTERPARTY_NOT_STATED);
        expect(r.payees.map(p => p.volume)).toEqual([...r.payees.map(p => p.volume)].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)));
        expect([r.unnamed!.rows.length, r.unnamed!.volume]).toEqual([without.length, -sum(without)]);
        expect(r.payees.reduce((t, p) => t + p.volume, 0n) + r.unnamed!.volume).toBe(-sum(paid(c)));
        expect(rankPayees(named.outputs.bankRows, 'OUT').unnamed).toBeNull();
    });
    it('gives Fin the ranked payees, then the unnamed total without a rank', () => {
        const facts = runQueries(groundingIndex(c)!, [{ tool: 'counterparties', direction: 'OUT', limit: 3 }]), last = facts.at(-1)!;
        expect(facts.slice(0, -1).map(f => f.label)).toEqual([1, 2, 3].map(n => `Counterparty #${n} by money paid in 2025-01/2025-12`));
        expect(JSON.stringify(facts)).not.toContain(COUNTERPARTY_NOT_STATED);
        expect(last.label).toBe('Money paid with no payee stated in 2025-01/2025-12');
        const without = paid(c).filter(x => x.counterparty === COUNTERPARTY_NOT_STATED);
        expect(last.fields).toMatchObject({ transactions: { kind: 'COUNT', n: without.length } });
        expect(last.fields.total).toMatchObject({ kind: 'MONEY', cents: (-sum(without)).toString() });
        expect(last.sources).toHaveLength(without.length);
        expect(runQueries(groundingIndex(named)!, [{ tool: 'counterparties', direction: 'OUT', limit: 3 }])).toHaveLength(3);
    });
    it('counts payees, not the unnamed total, when it says whether the list is complete', () => {
        const distinct = new Set(paid(c).map(r => r.counterparty)).size - 1;
        const some = runFinTool(groundingIndex(c)!, { name: 'counterparties', arguments: { direction: 'OUT', limit: 2 } }, []);
        expect(some).toMatchObject({ ok: true, truncated: true, total: distinct + 1 });
        const credits = new Set(c.outputs.bankRows.filter(r => r.direction === 'Credit' && r.counterparty !== COUNTERPARTY_NOT_STATED).map(r => r.counterparty)).size;
        expect(runFinTool(groundingIndex(c)!, { name: 'counterparties', arguments: { direction: 'IN', limit: credits } }, [])).toMatchObject({ ok: true, truncated: false, total: credits + 1 });
    });
    it('writes the report’s cash sentence about a real payee', () => {
        const top = rankPayees(c.outputs.bankRows, 'OUT').payees[0];
        expect(cashSentence(c)).toContain(`The most money went to ${top.name} (`);
        expect(cashSentence(c)).toMatch(/The bank statement names no payee for MYR [\d,]+\.\d\d of the cash in and MYR [\d,]+\.\d\d of the cash out\.$/);
        expect(cashSentence(named)).not.toContain('names no payee');
    });
    it('never reads unnamed customers as one large customer', () => {
        if (!isReady(named)) throw Error('sample did not process');
        // The largest payer of the sample, with its name missing on the statement.
        const k = named.outputs.classification!, rows = k.rows.map(r => r.counterparty === 'Showroom Card Settlement' ? { ...r, counterparty: COUNTERPARTY_NOT_STATED } : r);
        expect(customerConcentration(k)).toMatchObject({ customers: 5, top: { name: 'Showroom Card Settlement', share: 31.88 }, unnamedShare: null });
        expect(customerConcentration({ ...k, rows })).toMatchObject({ customers: 4, top: { name: 'Mutiara Demo Hotels', share: 22.45 }, unnamedShare: 31.88 });
        const page = text(createElement(DemoModule, { view: 'analytics', context: { ...named, outputs: { ...named.outputs, classification: { ...k, rows } } } }));
        expect(page).toContain('of receipts name no payer, so a few sources may account for more than this.');
        expect(page).not.toContain('Receipts are spread across several sources.');
    });
    it('states the share with no payer beside a concentration warning, and when no customer is named at all', () => {
        if (!isReady(named)) throw Error('sample did not process');
        const context = named, k = named.outputs.classification!;
        const page = (name: (payee: string) => string) => {
            const rows = k.rows.map(r => ({ ...r, counterparty: name(r.counterparty) }));
            const all = text(createElement(DemoModule, { view: 'analytics', context: { ...context, outputs: { ...context.outputs, classification: { ...k, rows } } } })), from = all.indexOf('Customer concentration');
            return from < 0 ? '' : all.slice(from, all.indexOf('Key cash ratios', from));
        };
        // Two named customers pay 83% and the third's name is missing.
        const heavy = page(p => p === 'Online Marketplace Payout' ? COUNTERPARTY_NOT_STATED : ['Sinar Demo Office Fitouts', 'Lembah Demo Property'].includes(p) ? 'Showroom Card Settlement' : p);
        expect(heavy).toContain('Receipts depend heavily on a few sources. 16.8% of receipts name no payer');
        // Ten payers of similar size, one unnamed: even if all of that belonged to the top three, they would not dominate.
        let i = 0;
        const spread = page(() => i++ % 10 ? `Customer ${i % 10}` : COUNTERPARTY_NOT_STATED);
        expect(spread).toMatch(/Receipts are spread across several sources\. \d+\.\d% of receipts name no payer\./);
        expect(spread).not.toContain('may account for more');
        const none = page(() => COUNTERPARTY_NOT_STATED);
        expect(none).toContain('Largest source of receipts Not known');
        expect(none).toContain('100.0% of receipts name no payer, so the largest sources are not known.');
        expect(none).not.toContain('Top three together');
    });
    it('shows them on Analytics as a last line of their own', () => {
        if (!isReady(c)) throw Error('sample did not process');
        const page = text(createElement(DemoModule, { view: 'analytics', context: c })), from = page.indexOf('Largest counterparties');
        expect(from).toBeGreaterThan(0);
        const table = page.slice(from);
        expect(table).not.toContain(COUNTERPARTY_NOT_STATED);
        expect(table.indexOf('No payee stated')).toBeGreaterThan(table.indexOf(rankPayees(c.outputs.bankRows, 'ANY').payees[0].name));
    });
});
