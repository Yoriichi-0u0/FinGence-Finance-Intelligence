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
    /** An unreadable row alone is held back. A row that can be read and not used (row 40: a text too long) keeps the whole file from going on. */
    const stopped = (f: string, change: Parameters<typeof judge>[1]) => judge(f, (row, rows) => { row(40)[at(f, 'description')] = 'x'.repeat(301); change(row, rows); });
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
        ['a balance that does not follow', BANK, row => { const r = row(20), i = full(r, 5, 6); r[i] = '1.23'; }, /^Row 20 stops it: the running balance does not follow from the row above\.$/],
    ];
    it.each(cases)('%s', (_, f, change, why) => { const v = stopped(f, change); expect(v.decision).toBe('QUARANTINED'); expect(told(v).why).toMatch(why); });
    it('asks for the row to be corrected, not deleted, because nobody would see that it is missing', () => {
        expect(told(stopped(LEDGER, row => { row(20)[0] = '31 March?'; })).next).toBe('Correct that row in the original file and process it again. Do not delete it: a missing row can go unnoticed.');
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
        // Also while another row could have been held back.
        expect(told(judge(BANK, row => { row(20)[7] = '1.23'; row(30)[0] = '31 March?'; })).why).toBe('Row 20 stops it: the running balance does not follow from the row above.');
    });
    it('names the first of several, and says how many more there are', () => {
        expect(told(stopped(LEDGER, row => { row(20)[0] = '31 March?'; row(25)[0] = 'x'; row(30)[0] = '?'; })).why).toBe('Row 20 stops it: the date “31 March?” cannot be read. 2 more rows have a problem like it.');
    });
    it('when more than one row in ten is bad it is the layout, so no single row is blamed', () => {
        expect(told(judge(LEDGER, (row, rows) => { for (let n = 10; n <= rows.length - 5; n += 4) row(n)[0] = 'x'; })).why).toBe('Some dates could not be read, or they are written in more than one way.');
    });
    it('gives no row number for a PDF or a scan, whose rows are not the document\'s', () => {
        expect(told(judge(BANK, row => { row(20)[0] = '31 March?'; }, 'PDF_TEXT'), { kind: 'PDF_TEXT' }).why).toBe('One line stops it: the date “31 March?” cannot be read.');
    });
    it('a long cell is cut, so the sentence stays readable', () => { expect(told(stopped(LEDGER, row => { row(20)[0] = 'x'.repeat(200); })).why.length).toBeLessThan(110); });
});

