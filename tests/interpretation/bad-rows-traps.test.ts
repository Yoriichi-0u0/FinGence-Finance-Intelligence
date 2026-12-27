import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import Papa from 'papaparse';
import { INGESTION_SCOPE } from '../../lib/document-ingestion/ingest';
import type { LayoutProposal } from '../../lib/interpretation/contracts';
import { readTable } from '../../lib/interpretation/evidence';
import { verifyProposal } from '../../lib/interpretation/gates';
import { CORRECT, wire } from './proposals';

/**
 * Files made to get a wrong figure accepted now that single bad rows no longer stop a file. Each one either goes on with every figure
 * right and every transaction kept or listed, or it is refused.
 */
type Row = string[];
const BANK = 'bank-statement-march-2026-export.csv', LEDGER = 'general-ledger-cash-march-2026.csv', SIGNED = 'ledger-signed-march-2026.csv';
const rowsOf = (f: string) => Papa.parse<Row>(readFileSync(`public/demo/unfamiliar/${f}`, 'utf8').trimEnd()).data.map(r => [...r]);
const read = (rows: Row[], p: LayoutProposal) => verifyProposal(readTable(new TextEncoder().encode(Papa.unparse(rows)))!, wire(p), { scope: INGESTION_SCOPE });
const judge = (f: string, change: (rows: Row[]) => void, layout: (p: LayoutProposal) => void = () => undefined) => { const rows = rowsOf(f), p = structuredClone(CORRECT[f]); change(rows); layout(p); return read(rows, p); };
const held = (v: ReturnType<typeof read>) => v.canonical?.held.map(h => [h.line, h.signedCents]);
const firstOf = (rows: Row[]) => rows.findIndex(r => r[0] === 'Date') + 1, lastOf = (rows: Row[]) => rows.findLastIndex(r => r.length === 8 && /^\d/.test(r[0]));

describe('a file that was cut off', () => {
    const cut = (row: number, cells: number) => judge(BANK, rows => {
        const closing = rows.findIndex(r => r[0] === 'Closing balance'), [line] = rows.splice(closing, 1); rows.splice(row + 1); rows[row] = rows[row].slice(0, cells); rows.splice(6, 0, line);
    }, p => { p.headerLine++; });
    it('is refused when the balance printed at the top is not the one it reaches, wherever the last row was cut', () => { for (const cells of [4, 5, 6, 7]) expect([cells, cut(48, cells).decision]).toEqual([cells, 'QUARANTINED']); });
    it('also when another row is held back and the last one is whole', () => {
        const v = judge(BANK, rows => { const at = rows.findIndex(r => r[0] === 'Closing balance'), [line] = rows.splice(at, 1); rows.splice(49); rows[19][0] = '31 March?'; rows.splice(6, 0, line); }, p => { p.headerLine++; });
        expect(v.decision).toBe('QUARANTINED');
    });
});

describe('a file that ends inside a row, with no balance printed that says so', () => {
    const end = (f: string, row: number, cells: number) => judge(f, rows => { rows.splice(0, rows.length, ...rows.filter(r => !/^(Closing|Total)/.test(r[0]))); while (rows.length > row + 1) rows.pop(); rows[row] = rows[row].slice(0, cells); });
    it('is refused, because nothing after the last row shows that it is the last', () => { for (const f of [BANK, LEDGER]) for (const cells of [1, 2, 4, 5]) expect([f, cells, end(f, 48, cells).decision]).toEqual([f, cells, 'QUARANTINED']); });
    it('of a row that lost only its balance, the amount stays unknown, and the balance it leads to is what the next month must open with', () => {
        const v = end(BANK, 48, 8), w = judge(BANK, rows => { rows.splice(0, rows.length, ...rows.filter(r => !/^(Closing|Total)/.test(r[0]))); while (rows.length > 49) rows.pop(); rows[48][7] = ''; });
        expect([v.decision, held(v), w.decision, held(w)]).toEqual(['AUTO_ACCEPTED', [], 'AUTO_ACCEPTED', [[49, null]]]); expect(w.facts!.closing).toBe(v.facts!.closing);
    });
});

