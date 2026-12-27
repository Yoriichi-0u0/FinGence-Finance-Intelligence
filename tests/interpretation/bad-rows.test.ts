import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import Papa from 'papaparse';
import { INGESTION_SCOPE } from '../../lib/document-ingestion/ingest';
import { setAside } from '../../lib/document-ingestion/set-aside';
import { readTable } from '../../lib/interpretation/evidence';
import { verifyProposal, type VerifiedInterpretation } from '../../lib/interpretation/gates';
import { CORRECT, wire } from './proposals';

/**
 * A file with its own headings, read through a layout that AI proposed (recorded here), when single rows are bad. Which row it is, in
 * words for the person who has to correct it.
 */
const BANK = 'bank-statement-march-2026-export.csv', LEDGER = 'general-ledger-cash-march-2026.csv', TOKENS = 'penyata-bank-mac-2026.csv';
type Row = string[];
const rowsOf = (f: string) => Papa.parse<Row>(readFileSync(`public/demo/unfamiliar/${f}`, 'utf8'), { skipEmptyLines: false }).data;
/** Row n as a person counts it in the file: the first line is 1. */
const judge = (f: string, change: (row: (n: number) => Row, rows: Row[]) => void, extracted?: 'PDF_TEXT') => { const rows = rowsOf(f).map(r => [...r]); change(n => rows[n - 1], rows); return verifyProposal(readTable(new TextEncoder().encode(Papa.unparse(rows)))!, wire(CORRECT[f]), { scope: INGESTION_SCOPE, extracted }); };
const told = (v: VerifiedInterpretation, source: object | null = null) => setAside({ decision: v.decision, reason: '', source, interpretation: { checks: v.checks, needs: v.needs } } as never)!;
const at = (f: string, k: string) => (CORRECT[f].columns as Record<string, number | null>)[k]!;
const full = (row: Row, ...columns: number[]) => columns.find(c => row[c])!;

describe('the person is told which row stops a file, and what is wrong with it', () => {
    const cases: [string, string, (row: (n: number) => Row, rows: Row[]) => void, RegExp][] = [
        ['a date nobody can read', LEDGER, row => { row(20)[at(LEDGER, 'date')] = '31 March?'; }, /^Row 20 stops it: the date “31 March\?” cannot be read\.$/],
        ['no date', LEDGER, row => { row(20)[at(LEDGER, 'date')] = ''; }, /^Row 20 stops it: it has no date\.$/],
        ['an amount nobody can read', LEDGER, row => { const r = row(20); r[full(r, 5, 6)] = 'RM 1,2OO'; }, /^Row 20 stops it: the amount “RM 1,2OO” cannot be read\.$/],
        ['no amount', LEDGER, row => { const r = row(20); r[5] = r[6] = ''; }, /^Row 20 stops it: it has no amount\.$/],
        ['money on both sides', LEDGER, row => { const r = row(20); r[5] = r[6] = '10.00'; }, /^Row 20 stops it: it has money on both sides\.$/],
        ['a missing cell', LEDGER, (row, rows) => { rows[19] = row(20).slice(0, -1); }, /^Row 20 stops it: it has 6 cells, and the table has 7\.$/],
        ['no record ID', LEDGER, row => { row(20)[1] = ''; }, /^Row 20 stops it: it has no record ID\.$/],
        ['the record ID of another row', LEDGER, row => { row(20)[1] = row(19)[1]; }, /^Row 20 stops it: it has the same record ID as row 19\.$/],
        ['a word that does not say in or out', TOKENS, row => { row(20)[at(TOKENS, 'direction')] = 'RV'; }, /^Row 20 stops it: “RV” does not say whether the money came in or went out\.$/],
        ['a date written unlike the others', LEDGER, row => { row(20)[0] = '2026-03-14'; }, /^Row 20 stops it: the date “2026-03-14” is not written like the others\.$/],
        ['no description', BANK, row => { row(20)[at(BANK, 'description')] = ''; }, /^Row 20 stops it: it has no description\.$/],
        ['a balance that does not follow', BANK, row => { const r = row(20), i = full(r, 5, 6); r[i] = '1.23'; }, /^Row 20 stops it: the running balance does not follow from the row above\.$/],
    ];
    it.each(cases)('%s', (_, f, change, why) => { const v = judge(f, change); expect(v.decision).toBe('QUARANTINED'); expect(told(v).why).toMatch(why); });
    it('asks for the row to be corrected, not deleted, because nobody would see that it is missing', () => {
        expect(told(judge(LEDGER, row => { row(20)[0] = '31 March?'; })).next).toBe('Correct that row in the original file and process it again. Do not delete it: a missing row can go unnoticed.');
        // A balance that does not follow can mean that someone changed a figure, so there the bank is asked first.
        expect(told(judge(BANK, row => { const r = row(20); r[full(r, 5, 6)] = '1.23'; })).next).toMatch(/Check the original with the bank/);
    });
    it('does not call a row wrong that another format can read: the file may be right and the reading wrong', () => {
        const next = (r: string) => told(judge(LEDGER, row => { row(20)[0] = r; })).next;
        expect(next('2026-03-14')).toBe('Compare that row with the others in the original file. If it differs from them, correct it and process the file again. If it is right, use another export of the file.');
    });
    it('names the row whose balance cannot be read, not the one below it', () => {
        const first = rowsOf(BANK).findIndex(r => r[0] === 'Date') + 2, why = (n: number, v: string) => told(judge(BANK, row => { row(n)[7] = v; row(40)[3] = 'x'.repeat(301); })).why;
        for (const n of [first, 20]) { expect(why(n, '')).toBe(`Row ${n} stops it: it has no balance.`); expect(why(n, '57,4l6.82')).toBe(`Row ${n} stops it: the balance “57,4l6.82” cannot be read.`); }
    });
    it('counts one changed balance as one row, though the step into it and the step out of it both fail', () => {
        const why = (...rows: number[]) => told(judge(BANK, row => { for (const n of rows) row(n)[7] = '1.23'; })).why;
        expect(why(20)).toBe('Row 20 stops it: the running balance does not follow from the row above.');
        expect(why(20, 40)).toBe('Row 20 stops it: the running balance does not follow from the row above. 1 more row has a problem like it.');
    });
    it('names the first of several, and says how many more there are', () => {
        expect(told(judge(LEDGER, row => { row(20)[0] = '31 March?'; row(25)[0] = 'x'; row(30)[0] = '?'; })).why).toBe('Row 20 stops it: the date “31 March?” cannot be read. 2 more rows have a problem like it.');
    });
    it('when more than one row in ten is bad it is the layout, so no single row is blamed', () => {
        expect(told(judge(LEDGER, (row, rows) => { for (let n = 10; n <= rows.length - 5; n += 4) row(n)[0] = 'x'; })).why).toBe('Some dates could not be read, or they are written in more than one way.');
    });
    it('gives no row number for a PDF or a scan, whose rows are not the document\'s', () => {
        expect(told(judge(BANK, row => { row(20)[0] = '31 March?'; }, 'PDF_TEXT'), { kind: 'PDF_TEXT' }).why).toBe('One line stops it: the date “31 March?” cannot be read.');
    });
    it('a long cell is cut, so the sentence stays readable', () => { expect(told(judge(LEDGER, row => { row(20)[0] = 'x'.repeat(200); })).why.length).toBeLessThan(110); });
});