describe('a bank statement with a running balance keeps going, and the balance proves what the bad row was worth', () => {
    const centsOf = (row: Row) => { const n = (v: string) => BigInt(v.replace(/[,.]/g, '') || '0'); return String(n(row[6]) - n(row[5])); };
    const held = (v: VerifiedInterpretation) => v.canonical?.held.map(h => [h.line, h.reason, h.signedCents]);
    const truth = (n: number) => centsOf(rowsOf(BANK)[n - 1]);
    const clean = judge(BANK, () => undefined);
    const spoil: [string, (r: Row, rows: Row[]) => void, string][] = [
        ['a date nobody can read', r => { r[0] = '31 March?'; }, 'the date “31 March?” cannot be read'],
        ['no date', r => { r[0] = ''; }, 'it has no date'],
        ['an amount nobody can read', r => { r[full(r, 5, 6)] = 'RM 1,2OO'; }, 'the amount “RM 1,2OO” cannot be read; its amount is worked out from the running balance'],
        ['no amount', r => { r[5] = r[6] = ''; }, 'it has no amount; its amount is worked out from the running balance'],
        ['no balance', r => { r[7] = ''; }, 'it has no balance'],
        ['a balance nobody can read', r => { r[7] = '57,4l6.82'; }, 'the balance “57,4l6.82” cannot be read'],
        ['cut before its amount', (r, rows) => { rows[rows.indexOf(r)] = r.slice(0, 5); }, 'it has 5 cells, and the table has 8; its amount is worked out from the running balance'],
        ['a missing cell', (r, rows) => { rows[rows.indexOf(r)] = r.slice(0, -1); }, 'it has 7 cells, and the table has 8; its amount is worked out from the running balance'],
    ];
    it.each(spoil)('%s', (_, change, reason) => {
        const v = judge(BANK, (row, rows) => change(row(20), rows));
        expect([v.decision, held(v)]).toEqual(['AUTO_ACCEPTED', [[20, reason, truth(20)]]]);
        // Every other row is exactly what it is without the bad one.
        const text = (x: VerifiedInterpretation) => new TextDecoder().decode(x.canonical!.bytes).split('\n'), before = text(clean); before.splice(20 - rowsOf(BANK).findIndex(r => r[0] === 'Date') - 1, 1);
        expect(text(v)).toEqual(before); expect(v.canonical!.lineage).not.toContain(19);
    });
    it('the first and the last row too, whose worth nothing after or before them proves', () => {
        const rows = rowsOf(BANK), first = rows.findIndex(r => r[0] === 'Date') + 2, last = rows.findLastIndex(r => /^\d\d\/\d\d\/\d{4}$/.test(r[0]) && r.length === 8) + 1;
        for (const n of [first, last]) {
            const undated = judge(BANK, row => { row(n)[0] = ''; }); expect(held(undated)).toEqual([[n, 'it has no date', truth(n)]]);
        }
        // A printed opening or closing balance says what the first or last row was worth; without one, nothing does.
        const spoilt = (n: number, change: (r: Row, rows: Row[]) => void, printed: boolean) => held(judge(BANK, (row, rows) => { change(row(n), rows); if (!printed) for (const r of rows) if (/^(Opening|Closing) balance$/.test(r[0])) r.splice(0, r.length, 'Printed for our customer'); }));
        const unread = (r: Row) => { r[full(r, 5, 6)] = 'x'; }, short = (r: Row, rows: Row[]) => { rows[rows.indexOf(r)] = r.slice(0, -1); };
        expect(spoilt(first, unread, true)).toEqual([[first, 'the amount “x” cannot be read; its amount is worked out from the printed opening balance', truth(first)]]);
        expect(spoilt(first, unread, false)).toEqual([[first, 'the amount “x” cannot be read', null]]);
        expect(spoilt(last, unread, false)).toEqual([[last, 'the amount “x” cannot be read; its amount is worked out from the running balance', truth(last)]]);
        expect(spoilt(last, short, true)).toEqual([[last, 'it has 7 cells, and the table has 8; its amount is worked out from the printed closing balance', truth(last)]]);
        expect(spoilt(last, short, false)).toEqual([[last, 'it has 7 cells, and the table has 8', null]]);
    });
    it('a first row without money is never read as "no money moved": no balance above it can say so', () => {
        const n = rowsOf(BANK).findIndex(r => r[0] === 'Date') + 2, v = judge(BANK, row => { const r = row(n); r[5] = r[6] = ''; });
        expect(held(v)).toEqual([[n, 'it has no amount; its amount is worked out from the printed opening balance', truth(n)]]);
        // A first row that did move no money: the printed opening balance is its own balance.
        const still = judge(BANK, (row, rows) => { rows.splice(n - 1, 0, row(n).map((x, i) => i === 1 ? 'FAILED-0' : i === 5 || i === 6 ? '' : i === 7 ? '45,000.00' : x)); });
        expect([still.decision, held(still), still.canonical!.rows]).toEqual(['AUTO_ACCEPTED', [], clean.canonical!.rows + 1]);
        // In a file too short to hold a row back, the missing amount stops it.
        const brief = judge(BANK, (row, rows) => { const r = row(n); r[5] = r[6] = ''; rows.splice(n + 4); row(n + 4)[0] = '31/03/2026'; });
        expect([brief.decision, brief.checks.find(k => !k.passed)?.id]).toEqual(['QUARANTINED', 'amounts']);
        // Further down, a payment that failed is printed without money, and the balance stands still: that one is a record.
        const failed = judge(BANK, (row, rows) => { rows.splice(20, 0, row(20).map((x, i) => i === 1 ? 'FAILED-1' : i === 5 || i === 6 ? '' : x)); });
        expect([failed.decision, held(failed), failed.canonical!.rows]).toEqual(['AUTO_ACCEPTED', [], clean.canonical!.rows + 1]);
    });
    it('of two next to each other without their own balance, only the sum is known, so neither gets an amount', () => {
        const v = judge(BANK, (row, rows) => { for (const n of [20, 21]) rows[n - 1] = row(n).slice(0, 5); });
        const both = BigInt(truth(20)) + BigInt(truth(21)), sum = `${both < 0n ? '-' : ''}${String(both < 0n ? -both : both).slice(0, -2)}.${String(both).slice(-2)}`;
        expect(held(v)).toEqual([[20, `it has 5 cells, and the table has 8; rows 20 and 21 come to ${sum} together, from the running balance`, null], [21, `it has 5 cells, and the table has 8; rows 20 and 21 come to ${sum} together, from the running balance`, null]]);
    });
    it('an amount that can be read but does not fit the balance stops the file, whatever else is wrong with the row', () => {
        const v = judge(BANK, row => { const r = row(20); r[0] = '31 March?'; r[full(r, 5, 6)] = '1.23'; });
        expect([v.decision, v.checks.find(k => !k.passed)?.id]).toEqual(['QUARANTINED', 'balance']);
    });
    it('a row that another format can read is a sign that the layout is wrong, so the file stops', () => {
        for (const change of [(r: Row) => { r[0] = '2026-03-14'; }, (r: Row) => { r[7] = '1.234,56'; }]) expect(judge(BANK, row => change(row(20))).decision).toBe('QUARANTINED');
        expect(judge(TOKENS, row => { row(20)[at(TOKENS, 'direction')] = 'RV'; }).decision).toBe('QUARANTINED');
    });
    it('a first or last row that lost its date is never left out in silence', () => {
        const ends = (name: string) => { const rows = rowsOf(name), h = CORRECT[name].headerLine, d = CORRECT[name].columns.date!, dated = rows.flatMap((r, i) => i > h && /^\d/.test(r[d] ?? '') ? [i + 1] : []); return [dated[0], dated.at(-1)!]; };
        for (const name of [LEDGER, 'ledger-signed-march-2026.csv']) for (const n of ends(name)) {
            const v = judge(name, row => { row(n)[at(name, 'date')] = ''; });
            expect([name, v.decision, v.canonical?.held.map(h => [h.line, h.reason])]).toEqual([name, 'AUTO_ACCEPTED', [[n, 'it has no date']]]);
            // Cut off before its amount, it has a date and no amount. The line under the table shows that the file goes on.
            const cut = judge(name, (row, rows) => { const r = row(n); rows[n - 1] = r.slice(0, Math.min(...['amount', 'debit', 'credit'].map(f => at(name, f)).filter(c => c !== null))); rows.push(['Prepared by', 'Ana']); });
            expect([name, cut.decision, cut.canonical?.held.map(h => [h.line, h.signedCents])]).toEqual([name, 'AUTO_ACCEPTED', [[n, null]]]);
            // A file too short to hold a row back stops, and names it.
            const brief = judge(name, (row, rows) => { row(n)[at(name, 'date')] = ''; const [first, last] = ends(name); rows.splice(...(n === first ? [n + 3, last - n - 3] : [first + 2, last - first - 5]) as [number, number]); });
            expect([name, brief.decision, brief.checks.find(k => !k.passed)?.id, told(brief).why]).toEqual([name, 'QUARANTINED', 'excluded', expect.stringMatching(/^Row \d+ stops it: it has no date\.$/)]);
        }
        // A dated line that only prints a balance, or a note, is no transaction.
        const noted = judge(LEDGER, (_, rows) => { while (rows.at(-1)!.join('') === '') rows.pop(); rows.push(['31/03/2026', 'End of report'], ['31/03/2026', 'Closing balance', '73,232.01']); });
        expect([noted.decision, noted.canonical!.held]).toEqual(['AUTO_ACCEPTED', []]);
        const printed = judge(BANK, (_, rows) => { const last = rows.findLastIndex(r => r.length === 8 && /^\d/.test(r[0])); rows.splice(last + 1, 0, ['31/03/2026', '', '', 'Closing balance', '73,232.01']); });
        expect([printed.decision, printed.canonical!.held]).toEqual(['AUTO_ACCEPTED', []]);
    });
    it('a cell that can be read, but not used, is no unreadable row: the file stops, and names it', () => {
        const same = judge(BANK, row => { row(21)[1] = row(20)[1]; }), long = judge(BANK, row => { row(20)[3] = 'x'.repeat(301); });
        expect([same.decision, told(same).why, long.decision, told(long).why]).toEqual(['QUARANTINED', 'Row 21 stops it: it has the same record ID as row 20.', 'QUARANTINED', 'Row 20 stops it: its description is too long.']);
        // Nor is money that can be read ever set aside for a missing ID or word.
        for (const [i, what] of [[1, 'record ID'], [2, 'reference'], [3, 'description']] as const) expect(told(judge(BANK, row => { row(20)[i] = ''; })).why).toBe(`Row 20 stops it: it has no ${what}.`);
    });
    it('more than one row in ten stops it', () => {
        const n = clean.canonical!.rows, spoiled = (k: number) => judge(BANK, row => { for (let i = 0; i < k; i++) row(12 + i * 3)[0] = 'x'; });
        expect(spoiled(Math.floor(n / 10)).decision).toBe('AUTO_ACCEPTED'); expect(spoiled(Math.floor(n / 10) + 1).decision).toBe('QUARANTINED');
    });
    it('a PDF still stops: its rows were put together by FinGence', () => { expect(judge(BANK, row => { row(20)[0] = '31 March?'; }, 'PDF_TEXT').decision).toBe('QUARANTINED'); });
    it('without a bad row, nothing is different', () => { expect([clean.canonical!.held, clean.disclosures.some(d => /held back/.test(d))]).toEqual([[], false]); });
});