describe('a readable amount in a bad row is checked against every balance there is', () => {
    const swap = (r: Row) => { [r[5], r[6]] = [r[6], r[5]]; };
    it('the printed opening and closing balance', () => {
        expect(judge(BANK, rows => { const r = rows[firstOf(rows)]; r[0] = '31 March?'; swap(r); }).decision).toBe('QUARANTINED');
        expect(judge(BANK, rows => { const r = rows[lastOf(rows)]; r[0] = '31 March?'; swap(r); r[7] = ''; }).decision).toBe('QUARANTINED');
    });
    it('without one, nothing proves it, so it is not stated', () => {
        const none = (change: (rows: Row[]) => void) => judge(BANK, rows => { change(rows); for (const r of rows) if (/^(Opening|Closing) balance$/.test(r[0])) r.splice(0, r.length, 'For our customer'); });
        const first = none(rows => { const r = rows[firstOf(rows)]; r[0] = '31 March?'; swap(r); }), last = none(rows => { const r = rows[lastOf(rows)]; r[0] = '31 March?'; swap(r); r[7] = ''; });
        expect([held(first), held(last)?.map(h => h[1])]).toEqual([[[10, null]], [null]]);
        // The balance it leads back to is kept, for joining months: the month before must have closed with it.
        expect(first.facts!.opening).toBe(5023030n);
        expect(first.canonical!.held[0].reason).toBe('the date “31 March?” cannot be read; no balance confirms its amount');
    });
    it('beside a row whose amount is missing it cannot be, so only their sum is given', () => {
        const v = judge(BANK, rows => { rows[30][7] = ''; swap(rows[30]); const r = rows[31]; r[r[5] ? 5 : 6] = '1,2OO.5O'; });
        expect([v.decision, held(v)]).toEqual(['AUTO_ACCEPTED', [[31, null], [32, null]]]); expect(v.canonical!.held[0].reason).toMatch(/rows 31 and 32 come to -?[\d.]+ together/);
    });
});

