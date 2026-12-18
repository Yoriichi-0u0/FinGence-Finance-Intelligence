import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import Papa from 'papaparse';
import { normalizeCashSourceBytes, normalizeCashSourceLenient } from '../../lib/poc-reconciliation/engine';
import { parseSource, parseSourceLenient, SourceError } from '../../lib/poc-anomalies/source';
import { readLedgerIndependently } from '../../lib/held-back/ledger';
import { accountedByHeldRows, heldLinesAgree, tooManyHeld, type HeldRow } from '../../lib/held-back/rows';
import { RECONCILIATION_SCOPE } from '../../lib/reconciliation/reconcile';

// Issue #191: a row either reader cannot accept is held back by both, keyed by its CSV line (the header is line 1).
// Built in memory from the public March sample; the pinned files are never changed.
const BANK = readFileSync('public/demo/demo-bank-statement-2026-03.csv', 'utf8'), LEDGER = readFileSync('public/demo/demo-general-ledger-2026-03.csv', 'utf8');
const SHA = 'a'.repeat(64);
type Raw = Record<string, string>;
const table = (csv: string) => Papa.parse<Raw>(csv, { header: true, skipEmptyLines: 'greedy' });
/** The CSV with data rows changed; `line` is the CSV line (2 = first data row). */
function edit(csv: string, change: (rows: Raw[]) => void) {
    const parsed = table(csv), rows = parsed.data.map(r => ({ ...r }));
    change(rows);
    return Papa.unparse(rows, { columns: parsed.meta.fields, newline: '\n' }) + '\n';
}
const at = (line: number) => line - 2;
const bytes = (csv: string) => new TextEncoder().encode(csv);
const LINE = 7; // BANK-DEMO-0006 and GL-DEMO-0006 sit on line 7

type Case = { name: string; change: (rows: Raw[]) => void; strict: { engine: boolean; parser: boolean } };
const bankCases: Case[] = [
    { name: 'impossible date', change: r => { r[at(LINE)].ValueDate = '2026-02-30'; r[at(LINE)].StatementMonth = '2026-02'; }, strict: { engine: true, parser: true } },
    { name: 'date in words', change: r => { r[at(LINE)].ValueDate = 'March 5'; }, strict: { engine: true, parser: true } },
    { name: 'statement month', change: r => { r[at(LINE)].StatementMonth = '2026-04'; }, strict: { engine: true, parser: true } },
    { name: 'direction', change: r => { r[at(LINE)].BankDirection = 'Cr'; }, strict: { engine: true, parser: true } },
    { name: 'amount in words', change: r => { r[at(LINE)].BankAmountMYR = 'abc'; }, strict: { engine: true, parser: true } },
    { name: 'amount without two decimals', change: r => { const x = r[at(LINE)]; x.BankAmountMYR = '100'; x.SignedCashMovementMYR = x.BankDirection === 'Credit' ? '100' : '-100'; }, strict: { engine: false, parser: true } },
    { name: 'sign against direction', change: r => { const x = r[at(LINE)]; x.SignedCashMovementMYR = x.SignedCashMovementMYR.startsWith('-') ? x.SignedCashMovementMYR.slice(1) : `-${x.SignedCashMovementMYR}`; }, strict: { engine: true, parser: false } },
    { name: 'blank record ID', change: r => { r[at(LINE)].BankTransactionID = ''; }, strict: { engine: true, parser: true } },
    { name: 'record ID with a space', change: r => { r[at(LINE)].BankTransactionID = 'BANK DEMO 6'; }, strict: { engine: false, parser: true } },
    { name: 'duplicate record ID', change: r => { r[at(LINE)].BankTransactionID = r[at(LINE - 1)].BankTransactionID; }, strict: { engine: true, parser: true } },
    { name: 'blank business ID', change: r => { r[at(LINE)].BusinessID = ''; }, strict: { engine: true, parser: true } },
    { name: 'currency', change: r => { r[at(LINE)].Currency = 'myr'; }, strict: { engine: true, parser: true } },
    { name: 'blank description', change: r => { r[at(LINE)].BankDescription = ''; }, strict: { engine: false, parser: true } },
    { name: 'blank reference', change: r => { r[at(LINE)].BankReference = ''; }, strict: { engine: false, parser: true } },
    { name: 'description of spaces only', change: r => { r[at(LINE)].BankDescription = '   '; }, strict: { engine: false, parser: true } },
    { name: 'reference of spaces only', change: r => { r[at(LINE)].BankReference = '   '; }, strict: { engine: false, parser: true } },
    { name: 'counterparty over 120 characters', change: r => { r[at(LINE)].Counterparty = 'x'.repeat(121); }, strict: { engine: false, parser: true } },
    { name: 'business name over 120 characters', change: r => { r[at(LINE)].BusinessName = 'x'.repeat(121); }, strict: { engine: false, parser: true } },
    { name: 'a cell over 2000 characters', change: r => { r[at(LINE)].AccountNumber = 'x'.repeat(2001); }, strict: { engine: true, parser: false } },
    // Spaces around a value the normalizer checks by format: it does not trim, so both readers hold the row back.
    { name: 'spaces around the amount', change: r => { r[at(LINE)].BankAmountMYR = ` ${r[at(LINE)].BankAmountMYR}`; }, strict: { engine: true, parser: false } },
    { name: 'spaces around the record ID', change: r => { r[at(LINE)].BankTransactionID = `${r[at(LINE)].BankTransactionID} `; }, strict: { engine: false, parser: false } },
    { name: 'spaces around the date', change: r => { r[at(LINE)].ValueDate = ` ${r[at(LINE)].ValueDate}`; }, strict: { engine: true, parser: false } },
];
const ragged = (csv: string, line: number) => { const lines = csv.split('\n'); lines[line - 1] = lines[line - 1].split(',').slice(0, -1).join(','); return lines.join('\n'); };

