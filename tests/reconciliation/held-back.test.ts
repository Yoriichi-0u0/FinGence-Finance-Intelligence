import { describe, expect, it } from 'vitest';
import type { CashSource, CashSourceKind } from '../../lib/poc-reconciliation/contracts';
import { outcomeOf, reconcile, summarize, type ReconciliationResult } from '../../lib/reconciliation/reconcile';
import type { HeldLine } from '../../lib/held-back/rows';

// Issue #191: a record whose partner may sit on a held-back line of the other document is never explained away
// as "in transit" or "missing from the books". It is unexplained and flagged.
type Row = [id: string, date: string, reference: string, amount: string, description?: string];
const SHA = { bank: 'b'.repeat(64), ledger: 'c'.repeat(64) };
function source(kind: CashSourceKind, rows: Row[]): CashSource {
    return {
        kind, sourceId: SHA[kind], sha256: SHA[kind], filename: `${kind}.csv`, businessId: 'BIZ-1', currency: 'MYR', period: '2026-03', evidence: {},
        rows: rows.map(([recordId, date, reference, amount, description = 'Transfer'], i) => ({ recordId, sourceId: SHA[kind], row: i + 2, businessId: 'BIZ-1', currency: 'MYR', date, reference, description, signedCents: String(Math.round(Number(amount) * 100)), sourceTransactionId: null, evidenceIds: [] })),
    };
}
// B2 is a receipt the books do not show (a correcting entry); L2 is a receipt at month end not yet at the bank (in transit).
const bank: Row[] = [['B1', '2026-03-10', 'REF1', '100.00'], ['B2', '2026-03-12', 'REF3', '80.00']];
const ledger: Row[] = [['L1', '2026-03-10', 'REF1', '100.00'], ['L2', '2026-03-30', 'REF2', '250.00']];
const run = (heldBack: HeldLine[] = []) => reconcile(source('bank', bank), source('ledger', ledger), { organizationId: 'test-org', heldBack });
const held = (side: HeldLine['side'], fields: Partial<HeldLine> = {}): HeldLine => ({ side, document: side === 'BANK' ? 'bank.csv' : 'ledger.csv', line: 9, reason: 'invalid amount', recordId: null, date: null, reference: null, signedCents: null, ...fields });
const outcome = (r: ReconciliationResult) => Object.fromEntries(r.periods.flatMap(p => p.items).map(i => [i.bankRecordId ?? i.ledgerRecordIds.join('+'), i.resolution]));
const allPassed = (r: ReconciliationResult) => r.checks.every(c => c.passed) && r.periods.every(p => p.checks.every(c => c.passed));