describe('a wrong layout whose contradictions fit in one row in ten', () => {
    it('the credits stand in a column the layout does not name, without cents', () => {
        const head = 'Journal Date,Voucher No,Ref,Narration,Party,Dr (RM),Cr (USD),Cr (RM)'.split(',');
        for (const write of [(n: number) => String(n), (n: number) => n.toLocaleString('en-US'), (n: number) => `${n}.5`, (n: number) => `${n} MYR`]) {
            const top = rowsOf(LEDGER).slice(0, CORRECT[LEDGER].headerLine), body = Array.from({ length: 30 }, (_, i) => [`${String(i + 1).padStart(2, '0')}-Mar-2026`, `JV-${100 + i}`, `R${i}X`, 'Payment', 'Payee', i % 14 === 9 ? '' : write(1259 + i), '', i % 14 === 9 ? write(1480 + i) : '']);
            const p = structuredClone(CORRECT[LEDGER]); Object.assign(p.columns, { date: 0, recordId: 1, reference: 2, description: 3, counterparty: 4, debit: 5, credit: 6 });
            const right = read([...top, head, ...body], { ...p, columns: { ...p.columns, credit: 7 } });
            expect([write(1259), read([...top, head, ...body], p).decision, right.decision === 'QUARANTINED' || right.canonical!.rows === 30]).toEqual([write(1259), 'QUARANTINED', true]);
        }
    });
    it('a text column mapped as the description, the reference or the ID: money that can be read is never set aside for it', () => {
        for (const f of ['description', 'reference', 'recordId'] as const) expect([f, judge(BANK, rows => { for (const n of [15, 25, 35]) rows[n][CORRECT[BANK].columns[f]!] = ''; }).decision]).toEqual([f, 'QUARANTINED']);
    });
    it('amounts and dates in a format FinGence does not know are a format, not a slip', () => {
        const money = (r: Row, v: string) => { r[r[5] ? 5 : 6] = v; };
        for (const v of ['AUD 500.00', '¥5000', '2569.94*', '5,000.00 K', '2569.94 (rev)', 'AUD500.00', '1,25,000.00', '2569.94-', '12 500.00', '2569.94 DR', 'CR 2,569.94', "1'250.00", '1.2.3']) for (const f of [LEDGER, BANK]) expect([v, f, judge(f, rows => money(rows[25], v)).decision]).toEqual([v, f, 'QUARANTINED']);
        for (const v of ['2026-03-14T00:00:00', 'Sat 14 Mar 2026', '31 March 2026?', '14/03/26', '14 Mar', '14 March, 2026', 'March 14, 2026', '14/03', '140326', '31/02/2026']) expect([v, judge(LEDGER, rows => { rows[25][0] = v; }).decision]).toEqual([v, 'QUARANTINED']);
    });
    it('a missing date beside another date is a question about the date column', () => {
        const v = judge(BANK, rows => { const h = CORRECT[BANK].headerLine; rows.forEach((r, i) => { if (i === h) r.push('Value Date'); else if (r.length === 8) r.push([15, 25, 35].includes(i) ? '' : r[0]); }); }, p => { p.columns.date = 8; });
        expect(v.decision).toBe('QUARANTINED');
    });
    it('a bad row of another account stops the file, also when the layout does not name the account column', () => {
        const v = (account: string) => judge(LEDGER, rows => { rows.forEach((r, i) => { if (i === CORRECT[LEDGER].headerLine) r.push('Account'); else if (i > CORRECT[LEDGER].headerLine && r.length === 7) r.push('1000 Bank'); }); rows[25][0] = '31 March?'; rows[25][7] = account; });
        expect(v('2000 Payables').decision).toBe('QUARANTINED');
    });
    it('a currency or business column that the layout does not name counts too, by its heading', () => {
        const v = (heading: string, usual: string, value: string) => judge(LEDGER, rows => { rows.forEach((r, i) => { if (i === CORRECT[LEDGER].headerLine) r.push(heading); else if (i > CORRECT[LEDGER].headerLine && r.length === 7) r.push(usual); }); rows[25][0] = '31 March?'; rows[25][7] = value; });
        for (const [heading, usual, other] of [['Currency', 'MYR', 'USD'], ['Ccy', 'MYR', 'USD'], ['Mata Wang', 'MYR', 'USD'], ['Business ID', 'DEMO-001', 'DEMO-002'], ['Entity Code', 'E1', 'E2']])
            expect([heading, v(heading, usual, usual).decision, v(heading, usual, other).decision]).toEqual([heading, 'AUTO_ACCEPTED', 'QUARANTINED']);
        // A row with cells missing still shows its currency, wherever that cell now stands.
        const cut = (currency: string) => judge(LEDGER, rows => { rows.forEach((r, i) => { if (i === CORRECT[LEDGER].headerLine) r.push('Currency'); else if (i > CORRECT[LEDGER].headerLine && r.length === 7) r.push('MYR'); }); rows[25][7] = currency; rows[25].splice(4, 1); });
        expect([cut('MYR').decision, cut('USD').decision]).toEqual(['AUTO_ACCEPTED', 'QUARANTINED']);
        // These can differ from row to row in one account: a payee, or an amount.
        for (const heading of ['Company Name', 'Company', 'Customer ID', 'Entity Name', 'Currency Amount']) expect([heading, v(heading, 'Rimba', 'Borneo').decision]).toEqual([heading, 'AUTO_ACCEPTED']);
    });
    it('a printed total that includes an amount nobody can read stays a total, and changes nothing', () => {
        const kept = (total: boolean) => judge(LEDGER, rows => { const r = rows[25]; r[r[5] ? 5 : 6] = 'see bank'; if (total) rows.push(['', '', '', 'Total debits', '', '68,633.32', ''], ['', '', '', 'Total credits', '', '', '40,401.31']); });
        const [plain, totalled] = [kept(false), kept(true)];
        expect([totalled.decision, held(totalled), totalled.canonical!.net]).toEqual(['AUTO_ACCEPTED', [[26, null]], plain.canonical!.net]);
    });
    it('money in and out taken for each other stops a ledger with a bad row, as it stops one without', () => {
        for (const spoiled of [false, true]) {
            const v = judge(LEDGER, rows => { if (spoiled) rows[25][0] = '31 March?'; }, p => { [p.columns.debit, p.columns.credit] = [p.columns.credit, p.columns.debit]; });
            expect([spoiled, v.decision]).toEqual([spoiled, 'QUARANTINED']);
        }
    });
    it('a second fault in the same row does not hide the first sign of a wrong layout', () => {
        const at = (r: Row) => r[5] ? 5 : 6;
        expect(judge(LEDGER, rows => { const r = rows[25]; r[0] = '31 March?'; r[at(r)] = '1.250,00'; }).decision).toBe('QUARANTINED');
        expect(judge(LEDGER, rows => { rows[25][0] = '31 March?'; rows[25][1] = rows[24][1]; }).decision).toBe('QUARANTINED');
    });
    it('without a running balance, a row with more cells than the table can be an amount split at its comma', () => {
        expect(judge(LEDGER, rows => { const r = rows[25], i = r[5] ? 5 : 6; r.splice(i, 1, '2', '569.94'); }).decision).toBe('QUARANTINED');
    });
    it('another currency in a bad row stops the file, as in any other row', () => {
        const v = (currency: string) => judge(LEDGER, rows => { rows.forEach((r, i) => { if (i === CORRECT[LEDGER].headerLine) r.push('Currency'); else if (i > CORRECT[LEDGER].headerLine && r.length === 7) r.push('MYR'); }); rows[25][0] = '31 March?'; rows[25][7] = currency; }, p => { p.columns.currency = 7; });
        expect([v('MYR').decision, v('USD').decision]).toEqual(['AUTO_ACCEPTED', 'QUARANTINED']);
    });
});

