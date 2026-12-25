import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import type { CashSource, CashSourceKind } from '../../lib/poc-reconciliation/contracts';
import type { HeldLine } from '../../lib/held-back/rows';
import { linkRecords, type Open } from '../../lib/reconciliation/links';
import { quickest } from '../fixtures/quickest';
import { reconcile, type ReconciliationResult } from '../../lib/reconciliation/reconcile';

// One payment recorded on different days, where the bank prints its own reference. Without a link FinGence prepares an entry
// for a payment the books already hold, and booking it would record the payment twice.
type Row = [id: string, date: string, reference: string, amount: string, payee: string, description?: string];
const SHA = { bank: 'b'.repeat(64), ledger: 'c'.repeat(64) };
const source = (kind: CashSourceKind, rows: Row[]): CashSource => ({
    kind, sourceId: SHA[kind], sha256: SHA[kind], filename: `${kind}.csv`, businessId: 'BIZ-1', currency: 'MYR', period: rows[0][1].slice(0, 7), evidence: {},
    rows: rows.map(([recordId, date, reference, amount, , description = 'Transfer'], i) => ({ recordId, sourceId: SHA[kind], row: i + 2, businessId: 'BIZ-1', currency: 'MYR', date, reference, description, signedCents: String(Math.round(Number(amount) * 100)), sourceTransactionId: null, evidenceIds: [] })),
});
const names = (rows: Row[]) => new Map(rows.map(r => [r[0], r[4]]));
const run = (bank: Row[], ledger: Row[], heldBack: HeldLine[] = []) => reconcile(source('bank', bank), source('ledger', ledger), { organizationId: 'test-org', heldBack, payees: { bank: names(bank), ledger: names(ledger) } });
const outcome = (r: ReconciliationResult) => Object.fromEntries(r.periods.flatMap(p => p.items).map(i => [i.bankRecordId ?? i.ledgerRecordIds.join('+'), i.link ? `${i.resolution} ${i.link.recordId}` : i.resolution]));
const allPassed = (r: ReconciliationResult) => r.checks.every(c => c.passed) && r.periods.every(p => p.checks.every(c => c.passed));