describe('a ledger, which has nothing that proves what is missing, holds a row back under stricter conditions', () => {
    const SIGNED = 'ledger-signed-march-2026.csv', held = (v: VerifiedInterpretation) => v.canonical?.held.map(h => [h.line, h.reason, h.signedCents]);
    const money = (name: string, row: Row) => full(row, ...['amount', 'debit', 'credit'].map(f => at(name, f)).filter(c => c !== null));
    it.each([LEDGER, SIGNED])('%s: the amount of a bad row is known only when the row itself says it', name => {
        const undated = judge(name, row => { row(20)[at(name, 'date')] = '31 March?'; }), unread = judge(name, row => { const r = row(20); r[money(name, r)] = '1,2OO.5O'; }), empty = judge(name, row => { const r = row(20); r[money(name, r)] = ''; });
        expect(held(undated)).toEqual([[20, 'the date “31 March?” cannot be read', expect.stringMatching(/^-?\d+$/)]]);
        expect([held(unread), held(empty)]).toEqual([[[20, 'the amount “1,2OO.5O” cannot be read', null]], [[20, 'it has no amount', null]]]);
        // The balances it opens and closes with no longer follow from each other.
        expect(undated.facts!.conflict).toBe(null);
    });
    it('money on both sides, or money in a column the layout does not name, is a question about the layout', () => {
        const both = judge(LEDGER, row => { const r = row(20); r[at(LEDGER, 'debit')] = r[at(LEDGER, 'credit')] = '12.00'; });
        expect([both.decision, told(both).why]).toEqual(['QUARANTINED', 'Row 20 stops it: it has money on both sides.']);
        const elsewhere = judge(SIGNED, (row, rows) => { const h = CORRECT[SIGNED].headerLine; rows.forEach((r, i) => { if (i === h) r.push('Adjustment'); else if (i > h && r.length > 3) r.push(''); }); const r = row(20); r[r.length - 1] = r[at(SIGNED, 'amount')]; r[at(SIGNED, 'amount')] = ''; });
        expect([elsewhere.decision, told(elsewhere).why]).toEqual(['QUARANTINED', 'Row 20 stops it: it has no amount.']);
    });
    it('a bank statement without a running balance follows the same rule', () => {
        const strip = (rows: Row[]) => rows.forEach((r, i) => { if (i >= CORRECT[BANK].headerLine && r.length === 8) r.pop(); });
        const layout = structuredClone(CORRECT[BANK]); layout.columns.balance = null;
        const rows = rowsOf(BANK).map(r => [...r]); strip(rows); rows[19][0] = '31 March?';
        const v = verifyProposal(readTable(new TextEncoder().encode(Papa.unparse(rows)))!, wire(layout), { scope: INGESTION_SCOPE });
        expect([v.decision, held(v)?.map(h => h.slice(0, 2))]).toEqual(['AUTO_ACCEPTED', [[20, 'the date “31 March?” cannot be read']]]);
    });
});

