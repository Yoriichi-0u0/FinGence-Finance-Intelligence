import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Papa from 'papaparse';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { COUNTERPARTY_NOT_STATED, parseSource, SourceError } from '../../lib/poc-anomalies/source';
import { detectAnomalies } from '../../lib/poc-anomalies/detector';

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
        // Monthly payroll is far above the business's typical payment; without a payee it has no peers to compare with.
        expect(findings.filter(f => f.ruleId === 'AMOUNT_OUTLIER')).toEqual([]);
    });
    it('gives earlier history rows without a payee no category borrowed from other unnamed rows', () => {
        const k = c.outputs.classification!;
        expect(Object.keys(k.payees).filter(key => key.startsWith(COUNTERPARTY_NOT_STATED))).toEqual([]);
    });
});

describe('the anomaly rules with no payee', () => {
    const row = (i: number, counterparty: string, direction: 'Credit' | 'Debit', amount: string) => ({
        rowId: `R${i}`, sourceTransactionId: null, businessId: 'B1', businessName: 'B', currency: 'MYR', date: `2025-01-${String(i % 28 + 1).padStart(2, '0')}`, period: '2025-01',
        description: 'PAYMENT', direction, amount, signedAmount: direction === 'Credit' ? amount : `-${amount}`, counterparty, reference: `REF${String(i).padStart(6, '0')}`,
    });
    it('takes no payee or amount finding for a row without a payee, but still compares named rows', () => {
        // Ten small named debits, one large unnamed one (like payroll) and one large named one.
        const rows = [...Array.from({ length: 10 }, (_, i) => row(i, 'Payment', 'Debit', `1${i}.00`)), row(10, COUNTERPARTY_NOT_STATED, 'Debit', '5000.00'), row(11, 'Payment', 'Debit', '5000.00'), row(12, COUNTERPARTY_NOT_STATED, 'Credit', '7.00')];
        const found = detectAnomalies(rows).flatMap(a => a.findings.map(f => [a.row.rowId, f.ruleId]));
        expect(found).toContainEqual(['R11', 'AMOUNT_OUTLIER']);
        expect(found.filter(([id]) => id === 'R10' || id === 'R12')).toEqual([]);
    });
});