describe('the lines right above and below the transactions', () => {
    it('a subtotal is no transaction, by its words or because it is the sum', () => {
        const bank = judge(BANK, rows => { rows.splice(lastOf(rows) + 1, 0, ['', '', '', 'Subtotal', '', '40,401.31', '', '']); });
        const signed = judge(SIGNED, rows => { const w = rows[CORRECT[SIGNED].headerLine].length, r = Array(w).fill(''); r[CORRECT[SIGNED].columns.description!] = 'Net movement'; r[CORRECT[SIGNED].columns.amount!] = '1234.56'; rows.splice(rows.findLastIndex(x => x.length === w && /\d/.test(x[CORRECT[SIGNED].columns.date!])) + 1, 0, r); });
        const wordless = judge(BANK, rows => { rows.splice(lastOf(rows) + 1, 0, ['', '', '', 'Carried over', '', '40,401.31', '', '']); });
        for (const v of [bank, signed, wordless]) expect([v.decision, held(v)]).toEqual(['AUTO_ACCEPTED', []]);
        // Nor is a line with only a word and a number, in a table whose rows show an ID or a reference.
        for (const [word, n] of [['Count', '57'], ['Average', '301.22'], ['Interest rate applied', '3.50']]) {
            expect([word, held(judge(BANK, rows => { rows.splice(lastOf(rows) + 1, 0, ['', '', '', word, '', '', n, '']); }))]).toEqual([word, []]);
            expect([word, held(judge(LEDGER, rows => { rows.push(['', '', '', word, '', n, '']); }))]).toEqual([word, []]);
        }
        expect(held(judge(LEDGER, rows => { rows.push(['31/03/2026', 'Prepared by', 'Ana']); }))).toEqual([]);
        // Short files are read as before too.
        const brief = judge(BANK, rows => { rows.splice(firstOf(rows) + 5, lastOf(rows) - firstOf(rows) - 4, ['', '', '', 'Subtotal', '', '1.00', '', '']); rows[firstOf(rows) + 4][0] = '31/03/2026'; });
        expect(brief.checks.find(k => k.id === 'excluded')?.passed).toBe(true);
    });
    it('the last row is listed or stops the file when two things are wrong with it', () => {
        const faults: [string, (r: Row) => Row][] = [
            ['no date, amount unreadable', r => { r[0] = ''; r[r[5] ? 5 : 6] = '1,2OO.5O'; return r; }], ['no date, no amount', r => { r[0] = r[5] = r[6] = ''; return r; }],
            ['cut, date unreadable', r => { r[0] = '31 March?'; return r.slice(0, 6); }], ['no date, no description', r => { r[0] = r[3] = ''; return r; }],
        ];
        for (const cells of [3, 4, 7]) for (const end of [0, -1]) { const v = judge(LEDGER, rows => { const at = rows.flatMap((r, i) => r.length === 7 && /^\d/.test(r[0]) ? [i] : []).at(end)!, r = rows[at]; r[0] = r[5] = r[6] = ''; rows[at] = r.slice(0, cells); rows.push(['Prepared by', 'Ana']); }); expect([cells, end, v.decision, held(v)?.length]).toEqual([cells, end, 'AUTO_ACCEPTED', 1]); }
        const total = judge(BANK, () => undefined).canonical!.rows;
        for (const [what, spoil] of faults) for (const where of [firstOf, lastOf]) {
            const v = judge(BANK, rows => { const n = where(rows); rows[n] = spoil(rows[n]); });
            expect([what, v.decision === 'QUARANTINED' || v.canonical!.rows + v.canonical!.held.length]).toEqual([what, v.decision === 'QUARANTINED' || total]);
        }
    });
    it('a last row cut down to its date is listed, and a dated note is not one', () => {
        for (const f of [BANK, LEDGER]) for (const cells of [1, 2]) {
            const last = (rows: Row[]) => rows.findLastIndex(r => r.length >= 7 && /^\d/.test(r[0])), v = judge(f, rows => { rows[last(rows)] = rows[last(rows)].slice(0, cells); rows.push(['Prepared by', 'Ana']); });
            expect([f, cells, v.decision, held(v)?.length]).toEqual([f, cells, 'AUTO_ACCEPTED', 1]);
        }
        // A date on its own after an empty line is a print date: a file that is cut off has no empty line before its last row.
        expect(held(judge(LEDGER, rows => { while (!rows.at(-1)!.some(Boolean)) rows.pop(); rows.push([''], ['31-Mar-2026']); }))).toEqual([]);
        // The balance has already reached the printed closing one, so a dated line after it moved nothing.
        expect(held(judge(BANK, rows => { rows.splice(lastOf(rows) + 1, 0, ['31/03/2026', 'Thank you']); }))).toEqual([]);
        expect(held(judge(LEDGER, rows => { rows.push(['31/03/2026', 'End of report']); }))).toEqual([]);
    });
    it('each end is settled by its own printed balance: a date above the first row, or one below the last', () => {
        const only = (keep: 'Opening' | 'Closing', add: (rows: Row[]) => void) => judge(BANK, rows => { add(rows); const i = rows.findIndex(r => r[0] === `${keep === 'Opening' ? 'Closing' : 'Opening'} balance`); rows[i] = ['For our customer']; });
        const above = only('Opening', rows => { rows.splice(firstOf(rows), 0, ['01/03/2026']); }), below = only('Closing', rows => { rows.splice(lastOf(rows) + 1, 0, ['31/03/2026']); });
        for (const v of [above, below]) expect([v.decision, held(v), v.canonical?.rows]).toEqual(['AUTO_ACCEPTED', [], 57]);
    });
    it('two bad rows next to each other at an end are both listed', () => {
        for (const [a, b] of [[0, 1], [-1, -2]]) for (const f of [BANK, LEDGER]) {
            const v = judge(f, rows => { const at = rows.flatMap((r, i) => r.length >= 7 && /^\d/.test(r[0]) ? [i] : []); for (const k of [a, b]) rows[at.at(k)!] = [rows[at.at(k)!][0]]; rows.push(['Prepared by', 'Ana']); });
            expect([f, a, v.decision, held(v)?.length]).toEqual([f, a, 'AUTO_ACCEPTED', 2]);
        }
    });
    it('a second row that moved no money stays a record when the first row is held back', () => {
        const v = judge(BANK, rows => { const n = firstOf(rows), r = rows[n]; rows.splice(n + 1, 0, [r[0], 'FAILED-1', 'FAILEDTX', 'FAILED', 'Bank', '', '', r[7]]); r[0] = '31 March?'; });
        expect([v.decision, held(v)?.length]).toEqual(['AUTO_ACCEPTED', 1]);
    });
});
