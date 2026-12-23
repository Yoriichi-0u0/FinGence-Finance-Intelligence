import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Papa from 'papaparse';
import { reportDocument } from '../../lib/ai-report/document';
import { biggestChanges, cashFlowStatement, cashRatios, notCompared } from '../../lib/cash-classification/insights';
import { needsYou } from '../../lib/demo/attention';
import { runFinTool } from '../../lib/fin/tools';
import { groundingIndex } from '../../lib/grounded-qa/tools';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { COUNTERPARTY_NOT_STATED, namesCounterparty, parseSource, SourceError } from '../../lib/poc-anomalies/source';
import { detectAnomalies } from '../../lib/poc-anomalies/detector';
import { readToday } from '../../lib/today';
import { weave } from '../../lib/woven/stitches';

// Issue #191: real statements often name no payee for payroll, statutory contributions, tax and bank charges.
// The public full-year sample, read in memory with those payees blanked (the pinned file itself is never changed).
const DIR = 'public/demo/full-year';
const BANK = 'demo-bank-statement-2025-fy-myr.csv', LEDGER = 'demo-general-ledger-2025-fy-myr.csv', HISTORY = 'demo-bank-history-2024-01-to-2025-12-myr.csv';
const UNNAMED = new Set(['Staff Payroll', 'EPF SOCSO Contributions', 'SST Payment', 'Demo Bank Malaysia']);
const text = (name: string) => readFileSync(join(DIR, name), 'utf8');
function blanked(name: string) {
    const parsed = Papa.parse<Record<string, string>>(text(name), { header: true, skipEmptyLines: 'greedy' });
    let count = 0;
    const rows = parsed.data.map(r => UNNAMED.has(r.Counterparty) ? (count++, { ...r, Counterparty: '' }) : r);
    return { csv: Papa.unparse(rows, { columns: parsed.meta.fields, newline: '\n' }) + '\n', count };
}
const doc = (name: string, csv: string): DocumentInput => ({ name, bytes: new TextEncoder().encode(csv), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const bank = blanked(BANK), history = blanked(HISTORY);

let c: ProcessingContext;
beforeAll(async () => { c = await processDocuments([doc(BANK, bank.csv), doc(LEDGER, text(LEDGER)), doc(HISTORY, history.csv)]); });

describe('a statement with no payee on some rows (#191)', () => {
    it('blanks a realistic share of rows in the constructed documents', () => {
        expect(bank.count).toBe(47);
        expect(history.count).toBeGreaterThan(bank.count);
    });
    it('reads a blank counterparty as not stated instead of refusing the file', () => {
        const rows = parseSource(new TextEncoder().encode(bank.csv)).rows;
        expect(rows).toHaveLength(633);
        expect(rows.filter(r => r.counterparty === COUNTERPARTY_NOT_STATED)).toHaveLength(47);
        // Spaces alone are a blank too, in the file and wherever a row is asked whether it names a payee.
        expect([' ', '', ` ${COUNTERPARTY_NOT_STATED} `, 'Staff Payroll'].map(counterparty => namesCounterparty({ counterparty }))).toEqual([false, false, false, true]);
        // Still refused: a counterparty longer than the limit is not a missing one.
        const long = bank.csv.replace(',Showroom Card Settlement,', `,${'x'.repeat(121)},`);
        expect(() => parseSource(new TextEncoder().encode(long))).toThrow(SourceError);
    });
    it('verifies, reconciles and accepts the history, as with named payees', () => {
        expect(c.stages.map(s => `${s.id}:${s.decision}`)).toEqual(['IDENTIFY:AUTO_ACCEPTED', 'EXTRACT:AUTO_ACCEPTED', 'INTERPRET:AUTO_ACCEPTED', 'VERIFY:AUTO_ACCEPTED', 'RECONCILE:AUTO_ACCEPTED', 'ANALYZE:AUTO_ACCEPTED', 'FORECAST:AUTO_ACCEPTED', 'REPORT:AUTO_ACCEPTED']);
        const checks = c.stages.flatMap(s => s.checks);
        expect(checks.filter(k => !k.passed)).toEqual([]);
        expect(checks.find(k => k.id === 'bank-parser')!.detail).toBe('633 rows from the anomaly-source reader vs 633 normalized');
        expect(c.outputs.history.accepted).toBe(true);
        expect(c.outputs.reconciliation!.cashMovement.bank).toBe(c.outputs.totals!.net);
    });
    it('says how many rows had no counterparty', () => {
        const extract = c.stages.find(s => s.id === 'EXTRACT')!;
        expect(extract.checks.find(k => k.id === 'counterparty-not-stated')).toMatchObject({ passed: true, detail: `47 bank rows and ${history.count} history rows have no counterparty; recorded as "${COUNTERPARTY_NOT_STATED}".` });
    });
    it('never treats rows without a payee as one payee', () => {
        const unnamed = c.outputs.bankRows.filter(r => r.counterparty === COUNTERPARTY_NOT_STATED);
        expect(unnamed).toHaveLength(47);
        const ids = new Set(unnamed.map(r => r.rowId));
        const partyRules = ['DESCRIPTION_COUNTERPARTY_MISMATCH', 'UNUSUAL_DIRECTION_FOR_COUNTERPARTY'];
        const findings = detectAnomalies(c.outputs.bankRows).filter(a => ids.has(a.row.rowId)).flatMap(a => a.findings);
        expect(findings.filter(f => partyRules.includes(f.ruleId))).toEqual([]);
        expect(findings.filter(f => f.rationale.includes(COUNTERPARTY_NOT_STATED))).toEqual([]);
    });
    it('still checks the amount of a row without a payee, and the books settle the ordinary large ones', () => {
        // Monthly payroll is far above the business's typical payment: looked at, confirmed by the books, nothing flagged.
        const large = c.outputs.anomalyResolution!.items.filter(i => i.row.counterparty === COUNTERPARTY_NOT_STATED && i.findings.some(f => f.ruleId === 'AMOUNT_OUTLIER'));
        expect(large.length).toBeGreaterThan(0);
        expect(large.every(i => i.resolution === 'CORROBORATED_BY_BOOKS')).toBe(true);
        expect(c.outputs.anomalyResolution!.flagged).toBe(1);
    });
    it('keeps unnamed rows apart in the cloth, each under the words the bank uses', () => {
        const w = weave(c)!, shown = w.stitches.map(x => x.payee);
        expect(shown).not.toContain(COUNTERPARTY_NOT_STATED);
        const ids = new Set(c.outputs.bankRows.filter(r => r.counterparty === COUNTERPARTY_NOT_STATED).map(r => r.rowId));
        expect(new Set(w.stitches.filter(x => x.bank && ids.has(x.bank.id)).map(x => x.payee)).size).toBeGreaterThan(3);
        expect(JSON.stringify(readToday(c), (_, v) => typeof v === 'bigint' ? v.toString() : v)).not.toMatch(/(to|from|for) Not stated in source/);
    });
    it('leaves the findings on rows that do name a payee as they were', () => {
        const named = parseSource(new TextEncoder().encode(text(BANK))).rows, still = new Set(c.outputs.bankRows.filter(r => r.counterparty !== COUNTERPARTY_NOT_STATED).map(r => r.rowId));
        const of = (rows: typeof named) => detectAnomalies(rows).filter(a => still.has(a.row.rowId)).map(a => [a.row.rowId, a.findings]);
        expect(of(c.outputs.bankRows)).toEqual(of(named));
    });
    it('gives earlier history rows without a payee no category borrowed from other unnamed rows', () => {
        const k = c.outputs.classification!;
        expect(Object.keys(k.payees).filter(key => key.startsWith(COUNTERPARTY_NOT_STATED))).toEqual([]);
    });
});

describe('earlier months whose payments name no payee (#191)', () => {
    // Earlier rows are classified by payee, so payroll, tax and charges of 2024 cannot be told apart here. They are not zero.
    it('gives no earlier ratio that rests on them, and keeps the ones that do not', () => {
        const ratios = Object.fromEntries(cashRatios(c.outputs.classification!).map(r => [r.id, [r.current, r.prior]]));
        expect(ratios).toEqual({ 'operating-margin': [19.58, 7.28], payroll: [33.95, null], direct: [31.82, 36.98], 'fixed-cover': [2.16, null] });
    });
    it('leaves their earlier amount out of the statement, whose earlier column still adds up', () => {
        const k = c.outputs.classification!, sections = cashFlowStatement(k), lines = sections.flatMap(s => [...s.receipts, ...s.payments]), prior = (name: string) => lines.find(l => l.category === name)!.prior;
        expect(['Payroll', 'Taxes', 'Equipment'].map(prior)).toEqual([null, null, null]);
        expect(prior('Rent')).toBe(-11400000n);
        expect(prior('Not classified')).toBe(-51197237n);
        for (const s of sections) expect([...s.receipts, ...s.payments].reduce((t, l) => t + (l.prior ?? 0n), 0n), s.activity).toBe(s.net.prior);
    });
    it('never calls them new or ranks a change from nothing, and names what was not compared', () => {
        const k = c.outputs.classification!;
        expect(biggestChanges(k).map(x => x.category)).toEqual(['Trade receipts', 'Sales receipts', 'Materials', 'Delivery', 'Utilities']);
        expect(notCompared(k)).toEqual(['Equipment', 'Insurance', 'Payroll', 'Sales refunds', 'Taxes']);
    });
    it('compares nothing by category when no earlier row names a payee', async () => {
        const parsed = Papa.parse<Record<string, string>>(text(HISTORY), { header: true, skipEmptyLines: 'greedy' });
        const unnamed = Papa.unparse(parsed.data.map(r => ({ ...r, Counterparty: '' })), { columns: parsed.meta.fields, newline: '\n' }) + '\n';
        const k = (await processDocuments([doc(BANK, text(BANK)), doc(LEDGER, text(LEDGER)), doc(HISTORY, unnamed)])).outputs.classification!;
        expect(cashRatios(k).map(r => [r.id, r.prior])).toEqual([['operating-margin', 3.14], ['payroll', null], ['direct', null], ['fixed-cover', null]]);
        expect(biggestChanges(k)).toEqual([]);
        expect(cashFlowStatement(k).flatMap(s => [...s.receipts, ...s.payments]).filter(l => l.prior !== null).map(l => l.category)).toEqual(['Not classified', 'Not classified']);
    });
    it('still says a category is new when every earlier row is classified', async () => {
        const k = (await processDocuments([doc(BANK, text(BANK)), doc(LEDGER, text(LEDGER)), doc(HISTORY, text(HISTORY))])).outputs.classification!;
        expect(notCompared(k)).toEqual([]);
        expect(biggestChanges(k).find(x => x.category === 'Equipment')).toMatchObject({ prior: 0n, percent: null });
    });
    it('Fin says the earlier amount is not known, never that it was zero or that there is no earlier period', () => {
        const index = groundingIndex(c)!, said = (name: string, args: object) => JSON.stringify(runFinTool(index, { name, arguments: args }, []), (_, v) => typeof v === 'bigint' ? v.toString() : v);
        expect(said('cash_flow_statement', {})).toContain('not known: some earlier records could not be classified');
        expect(said('cash_flow_statement', {})).not.toContain('no prior period');
        expect(said('biggest_changes', { limit: 6 })).toContain('Equipment, Insurance, Payroll, Sales refunds, Taxes');
    });
    it('the AI report prints no zero for them, and its earlier column still adds up', () => {
        const d = reportDocument(c)!, operating = d.statement.find(s => s.activity === 'OPERATING')!, line = (name: string) => [...operating.receipts, ...operating.payments].find(l => l.category === name)!.values[1];
        expect([line('Payroll'), line('Taxes'), line('Rent')]).toEqual([null, null, -11400000n]);
        for (const s of d.statement) expect([...s.receipts, ...s.payments].reduce((t, l) => t + (l.values[1] ?? 0n), 0n), s.activity).toBe(s.net[1]);
    });
});

describe('the anomaly rules with no payee', () => {
    const row = (i: number, counterparty: string, direction: 'Credit' | 'Debit', amount: string) => ({
        rowId: `R${i}`, sourceTransactionId: null, businessId: 'B1', businessName: 'B', currency: 'MYR', date: `2025-01-${String(i % 28 + 1).padStart(2, '0')}`, period: '2025-01',
        description: 'PAYMENT', direction, amount, signedAmount: direction === 'Credit' ? amount : `-${amount}`, counterparty, reference: `REF${String(i).padStart(6, '0')}`,
    });
    it('compares an unnamed amount with the whole business, and gives it no payee finding', () => {
        // Ten small named debits, then one large unnamed one and an unnamed credit.
        const rows = [...Array.from({ length: 10 }, (_, i) => row(i, 'Payment', 'Debit', `1${i}.00`)), row(10, COUNTERPARTY_NOT_STATED, 'Debit', '5000.00'), row(11, COUNTERPARTY_NOT_STATED, 'Credit', '7.00')];
        const found = detectAnomalies(rows).flatMap(a => a.findings.map(f => ({ id: a.row.rowId, ruleId: f.ruleId, rationale: f.rationale })));
        expect(found).toEqual([{ id: 'R10', ruleId: 'AMOUNT_OUTLIER', rationale: expect.stringMatching(/debits of B1\.$/) }]);
    });
});

describe('two large payments without a payee on one day, which the books show as smaller ones (#191)', () => {
    // The reconciliation alone prepares entries to match the bank and asks nobody, so the amount check must.
    let run: ProcessingContext, ids: string[];
    beforeAll(async () => {
        const parsed = Papa.parse<Record<string, string>>(bank.csv, { header: true, skipEmptyLines: 'greedy' });
        const debits = parsed.data.filter(r => r.BankDirection === 'Debit' && r.Counterparty && r.StatementMonth === '2025-05');
        const pair = debits.flatMap(r => { const same = debits.filter(x => x.ValueDate === r.ValueDate); return same.length > 1 ? [same.slice(0, 2)] : []; })[0];
        pair.forEach((r, i) => Object.assign(r, { BankAmountMYR: `${5 + i}00000.00`, SignedCashMovementMYR: `-${5 + i}00000.00`, BankDescription: 'TRANSFER', Counterparty: '' }));
        ids = pair.map(r => r.BankTransactionID);
        run = await processDocuments([doc(BANK, Papa.unparse(parsed.data, { columns: parsed.meta.fields, newline: '\n' }) + '\n'), doc(LEDGER, text(LEDGER)), doc(HISTORY, history.csv)]);
    });
    it('asks a person about both', () => {
        for (const id of ids) expect(needsYou(run).find(r => r.bankRecordId === id), id).toMatchObject({ reason: 'FLAGGED' });
    });
    it('describes them without inventing a payee', () => {
        const items = run.outputs.anomalyResolution!.items.filter(i => ids.includes(i.row.rowId));
        for (const i of items) expect(i.summary).toMatch(/^Payment of MYR [56]00,000\.00 with no payee stated on \d+ May 2025 looked unusual/);
        expect(readToday(run)!.open.filter(o => ids.includes(o.id.replace('bank:', ''))).map(o => o.payee)).toEqual(['TRANSFER', 'TRANSFER']);
    });
    it('lists both in the report, not one for the two', () => {
        const unusual = reportDocument(run)!.notes.unusual.filter(u => u.label === COUNTERPARTY_NOT_STATED).map(u => u.amount);
        expect(unusual).toEqual(expect.arrayContaining([-50000000n, -60000000n]));
    });
});