describe('the whole run with a held-back row in a file that AI read', async () => {
    const { processDocuments } = await import('../../lib/demo/pipeline');
    const interpreter = { async propose(e: { fileName: string }) { return { proposal: wire(CORRECT[e.fileName]), receipt: { provider: 'GROQ' as const, model: 'recorded-test', requestId: null, latencyMs: 0, inputTokens: null, outputTokens: null, estimatedUsd: null, mode: 'LIVE' as const } }; } };
    const input = (name: string, rows: Row[]) => ({ name, bytes: new TextEncoder().encode(Papa.unparse(rows)), provenance: 'USER_SUPPLIED' as const });
    const run = (change: (rows: Row[]) => void) => { const rows = rowsOf(BANK).map(r => [...r]); change(rows); return processDocuments([input(BANK, rows), input(LEDGER, rowsOf(LEDGER))], undefined, undefined, { interpreter }); };
    it('lists it by its row, leaves it out of every total, and is not High', async () => {
        const c = await run(rows => { rows[19][0] = '31 March?'; }), clean = await run(() => undefined), h = c.outputs.heldBack;
        expect(c.status).not.toBe('QUARANTINED'); expect(h).toMatchObject([{ document: BANK, side: 'BANK', line: 20, reason: 'the date “31 March?” cannot be read', date: null }]);
        const net = (x: typeof c) => x.outputs.bankRows.reduce((n, r) => n + BigInt(r.signedAmount.replace('.', '')), 0n);
        expect(net(clean) - net(c)).toBe(BigInt(h[0].signedAmount!.replace('.', ''))); expect(c.outputs.bankRows).toHaveLength(clean.outputs.bankRows.length - 1);
        expect(c.quarantine).toContainEqual(expect.objectContaining({ kind: 'ROW', reference: `${BANK} line 20`, status: 'ROW_HELD_BACK' }));
        const { processingConfidence } = await import('../../lib/confidence/index'); expect(processingConfidence(c)).toMatchObject({ band: 'CHECK' });
        expect(c.stages.find(s => s.id === 'VERIFY')!.checks.every(k => k.passed)).toBe(true);
    });
    it('a ledger row whose amount nobody knows is listed so, and no bank line it could belong to is explained away', async () => {
        const rows = rowsOf(LEDGER).map(r => [...r]), n = rows.findIndex(r => r[full(r, 5, 6)] && /^\d/.test(r[0])) + 6, r = rows[n - 1]; r[full(r, 5, 6)] = 'see bank';
        const c = await processDocuments([input(BANK, rowsOf(BANK)), input(LEDGER, rows)], undefined, undefined, { interpreter });
        expect(c.status).not.toBe('QUARANTINED'); expect(c.outputs.heldBack).toMatchObject([{ document: LEDGER, side: 'LEDGER', line: n, reason: 'the amount “see bank” cannot be read', signedAmount: null }]);
        const { attention } = c.outputs.resolution!; expect(attention.some(i => i.bankRecordId && /held back/.test(JSON.stringify(i)))).toBe(true);
        const { processingConfidence } = await import('../../lib/confidence/index'); expect(processingConfidence(c)).not.toMatchObject({ band: 'HIGH' });
    });
    it('the entry in the books that belongs to it is not explained away', async () => {
        const c = await run(rows => { rows[19][0] = '31 March?'; }), amount = c.outputs.heldBack[0].signedAmount!;
        expect(c.outputs.resolution!.attention.some(i => !i.bankRecordId && i.ledgerRecordIds.length)).toBe(true); expect(amount).toMatch(/^-?\d+\.\d\d$/);
    });
});

