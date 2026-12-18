import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Papa from 'papaparse';
vi.mock('server-only', () => ({}));
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { reconcile } from '../../lib/reconciliation/reconcile';
import { flaggedItems, jobResult } from '../../lib/processing/job-result';
import { createJob, getJob, runJob } from '../../lib/server/processing/jobs';
import type { ProcessingStore } from '../../lib/server/processing/store';
import { processingDatabase, rpcTransport } from '../processing/db';

// Issue #191 acceptance: "a file with one corrupted row processes all the other rows, and holds back and lists that row."
// Built in memory from the public March sample; the pinned files are never changed.
const BANK = 'demo-bank-statement-2026-03.csv', LEDGER = 'demo-general-ledger-2026-03.csv', HISTORY = 'demo-bank-history-2025-04-to-2026-03.csv';
const text = (name: string) => readFileSync(join('public/demo', name), 'utf8');
const doc = (name: string, body = text(name)): DocumentInput => ({ name, bytes: new TextEncoder().encode(body), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
type Raw = Record<string, string>;
function edit(name: string, change: (rows: Raw[]) => void) {
    const parsed = Papa.parse<Raw>(text(name), { header: true, skipEmptyLines: 'greedy' }), rows = parsed.data.map(r => ({ ...r }));
    change(rows);
    return Papa.unparse(rows, { columns: parsed.meta.fields, newline: '\n' }) + '\n';
}
const line = (rows: Raw[], id: string) => rows.find(r => (r.BankTransactionID ?? r.LedgerEntryID) === id)!;
const STAGES_OK = ['IDENTIFY:AUTO_ACCEPTED', 'EXTRACT:AUTO_ACCEPTED', 'INTERPRET:AUTO_ACCEPTED', 'VERIFY:AUTO_ACCEPTED', 'RECONCILE:AUTO_ACCEPTED', 'ANALYZE:AUTO_ACCEPTED', 'FORECAST:AUTO_ACCEPTED', 'REPORT:AUTO_ACCEPTED'];
const resolutionOf = (c: Awaited<ReturnType<typeof processDocuments>>) => Object.fromEntries(c.outputs.resolution!.periods.flatMap(p => p.items).map(i => [i.bankRecordId ?? i.ledgerRecordIds.join('+'), i.resolution]));

describe('a bank statement with one unreadable row (#191)', () => {
    // BANK-DEMO-0057 (line 58, 31 March, a bank charge of 18.50) with its amount unreadable.
    const bank = edit(BANK, r => { line(r, 'BANK-DEMO-0057').BankAmountMYR = 'abc'; });
    it('processes every other row, holds back and lists that one', async () => {
        const c = await processDocuments([doc(BANK, bank), doc(LEDGER), doc(HISTORY)]);
        expect(c.stages.map(s => `${s.id}:${s.decision}`)).toEqual(STAGES_OK);
        expect(c.status).toBe('COMPLETED_WITH_EXCEPTIONS');
        expect(c.outputs.heldBack).toEqual([{ document: BANK, side: 'BANK', line: 58, reason: 'invalid amount', recordId: 'BANK-DEMO-0057', date: '2026-03-31', reference: expect.any(String), signedAmount: null }]);
        expect(c.quarantine).toContainEqual({ kind: 'ROW', reference: `${BANK} line 58`, status: 'ROW_HELD_BACK', reason: 'invalid amount' });
        expect(c.outputs.bank!.rows).toHaveLength(56);
        expect(c.outputs.bankRows).toHaveLength(56);
        // Held-back rows are in no total: the clean net was 28232.01, and the held row was a charge of 18.50.
        expect(c.outputs.totals).toMatchObject({ rows: 56, net: '28250.51' });
        expect(c.outputs.reconciliation!.cashMovement.bank).toBe('28250.51');
        const verify = c.stages.find(s => s.id === 'VERIFY')!;
        expect(verify.checks.filter(k => !k.passed)).toEqual([]);
        expect(verify.checks.find(k => k.id === 'held-lines')).toMatchObject({ passed: true, detail: `Both bank readers held back line 58; the ledger readers held back none.` });
        expect(c.stages.find(s => s.id === 'EXTRACT')!.checks.find(k => k.id === 'held-back')).toMatchObject({ passed: true, detail: `${BANK} line 58: invalid amount.` });
    });
    it('does not explain away the ledger items that line could be the other side of', async () => {
        const c = await processDocuments([doc(BANK, bank), doc(LEDGER), doc(HISTORY)]);
        // Clean, the receipt of 31 March is in transit and the cheque of 29 March not yet presented. Line 58 is dated
        // 31 March with an unknown amount, so either could be on it: both are flagged instead.
        const clean = await processDocuments([doc(BANK), doc(LEDGER), doc(HISTORY)]);
        expect(resolutionOf(clean)).toMatchObject({ 'GL-DEMO-0056': 'TIMING_OPEN', 'GL-DEMO-0057': 'TIMING_OPEN' });
        expect(resolutionOf(c)).toMatchObject({ 'GL-DEMO-0056': 'UNEXPLAINED', 'GL-DEMO-0057': 'UNEXPLAINED' });
        // Without the held lines the same records would be explained away: this is what the awareness prevents.
        expect(resolutionOf({ ...c, outputs: { ...c.outputs, resolution: reconcile(c.outputs.bank!, c.outputs.ledger!, { organizationId: 'synthetic-demo' }) } } as never)).toMatchObject({ 'GL-DEMO-0056': 'TIMING_OPEN', 'GL-DEMO-0057': 'TIMING_OPEN' });
        // Bank items are on the held line's own side and keep their resolution; the held charge has no entry.
        expect(resolutionOf(c)).toMatchObject({ 'BANK-DEMO-0029': 'ENTRY_PREPARED', 'BANK-DEMO-0056': 'ENTRY_PREPARED' });
        expect(resolutionOf(c)['BANK-DEMO-0057']).toBeUndefined();
        // Its amount is unknown and payments clear within 45 days, so the line could also be the bank side of the March
        // ledger payments behind the two amount corrections (BANK-DEMO-0005, -0011): neither correction is prepared.
        // The duplicate posting behind BANK-DEMO-0007 is a receipt of 5 March, 26 days before, outside the 7-day window: it stays.
        expect(c.quarantine.filter(q => q.kind === 'RECONCILIATION_EXCEPTION').map(q => q.reference).sort()).toEqual(['BANK-DEMO-0005', 'BANK-DEMO-0011', 'GL-DEMO-0056', 'GL-DEMO-0057']);
        expect(resolutionOf(c)['BANK-DEMO-0007']).toBe('ENTRY_PREPARED');
        expect(c.outputs.resolution!.entries.flatMap(e => e.sourceRecordIds)).not.toContain('BANK-DEMO-0005');
    });
    it('narrows on a readable amount: an unreadable date with a known amount of -18.50 explains nothing away and flags nothing', async () => {
        const c = await processDocuments([doc(BANK, edit(BANK, r => { line(r, 'BANK-DEMO-0057').ValueDate = '2026-03-32'; })), doc(LEDGER), doc(HISTORY)]);
        expect(c.outputs.heldBack.map(h => [h.line, h.signedAmount, h.date])).toEqual([[58, '-18.50', null]]);
        expect(resolutionOf(c)).toMatchObject({ 'GL-DEMO-0056': 'TIMING_OPEN', 'GL-DEMO-0057': 'TIMING_OPEN' });
        expect(c.quarantine.filter(q => q.kind === 'RECONCILIATION_EXCEPTION')).toEqual([]);
    });
    it('keeps the history and the forecast: every accepted statement row is in the history month', async () => {
        const c = await processDocuments([doc(BANK, bank), doc(LEDGER), doc(HISTORY)]);
        expect(c.outputs.history.accepted).toBe(true);
        expect(c.outputs.forecast!.forecast.status).toBe('AVAILABLE');
        expect(c.stages.find(s => s.id === 'VERIFY')!.checks.find(k => k.id === 'history-period')!.detail).toContain('1 held-back line');
        // A history that disagrees on an accepted row is still set aside.
        const history = edit(HISTORY, r => { const x = r.find(h => h.Reference === line(Papa.parse<Raw>(text(BANK), { header: true }).data, 'BANK-DEMO-0010').BankReference)!; x.AmountMYR = (Number(x.AmountMYR) + 1).toFixed(2); x.SignedCashMovementMYR = x.BankDirection === 'Credit' ? x.AmountMYR : `-${x.AmountMYR}`; });
        const other = await processDocuments([doc(BANK, bank), doc(LEDGER), doc(HISTORY, history)]);
        expect(other.outputs.history.accepted).toBe(false);
    });
});

describe('history rows the statement does not show are tied to the held line (#191)', () => {
    const Q = { bank: 'quarter/demo-bank-statement-2026-q1-sgd.csv', ledger: 'quarter/demo-general-ledger-2026-q1-sgd.csv', history: 'quarter/demo-bank-history-2025-04-to-2026-03-sgd.csv' };
    /** A history transaction no statement row or held line shows. */
    const unrelated = (rows: Raw[], month: string, n: number): Raw => ({ ...rows.find(r => r.StatementMonth === month)!, TransactionID: `UNRELATED-${n}`, Reference: `UNRELATED${n}`, BankDirection: 'Debit', AmountMYR: '4321.00', SignedCashMovementMYR: '-4321.00' });
    const accepted = async (bank: string, history: string, names = { bank: BANK, ledger: LEDGER }) => {
        const c = await processDocuments([doc(names.bank, bank), doc(names.ledger), doc(names.bank === BANK ? HISTORY : Q.history, history)]);
        expect(c.stages.find(s => s.id === 'VERIFY')!.decision).toBe('AUTO_ACCEPTED');
        return c.outputs.history.accepted;
    };
    const badDate = (r: Raw) => { r.ValueDate = '2026-02-32'; };

    it('one held line with no readable date never allows one extra row in every month', async () => {
        const bank = edit(Q.bank, r => badDate(r.find(x => x.StatementMonth === '2026-02')!));
        expect(await accepted(bank, text(Q.history), Q)).toBe(true);
        expect(await accepted(bank, edit(Q.history, r => { r.push(unrelated(r, '2026-01', 1), unrelated(r, '2026-03', 2)); }), Q)).toBe(false);
        expect(await accepted(bank, edit(Q.history, r => { r.push(unrelated(r, '2026-01', 1)); }), Q)).toBe(false);
    });
    it('the extra row must be the held line by every field that was readable', async () => {
        const bank = edit(BANK, r => { line(r, 'BANK-DEMO-0057').BankAmountMYR = 'abc'; });
        const reference = line(Papa.parse<Raw>(text(BANK), { header: true }).data, 'BANK-DEMO-0057').BankReference;
        const swap = (change: Partial<Raw>) => edit(HISTORY, r => { Object.assign(r.find(x => x.Reference === reference)!, change); });
        expect(await accepted(bank, text(HISTORY))).toBe(true);
        expect(await accepted(bank, swap({ Reference: 'SOMETHINGELSE' }))).toBe(false);
        expect(await accepted(bank, swap({ TransactionDate: '2026-03-30' }))).toBe(false);
        const known = edit(BANK, r => { line(r, 'BANK-DEMO-0057').ValueDate = '2026-03-32'; });
        expect(await accepted(known, text(HISTORY))).toBe(true);
        expect(await accepted(known, swap({ AmountMYR: '99.00', SignedCashMovementMYR: '-99.00' }))).toBe(false);
    });
    it('spaces around an accepted reference do not set the history aside', async () => {
        const bank = edit(BANK, r => { line(r, 'BANK-DEMO-0057').BankAmountMYR = 'abc'; const x = line(r, 'BANK-DEMO-0010'); x.BankReference = ` ${x.BankReference} `; });
        expect(await accepted(bank, text(HISTORY))).toBe(true);
    });
    it('a held line with nothing readable identifies no history row, so the history is set aside', async () => {
        const lines = text(BANK).split('\n');
        lines[57] = lines[57].split(',').slice(0, -1).join(',');
        expect(await accepted(lines.join('\n'), text(HISTORY))).toBe(false);
    });
});

describe('a general ledger with one unreadable row (#191)', () => {
    it('flags the bank receipt its line could match, instead of preparing an entry for it', async () => {
        // GL-DEMO-0055 (line 56) matches BANK-DEMO-0055, a receipt of 2107.92 on 27 March. A blank entry ID holds it back
        // with its amount still readable, so only that receipt is its possible partner.
        const c = await processDocuments([doc(BANK), doc(LEDGER, edit(LEDGER, r => { line(r, 'GL-DEMO-0055').LedgerEntryID = ''; })), doc(HISTORY)]);
        expect(c.stages.map(s => `${s.id}:${s.decision}`)).toEqual(STAGES_OK);
        expect(c.outputs.heldBack).toEqual([{ document: LEDGER, side: 'LEDGER', line: 56, reason: 'invalid record identifier', recordId: null, date: '2026-03-27', reference: expect.any(String), signedAmount: '2107.92' }]);
        expect(c.outputs.ledger!.rows).toHaveLength(56);
        expect(c.outputs.reconciliation!.cashMovement.ledger).toBe('28817.01');
        expect(resolutionOf(c)['BANK-DEMO-0055']).toBe('UNEXPLAINED');
        expect(c.outputs.resolution!.entries.flatMap(e => e.sourceRecordIds)).not.toContain('BANK-DEMO-0055');
        // The other bank items keep their entries, and the ledger items on the held line's side are untouched.
        expect(resolutionOf(c)).toMatchObject({ 'BANK-DEMO-0056': 'ENTRY_PREPARED', 'BANK-DEMO-0057': 'ENTRY_PREPARED', 'GL-DEMO-0056': 'TIMING_OPEN', 'GL-DEMO-0057': 'TIMING_OPEN' });
        expect(c.stages.flatMap(s => s.checks).filter(k => !k.passed)).toEqual([]);
    });
    it('with the amount unreadable, every bank item it could be within the clearing windows is flagged', async () => {
        const c = await processDocuments([doc(BANK), doc(LEDGER, edit(LEDGER, r => { line(r, 'GL-DEMO-0055').CashAccountDebitMYR = 'abc'; })), doc(HISTORY)]);
        expect(c.outputs.heldBack.map(h => [h.line, h.signedAmount])).toEqual([[56, null]]);
        const unexplained = c.outputs.resolution!.attention.map(i => i.bankRecordId).sort();
        expect(unexplained).toEqual(['BANK-DEMO-0055', 'BANK-DEMO-0056', 'BANK-DEMO-0057']);
        expect(resolutionOf(c)).toMatchObject({ 'BANK-DEMO-0029': 'ENTRY_PREPARED', 'BANK-DEMO-0005': 'ENTRY_PREPARED' });
    });
});

describe('when a file is not processed at all (#191)', () => {
    const bad = (n: number) => edit(BANK, r => { for (const x of r.slice(0, n)) x.BankAmountMYR = 'abc'; });
    it('continues with 5 bad rows of 57 and stops at 6 (more than 10%)', async () => {
        const five = await processDocuments([doc(BANK, bad(5)), doc(LEDGER)]);
        expect(five.outputs.heldBack).toHaveLength(5);
        expect(five.stages.find(s => s.id === 'VERIFY')!.decision).toBe('AUTO_ACCEPTED');
        const six = await processDocuments([doc(BANK, bad(6)), doc(LEDGER)]);
        expect(six.status).toBe('QUARANTINED');
        expect(six.stages.at(-1)).toMatchObject({ id: 'EXTRACT', decision: 'QUARANTINED' });
        expect(six.quarantine).toContainEqual(expect.objectContaining({ kind: 'DOCUMENT', reference: BANK, status: 'TOO_MANY_BAD_ROWS' }));
        expect(six.outputs.reconciliation).toBeNull();
    });
    it('holds back a padded amount in both readers instead of stopping', async () => {
        // A space before the amount: the normalizer does not trim, so both readers hold the row back (disagreement is tested in tests/held-back).
        const c = await processDocuments([doc(BANK, edit(BANK, r => { const x = line(r, 'BANK-DEMO-0010'); x.BankAmountMYR = ` ${x.BankAmountMYR}`; })), doc(LEDGER)]);
        expect(c.outputs.heldBack.map(h => [h.line, h.reason])).toEqual([[11, 'invalid amount']]);
        expect(c.stages.find(s => s.id === 'VERIFY')!.checks.find(k => k.id === 'held-lines')).toMatchObject({ passed: true });
    });
    it('still stops an unreadable file and a mixed business', async () => {
        const header = await processDocuments([doc(BANK), doc(LEDGER, text(LEDGER).replace('CashAccountDebitMYR', 'Debit'))]);
        expect(header.status).toBe('QUARANTINED');
        const mixed = await processDocuments([doc(BANK, edit(BANK, r => { line(r, 'BANK-DEMO-0010').BusinessID = 'DEMO-002'; })), doc(LEDGER)]);
        expect(mixed.stages.at(-1)).toMatchObject({ id: 'EXTRACT', decision: 'QUARANTINED' });
        expect(mixed.quarantine[0]).toMatchObject({ status: 'MIXED_SOURCE_SCOPE' });
    });
});

describe('a held-back row can be found in the original file (#191)', () => {
    const bad = (name: string, id: string, column: string) => edit(name, r => { line(r, id)[column] = 'abc'; });
    it('its line counts blank lines, as the file and the evidence view do', async () => {
        const lines = bad(BANK, 'BANK-DEMO-0057', 'BankAmountMYR').split('\n');
        lines.splice(10, 0, ''); lines.splice(20, 0, ',,,,,,,,,,,,,');
        const c = await processDocuments([doc(BANK, lines.join('\n')), doc(LEDGER), doc(HISTORY)]);
        expect(c.outputs.heldBack.map(h => h.line)).toEqual([60]);
        expect(lines[59]).toContain('BANK-DEMO-0057');
        const reading = c.documents.find(d => d.role === 'BANK_STATEMENT')!.reading!;
        expect(reading.rows[59]).toContain('BANK-DEMO-0057');
        expect(c.stages.flatMap(s => s.checks).find(k => k.id === 'held-lines')!.detail).toContain('line 60');
        expect(c.outputs.resolution!.attention.find(i => i.ledgerRecordIds[0] === 'GL-DEMO-0057')!.summary).toContain(`line 60 of ${BANK}`);
        expect(flaggedItems(c).find(i => i.status === 'ROW_HELD_BACK')!.reference).toBe(`${BANK} line 60`);
    });
    it('a bank statement and a ledger with the same file name are told apart', async () => {
        const c = await processDocuments([doc('march.csv', bad(BANK, 'BANK-DEMO-0055', 'BankAmountMYR')), doc('march.csv', edit(LEDGER, r => { line(r, 'GL-DEMO-0055').LedgerEntryID = ''; }))]);
        expect(c.outputs.heldBack.map(h => [h.side, h.line])).toEqual([['BANK', 56], ['LEDGER', 56]]);
        const items = flaggedItems(c).filter(i => i.status === 'ROW_HELD_BACK');
        expect(items.map(i => [i.reference, i.signedAmount])).toEqual([['march.csv (bank statement) line 56', null], ['march.csv (general ledger) line 56', '2107.92']]);
    });
});

describe('a held-back row in a stored job (#191)', () => {
    const bank = edit(BANK, r => { line(r, 'BANK-DEMO-0057').BankAmountMYR = 'abc'; });
    const docs = () => [doc(BANK, bank), doc(LEDGER), doc(HISTORY)];
    it('is stored under an existing kind, DOCUMENT, with status ROW_HELD_BACK and its line', async () => {
        const c = await processDocuments(docs()), items = flaggedItems(c);
        expect(items.every(i => ['DOCUMENT', 'RECONCILIATION_EXCEPTION', 'ANOMALY_CANDIDATE', 'HISTORY'].includes(i.kind))).toBe(true);
        expect(items.find(i => i.status === 'ROW_HELD_BACK')).toEqual({ kind: 'DOCUMENT', status: 'ROW_HELD_BACK', reference: `${BANK} line 58`, period: '2026-03', date: '2026-03-31', currency: 'MYR', signedAmount: null,
            title: `Line 58 of ${BANK} was held back and left out of every total.`, reason: 'invalid amount' });
        expect(jobResult(c).summary).toContain('1 row held back');
    });
    it('saves through the real processing schema', async () => {
        const db = await processingDatabase(), store: ProcessingStore = { url: 'http://127.0.0.1:54329', key: null, local: true };
        const deps = { store, transport: rpcTransport(db), interpreter: null };
        const created = await createJob(docs(), null, deps) as { jobId: string };
        expect(await runJob(created.jobId, docs(), '127.0.0.1', deps)).toBe('COMPLETED');
        const job = (await getJob(created.jobId, true, deps))!;
        expect(job.flagged).toContainEqual(expect.objectContaining({ kind: 'DOCUMENT', status: 'ROW_HELD_BACK', reference: `${BANK} line 58`, date: '2026-03-31' }));
        expect(job.processingId).toBe((await processDocuments(docs())).processingId);
    }, 30_000);
});
