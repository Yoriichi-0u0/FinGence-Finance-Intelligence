import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import type { LayoutInterpreter } from '../../lib/interpretation/contracts';
import { excelNumber, expandWorkbook, type WorksheetSource } from '../../lib/interpretation/workbook';
import { CORRECT, wire } from './proposals';
import { textWorkbook } from './xlsx';

const WORKBOOK = 'rimba-demo-kitchen-march-2026.xlsx';
const BANK = 'demo-bank-statement-2026-03.csv', LEDGER = 'demo-general-ledger-2026-03.csv', HISTORY = 'demo-bank-history-2025-04-to-2026-03.csv';
const file = (dir: string, name: string) => new Uint8Array(readFileSync(join(dir, name)));
const input = (name: string, bytes: Uint8Array): DocumentInput => ({ name, bytes, provenance: 'USER_SUPPLIED' });
const sample = (name: string) => input(name, file('public/demo', name));
const workbook = () => input(WORKBOOK, file('public/demo/unfamiliar', WORKBOOK));
const receipt = { provider: 'GROQ' as const, model: 'recorded-test', requestId: null, latencyMs: 0, inputTokens: null, outputTokens: null, estimatedUsd: null, mode: 'LIVE' as const };
const recorded: LayoutInterpreter = { async propose(e) { const p = CORRECT[e.fileName]; return { proposal: p ? wire(p) : { layout: { role: 'UNSUPPORTED' }, rationale: '', unresolved: [] }, receipt }; } };
const figures = (c: ProcessingContext) => ({
    status: c.status, scope: c.scope, counts: c.outputs.reconciliation?.counts, cash: c.outputs.reconciliation?.cashMovement, totals: c.outputs.totals,
    anomalies: c.outputs.anomalies.map(a => [a.row.date, a.row.amount, a.severity]), forecast: c.outputs.forecast?.forecast,
});
/** Rewrites parts of an XLSX archive (a different save of the "same" workbook, or a tampered one). */
function repack(bytes: Uint8Array, edit: (parts: Record<string, string>) => void, mtime = new Date('2026-04-01T00:00:00')) {
    const parts = Object.fromEntries(Object.entries(unzipSync(bytes)).map(([n, b]) => [n, strFromU8(b)]));
    edit(parts);
    return zipSync(Object.fromEntries(Object.entries(parts).map(([n, t]) => [n, [strToU8(t), { mtime }]])));
}
describe('stored Excel numbers are read at Excel precision, never re-valued', () => {
    it.each([
        ['2615.15', '2615.15', false], ['1250', '1250', false], ['18.5', '18.5', false], ['-778.57', '-778.57', false],
        ['47615.149999999994', '47615.15', true], ['0.30000000000000004', '0.3', true], ['-1234.5599999999999', '-1234.56', true],
        ['1E-3', '0.001', true], ['1.5E+3', '1500', true],
        ['9007199254740993.1', '9007199254740990', true], // beyond what an Excel cell can hold; never a valid amount anyway
    ])('%s → %s', (literal, text, rounded) => expect(excelNumber(literal)).toEqual({ text, rounded }));
});

describe('a workbook becomes one document per worksheet that holds a table', () => {
    it('converts the public sample deterministically and lists the worksheet it did not read', async () => {
        const r = await expandWorkbook(WORKBOOK, workbook().bytes, 'f'.repeat(64));
        if ('error' in r) throw Error(r.error);
        expect(r.skipped).toEqual(['Cover']);
        expect(r.worksheets.map(w => [w.name, w.source.sheetNumber])).toEqual([[`${WORKBOOK} › Bank statement`, 2], [`${WORKBOOK} › Cash ledger`, 3]]);
        const [bank, ledger] = r.worksheets.map(w => new TextDecoder().decode(w.bytes).split('\n'));
        expect(bank[8]).toBe('Date,Txn ID,Ref No,Particulars,Payee / Payer,Withdrawal (RM),Deposit (RM),Balance (RM)');
        expect(bank[9]).toBe('2026-03-01,BANK-DEMO-0001,29TPR9UKHD7J,[credit] POS SALES SETTLEMENT DAILY POS SETTLEMENT,POS Sales Settlement,,2615.15,47615.15');
        expect(bank.slice(-4, -1)).toEqual(['Total withdrawals,40401.31', 'Total deposits,68633.32', 'Closing balance,73232.01']); // footers stay narrow
        expect(ledger[7]).toMatch(/^2026-03-02,GL-DEMO-0001,.*,1567\.26,$/); // a table row keeps its empty trailing cell
        expect(r.worksheets[0].source.notes).toEqual([
            `Worksheet 2 "Bank statement" of ${WORKBOOK}: 70 rows × 8 columns read as text.`, '57 date cells written as ISO dates (YYYY-MM-DD).',
            "51 stored numbers read at Excel's 15-significant-digit precision.", 'Worksheet without a table not read: "Cover".',
        ]);
    });
    it('refuses what is not a readable workbook', async () => {
        expect(await expandWorkbook('a.xlsx', file('public/demo', BANK), 'x')).toMatchObject({ error: expect.stringMatching(/ZIP workbook/) });
        expect(await expandWorkbook('a.xlsx', textWorkbook([['Notes', 'Just a note']]), 'x')).toEqual({ error: 'No worksheet holds a table ("Notes").' });
    });
});