describe('reconciliation aware of held-back lines', () => {
    it('without held lines, B2 gets an entry and L2 is expected on the next statement', () => {
        const r = run();
        expect(outcome(r)).toEqual({ B2: 'ENTRY_PREPARED', L2: 'TIMING_OPEN' });
        expect(r.entries).toHaveLength(1);
    });
    it('a held bank line with nothing readable: the ledger receipt is flagged, not assumed in transit', () => {
        const r = run([held('BANK')]);
        expect(outcome(r)).toEqual({ B2: 'ENTRY_PREPARED', L2: 'UNEXPLAINED' });
        const item = r.attention.find(i => i.ledgerRecordIds[0] === 'L2')!;
        expect(item).toMatchObject({ category: 'UNEXPLAINED', side: 'NONE', adjustment: '0.00' });
        expect(item.summary).toContain('line 9 of bank.csv');
        expect(item.summary).toMatch(/ could not be settled: line 9 of bank\.csv was held back and may be the other side of it\. Correct that line in the original file and upload it again on Documents\.$/);
        expect(item.rule).toContain('line 9 of bank.csv');
        expect(r.status).toBe('UNEXPLAINED_DIFFERENCE');
        expect(allPassed(r)).toBe(true);
        // A bank item on the held line's own side is untouched.
        expect(r.entries.map(e => e.sourceRecordIds)).toEqual([['B2']]);
    });
    it('a held ledger line: the bank receipt is flagged and no correcting entry is prepared for it', () => {
        const r = run([held('LEDGER', { date: '2026-03-12', reference: 'REF3', signedCents: '8000' })]);
        expect(outcome(r)).toEqual({ B2: 'UNEXPLAINED', L2: 'TIMING_OPEN' });
        expect(r.entries).toEqual([]);
        expect(r.attention.map(i => i.bankRecordId)).toEqual(['B2']);
        expect(r.attention[0].summary).toContain('line 9 of ledger.csv');
        expect(allPassed(r)).toBe(true);
    });
    it('narrows only on fields that passed their own checks: a different readable amount is not a partner', () => {
        expect(outcome(run([held('BANK', { signedCents: '99900' })]))).toEqual({ B2: 'ENTRY_PREPARED', L2: 'TIMING_OPEN' });
        expect(outcome(run([held('LEDGER', { signedCents: '-8000' })]))).toEqual({ B2: 'ENTRY_PREPARED', L2: 'TIMING_OPEN' });
        // The same amount is a partner whatever reference it carries: the matcher also pairs by amount and date.
        expect(outcome(run([held('BANK', { signedCents: '25000', reference: 'OTHER' })]))).toEqual({ B2: 'ENTRY_PREPARED', L2: 'UNEXPLAINED' });
    });
    it('uses the clearing windows for a readable date, never a single month', () => {
        // A bank credit in early April could still be L2 arriving (receipts within 7 days).
        expect(outcome(run([held('BANK', { date: '2026-04-05' })]))).toEqual({ B2: 'ENTRY_PREPARED', L2: 'UNEXPLAINED' });
        // One far outside the window cannot be.
        expect(outcome(run([held('BANK', { date: '2026-01-05' })]))).toEqual({ B2: 'ENTRY_PREPARED', L2: 'TIMING_OPEN' });
        // A ledger line booked up to 7 days after the bank, or a week before it, could be B2's partner; three weeks before could not.
        expect(outcome(run([held('LEDGER', { date: '2026-03-18' })]))).toEqual({ B2: 'UNEXPLAINED', L2: 'TIMING_OPEN' });
        expect(outcome(run([held('LEDGER', { date: '2026-02-20' })]))).toEqual({ B2: 'ENTRY_PREPARED', L2: 'TIMING_OPEN' });
    });
    it('also refuses the other entries that assume a record is absent: duplicates and amount corrections', () => {
        const dupBank: Row[] = [['B1', '2026-03-10', 'REF1', '-50.00'], ['B2', '2026-03-11', 'REF1', '-50.00']], dupLedger: Row[] = [['L1', '2026-03-10', 'REF1', '-50.00']];
        const dup = (h: HeldLine[]) => reconcile(source('bank', dupBank), source('ledger', dupLedger), { organizationId: 'test-org', heldBack: h });
        expect(outcome(dup([]))).toEqual({ B1: 'MATCHED_BY_AMOUNT', B2: 'ENTRY_PREPARED' });
        const flagged = dup([held('LEDGER', { signedCents: '-5000' })]);
        expect(outcome(flagged)).toEqual({ B1: 'MATCHED_BY_AMOUNT', B2: 'UNEXPLAINED' });
        expect(flagged.entries).toEqual([]);
        expect(allPassed(flagged)).toBe(true);
        const amountBank: Row[] = [['B1', '2026-03-10', 'REF1', '-50.00']], amountLedger: Row[] = [['L1', '2026-03-10', 'REF1', '-5.00']];
        const amount = (h: HeldLine[]) => reconcile(source('bank', amountBank), source('ledger', amountLedger), { organizationId: 'test-org', heldBack: h });
        expect(outcome(amount([]))).toEqual({ B1: 'ENTRY_PREPARED' });
        expect(outcome(amount([held('LEDGER', { signedCents: '-5000' })]))).toEqual({ B1: 'UNEXPLAINED' });
        expect(allPassed(amount([held('LEDGER', { signedCents: '-5000' })]))).toBe(true);
    });
    it('states the rule only when lines were held back, and never sums up as nothing open', () => {
        expect(run().rules.some(r => r.includes('held back'))).toBe(false);
        expect(run([held('BANK')]).rules.some(r => r.includes('held back'))).toBe(true);
        // A held line that partners nothing still leaves figures that are not the whole documents.
        const quiet = run([held('BANK', { signedCents: '99900' })]);
        expect(quiet.attention).toEqual([]);
        expect(quiet.summary).not.toContain('Nothing needs your attention');
        expect(quiet.summary).toContain('1 held-back line is not in these figures.');
        expect(run([held('BANK')]).summary).toContain('1 held-back line is not in these figures.');
        // Naming accounts writes the summary again, and the held line has to survive that.
        expect(summarize(quiet)).toBe(quiet.summary); expect(summarize(outcomeOf(quiet))).toBe(quiet.summary);
    });
});