describe('both bank readers hold back the same lines (#191)', () => {
    for (const c of [...bankCases.map(c => ({ ...c, csv: edit(BANK, c.change) })), { name: 'missing a cell', csv: ragged(BANK, LINE), strict: { engine: true, parser: true } }]) {
        it(`${c.name}: line ${LINE} held back by both, every other line kept`, () => {
            const engine = normalizeCashSourceLenient(bytes(c.csv), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE), parser = parseSourceLenient(bytes(c.csv));
            expect(engine.heldBack.map(h => h.line)).toEqual([LINE]);
            expect(parser.heldBack.map(h => h.line)).toEqual([LINE]);
            expect(engine.heldBack[0].reason).toMatch(/\w/);
            expect(engine.source.rows).toHaveLength(56);
            expect(parser.rows.map(r => r.rowId)).toEqual(engine.source.rows.map(r => r.recordId));
            // Accepted rows keep their own line, so evidence still points at the right place in the file.
            expect(engine.source.rows.map(r => r.row)).toEqual(Array.from({ length: 57 }, (_, i) => i + 2).filter(l => l !== LINE));
            expect(engine.source.evidence[`${SHA}:record:${LINE + 1}:BankAmountMYR`]?.row).toBe(LINE + 1);
            expect(Object.values(engine.source.evidence).some(e => e.row === LINE)).toBe(false);
            expect(engine.rows).toBe(57); expect(parser.total).toBe(57);
        });
        it(`${c.name}: the throwing readers are unchanged`, () => {
            const strictEngine = () => normalizeCashSourceBytes(bytes(c.csv), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE);
            if (c.strict.engine) expect(strictEngine).toThrow(); else expect(strictEngine().rows).toHaveLength(57);
            if (c.strict.parser) expect(() => parseSource(bytes(c.csv))).toThrow(SourceError); else expect(parseSource(bytes(c.csv)).rows).toHaveLength(57);
        });
    }
    it('an invalid row does not claim its ID: a later valid row with the same ID is kept by both', () => {
        const csv = edit(BANK, r => { r[at(LINE)].BankAmountMYR = 'abc'; r[at(LINE)].BankTransactionID = r[at(LINE + 1)].BankTransactionID; });
        const engine = normalizeCashSourceLenient(bytes(csv), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE), parser = parseSourceLenient(bytes(csv));
        expect(engine.heldBack.map(h => h.line)).toEqual([LINE]);
        expect(parser.heldBack.map(h => h.line)).toEqual([LINE]);
        expect(engine.source.rows.find(r => r.row === LINE + 1)?.recordId).toBe('BANK-DEMO-0007');
    });
    it('spaces around a description or reference are kept by both readers, as before', () => {
        for (const column of ['BankDescription', 'BankReference']) {
            const csv = edit(BANK, r => { r[at(LINE)][column] = ` ${r[at(LINE)][column]} `; });
            expect(normalizeCashSourceLenient(bytes(csv), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE).heldBack).toEqual([]);
            expect(parseSourceLenient(bytes(csv)).heldBack).toEqual([]);
        }
    });
    it('spaces around a text value do not count towards its length limit in either reader', () => {
        for (const [column, limit] of [['BankDescription', 300], ['BankReference', 64], ['Counterparty', 120], ['BusinessName', 120]] as const) {
            const csv = edit(BANK, r => { r[at(LINE)][column] = ` ${'x'.repeat(limit)} `; });
            expect(normalizeCashSourceLenient(bytes(csv), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE).heldBack).toEqual([]);
            expect(parseSourceLenient(bytes(csv)).heldBack).toEqual([]);
        }
    });
    it('the agreement check compares lines and row counts', () => {
        const held = (...lines: number[]) => lines.map(line => ({ line }));
        expect(heldLinesAgree({ heldBack: held(7), rows: 57 }, { heldBack: held(7), rows: 57 })).toBe(true);
        expect(heldLinesAgree({ heldBack: held(), rows: 57 }, { heldBack: held(), rows: 57 })).toBe(true);
        expect(heldLinesAgree({ heldBack: held(7), rows: 57 }, { heldBack: held(), rows: 57 })).toBe(false);
        expect(heldLinesAgree({ heldBack: held(7), rows: 57 }, { heldBack: held(8), rows: 57 })).toBe(false);
        expect(heldLinesAgree({ heldBack: held(7), rows: 57 }, { heldBack: held(7), rows: 56 })).toBe(false);
        expect(heldLinesAgree({ heldBack: held(), rows: 57 }, null)).toBe(false);
    });
    it('keeps only the fields of a held row that passed their own checks', () => {
        const unreadable = normalizeCashSourceLenient(bytes(edit(BANK, r => { r[at(LINE)].BankAmountMYR = 'abc'; })), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE).heldBack[0];
        const original = table(BANK).data[at(LINE)];
        expect(unreadable).toEqual({ line: LINE, reason: 'invalid amount', recordId: original.BankTransactionID, date: original.ValueDate, reference: original.BankReference, signedCents: null });
        // A sign that disagrees with the direction leaves the amount unknown.
        const conflict = normalizeCashSourceLenient(bytes(edit(BANK, bankCases[6].change)), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE).heldBack[0];
        expect(conflict.signedCents).toBeNull();
        const badDate = parseSourceLenient(bytes(edit(BANK, bankCases[1].change))).heldBack[0];
        expect(badDate).toMatchObject({ line: LINE, date: null, reference: original.BankReference, signedCents: String(Math.round(Number(original.SignedCashMovementMYR) * 100)) });
        // A row with the wrong number of cells has no reliable fields at all.
        expect(normalizeCashSourceLenient(bytes(ragged(BANK, LINE)), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE).heldBack[0]).toEqual({ line: LINE, reason: 'wrong number of cells', recordId: null, date: null, reference: null, signedCents: null });
    });
    it('takes business, currency and period from the first accepted row, not line 2', () => {
        const csv = edit(BANK, r => { r[0].BankAmountMYR = 'abc'; r[0].BusinessID = 'OTHER-BIZ'; });
        const { source, heldBack } = normalizeCashSourceLenient(bytes(csv), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE);
        expect(heldBack.map(h => h.line)).toEqual([2]);
        expect(source).toMatchObject({ businessId: 'DEMO-001', currency: 'MYR', period: '2026-03' });
    });
    it('still stops the whole file when it cannot be read as one statement', () => {
        const lenient = (csv: string) => () => normalizeCashSourceLenient(bytes(csv), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE);
        expect(lenient(BANK.replace('BankAmountMYR', 'Amount'))).toThrow('UNSUPPORTED_CSV_SCHEMA');
        expect(lenient(edit(BANK, r => { r[at(LINE)].BusinessID = 'DEMO-002'; }))).toThrow('MIXED_SOURCE_SCOPE');
        expect(lenient(edit(BANK, r => { r[at(LINE)].Currency = 'SGD'; }))).toThrow('MIXED_SOURCE_SCOPE');
        expect(lenient(edit(BANK, r => r.forEach(x => { x.BankAmountMYR = 'abc'; })))).toThrow('NO_READABLE_ROWS');
        expect(() => parseSourceLenient(bytes(BANK.replace('BankAmountMYR', 'Amount')))).toThrow(SourceError);
    });
});

