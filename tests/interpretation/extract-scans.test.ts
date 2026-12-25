import { afterAll, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { stopOcr } from '../../lib/interpretation/ocr';
import { weave } from '../../lib/woven/stitches';
import { DIR, BANK_PDF, LEDGER_PDF, LEDGER_SCAN, BANK_SCAN, HISTORY, input, file, recorded } from './unfamiliar';

afterAll(() => stopOcr());

describe('OCR of scans beside each other and beside a blank page', () => {
    // Documents › Scanned (OCR): the bank statement's OCR read the planted transposition's reference UBBVNKHA9U9W as
    // UBBVNKHA9UOW (its second pass read UBBVNKHA9U9W), so the 239.54 bank payment and the 235.94 ledger entry were
    // never paired: a payment "not in your books" was prepared and the ledger entry flagged, 60 records instead of 59.
    it('the Scanned (OCR) sample pairs the planted transposition as the text PDFs do, and says which reading it chose', async () => {
        const outcome = (c: ProcessingContext) => ({
            entries: c.outputs.resolution!.entries.map(e => [e.date, e.category, e.description, e.cashEffect]),
            unexplained: c.outputs.resolution!.totals.unexplained, attention: c.outputs.resolution!.attention.length,
            needsYou: needsYou(c).length, records: weave(c)!.stitches.length,
        });
        const pdf = await processDocuments([file(DIR, BANK_PDF), file(DIR, LEDGER_PDF), file('public/demo', HISTORY)], undefined, undefined, { interpreter: recorded });
        const scan = await processDocuments([file(DIR, BANK_SCAN), file(DIR, LEDGER_SCAN), file('public/demo', HISTORY)], undefined, undefined, { interpreter: recorded });
        expect(scan.documents.slice(0, 2).map(d => [d.decision, d.source?.kind])).toEqual([['AUTO_ACCEPTED', 'OCR'], ['AUTO_ACCEPTED', 'OCR']]);
        expect(outcome(scan)).toEqual(outcome(pdf));
        expect(outcome(scan)).toMatchObject({ unexplained: '0.00', attention: 0, needsYou: 2, records: 59 });
        expect(scan.outputs.resolution!.entries.find(e => e.category === 'LEDGER_AMOUNT_ERROR' && e.date === '2026-03-03')).toMatchObject({ description: 'Correct GL-DEMO-0004 to the bank amount (MYR 239.54)', cashEffect: '-3.60' });
        // The choice is never silent: it is one of the run's checks.
        expect(scan.stages.find(s => s.id === 'RECONCILE')!.checks.find(k => k.id === 'ocr-references')).toMatchObject({
            passed: true, detail: `${BANK_SCAN}, BANK-DEMO-0005: "UBBVNKHA9U9W" not "UBBVNKHA9UOW", as GL-DEMO-0004 in the ledger reads it`,
        });
        // Only that record: a payment the matcher already pairs by amount and date keeps the reference OCR read.
        const inLedger = new Set(scan.outputs.ledger!.rows.map(r => r.reference));
        expect(inLedger.has(scan.outputs.bank!.rows.find(r => r.recordId === 'BANK-DEMO-0049')!.reference)).toBe(false);
        expect(scan.outputs.reconciliation!.results.find(r => r.bankRecordId === 'BANK-DEMO-0049')).toMatchObject({ status: 'REFERENCE_MISMATCH_REVIEW' });
    }, 180000);
    it('a PDF with no readable text is quarantined with its reason', async () => {
        const doc = await PDFDocument.create(); doc.addPage([200, 200]);
        const blank = await processDocuments([input('blank.pdf', new Uint8Array(await doc.save())), file(DIR, LEDGER_SCAN)], undefined, undefined, { interpreter: recorded });
        expect(blank.documents[0]).toMatchObject({ decision: 'QUARANTINED', reason: expect.stringMatching(/^Not read: /) });
    }, 180000);
});
