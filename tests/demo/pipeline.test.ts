import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { qaFacts } from '../../lib/demo/questions';
import { stageResult } from '../../lib/demo/stage-result';
import { narrateStage } from '../../lib/fin/narrate';
import { answerQuestion } from '../../lib/poc-finance-qa/answer';

const text = (name: string) => readFileSync(join('public/demo', name), 'utf8');
const doc = (name: string, body = text(name)): DocumentInput => ({ name, bytes: new TextEncoder().encode(body), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const BANK = 'demo-bank-statement-2026-03.csv', LEDGER = 'demo-general-ledger-2026-03.csv', HISTORY = 'demo-bank-history-2025-04-to-2026-03.csv';
const sample = () => [doc(BANK), doc(LEDGER), doc(HISTORY)];
const replaceCell = (body: string, row: number, column: string, value: string) => {
    const lines = body.split('\n'), header = lines[0].split(','), cells = lines[row].split(',');
    cells[header.indexOf(column)] = value; lines[row] = cells.join(','); return lines.join('\n');
};

describe('one-action processing of the public synthetic documents', () => {
    it('identifies roles, verifies independently and produces one consistent context', async () => {
        const c = await processDocuments(sample());
        // Every reconciliation exception is resolved by a stated rule. One payment is far too large for its payee: that needs a person.
        expect(c.status).toBe('COMPLETED_WITH_EXCEPTIONS');
        expect(c.documents.map(d => [d.role, d.decision])).toEqual([['BANK_STATEMENT', 'AUTO_ACCEPTED'], ['GENERAL_LEDGER', 'AUTO_ACCEPTED'], ['BANK_HISTORY', 'AUTO_ACCEPTED']]);
        expect(c.stages.map(s => `${s.id}:${s.decision}`)).toEqual(['IDENTIFY:AUTO_ACCEPTED', 'EXTRACT:AUTO_ACCEPTED', 'INTERPRET:AUTO_ACCEPTED', 'VERIFY:AUTO_ACCEPTED', 'RECONCILE:AUTO_ACCEPTED', 'ANALYZE:AUTO_ACCEPTED', 'FORECAST:AUTO_ACCEPTED', 'REPORT:AUTO_ACCEPTED']);
        expect(c.stages.flatMap(s => s.checks).every(k => k.passed)).toBe(true);
        expect(c.scope).toEqual({ organizationId: 'synthetic-demo', businessId: 'DEMO-001', businessName: 'Rimba Demo Kitchen (Synthetic)', period: '2026-03', months: ['2026-03'], currency: 'MYR' });
        expect(c.outputs.reconciliation!.counts).toEqual({ MATCH_EXACT: 46, MATCH_DATE_SHIFT: 4, BANK_ONLY: 3, LEDGER_ONLY: 2, AMOUNT_MISMATCH_REVIEW: 2, AMBIGUOUS_DUPLICATE_LEDGER: 1, REFERENCE_MISMATCH_REVIEW: 1 });
        expect(c.outputs.reconciliation!.cashMovement).toEqual({ bank: '28232.01', ledger: '30924.93', signedDifference: '-2692.92' });
        expect(c.outputs.totals).toMatchObject({ rows: 57, net: '28232.01' });
        expect(c.outputs.anomalies).toHaveLength(6);
        expect(c.outputs.history.months).toHaveLength(12);
        expect(c.outputs.forecast!.forecast).toMatchObject({ status: 'AVAILABLE', period: '2026-04', credits: '67274.28', debits: '31827.83', net: '35446.45', tests: 6 });
        expect(c.outputs.report).toMatchObject({ processingId: c.processingId, anomalyCandidates: 6, anomaliesFlagged: 1, forecast: { status: 'AVAILABLE', period: '2026-04' } });
        expect(c.outputs.report!.sources.map(s => s.sha256)).toEqual(c.documents.map(d => d.sha256));
    });
    it('is deterministic and order independent; a different document set is a different processing', async () => {
        const a = await processDocuments(sample()), b = await processDocuments(sample().reverse());
        expect(b.processingId).toBe(a.processingId);
        expect(JSON.stringify(b.outputs.reconciliation)).toBe(JSON.stringify(a.outputs.reconciliation));
        const pair = await processDocuments([doc(BANK), doc(LEDGER)]);
        expect(pair.processingId).not.toBe(a.processingId);
        // Without history only one month is observed: the forecast engine's own refusal is reported, not a figure.
        expect(pair.outputs.forecast!.forecast).toMatchObject({ status: 'UNAVAILABLE', code: 'INSUFFICIENT_HISTORY' });
        expect(pair.stages.find(s => s.id === 'FORECAST')!.decision).toBe('UNAVAILABLE');
        expect(pair.outputs.report!.forecast.status).toBe('UNAVAILABLE');
    });
    it('resolves every exception autonomously, quarantines only the unexplained, and never presents an exception as matched', async () => {
        const c = await processDocuments(sample()), snapshot = c.outputs.reconciliation!;
        // The matcher's outcomes are unchanged: nine exceptions, none shown as a match.
        expect(snapshot.results.filter(r => !r.status.startsWith('MATCH_')).map(r => r.status).sort()).toEqual(['AMBIGUOUS_DUPLICATE_LEDGER', 'AMOUNT_MISMATCH_REVIEW', 'AMOUNT_MISMATCH_REVIEW', 'BANK_ONLY', 'BANK_ONLY', 'BANK_ONLY', 'LEDGER_ONLY', 'LEDGER_ONLY', 'REFERENCE_MISMATCH_REVIEW']);
        // Each is resolved by a stated rule; nothing is left for review and nothing is unexplained.
        expect(c.outputs.resolution!.totals.resolutions).toEqual({ MATCHED_LATE: 0, MATCHED_BY_AMOUNT: 1, TIMING_CLEARED: 0, TIMING_OPEN: 2, ENTRY_PREPARED: 6, UNEXPLAINED: 0 });
        expect(c.quarantine.filter(q => q.kind === 'RECONCILIATION_EXCEPTION')).toEqual([]);
        expect(c.stages.find(s => s.id === 'RECONCILE')!.summary).toBe('50 outcomes matched automatically; 9 exceptions resolved by stated rules (6 correcting entries prepared); 0 unexplained.');
        // A page and the report name it as the first pass, or its 50 would stand beside the 51 that are on both sides.
        expect(c.stages.filter(s => stageResult(s) !== s.summary).map(s => [s.id, stageResult(s)])).toEqual([['RECONCILE', 'First pass, month by month: 50 outcomes matched automatically. Stated rules then took up the rest.']]);
        // What the rules did afterwards is not the first pass, and its entries are counted otherwise. Months that were not compared stay.
        const say = (summary: string) => stageResult({ id: 'RECONCILE', summary });
        expect(say('12 months reconciled (2025-01/2025-12); 608 outcomes matched automatically; 34 exceptions resolved by stated rules (18 correcting entries prepared); 0 unexplained.')).toBe('12 months reconciled (2025-01/2025-12). First pass, month by month: 608 outcomes matched automatically. Stated rules then took up the rest.');
        expect(say('2 months reconciled (2026-01/2026-02); 60 outcomes matched automatically; 5 exceptions resolved by stated rules (2 correcting entries prepared); 1 unexplained and flagged. Not reconciled, one side only: 2026-03 (bank only, 37 records).')).toBe('2 months reconciled (2026-01/2026-02). First pass, month by month: 60 outcomes matched automatically. Stated rules then took up the rest. Not reconciled, one side only: 2026-03 (bank only, 37 records).');
        expect(say('Not run: no ledger.')).toBe('Not run: no ledger.');
        expect(narrateStage(c.stages.find(s => s.id === 'RECONCILE')!).detail).toMatch(/^First pass, month by month: 50 outcomes matched automatically\. /);
        const ambiguous = snapshot.results.find(r => r.status === 'AMBIGUOUS_DUPLICATE_LEDGER')!;
        expect(ambiguous.ledgerRecordIds).toHaveLength(2);
        // The six anomaly candidates are all recorded in the books with the same amounts. That settles five; an amount far above all others does not become usual by being booked.
        expect(c.outputs.anomalyResolution).toMatchObject({ corroborated: 5, flagged: 1, summary: '6 unusual bank records checked against your books: 5 confirmed as known transactions, 1 payment for you to check.' });
        expect(c.outputs.anomalyResolution!.items.find(a => a.resolution === 'FLAGGED')).toMatchObject({ row: { rowId: 'BANK-DEMO-0035' }, severity: 'HIGH', summary: 'Payment of MYR 6,850.00 to Borneo Fresh Supplies on 18 March 2026: it is 7.9 times the most FinGence has seen paid to Borneo Fresh Supplies before (MYR 865.11). Check the amount against the invoice from Borneo Fresh Supplies. Your books hold it as well (GL-DEMO-0035).' });
        expect(c.outputs.anomalyResolution!.items.map(a => [a.row.rowId, a.booked!.ledgerRecordIds])).toEqual([['BANK-DEMO-0013', ['GL-DEMO-0014']], ['BANK-DEMO-0025', ['GL-DEMO-0026']], ['BANK-DEMO-0035', ['GL-DEMO-0035']], ['BANK-DEMO-0041', ['GL-DEMO-0041']], ['BANK-DEMO-0044', ['GL-DEMO-0044']], ['BANK-DEMO-0050', ['GL-DEMO-0050']]]);
        expect(c.quarantine.map(q => [q.kind, q.reference])).toEqual([['ANOMALY_CANDIDATE', 'BANK-DEMO-0035']]);
    });
    it('quarantines missing, duplicated, evaluation-only and inconsistent documents instead of guessing', async () => {
        const missing = await processDocuments([doc(BANK)]);
        expect(missing.status).toBe('QUARANTINED');
        expect(missing.stages.map(s => s.id)).toEqual(['IDENTIFY']);
        expect(missing.outputs.reconciliation).toBeNull(); expect(missing.outputs.totals).toBeNull();
        const twoBanks = await processDocuments([doc(BANK), doc('copy.csv', text(BANK) + '\n'), doc(LEDGER)]);
        expect(twoBanks.status).toBe('QUARANTINED');
        // Two files of the same month are never joined (was: any second statement was ambiguous; monthly files are joined since step 2).
        expect(twoBanks.outputs.notJoined).toMatchObject({ side: 'BANK', code: 'OVERLAP' });
        expect(twoBanks.outputs.reconciliation).toBeNull(); expect(twoBanks.outputs.totals).toBeNull();
        const evaluator = await processDocuments([doc(BANK), doc(LEDGER), doc('labels.csv', 'TransactionID,IsAnomaly\nX,1\n')]);
        expect(evaluator.documents[2]).toMatchObject({ role: null, decision: 'QUARANTINED' });
        expect(evaluator.outputs.reconciliation).not.toBeNull();
        const otherBusiness = await processDocuments([doc(BANK), doc(LEDGER, text(LEDGER).replaceAll(',DEMO-001,', ',DEMO-002,'))]);
        expect(otherBusiness.status).toBe('QUARANTINED');
        expect(otherBusiness.stages.at(-1)).toMatchObject({ id: 'INTERPRET', decision: 'QUARANTINED' });
        // One inconsistent ledger row is held back and listed, and the rest is processed (#191; was: the whole run stopped).
        const broken = await processDocuments([doc(BANK), doc(LEDGER, replaceCell(text(LEDGER), 3, 'SignedCashMovementMYR', '1.00'))]);
        expect(broken.outputs.heldBack.map(h => [h.side, h.line, h.reason])).toEqual([['LEDGER', 4, 'invalid signed amount']]);
        expect(broken.outputs.reconciliation).not.toBeNull();
        // More than 10% of the rows inconsistent still stops the whole run.
        const ruined = [3, 4, 5, 6, 7, 8].reduce((body, row) => replaceCell(body, row, 'SignedCashMovementMYR', '1.00'), text(LEDGER));
        const stopped = await processDocuments([doc(BANK), doc(LEDGER, ruined)]);
        expect(stopped.stages.at(-1)).toMatchObject({ id: 'EXTRACT', decision: 'QUARANTINED' });
        expect(stopped.outputs.reconciliation).toBeNull();
    });
    it('quarantines a history that disagrees with the verified statement, without blocking reconciliation', async () => {
        const body = text(HISTORY), lines = body.split('\n'), header = lines[0].split(',');
        const row = lines.findIndex(l => l.includes(',2026-03,'));
        const cells = lines[row].split(','), amount = header.indexOf('AmountMYR'), signed = header.indexOf('SignedCashMovementMYR');
        cells[amount] = '1.00'; cells[signed] = cells[signed].startsWith('-') ? '-1.00' : '1.00'; lines[row] = cells.join(',');
        const c = await processDocuments([doc(BANK), doc(LEDGER), doc(HISTORY, lines.join('\n'))]);
        expect(c.documents[2]).toMatchObject({ role: 'BANK_HISTORY', decision: 'QUARANTINED' });
        expect(c.outputs.history.accepted).toBe(false);
        expect(c.outputs.forecast!.forecast.status).toBe('UNAVAILABLE');
        expect(c.outputs.reconciliation!.cashMovement.signedDifference).toBe('-2692.92');
        expect(c.quarantine.some(q => q.kind === 'HISTORY')).toBe(true);
    });
    it('answers rule-based questions only from the processing context', async () => {
        const c = await processDocuments(sample()), facts = qaFacts(c)!;
        expect(answerQuestion(facts, 'What is the bank-versus-ledger difference?').headline).toContain('MYR -2,692.92');
        expect(answerQuestion(facts, 'How many anomalies were identified?').headline).toMatch(/^6 of 57 source records/);
        expect(answerQuestion(facts, 'What is the next-month cash-movement forecast?').status).toBe('ANSWERED');
        expect(answerQuestion(facts, 'What is net profit?').status).toBe('REFUSED');
        const quarantined = await processDocuments([doc(BANK)]);
        expect(qaFacts(quarantined)).toBeNull();
    });
});

const dataset = process.env.FINGENCE_POC_DATASET_DIR;
describe.skipIf(!dataset || !existsSync(join(dataset, 'demo_bank_statement_mar2026.csv')))('private March pack processed by the same pipeline (local only)', () => {
    it('matches the authenticated local PoC figures and accepts the consistent 6,000-row history', async () => {
        const file = (name: string): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(join(dataset!, name))), provenance: 'USER_SUPPLIED' });
        const c = await processDocuments([file('demo_bank_statement_mar2026.csv'), file('demo_general_ledger_mar2026.csv'), file('source_transactions_6000.csv')]);
        expect(c.outputs.reconciliation!.counts).toEqual({ MATCH_EXACT: 151, MATCH_DATE_SHIFT: 6, BANK_ONLY: 7, LEDGER_ONLY: 6, AMOUNT_MISMATCH_REVIEW: 4, AMBIGUOUS_DUPLICATE_LEDGER: 3, REFERENCE_MISMATCH_REVIEW: 4 });
        expect(c.outputs.reconciliation!.cashMovement).toEqual({ bank: '102950.56', ledger: '100434.50', signedDifference: '2516.06' });
        expect(c.outputs.anomalies).toHaveLength(14);
        expect(c.outputs.history.accepted).toBe(true);
        expect(c.outputs.forecast!.forecast).toMatchObject({ status: 'AVAILABLE', period: '2026-09', credits: '205774.83', debits: '129113.73', net: '76661.10' });
    }, 60000);
});