const ledgerCases: { name: string; change: (rows: Raw[]) => void }[] = [
    { name: 'blank entry ID', change: r => { r[at(LINE)].LedgerEntryID = ''; } },
    { name: 'duplicate entry ID', change: r => { r[at(LINE)].LedgerEntryID = r[at(LINE - 1)].LedgerEntryID; } },
    { name: 'blank business ID', change: r => { r[at(LINE)].BusinessID = ''; } },
    { name: 'impossible date', change: r => { r[at(LINE)].PostingDate = '2026-02-30'; } },
    { name: 'currency', change: r => { r[at(LINE)].Currency = 'myr'; } },
    { name: 'cash account', change: r => { r[at(LINE)].CashAccount = '1100-PETTY'; } },
    { name: 'debit in words', change: r => { r[at(LINE)].CashAccountDebitMYR = 'abc'; } },
    { name: 'credit without two decimals', change: r => { const x = r[at(LINE)]; x.CashAccountCreditMYR = '0'; } },
    { name: 'negative debit', change: r => { const x = r[at(LINE)]; x.CashAccountDebitMYR = '-5.00'; } },
    { name: 'both sides filled', change: r => { const x = r[at(LINE)]; x.CashAccountDebitMYR = '1.00'; x.CashAccountCreditMYR = '1.00'; x.SignedCashMovementMYR = '0.00'; } },
    { name: 'signed column disagrees', change: r => { r[at(LINE)].SignedCashMovementMYR = '1.00'; } },
    { name: 'a cell over 2000 characters', change: r => { r[at(LINE)].LedgerMemo = 'x'.repeat(2001); } },
];
describe('the ledger normalizer and the independent ledger reader hold back the same lines (#191)', () => {
    for (const c of [...ledgerCases.map(c => ({ ...c, csv: edit(LEDGER, c.change) })), { name: 'missing a cell', csv: ragged(LEDGER, LINE) }]) {
        it(`${c.name}: line ${LINE} held back by both`, () => {
            const engine = normalizeCashSourceLenient(bytes(c.csv), 'ledger', 'ledger.csv', SHA, RECONCILIATION_SCOPE), independent = readLedgerIndependently(c.csv);
            expect(engine.heldBack.map(h => h.line)).toEqual([LINE]);
            expect(independent.heldBack.map(h => h.line)).toEqual([LINE]);
            expect(engine.source.rows).toHaveLength(56);
            expect(independent.rows.map(r => r.line)).toEqual(engine.source.rows.map(r => r.row));
            expect(independent.rows.map(r => r.raw.LedgerEntryID)).toEqual(engine.source.rows.map(r => r.recordId));
        });
    }
    it('the throwing ledger normalizer still refuses a bad row', () => {
        expect(() => normalizeCashSourceBytes(bytes(edit(LEDGER, ledgerCases[6].change)), 'ledger', 'ledger.csv', SHA, RECONCILIATION_SCOPE)).toThrow('INVALID_CASH_AMOUNT');
    });
    it('the clean sample holds back nothing in any reader', () => {
        expect(normalizeCashSourceLenient(bytes(BANK), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE).heldBack).toEqual([]);
        expect(parseSourceLenient(bytes(BANK)).heldBack).toEqual([]);
        expect(normalizeCashSourceLenient(bytes(LEDGER), 'ledger', 'ledger.csv', SHA, RECONCILIATION_SCOPE).heldBack).toEqual([]);
        expect(readLedgerIndependently(LEDGER).heldBack).toEqual([]);
        // The lenient reader gives exactly what the throwing one gives on a clean file.
        expect(normalizeCashSourceLenient(bytes(BANK), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE).source).toEqual(normalizeCashSourceBytes(bytes(BANK), 'bank', 'bank.csv', SHA, RECONCILIATION_SCOPE));
        expect(normalizeCashSourceLenient(bytes(LEDGER), 'ledger', 'ledger.csv', SHA, RECONCILIATION_SCOPE).source).toEqual(normalizeCashSourceBytes(bytes(LEDGER), 'ledger', 'ledger.csv', SHA, RECONCILIATION_SCOPE));
        expect(parseSourceLenient(bytes(BANK)).rows).toEqual(parseSource(bytes(BANK)).rows);
    });
});