describe('rows spoiled at random, under right and wrong layouts, against known answers', async () => {
    const { cutOff, dice, paper, sit, sitHard, spoil, SPOILS, spoilTwice, wrongLayouts } = await import('./bad-rows-exam');
    const papers = [BANK, TOKENS, LEDGER, 'ledger-signed-march-2026.csv'].map(f => paper(f, new Uint8Array(readFileSync(`public/demo/unfamiliar/${f}`)), wire(CORRECT[f]))!);
    const tally = (marks: string[]) => marks.reduce<Record<string, number>>((n, m) => ({ ...n, [m]: (n[m] ?? 0) + 1 }), {});
    it.each(papers.map(p => [p.name, p] as const))('%s: only the spoiled rows are held back, and no figure is ever wrong', (_, x) => {
        const roll = dice(253), marks = Object.keys(SPOILS).flatMap(way => Array.from({ length: 12 }, () => spoil(x, roll, way)).filter(s => s.size).map(s => sit(x, s)));
        expect(Object.keys(tally(marks)).filter(m => m.startsWith('WRONG'))).toEqual([]);
        expect(tally(marks).STOPPED ?? 0).toBe(0); expect(tally(marks).RIGHT).toBeGreaterThan(marks.length * 0.9);
    });
    it('with two faults in a row, money on the wrong side, or the file cut off, it is right or it stops', () => {
        const roll = dice(4), marks = papers.flatMap(x => [...Array.from({ length: 40 }, () => sitHard(x, spoilTwice(x, roll))), ...Array.from({ length: 12 }, () => { const y = cutOff(x, roll); return sitHard(y, new Map()); })]);
        expect(Object.keys(tally(marks)).filter(m => m.startsWith('WRONG'))).toEqual([]); expect(tally(marks).RIGHT).toBeGreaterThan(50);
    });
    it('a wrong layout is never accepted with a wrong figure, on a clean file or a spoiled one', () => {
        const roll = dice(77), marks = papers.flatMap(x => wrongLayouts(x.layout).flatMap(([name, layout]) => [new Map(), ...Array.from({ length: 6 }, () => spoil(x, roll))].map(s => `${sit(x, s, layout)}${''.concat(name).slice(0, 0)}`)));
        expect(Object.keys(tally(marks)).filter(m => m.startsWith('WRONG'))).toEqual([]);
    });
});
