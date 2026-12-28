import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import Papa from 'papaparse';
import { INGESTION_SCOPE } from '../../lib/document-ingestion/ingest';
import { setAside } from '../../lib/document-ingestion/set-aside';
import { readTable } from '../../lib/interpretation/evidence';
import { verifyProposal, type GateOptions } from '../../lib/interpretation/gates';
import type { LayoutProposal } from '../../lib/interpretation/contracts';
import { CORRECT, wire } from './proposals';

/**
 * A file with its own headings is read in one currency, the one it states. What its figures say about their currency must agree with
 * that, also in a column the layout that AI proposed does not mention: otherwise US dollars are added up as ringgit.
 */
type Row = string[];
const FILES = ['general-ledger-cash-march-2026.csv', 'bank-statement-march-2026-export.csv', 'ledger-signed-march-2026.csv', 'penyata-bank-mac-2026.csv'], [LEDGER, BANK] = FILES;
const moneyOf = (f: string) => { const c = CORRECT[f].columns; return [c.amount, c.moneyIn, c.moneyOut, c.debit, c.credit].filter((i): i is number => i !== null); };
/** `change` gets every row of the table, the headings (n = 0) included, with n counting the transactions from 1. */
const judge = (f: string, change: (row: Row, n: number) => void, options: GateOptions = {}, layout: (p: LayoutProposal) => void = () => undefined) => {
    const rows = Papa.parse<Row>(readFileSync(`public/demo/unfamiliar/${f}`, 'utf8').trimEnd()).data.map(r => [...r]), h = CORRECT[f].headerLine, width = rows[h].length;
    rows.slice(h).filter(r => r.length === width).forEach((r, n) => change(r, n));
    const p = structuredClone(CORRECT[f]); layout(p);
    const v = verifyProposal(readTable(new TextEncoder().encode(Papa.unparse(rows)))!, wire(p), { scope: INGESTION_SCOPE, ...options });
    return { v, failed: v.checks.find(k => !k.passed)?.id, told: setAside({ decision: v.decision, reason: '', source: options.extracted ? { kind: options.extracted } : null, interpretation: { checks: v.checks, needs: v.needs } } as never) };
};
const column = (heading: string, usual: string, odd: Record<number, string> = {}) => (r: Row, n: number) => { r.push(n ? odd[n] ?? usual : heading); };
const mark = (f: string, write: (v: string) => string, only?: number) => (r: Row, n: number) => { const k = moneyOf(f).find(i => r[i]); if (n && k !== undefined && (!only || n === only)) r[k] = write(r[k]); };