describe('an Excel workbook gives exactly the Phase 1 results', () => {
    it('both worksheets are interpreted, verified and reconciled to the cent', async () => {
        const baseline = await processDocuments([sample(BANK), sample(LEDGER), sample(HISTORY)]);
        const c = await processDocuments([workbook(), sample(HISTORY)], undefined, undefined, { interpreter: recorded });
        expect(c.stages.map(s => `${s.id}:${s.decision}`)).toEqual(baseline.stages.map(s => `${s.id}:${s.decision}`));
        expect(figures(c)).toEqual(figures(baseline));
        expect(c.outputs.reconciliation!.cashMovement.signedDifference).toBe('-2692.92');
        expect(c.documents.map(d => [d.role, d.decision, d.source?.kind === 'WORKSHEET' ? d.source.sheet : null])).toEqual([
            ['BANK_STATEMENT', 'AUTO_ACCEPTED', 'Bank statement'], ['GENERAL_LEDGER', 'AUTO_ACCEPTED', 'Cash ledger'], ['BANK_HISTORY', 'AUTO_ACCEPTED', null],
        ]);
        expect((c.documents[0].source as WorksheetSource).workbookSha256).toBe('1c85a1295c8d3e5b763010600db3b46b72b172fef69cf698b97f4916ebae41cb');
        expect(c.stages.find(s => s.id === 'VERIFY')!.checks.filter(k => k.id.endsWith('roundtrip')).map(k => k.passed)).toEqual([true, true]);
    });
    it('identity follows the worksheet content: another save of the same workbook gives the same processing ID', async () => {
        const a = await processDocuments([workbook()], undefined, undefined, { interpreter: recorded });
        const resaved = repack(workbook().bytes, () => {}, new Date('2026-05-09T13:45:00'));
        const b = await processDocuments([input('copy.xlsx', resaved)], undefined, undefined, { interpreter: { async propose(e) { return recorded.propose({ ...e, fileName: e.fileName.replace('copy.xlsx', WORKBOOK) }); } } });
        expect(a.status).not.toBe('QUARANTINED');
        expect((b.documents[0].source as WorksheetSource).workbookSha256).not.toBe((a.documents[0].source as WorksheetSource).workbookSha256);
        expect(b.processingId).toBe(a.processingId);
    });
    it('without an interpreter the worksheets are quarantined as unfamiliar, exactly like CSVs', async () => {
        const c = await processDocuments([workbook()]);
        expect(c.status).toBe('QUARANTINED');
        expect(c.documents.map(d => [d.role, d.decision])).toEqual([[null, 'QUARANTINED'], [null, 'QUARANTINED']]);
    });
    it('a workbook holding the supported schemas as text is recognised by the exact signatures, no model needed', async () => {
        const text = (name: string) => readFileSync(join('public/demo', name), 'utf8');
        const baseline = await processDocuments([sample(BANK), sample(LEDGER)]);
        const c = await processDocuments([input('books.xlsx', textWorkbook([['Bank', text(BANK)], ['Ledger', text(LEDGER)]]))]);
        expect(figures(c)).toEqual(figures(baseline));
        expect(c.documents.every(d => d.interpretation === null)).toBe(true);
    });
    // Was: a held-back row stopped a worksheet. The owner decided on 26 December 2026 that Excel follows the same rule as CSV.
    describe('a bad row in a worksheet is held back like one in a CSV, and named by its row in Excel (#191)', () => {
        const text = (name: string) => readFileSync(join('public/demo', name), 'utf8'), badDate = (t: string) => t.replace(',2026-03-31,2026-03,XCF2297N2XYL,', ',2026-03-32,2026-03,XCF2297N2XYL,');
        const book = (bank: string, ledger = text(LEDGER)) => input('books.xlsx', textWorkbook([['Bank', bank], ['Ledger', ledger]]));
        const held = (c: ProcessingContext) => c.outputs.heldBack.map(h => [h.document, h.side, h.line, h.reason]);
        it('gives the same result as the same rows in CSV files', async () => {
            const csv = await processDocuments([input('bank.csv', new TextEncoder().encode(badDate(text(BANK)))), sample(LEDGER)]), c = await processDocuments([book(badDate(text(BANK)))]);
            expect(csv.outputs.heldBack).toHaveLength(1); expect(figures(c)).toEqual(figures(csv));
            expect(held(c)).toEqual([['books.xlsx › Bank', 'BANK', csv.outputs.heldBack[0].line, 'invalid date']]);
            expect(c.quarantine).toContainEqual(expect.objectContaining({ kind: 'ROW', status: 'ROW_HELD_BACK', reference: `books.xlsx › Bank line ${csv.outputs.heldBack[0].line}` }));
        });
        it('counts blank rows and a cell with several lines as Excel does', async () => {
            const lines = badDate(text(BANK)).trimEnd().split('\n'), at = lines.findIndex(l => l.includes('2026-03-32'));
            lines[1] = lines[1].replace('[credit] POS SALES SETTLEMENT DAILY POS SETTLEMENT', '"[credit] POS SALES\nDAILY POS SETTLEMENT"'); lines.splice(5, 0, '', '');
            const c = await processDocuments([book(lines.join('\n'))]);
            // The header is row 1, so entry `at` stood in row at + 1; two blank rows came in above it.
            expect(held(c)).toEqual([['books.xlsx › Bank', 'BANK', at + 3, 'invalid date']]);
            expect(c.documents[0].reading!.rows[at + 2].join()).toContain('2026-03-32');
        });
        it('continues with 5 bad rows of 57 and stops at 6, more than 10%', async () => {
            const bad = (n: number) => text(BANK).split('\n').map((l, i) => i && i <= n ? l.replace(/,(Credit|Debit),/, ',Neither,') : l).join('\n');
            expect((await processDocuments([book(bad(5))])).outputs.heldBack).toHaveLength(5);
            const c = await processDocuments([book(bad(6))]); expect([c.status, c.quarantine[0].status]).toEqual(['QUARANTINED', 'TOO_MANY_BAD_ROWS']);
        });
        it('a sheet that AI laid out names the row in Excel too, where its running balance proves the rest', async () => {
            const bytes = repack(workbook().bytes, p => { for (const k of Object.keys(p)) if (/sharedStrings|worksheets/.test(k)) p[k] = p[k].replace('<c r="F11" s="2"><v>778.57</v></c>', ''); });
            const c = await processDocuments([input(WORKBOOK, bytes)], undefined, undefined, { interpreter: recorded });
            // The headings stand in row 9 and BANK-DEMO-0001 in row 10.
            expect(held(c)).toEqual([[`${WORKBOOK} › Bank statement`, 'BANK', 11, 'it has no amount; its amount is worked out from the running balance']]);
            expect(c.outputs.heldBack[0].signedAmount).toBe('-778.57');
        });
    });
    describe('FinGence\'s own columns with real Excel numbers and dates, as Excel saves them', () => {
        const text = (name: string) => readFileSync(join('public/demo', name), 'utf8');
        /** A day as the number that Excel stores for it. */
        const serial = (iso: string) => String(Date.parse(`${iso}T00:00:00Z`) / 86_400_000 + 25_569);
        /** The same workbook with amounts as numbers, days as dates, and "2026-03" as the first of March, which is what Excel makes of it. */
        const saved = (sheets: [string, string][], change: (xml: string) => string = x => x) => input('saved.xlsx', repack(textWorkbook(sheets), p => {
            p['xl/styles.xml'] = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>';
            p['[Content_Types].xml'] = p['[Content_Types].xml'].replace('</Types>', '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
            p['xl/_rels/workbook.xml.rels'] = p['xl/_rels/workbook.xml.rels'].replace('</Relationships>', '<Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
            for (const k of Object.keys(p)) if (/worksheets/.test(k)) p[k] = change(p[k].replace(/ t="inlineStr"><is><t[^>]*>([^<]*)<\/t><\/is>/g, (all, v: string) => /^-?\d+\.\d\d$/.test(v) ? `><v>${Number(v)}</v>` : /^\d{4}-\d\d-\d\d$/.test(v) ? ` s="1"><v>${serial(v)}</v>` : /^\d{4}-\d\d$/.test(v) ? ` s="1"><v>${serial(`${v}-01`)}</v>` : all));
        }));
        const all = (bank = text(BANK)): [string, string][] => [['Bank', bank], ['Ledger', text(LEDGER)], ['History', text(HISTORY)]];
        it('gives the same figures as the CSV files, history and forecast included', async () => {
            const c = await processDocuments([saved(all())]);
            expect(figures(c)).toEqual(figures(await processDocuments([sample(BANK), sample(LEDGER), sample(HISTORY)])));
            expect(c.documents.every(d => d.interpretation === null)).toBe(true); expect(c.outputs.heldBack).toEqual([]);
            expect((c.documents[1].source as WorksheetSource).notes.join(' ')).toMatch(/\d+ amounts stored without two decimals written with them/);
        });
        it('holds back only the row that is really wrong', async () => {
            const c = await processDocuments([saved(all(text(BANK).replace(',2026-03-31,2026-03,XCF2297N2XYL,', ',31 March?,2026-03,XCF2297N2XYL,')))]);
            expect(c.outputs.heldBack.map(h => h.reason)).toEqual(['invalid date']);
        });
        it('never rounds: an amount with a third decimal is held back, and so is a month that is not a whole month', async () => {
            const third = await processDocuments([saved(all(), x => /BankTransactionID/.test(x) ? x.replace('<v>2615.15</v>', '<v>2615.155</v>') : x)]); expect(third.outputs.heldBack.map(h => h.reason)).toEqual(['invalid amount']);
            const day = await processDocuments([saved(all(), x => /BankTransactionID/.test(x) ? x.replace(new RegExp(`(<c r="G2" s="1"><v>)${serial('2026-03-01')}`), `$1${serial('2026-03-05')}`) : x)]); expect(day.outputs.heldBack.map(h => h.reason)).toEqual(['invalid statement month']);
        });
        it('leaves an amount that is text, and any other layout, exactly as it is', async () => {
            const typed = await processDocuments([saved(all(), x => /BankTransactionID/.test(x) ? x.replace(/<c r="K2"><v>[^<]*<\/v><\/c>/, '<c r="K2" t="inlineStr"><is><t>2615</t></is></c>') : x)]); expect(typed.outputs.heldBack.map(h => h.reason)).toEqual(['invalid amount']);
            const r = await expandWorkbook('a.xlsx', repack(textWorkbook([['S', 'Date,Amount\n2026-03-01,x\n2026-03-02,y']]), p => { p['xl/worksheets/sheet1.xml'] = p['xl/worksheets/sheet1.xml'].replace(/ t="inlineStr"><is><t[^>]*>x<\/t><\/is>/, '><v>1250</v>'); }), 'x');
            expect('error' in r ? r.error : new TextDecoder().decode(r.worksheets[0].bytes)).toBe('Date,Amount\n2026-03-01,1250\n2026-03-02,y\n');
        });
    });
    // Was: any two statements were ambiguous. Sheets of different months are joined now (tests/document-ingestion/join.test.ts); a copy still stops the run.
    it('the same bank statement on two sheets stops the run, as two files would', async () => {
        const text = readFileSync(join('public/demo', BANK), 'utf8');
        const c = await processDocuments([input('two.xlsx', textWorkbook([['March', text], ['March copy', text]])), sample(LEDGER)]);
        expect(c.status).toBe('QUARANTINED');
        expect(c.outputs.notJoined).toMatchObject({ code: 'SAME_FILE', why: 'two.xlsx › March and two.xlsx › March copy are the same file.' });
        expect(c.outputs.reconciliation).toBeNull();
    });
    it('an unreadable workbook is quarantined with its reason, and the other documents keep their positions', async () => {
        const c = await processDocuments([input('broken.xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])), sample(BANK), sample(LEDGER)]);
        expect(c.documents[0]).toMatchObject({ name: 'broken.xlsx', decision: 'QUARANTINED', reason: expect.stringMatching(/^Workbook not read: /) });
        expect(c.outputs.reconciliation?.cashMovement.signedDifference).toBe('-2692.92');
    });
});

describe('tampered workbooks are refused by the same gates', () => {
    const sheet = 'xl/worksheets/sheet2.xml';
    it.each([
        ['one sen added to a withdrawal', (x: string) => x.replace('<v>778.57</v>', '<v>778.58</v>'), 'balance'],
        ['withdrawal and deposit headings swapped', (x: string) => x.replace('Withdrawal (RM)', 'TMP').replace('Deposit (RM)', 'Withdrawal (RM)').replace('TMP', 'Deposit (RM)'), 'direction'],
    ])('%s', async (_, edit, gate) => {
        const tampered = repack(workbook().bytes, parts => { parts[sheet] = edit(parts[sheet]); });
        const c = await processDocuments([input(WORKBOOK, tampered), sample(LEDGER)], undefined, undefined, { interpreter: recorded });
        expect(c.status).toBe('QUARANTINED');
        expect(c.outputs.reconciliation).toBeNull();
        expect(c.documents[0].interpretation!.checks.filter(k => !k.passed).map(k => k.id)).toContain(gate);
    });
});
