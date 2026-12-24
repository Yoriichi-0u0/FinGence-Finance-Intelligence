import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { attentionCounts, needsYou } from '../../lib/demo/attention';
import { qaFacts } from '../../lib/demo/questions';
import { answerQuestion } from '../../lib/poc-finance-qa/answer';

const doc = (path: string): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(join('public/demo', path))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });

describe('what needs a person, counted once for every page, the navigation badges and the assistant', () => {
    let march: ProcessingContext, quarter: ProcessingContext, year: ProcessingContext;
    beforeAll(async () => {
        [march, quarter, year] = await Promise.all([
            ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv'],
            ['quarter/demo-bank-statement-2026-q1-sgd.csv', 'quarter/demo-general-ledger-2026-q1-sgd.csv'],
            ['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'],
        ].map(files => processDocuments(files.map(doc))));
    });
    /** The same run with no record flagged as unusual. */
    const unflagged = (c: ProcessingContext): ProcessingContext => ({ ...c, outputs: { ...c.outputs, anomalyResolution: { ...c.outputs.anomalyResolution!, items: [], flagged: 0 } } });

    it('counts nothing before anything is processed', () => {
        expect(attentionCounts(null)).toEqual({ anomalies: 0, reconciliation: 0, documents: 0, rows: 0 });
        expect(needsYou(null)).toEqual([]);
    });
    it('finds one payment in March and in the full year, and two in the quarter', () => {
        // March and the quarter each hold one payment far above anything that payee was paid before. The books hold it, and it still needs a look.
        expect(attentionCounts(march)).toEqual({ anomalies: 1, reconciliation: 0, documents: 0, rows: 0 });
        expect(needsYou(march)).toEqual([{ reason: 'FLAGGED', bankRecordId: 'BANK-DEMO-0035', ledgerRecordIds: [], cents: 685000n, reconciliation: null }]);
        expect(attentionCounts(quarter)).toEqual({ anomalies: 2, reconciliation: 0, documents: 0, rows: 0 });
        expect(attentionCounts(year)).toEqual({ anomalies: 1, reconciliation: 0, documents: 0, rows: 0 });
    });
    it('counts a payment once when it is both flagged and missing from the books', () => {
        expect(needsYou(year)).toEqual([{ reason: 'FLAGGED', bankRecordId: 'BANK-FY-0496', ledgerRecordIds: [], cents: 745000n, reconciliation: 'UNIDENTIFIED' }]);
    });
    it('counts money nobody has named even when nothing about it is unusual', () => {
        expect(needsYou(unflagged(year))).toEqual([{ reason: 'UNIDENTIFIED', bankRecordId: 'BANK-FY-0496', ledgerRecordIds: [], cents: 745000n, reconciliation: 'UNIDENTIFIED' }]);
        expect(attentionCounts(unflagged(year))).toEqual({ anomalies: 0, reconciliation: 1, documents: 0, rows: 0 });
    });
    it('keeps a flagged record that the books do hold off the Reconciliation page', () => {
        const a = year.outputs.anomalyResolution!, booked = a.items.find(i => i.booked)!;
        const c: ProcessingContext = { ...year, outputs: { ...year.outputs, anomalyResolution: { ...a, items: a.items.map(i => i === booked ? { ...i, resolution: 'FLAGGED' as const } : i), flagged: a.flagged + 1 } } };
        expect(needsYou(c).filter(i => i.reason === 'FLAGGED')).toHaveLength(2);
        expect(needsYou(c).filter(i => i.reconciliation).map(i => i.bankRecordId)).toEqual(['BANK-FY-0496']);
    });
    it('counts a difference no rule explained, once, even when its bank record is also flagged', () => {
        const r = year.outputs.resolution!, item = { ...r.periods[0].items[0], resolution: 'UNEXPLAINED' as const, bankRecordId: 'BANK-FY-0496', ledgerRecordIds: ['LEDGER-X'], effect: '-12.34' };
        const ledgerOnly = { ...item, id: 'ledger-only', bankRecordId: null, ledgerRecordIds: ['LEDGER-Y'], effect: '50.00' };
        const c: ProcessingContext = { ...year, outputs: { ...year.outputs, resolution: { ...r, attention: [item, ledgerOnly] } } };
        expect(needsYou(c).map(i => [i.reason, i.reconciliation, i.bankRecordId, i.cents])).toEqual([['FLAGGED', 'UNEXPLAINED', 'BANK-FY-0496', 745000n], ['UNEXPLAINED', 'UNEXPLAINED', null, 5000n]]);
        expect(attentionCounts(c)).toEqual({ anomalies: 1, reconciliation: 1, documents: 0, rows: 0 });
    });
    it('counts documents that were set aside', () => {
        const c: ProcessingContext = { ...march, quarantine: [{ kind: 'HISTORY', reference: 'x.csv', status: 'NOT_CONSISTENT', reason: 'x' }] };
        expect(attentionCounts(c)).toEqual({ anomalies: 1, reconciliation: 0, documents: 1, rows: 0 });
    });
    it('is also what the rule-based answer to "What still needs my review?" counts', () => {
        const ask = (c: ProcessingContext) => answerQuestion(qaFacts(c)!, 'What still needs my review?');
        expect(ask(year)).toMatchObject({ status: 'ANSWERED', intent: 'REVIEW_ITEMS', headline: '1 record needs you in DEMO-003 · 2025-01/2025-12.', records: [{ recordIds: ['BANK-FY-0496'] }] });
        expect(ask(unflagged(year))).toMatchObject({ headline: '1 record needs you in DEMO-003 · 2025-01/2025-12.', records: [{ label: 'No known purpose', recordIds: ['BANK-FY-0496'] }] });
        // A month only one document covers is never compared, so the answer speaks only of the reconciled months.
        expect(ask(year).interpretation).toContain('Every other record in the reconciled months was matched or explained by a stated rule.');
        expect(ask(march)).toMatchObject({ status: 'ANSWERED', headline: '1 record needs you in DEMO-001 · 2026-03.', records: [{ label: 'Flagged as unusual', recordIds: ['BANK-DEMO-0035'] }] });
        expect(ask(unflagged(march))).toMatchObject({ status: 'ANSWERED', headline: 'Nothing needs you in DEMO-001 · 2026-03.', records: [] });
    });
});