describe('a row in another currency stops the file, and is named', () => {
    it.each(FILES)('%s: by a currency column the layout does not mention', f => {
        for (const heading of ['Currency', 'Ccy', 'Curr.', 'Currency Code', 'Account Currency', 'Transaction Currency', 'Mata Wang', 'Kod Mata Wang']) {
            const { v, failed, told } = judge(f, column(heading, 'MYR', { 12: 'USD' })), line = CORRECT[f].headerLine + 1 + 12;
            expect([heading, v.decision, failed, told!.why]).toEqual([heading, 'QUARANTINED', 'scope', `Row ${line} stops it: it is in USD, and the file says MYR.`]);
        }
    });
    it.each(FILES)('%s: by a mark beside the amount', f => {
        for (const write of [(v: string) => `USD ${v}`, (v: string) => `${v} USD`, (v: string) => `US$${v}`, (v: string) => `€${v}`]) expect(judge(f, mark(f, write, 12)).failed).toBe('scope');
        expect(judge(f, mark(f, v => `$${v}`, 12)).told!.why).toMatch(/^Row \d+ stops it: its amount has a dollar sign, and the file says MYR\.$/);
    });
    it.each(FILES)('%s: when the whole file contradicts what it states', f => {
        expect(judge(f, column('Currency', 'USD')).failed).toBe('scope');
        expect(judge(f, mark(f, v => `USD ${v}`)).failed).toBe('scope');
        expect(judge(f, (r, n) => { if (!n) moneyOf(f).forEach((i, k) => { r[i] = `${r[i].replace(/\(.*\)/, '')} (USD)${k ? ' ' : ''}`; }); }).failed).toBe('scope');
    });
    it('another amount in the file does not explain a transaction currency away: only the amount it belongs to does', () => {
        for (const other of ['Tax Amount', 'Fee Amount', 'Total Amount', 'Value Added Tax', 'Jumlah Cukai']) for (const heading of ['Transaction Currency', 'Document Currency'])
            expect([other, judge(LEDGER, (r, n) => { column(heading, 'MYR', { 12: 'USD' })(r, n); r.push(n ? '10.00' : other); }).failed]).toEqual([other, 'scope']);
        for (const own of ['Transaction Amount', 'Trx Amt', 'Amount in Transaction Currency', 'Document Amount', 'Original Amount', 'Foreign Amount', 'FCY Amount'])
            expect([own, judge(LEDGER, (r, n) => { column('Transaction Currency', 'MYR', { 12: 'USD' })(r, n); r.push(n ? '10.00' : own); }).v.decision]).toEqual([own, 'AUTO_ACCEPTED']);
    });
    it('when the amount that is read is the transaction amount, its currency counts', () => {
        const f = 'penyata-bank-mac-2026.csv', change = (r: Row, n: number) => { if (!n) r[moneyOf(f)[0]] = 'Transaction Amount'; column('Transaction Currency', 'MYR', { 12: 'USD' })(r, n); };
        expect(judge(f, change).failed).toBe('scope');
        expect(judge(f, (r, n) => { if (!n) r[moneyOf(f)[0]] = 'Transaction Amount'; column('Transaction Currency', 'MYR')(r, n); }).v.decision).toBe('AUTO_ACCEPTED');
    });
    it('names the row too when the layout does mention the column', () => {
        for (const f of FILES) {
            const line = CORRECT[f].headerLine + 13, last = (field: 'currency' | 'businessId') => (p: LayoutProposal) => { p.columns[field] = Math.max(...Object.values(p.columns).filter((i): i is number => i !== null)) + 1; };
            const width = Math.max(...Object.values(CORRECT[f].columns).filter((i): i is number => i !== null)) + 1, at = (heading: string, usual: string, odd: string) => (r: Row, n: number) => { if (r.length === width) column(heading, usual, { 12: odd })(r, n); };
            if (Papa.parse<Row>(readFileSync(`public/demo/unfamiliar/${f}`, 'utf8')).data[CORRECT[f].headerLine].length !== width) continue;
            expect(judge(f, at('Currency', 'MYR', 'USD'), {}, last('currency')).told!.why).toBe(`Row ${line} stops it: it is in “USD”, and the others in “MYR”.`);
            expect(judge(f, at('Business ID', 'DEMO-001', 'DEMO-002'), {}, last('businessId')).told!.why).toBe(`Row ${line} stops it: its business ID is “DEMO-002”, and that of the others “DEMO-001”.`);
        }
    });
    it('tells what to do, counts the others, and gives no row number for a PDF', () => {
        const several = judge(BANK, column('Currency', 'MYR', { 12: 'USD', 20: 'SGD' }));
        expect(several.told).toMatchObject({ why: 'Row 21 stops it: it is in USD, and the file says MYR. 1 more row has a problem like it.', next: 'Put the rows of each currency in a file of their own and process the files one at a time. If the currency of a row is wrong, correct it in the original file.' });
        expect(judge(BANK, column('Currency', 'MYR', { 12: 'USD' }), { extracted: 'PDF_TEXT' }).told!.why).toBe('One line stops it: it is in USD, and the file says MYR.');
    });
    it('also in a row that would have been held back', () => {
        const { v, failed } = judge(LEDGER, (r, n) => { mark(LEDGER, x => `USD ${x}`, 12)(r, n); if (n === 12) r[CORRECT[LEDGER].columns.date!] = '31 March?'; });
        expect([v.decision, failed]).toEqual(['QUARANTINED', 'scope']);
    });
});

describe('a file that agrees with itself is read as before', () => {
    it.each(FILES)('%s', f => {
        const plain = new TextDecoder().decode(judge(f, () => undefined).v.canonical!.bytes);
        const same = (change: (r: Row, n: number) => void) => { const { v } = judge(f, change); return !!v.canonical && new TextDecoder().decode(v.canonical.bytes) === plain; };
        for (const c of [column('Currency', 'MYR'), column('Currency', 'RM'), column('Currency', 'myr'), column('Currency', 'MYR', { 12: '' }), mark(f, v => `RM ${v}`), mark(f, v => `${v} MYR`, 12)]) expect(same(c)).toBe(true);
        // The currency of a purchase abroad, beside the amount in ringgit.
        expect(same(column('Original Currency', 'MYR', { 12: 'USD' }))).toBe(true);
        expect(same(column('Foreign Currency', '', { 12: 'USD' }))).toBe(true);
        expect(same((r, n) => { column('Transaction Currency', 'MYR', { 12: 'USD' })(r, n); r.push(n ? '10.00' : 'Transaction Amount'); })).toBe(true);
    });
    it('a description may name another currency', () => {
        expect(judge(BANK, (r, n) => { if (n === 12) r[CORRECT[BANK].columns.description!] = 'TT USD 500.00 TO SUPPLIER'; }).v.decision).toBe('AUTO_ACCEPTED');
    });
});

it('two businesses in one file stop it too', () => {
    for (const f of FILES) {
        const { failed, told } = judge(f, column('Business ID', 'DEMO-001', { 12: 'DEMO-002' }));
        expect([f, failed, told!.why]).toEqual([f, 'scope', `Row ${CORRECT[f].headerLine + 13} stops it: its business ID is “DEMO-002”, and that of the others “DEMO-001”.`]);
        expect(told!.next).toMatch(/^Put the rows of each business in a file of their own/);
        expect(judge(f, column('Business ID', 'DEMO-001')).v.decision).toBe('AUTO_ACCEPTED');
    }
});