describe('records accounted for by held-back rows', () => {
    const h = (fields: Partial<HeldRow>): HeldRow => ({ line: 2, reason: 'invalid date', recordId: null, date: null, reference: null, signedCents: null, ...fields });
    const r = (reference: string, signedCents: string, date = '2026-03-01') => ({ date, reference, signedCents });
    it('uses each held row once, whatever the order', () => {
        // The vague row (amount only) could be either record; the precise one only A. Taking them in order must not fail.
        const vague = h({ signedCents: '-500' }), precise = h({ signedCents: '-500', reference: 'A' });
        for (const held of [[vague, precise], [precise, vague]]) for (const records of [[r('A', '-500'), r('B', '-500')], [r('B', '-500'), r('A', '-500')]]) expect(accountedByHeldRows(records, held)).toBe(true);
        expect(accountedByHeldRows([r('B', '-500'), r('C', '-500')], [vague, precise])).toBe(false);
        expect(accountedByHeldRows([r('A', '-500'), r('A', '-500')], [precise])).toBe(false);
    });
    it('a date alone, or nothing readable, identifies no record', () => {
        expect(accountedByHeldRows([r('A', '-500')], [h({ date: '2026-03-01' })])).toBe(false);
        expect(accountedByHeldRows([r('A', '-500')], [h({})])).toBe(false);
        expect(accountedByHeldRows([], [h({})])).toBe(true);
    });
});

describe('the 10% stop', () => {
    it('continues at exactly one row in ten and stops above it', () => {
        expect(tooManyHeld(0, 10)).toBe(false);
        expect(tooManyHeld(1, 10)).toBe(false);
        expect(tooManyHeld(1, 9)).toBe(true);
        expect(tooManyHeld(5, 57)).toBe(false);
        expect(tooManyHeld(6, 57)).toBe(true);
        expect(tooManyHeld(1, 1)).toBe(true);
    });
});
