import { describe, expect, it } from 'vitest';
import type { ProcessedDocument } from '../../lib/demo/pipeline';
import type { CashSourceRow } from '../../lib/poc-reconciliation/contracts';
import { chooseOcrReferences, ocrReferenceAlternatives, type ReferenceSide } from '../../lib/reconciliation/ocr-references';

const row = (recordId: string, reference: string, date = '2026-03-03', signedCents = '-23954'): CashSourceRow =>
    ({ recordId, sourceId: 's', row: 2, businessId: 'DEMO-001', currency: 'MYR', date, reference, description: 'Packaging purchase', signedCents, sourceTransactionId: null, evidenceIds: [] });
const side = (document: string, rows: CashSourceRow[], alternatives: Record<string, string[]> = {}, paired: string[] = []): ReferenceSide => ({ document, rows, alternatives: new Map(Object.entries(alternatives)), paired: new Set(paired) });
const refs = (rows: CashSourceRow[]) => rows.map(r => `${r.recordId}=${r.reference}`);

describe('an OCR reference reading chosen by the other document', () => {
    it('takes the other OCR pass\'s reading when the other document shows exactly that reference, and changes nothing else', () => {
        const bank = side('scan.pdf', [row('B5', 'UBBVNKHA9UOW'), row('B6', 'AAAAAAAAAAAA', '2026-03-04', '100')], { B5: ['UBBVNKHA9U9W'] });
        const ledger = side('ledger.jpg', [row('L4', 'UBBVNKHA9U9W', '2026-03-03', '-23594'), row('L5', 'AAAAAAAAAAAA', '2026-03-04', '100')]);
        const out = chooseOcrReferences(bank, ledger);
        expect(refs(out.bank)).toEqual(['B5=UBBVNKHA9U9W', 'B6=AAAAAAAAAAAA']);
        expect(out.bank[0]).toEqual({ ...bank.rows[0], reference: 'UBBVNKHA9U9W' });
        expect(out.ledger).toEqual(ledger.rows);
        expect(out.choices).toEqual([{ side: 'BANK', document: 'scan.pdf', recordId: 'B5', read: 'UBBVNKHA9UOW', chosen: 'UBBVNKHA9U9W', partner: 'L4' }]);
    });
    it('works from the ledger side too', () => {
        const out = chooseOcrReferences(side('bank.pdf', [row('B1', '3BZV9A5JTYAK', '2026-03-23', '209829')]), side('ledger.jpg', [row('L1', '3BZV9ASJTYAK', '2026-03-23', '209829')], { L1: ['3BZV9A5JTYAK'] }));
        expect(refs(out.ledger)).toEqual(['L1=3BZV9A5JTYAK']);
        expect(out.choices).toMatchObject([{ side: 'LEDGER', recordId: 'L1', partner: 'B1' }]);
    });

    const unchanged = (bank: ReferenceSide, ledger: ReferenceSide) => {
        const out = chooseOcrReferences(bank, ledger);
        expect(out.choices).toEqual([]);
        expect(out.bank).toEqual(bank.rows);
        expect(out.ledger).toEqual(ledger.rows);
    };
    it('keeps the reading when it already has a partner in the other document', () => {
        unchanged(side('b', [row('B1', 'REF1')], { B1: ['REF2'] }), side('l', [row('L1', 'REF1'), row('L2', 'REF2')]));
    });
    it('keeps the reading when more than one other reading is a reference in the other document', () => {
        unchanged(side('b', [row('B1', 'REFX')], { B1: ['REF1', 'REF2'] }), side('l', [row('L1', 'REF1'), row('L2', 'REF2')]));
    });
    it('keeps the reading when the other reading is already a reference in its own document', () => {
        unchanged(side('b', [row('B1', 'REFX'), row('B2', 'REF1')], { B1: ['REF1'] }), side('l', [row('L1', 'REF1')]));
    });
    it('keeps the reading when two records of the other document carry that reference', () => {
        unchanged(side('b', [row('B1', 'REFX')], { B1: ['REF1'] }), side('l', [row('L1', 'REF1'), row('L2', 'REF1', '2026-03-03', '-1')]));
    });
    it('keeps the reading when two records want the same reference', () => {
        unchanged(side('b', [row('B1', 'REFX'), row('B2', 'REFY')], { B1: ['REF1'], B2: ['REF1'] }), side('l', [row('L1', 'REF1')]));
    });
    it('keeps both readings when each document\'s other reading is the other document\'s reference (a swap is no choice)', () => {
        unchanged(side('b', [row('B1', 'REFA')], { B1: ['REFB'] }), side('l', [row('L1', 'REFB')], { L1: ['REFA'] }));
    });
    it('keeps the reading when the two records are more than two days apart', () => {
        unchanged(side('b', [row('B1', 'REFX', '2026-03-06')], { B1: ['REF1'] }), side('l', [row('L1', 'REF1', '2026-03-03')]));
    });
    it('keeps the reading when the matcher already pairs the record by amount and date', () => {
        unchanged(side('b', [row('B1', 'KX89GMGBWSSTF')], { B1: ['KX89GMGBWS5TF'] }, ['B1']), side('l', [row('L1', 'KX89GMGBWS5TF')], {}, ['L1']));
    });
    it('keeps the reading when the matcher already pairs the other document\'s record with something else', () => {
        unchanged(side('b', [row('B1', 'REFX'), row('B2', 'REFY', '2026-03-03', '-100')], { B1: ['REF1'] }, ['B2']), side('l', [row('L1', 'REF1', '2026-03-03', '-100')], {}, ['L1']));
    });
    it('never takes an empty reading', () => {
        unchanged(side('b', [row('B1', 'REFX'), row('B2', '')], { B1: [''] }), side('l', [row('L1', '')]));
    });
});

describe('the other OCR readings of each record\'s reference', () => {
    const doc = (kind: 'OCR' | 'PDF_TEXT', disputes: { line: number; column: number; readings: string[] }[]): ProcessedDocument => ({
        name: 'scan.pdf', sha256: 'a'.repeat(64), bytes: 1, provenance: 'USER_SUPPLIED', role: 'BANK_STATEMENT', decision: 'AUTO_ACCEPTED', reason: '', rows: 2, businessId: 'DEMO-001', currency: 'MYR', periods: ['2026-03'],
        interpretation: null, source: { kind, file: 'scan.pdf', fileSha256: 'a'.repeat(64), pages: 1, confidence: 90, notes: [], disputes },
        reading: { rows: [], records: [{ id: 'B1', line: 8 }, { id: 'B2', line: 9 }], columns: [{ field: 'date', column: 0, heading: 'Date' }, { field: 'reference', column: 2, heading: 'Ref No' }], aiLines: [] },
    });
    it('are the disputed readings in the reference column of each record\'s line', () => {
        const alternatives = ocrReferenceAlternatives(doc('OCR', [{ line: 8, column: 2, readings: [' REF1 ', '', 'REF2'] }, { line: 9, column: 3, readings: ['words'] }, { line: 12, column: 2, readings: ['REF9'] }]));
        expect([...alternatives]).toEqual([['B1', ['REF1', 'REF2']]]);
    });
    it('are none for a document not read by OCR', () => {
        expect(ocrReferenceAlternatives(doc('PDF_TEXT', [{ line: 8, column: 2, readings: ['REF1'] }])).size).toBe(0);
    });
});