describe('the bank prints its own reference', () => {
    it('links one payment by payee and amount when it clears some days later, and prepares no entry', () => {
        const r = run([['B1', '2026-03-09', 'BANK-1', '-75.10', 'ALPHA  Supplies Sdn Bhd ']], [['L1', '2026-03-05', 'PV-1', '-75.10', 'Alpha Supplies Sdn Bhd']]);
        expect(outcome(r)).toEqual({ B1: 'MATCHED_LATE L1', L1: 'MATCHED_LATE B1' });
        expect(r.entries).toEqual([]);
        expect(r.status).toBe('BALANCED');
        const item = r.periods[0].items.find(i => i.bankRecordId === 'B1')!;
        expect(item.summary).toBe('Found in both the bank statement and your books, recorded on 9 March 2026 and 5 March 2026. The payee and the amount are the same, under another reference.');
        expect(item.rule).toContain('Same payee and amount');
        expect(r.rules.some(x => x.includes('the same payee and amount'))).toBe(true);
        expect(allPassed(r)).toBe(true);
    });
    it('links it across a month end as a timing difference', () => {
        const r = run([['B0', '2026-01-05', 'R0', '1.00', 'X'], ['B1', '2026-02-03', 'BANK-1', '-40.00', 'Alpha']], [['L0', '2026-01-05', 'R0', '1.00', 'X'], ['L1', '2026-01-30', 'PV-1', '-40.00', 'Alpha'], ['L2', '2026-02-20', 'R9', '2.00', 'Y'], ]);
        expect(outcome(r)).toMatchObject({ L1: 'TIMING_CLEARED B1', B1: 'TIMING_CLEARED L1' });
        expect(r.periods[0].items.find(i => i.ledgerRecordIds[0] === 'L1')!.rule).toContain('the same payee and amount');
        expect(r.entries).toEqual([]);
        expect(allPassed(r)).toBe(true);
    });
    it('tells two payments of one amount on one day apart by their payees', () => {
        const r = run([['B1', '2026-03-09', 'BANK-1', '-50.00', 'Alpha'], ['B2', '2026-03-09', 'BANK-2', '-50.00', 'Beta']], [['L1', '2026-03-09', 'PV-1', '-50.00', 'Alpha'], ['L2', '2026-03-09', 'PV-2', '-50.00', 'Beta']]);
        expect(outcome(r)).toMatchObject({ B1: 'MATCHED_LATE L1', B2: 'MATCHED_LATE L2' });
        expect(r.periods[0].items[0].summary).toBe('Found in both the bank statement and your books, recorded on 9 March 2026. The payee and the amount are the same, under another reference.');
        expect(allPassed(r)).toBe(true);
    });
    it.each<[string, Row[], Row[]]>([
        ['the payee differs by one letter', [['B1', '2026-03-09', 'BANK-1', '-75.10', 'Alpha Suppiies']], [['L1', '2026-03-05', 'PV-1', '-75.10', 'Alpha Supplies']]],
        ['the bank names no payee', [['B1', '2026-03-09', 'BANK-1', '-75.10', 'Not stated in source']], [['L1', '2026-03-05', 'PV-1', '-75.10', 'Not stated in source']]],
        ['the amount differs by one cent', [['B1', '2026-03-09', 'BANK-1', '-75.10', 'Alpha']], [['L1', '2026-03-05', 'PV-1', '-75.11', 'Alpha']]],
        ['there is no amount', [['B1', '2026-03-09', 'BANK-1', '0.00', 'Alpha']], [['L1', '2026-03-05', 'PV-1', '0.00', 'Alpha']]],
        ['the money goes the other way', [['B1', '2026-03-09', 'BANK-1', '-75.10', 'Alpha']], [['L1', '2026-03-05', 'PV-1', '75.10', 'Alpha']]],
        ['a week lies between them: it may be next week\'s wages', [['B1', '2026-03-12', 'BANK-1', '-75.10', 'Alpha']], [['L1', '2026-03-05', 'PV-1', '-75.10', 'Alpha']]],
        ['their references are two numbers of one series', [['B1', '2026-03-09', 'INV829', '75.10', 'Alpha']], [['L1', '2026-03-08', 'INV830', '75.10', 'Alpha']]],
        ['their references are two cheque numbers', [['B1', '2026-03-09', '100124', '-500.00', 'Alpha']], [['L1', '2026-03-07', '100123', '-500.00', 'Alpha']]],
        ...([['INV#830', 'INV829'], ['Invoice 830', 'Invoice 829'], ['invoice no. 830', 'INV-829'], ['INVOICE-830', 'INVOICE-829'], ['INV-7', 'INV-8'], ['INV829A', 'INV830A'], ['Cheque 000124', 'CHQ 000123']] as const).map(([a, b]): [string, Row[], Row[]] => [`the texts name ${a} and ${b}`, [['B1', '2026-03-09', 'BANK-1', '-500.00', 'Alpha', a]], [['L1', '2026-03-07', 'PV-1', '-500.00', 'Alpha', b]]]),
        ...['N/A', '-', 'Unknown', 'CASH', 'Not stated', 'not stated in source', 'Sundry payee', 'Various'].map((n): [string, Row[], Row[]] => [`both only say "${n}"`, [['B1', '2026-03-09', 'BANK-1', '-75.10', n]], [['L1', '2026-03-05', 'PV-1', '-75.10', n]]]),
        ['they name two different invoices', [['B1', '2026-03-09', 'BANK-1', '-75.10', 'Alpha', 'ALPHA PAYMENT FOR PI-202602-00041']], [['L1', '2026-03-05', 'PV-1', '-75.10', 'Alpha', 'Payment for PI-202602-00047']]],
        ['the bank shows two that fit', [['B1', '2026-03-09', 'BANK-1', '-75.10', 'Alpha'], ['B2', '2026-03-10', 'BANK-2', '-75.10', 'Alpha']], [['L1', '2026-03-05', 'PV-1', '-75.10', 'Alpha']]],
        ['the books show two that fit', [['B1', '2026-03-09', 'BANK-1', '-75.10', 'Alpha']], [['L1', '2026-03-05', 'PV-1', '-75.10', 'Alpha'], ['L2', '2026-03-06', 'PV-2', '-75.10', 'Alpha']]],
    ])('links nothing when %s', (_, bank, ledger) => {
        const r = run(bank, ledger);
        expect(r.periods.flatMap(p => p.items).some(i => i.link)).toBe(false);
        expect(allPassed(r)).toBe(true);
    });
    it.each<[string, string, string]>([
        ['the same invoice, written another way', 'SETTLEMENT-INV829', 'inv 829'], ['the same number with zeros in front', 'INV0829', 'Invoice no. 829'], ['one of the invoices the bank lists', 'FOR SI-202602-00012, SI-202602-00015', 'SI-202602-00015'], ['one of the invoices the books list', 'INV829', 'INV829 and INV830'], ['numbers of different kinds', 'TRF 558201', 'PV-2026-014'],
    ])('links it when the texts name %s', (_, bank, books) => {
        expect(outcome(run([['B1', '2026-03-09', 'BANK-1', '-75.10', 'Alpha', bank]], [['L1', '2026-03-05', 'PV-1', '-75.10', 'Alpha', books]]))).toEqual({ B1: 'MATCHED_LATE L1', L1: 'MATCHED_LATE B1' });
    });
    it('lets a shared reference decide first, so a second payment that is not booked keeps its entry', () => {
        const r = run([['B1', '2026-03-09', 'PV-1', '-75.10', 'Alpha'], ['B2', '2026-03-11', 'BANK-2', '-75.10', 'Alpha']], [['L1', '2026-03-05', 'PV-1', '-75.10', 'Alpha']]);
        expect(outcome(r)).toEqual({ B1: 'MATCHED_LATE L1', L1: 'MATCHED_LATE B1', B2: 'ENTRY_PREPARED' });
        expect(r.periods[0].items.find(i => i.bankRecordId === 'B1')!.summary).toBe('Found in both the bank statement and your books, recorded on 9 March 2026 and 5 March 2026.');
    });
    it('is independent of record order', () => {
        const bank: Row[] = [['B1', '2026-03-09', 'BANK-1', '-75.10', 'Alpha'], ['B2', '2026-03-12', 'BANK-2', '-20.00', 'Beta']], ledger: Row[] = [['L1', '2026-03-05', 'PV-1', '-75.10', 'Alpha'], ['L2', '2026-03-10', 'PV-2', '-20.00', 'Beta']];
        expect(outcome(run([...bank].reverse(), [...ledger].reverse()))).toEqual(outcome(run(bank, ledger)));
        expect(outcome(run(bank, ledger))).toMatchObject({ B1: 'MATCHED_LATE L1', B2: 'MATCHED_LATE L2' });
    });
    it('works from the documents: the March rent booked five days later under another reference', async () => {
        const read = (n: string) => readFileSync(`public/demo/${n}`, 'utf8'), books = read('demo-general-ledger-2026-03.csv'), rent = books.split('\n').find(l => /JALAN DEMO PROPERTIES/i.test(l))!, ref = rent.split(',')[5];
        const doc = (name: string, text: string): DocumentInput => ({ name, bytes: new TextEncoder().encode(text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
        const go = async (b: string) => (await processDocuments([doc('bank.csv', read('demo-bank-statement-2026-03.csv')), doc('books.csv', b)])).outputs.resolution!;
        const as = await go(books), moved = await go(books.replace(rent, rent.replace('2026-03-14', '2026-03-19').replace(ref, 'ZZ9988776655')));
        expect(moved.entries.map(e => [e.category, e.cashEffect])).toEqual(as.entries.map(e => [e.category, e.cashEffect]));
        expect(moved.attention).toEqual([]);
        expect(moved.totals.transactions).toBe(as.totals.transactions);
    });
    it('says truly how the books confirm an unusual record that several entries cover', async () => {
        const read = (n: string) => readFileSync(`public/demo/${n}`, 'utf8'), books = read('demo-general-ledger-2026-03.csv'), rent = books.split('\n').find(l => /JALAN DEMO PROPERTIES/i.test(l))!, ref = rent.split(',')[5];
        const part = (n: number, amount: string) => rent.replace(/^[^,]+/, `GL-PART-${n}`).replace(ref, `ZZ998877665${n}`).replaceAll('4200.00', amount), doc = (name: string, text: string): DocumentInput => ({ name, bytes: new TextEncoder().encode(text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
        const o = (await processDocuments([doc('bank.csv', read('demo-bank-statement-2026-03.csv')), doc('books.csv', books.replace(rent, `${part(0, '4000.00')}\n${part(1, '200.00')}`))])).outputs;
        const item = o.resolution!.periods[0].items.find(i => i.category === 'ENTRIES_ADD_UP')!, record = o.anomalyResolution!.items.find(a => a.row.rowId === item.bankRecordId)!;
        expect(item.ledgerRecordIds).toEqual(['GL-PART-0', 'GL-PART-1']);
        expect(record.rule).toBe('Recorded in the cash-account ledger as 2 entries that add up to the same signed amount (GL-PART-0, GL-PART-1).');
    });
});

describe('a held-back line that could be the partner', () => {
    const held = (fields: Partial<HeldLine>): HeldLine => ({ side: 'LEDGER', document: 'ledger.csv', line: 9, reason: 'invalid date', recordId: null, date: null, reference: null, signedCents: null, ...fields });
    it('stops a link that rests on payee and amount', () => {
        const bank: Row[] = [['B1', '2026-03-09', 'BANK-1', '-75.10', 'Alpha']], ledger: Row[] = [['L1', '2026-03-05', 'PV-1', '-75.10', 'Alpha']];
        const r = run(bank, ledger, [held({ signedCents: '-7510', date: '2026-03-09' })]);
        expect(outcome(r)).toEqual({ B1: 'UNEXPLAINED', L1: 'UNEXPLAINED' });
        expect(allPassed(r)).toBe(true);
        expect(outcome(run(bank, ledger, [held({ signedCents: '-9900' })]))).toEqual({ B1: 'MATCHED_LATE L1', L1: 'MATCHED_LATE B1' });
    });
    it('stops a sum, since it could be one of the entries', () => {
        const r = run([['B1', '2026-03-12', 'BANK-1', '-100.00', 'Alpha']], [['L1', '2026-03-09', 'PV-1', '-60.00', 'Alpha'], ['L2', '2026-03-10', 'PV-2', '-40.00', 'Alpha']], [held({ date: '2026-03-11' })]);
        expect(r.periods[0].items.some(i => i.category === 'ENTRIES_ADD_UP')).toBe(false);
    });
    it.each<[string, Partial<HeldLine>]>([['a bank line with the amount of one entry', { side: 'BANK', signedCents: '-6000', date: '2026-03-10' }], ['a line of the books with the whole amount', { signedCents: '-10000', date: '2026-03-10' }]])('stops a sum under one reference: %s', (_, fields) => {
        const bank: Row[] = [['B1', '2026-03-09', 'PV-1', '-100.00', 'Alpha']], ledger: Row[] = [['L1', '2026-03-09', 'PV-1', '-60.00', 'Alpha'], ['L2', '2026-03-09', 'PV-1', '-40.00', 'Alpha']], r = run(bank, ledger, [held(fields)]);
        expect(r.periods[0].items.map(i => [i.resolution, i.bankRecordId, i.ledgerRecordIds])).toEqual([['UNEXPLAINED', 'B1', ['L1', 'L2']]]);
        expect(r.attention[0].summary).toMatch(/^MYR 100\.00 could not be settled: line 9 of ledger\.csv was held back/);
        expect(allPassed(r)).toBe(true);
        expect(outcome(run(bank, ledger, [held({ signedCents: '-9900' })]))).toEqual({ B1: 'MATCHED_BY_AMOUNT' });
    });
    it('of the same reference counts as long as a readable entry would: no entry is prepared', () => {
        const r = run([['B1', '2026-03-25', 'OR-1', '900.00', 'Alpha']], [['L9', '2026-03-02', 'X', '1.00', 'Beta']], [held({ date: '2026-03-05', reference: 'OR-1', signedCents: '90000' })]);
        expect(outcome(r).B1).toBe('UNEXPLAINED');
        expect(r.entries).toEqual([]);
    });
});

describe('money in that reaches the bank late', () => {
    it('is not next month\'s receipt under a reference that returns every month', () => {
        const r = run([['B0', '2026-01-05', 'R0', '1.00', 'X'], ['B1', '2026-02-27', 'SUB-ACME', '500.00', 'Acme']], [['L0', '2026-01-05', 'R0', '1.00', 'X'], ['L1', '2026-01-28', 'SUB-ACME', '500.00', 'Acme'], ['L2', '2026-02-05', 'R9', '2.00', 'Y']]);
        expect(outcome(r)).toMatchObject({ L1: 'UNEXPLAINED', B1: 'ENTRY_PREPARED' });
    });
    it('is linked by reference and amount after more than a week, like a payment', () => {
        const r = run([['B1', '2026-03-22', 'OR-1', '900.00', 'Alpha']], [['L1', '2026-03-05', 'OR-1', '900.00', 'Alpha']]);
        expect(outcome(r)).toEqual({ B1: 'MATCHED_LATE L1', L1: 'MATCHED_LATE B1' });
        expect(r.entries).toEqual([]);
        expect(allPassed(r)).toBe(true);
    });
    it('is still overdue after a week when no statement shows it', () => {
        const r = run([['B1', '2026-01-10', 'R1', '1.00', 'X'], ['B2', '2026-02-10', 'R3', '5.00', 'X']], [['L1', '2026-01-10', 'R1', '1.00', 'X'], ['L2', '2026-01-30', 'R2', '250.00', 'Alpha'], ['L3', '2026-02-10', 'R3', '5.00', 'X']]);
        expect(r.attention.map(i => i.ledgerRecordIds)).toEqual([['L2']]);
    });
});

describe('one bank record that covers several entries under its reference', () => {
    const bank: Row[] = [['B1', '2026-03-09', 'PV-1', '-100.00', 'Alpha']];
    it('is settled when the entries add up to it exactly', () => {
        const r = run(bank, [['L1', '2026-03-09', 'PV-1', '-60.25', 'Alpha'], ['L2', '2026-03-09', 'PV-1', '-39.75', 'Alpha']]);
        expect(r.periods[0].items.map(i => [i.category, i.resolution, i.bankRecordId, i.ledgerRecordIds, i.effect])).toEqual([['ENTRIES_ADD_UP', 'MATCHED_BY_AMOUNT', 'B1', ['L1', 'L2'], '0.00']]);
        expect(r.periods[0].items[0].summary).toBe('One amount at the bank, MYR 100.00, covers 2 entries in your books under the same reference. Together they are exactly that amount.');
        expect(r.entries).toEqual([]);
        expect(r.status).toBe('BALANCED');
        expect(allPassed(r)).toBe(true);
    });
    it.each<[string, Row[]]>([
        ['they are one cent short', [['L1', '2026-03-09', 'PV-1', '-60.25', 'Alpha'], ['L2', '2026-03-09', 'PV-1', '-39.74', 'Alpha']]],
        ['one of them goes the other way', [['L1', '2026-03-09', 'PV-1', '-160.00', 'Alpha'], ['L2', '2026-03-09', 'PV-1', '60.00', 'Alpha']]],
    ])('stays unexplained when %s', (_, ledger) => {
        const r = run(bank, ledger);
        expect(outcome(r)).toEqual({ B1: 'UNEXPLAINED' });
        expect(allPassed(r)).toBe(true);
    });
});

describe('one bank record that covers several entries with references of their own', () => {
    const bank: Row[] = [['B1', '2026-03-12', 'BANK-1', '-100.00', 'Alpha']], parts: Row[] = [['L1', '2026-03-09', 'PV-1', '-60.25', 'Alpha'], ['L2', '2026-03-10', 'PV-2', '-39.75', 'Alpha']];
    it('is settled when only those entries of that payee add up to it', () => {
        const r = run(bank, [...parts, ['L3', '2026-03-10', 'PV-3', '-39.75', 'Beta'], ['L4', '2026-03-11', 'PV-4', '-12.00', 'Alpha']]), items = r.periods[0].items;
        expect(items.map(i => [i.category, i.resolution, i.bankRecordId, i.ledgerRecordIds, i.effect])).toContainEqual(['ENTRIES_ADD_UP', 'MATCHED_BY_AMOUNT', 'B1', ['L1', 'L2'], '0.00']);
        expect(items.find(i => i.bankRecordId)!.summary).toBe('One amount at the bank, MYR 100.00, covers 2 entries in your books for the same payee. Together they are exactly that amount.');
        expect(items.flatMap(i => i.ledgerRecordIds).sort()).toEqual(['L1', 'L2', 'L3', 'L4']);
        expect(r.entries).toEqual([]);
        expect(allPassed(r)).toBe(true);
    });
    it.each<[string, Row[], Row[]]>([
        ['two sets of entries would fit', bank, [...parts, ['L3', '2026-03-10', 'PV-3', '-39.75', 'Alpha']]],
        ['two single entries have its amount', bank, [...parts, ['L3', '2026-03-10', 'PV-3', '-100.00', 'Alpha'], ['L4', '2026-03-11', 'PV-4', '-100.00', 'Alpha']]],
        ['a single entry has its amount, just outside the week', bank, [...parts, ['L3', '2026-03-03', 'PV-3', '-100.00', 'Alpha']]],
        ['two bank records would fit', [...bank, ['B2', '2026-03-13', 'BANK-2', '-100.00', 'Alpha']], parts],
        ['an entry is for another payee', bank, [parts[0], ['L2', '2026-03-10', 'PV-2', '-39.75', 'Beta']]],
        ['an entry lies more than a week away', bank, [parts[0], ['L2', '2026-03-02', 'PV-2', '-39.75', 'Alpha']]],
        ['they are one cent short', bank, [parts[0], ['L2', '2026-03-10', 'PV-2', '-39.74', 'Alpha']]],
        ['an entry names another invoice than the bank does', [['B1', '2026-03-12', 'BANK-1', '-100.00', 'Alpha', 'FOR PI-00041']], [['L1', '2026-03-09', 'PV-1', '-60.25', 'Alpha', 'PI-00041'], ['L2', '2026-03-10', 'PV-2', '-39.75', 'Alpha', 'PI-00042']]],
    ])('settles nothing when %s', (_, b, l) => {
        const r = run(b, l);
        expect(r.periods[0].items.some(i => i.category === 'ENTRIES_ADD_UP')).toBe(false);
        expect(allPassed(r)).toBe(true);
    });
    it('settles nothing when entries of the month before would fit as well', () => {
        const r = run([['B0', '2026-01-05', 'R0', '-1.00', 'X'], ['B1', '2026-02-02', 'BANK-1', '-100.00', 'Alpha']], [['L0', '2026-01-05', 'R0', '-1.00', 'X'], ['J1', '2026-01-30', 'PV-1', '-70.00', 'Alpha'], ['J2', '2026-01-31', 'PV-2', '-30.00', 'Alpha'], ['F1', '2026-02-03', 'PV-3', '-60.00', 'Alpha'], ['F2', '2026-02-05', 'PV-4', '-40.00', 'Alpha']]);
        expect(r.periods.flatMap(p => p.items).some(i => i.category === 'ENTRIES_ADD_UP')).toBe(false);
        expect(allPassed(r)).toBe(true);
    });
    it('stays quick when a bank prints its own reference on every line, even for one payee and one amount', () => {
        // The linking alone: the matcher before it has a cost of its own.
        const rows = (side: Open['side'], amount: (i: number) => string): Open[] => Array.from({ length: 3000 }, (_, i) => ({ period: '2026-03', index: i, side, row: { recordId: `${side}${i}`, sourceId: 's', row: i, businessId: 'B', currency: 'MYR', date: `2026-03-${String(1 + i % 28).padStart(2, '0')}`, reference: `${side}Q${i}Z`, description: `PAYMENT FOR PI-${i}`, signedCents: amount(i), sourceTransactionId: null, evidenceIds: [] } }));
        for (const [amount, payee] of [[() => '-50000', () => 'Staff'], [(i: number) => `-${10037 + i}`, (i: number) => `Payee ${i % 10}`]] as const) {
            const all = [...rows('BANK', amount), ...rows('LEDGER', amount)], by = (side: string) => new Map(all.filter(o => o.side === side).map((o, i) => [o.row.recordId, payee(i)])), payees = { bank: by('BANK'), ledger: by('LEDGER') };
            expect(quickest(() => linkRecords(all, [], payees, []))).toBeLessThan(5000);
        }
    }, 60_000);
});
