import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { bandOf, ocrChecks, processingConfidence, readingConcern } from '../../lib/confidence';
import { readToday } from '../../lib/today';

const doc = (p: string): DocumentInput => ({ name: p.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(join('public/demo', p))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const march = () => processDocuments(['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv'].map(doc));
const quarter = () => processDocuments(['quarter/demo-bank-statement-2026-q1-sgd.csv', 'quarter/demo-general-ledger-2026-q1-sgd.csv'].map(doc));
const copy = (c: ProcessingContext) => structuredClone(c);

/** Confidence = the share of bank movement, by value, read reliably, checked and explained. Not a probability. */
describe('processing confidence', () => {
    it('a fully read, checked and explained month is 100%, High', async () => {
        const c = processingConfidence(await march());
        expect(c).toMatchObject({ status: 'MEASURED', percent: 100, band: 'HIGH', currency: 'MYR', records: 57, counted: 57 });
    });
    it('a forecast that cannot be made (no history) is not a doubt about the figures', async () => {
        const m = await march();
        expect(m.stages.find(s => s.id === 'FORECAST')?.decision).not.toBe('AUTO_ACCEPTED');
        expect(processingConfidence(m).status).toBe('MEASURED');
    });
    it('an unusual record the books could not settle lowers it by its value, and says so', async () => {
        const c = processingConfidence(await quarter());
        if (c.status !== 'MEASURED') throw Error(c.reason);
        expect(c.percent).toBe(99);
        expect(c.band).toBe('HIGH');
        expect(c.explained).toEqual({ cents: '129900', records: 1, reasons: ['1 unusual record (SGD 1,299.00) the books could not settle'] });
        expect(c.read.records).toBe(0);
    });
    it('a bank record that clears an item from a month only the books cover counts as explained', async () => {
        // Only January's books: the February bank credit BANK-Q1-0038 clears January's deposit in transit (GL-Q1-0036).
        const text = (p: string) => readFileSync(join('public/demo/quarter', p), 'utf8'), LEDGER = 'demo-general-ledger-2026-q1-sgd.csv';
        const january = text(LEDGER).split('\n').filter((l, i) => i === 0 || l.includes(',2026-01-')).join('\n');
        const c = await processDocuments([doc('quarter/demo-bank-statement-2026-q1-sgd.csv'), { name: LEDGER, bytes: new TextEncoder().encode(january), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }]);
        const linked = c.outputs.resolution!.periods.flatMap(p => p.items).find(i => i.link?.side === 'BANK' && i.link.recordId === 'BANK-Q1-0038');
        expect(linked?.resolution).toMatch(/TIMING_CLEARED|MATCHED_LATE/);
        const conf = processingConfidence(c);
        if (conf.status !== 'MEASURED') throw Error(conf.reason);
        // February and March have no books, so most of their records stay unexplained, but BANK-Q1-0038 is not among them.
        const row = c.outputs.bankRows.find(r => r.rowId === 'BANK-Q1-0038')!;
        const withoutLink = structuredClone(c);
        for (const p of withoutLink.outputs.resolution!.periods) for (const i of p.items) if (i.link?.recordId === 'BANK-Q1-0038') i.link = null;
        const before = processingConfidence(withoutLink);
        if (before.status !== 'MEASURED') throw Error(before.reason);
        expect(BigInt(conf.countedCents) - BigInt(before.countedCents)).toBe(BigInt(row.signedAmount.replace('-', '').replace('.', '')));
    });
    it('a statement read by OCR below 90% confidence is not read reliably', async () => {
        const m = copy(await march()), statement = m.documents.find(d => d.role === 'BANK_STATEMENT')!;
        statement.source = { kind: 'OCR', file: 'scan.jpg', fileSha256: 'a'.repeat(64), pages: 1, confidence: 85, notes: [], disputes: [] };
        expect(readingConcern(statement)).toBe(`${statement.name} was read by OCR at 85% confidence (below 90%)`);
        expect(processingConfidence(m)).toMatchObject({ status: 'MEASURED', band: 'LOW', read: { records: 57 } });
    });
    it('OCR at 90% or more counts only when its amounts were confirmed by the arithmetic anchor', async () => {
        const m = copy(await march()), statement = m.documents.find(d => d.role === 'BANK_STATEMENT')!;
        statement.source = { kind: 'OCR', file: 'scan.jpg', fileSha256: 'a'.repeat(64), pages: 1, confidence: 93, notes: [], disputes: [] };
        statement.interpretation = { method: 'AI_LAYOUT_PROPOSAL', receipt: null, proposal: null, error: null, decision: 'AUTO_ACCEPTED', summary: '', checks: [{ id: 'anchor', label: 'Anchor', passed: true, detail: '' }],
            mapping: [], disclosures: [], canonicalSha256: null, canonicalNet: null, mappingHash: null };
        expect(processingConfidence(m)).toMatchObject({ percent: 100 });
        statement.interpretation.checks[0].passed = false;
        expect(readingConcern(statement)).toMatch(/could not be confirmed by its own arithmetic/);
    });
    it('a statement read by OCR below 90% counts at the confidence it was read with, not at nothing', async () => {
        const m = copy(await march()), statement = m.documents.find(d => d.role === 'BANK_STATEMENT')!;
        statement.source = { kind: 'OCR', file: 'scan.jpg', fileSha256: 'a'.repeat(64), pages: 1, confidence: 85, notes: [], disputes: [] };
        const c = processingConfidence(m);
        if (c.status !== 'MEASURED') throw Error(c.reason);
        expect([c.percent, c.band, c.read.records]).toEqual([85, 'LOW', 57]);
        expect(c.read.reasons).toEqual([`${statement.name} was read by OCR at 85% confidence (below 90%), so its money counts at 85%`]);
        expect(BigInt(c.read.cents) + BigInt(c.countedCents)).toBe(BigInt(c.totalCents));
    });
    it('a ledger read by OCR below 90% lowers what it explains in proportion, and says by how much', async () => {
        for (const [read, percent] of [[85, 85], [70, 70], [89.6, 89.6]] as const) {
            const m = copy(await march()), ledger = m.documents.find(d => d.role === 'GENERAL_LEDGER')!;
            ledger.source = { kind: 'OCR', file: 'ledger.jpg', fileSha256: 'b'.repeat(64), pages: 1, confidence: read, notes: [], disputes: [] };
            const c = processingConfidence(m);
            if (c.status !== 'MEASURED') throw Error(c.reason);
            expect(c.percent, String(read)).toBe(percent);
            expect(c.band).toBe('LOW');
            expect(c.explained.reasons.at(-1)).toBe(`the ledger was read by OCR at ${read}% confidence (below 90%), so what it explains counts at ${read}%`);
            expect(BigInt(c.explained.cents) + BigInt(c.countedCents)).toBe(BigInt(c.totalCents));
        }
    });
    it('a ledger that was not read reliably in any other way still means nothing counts as explained', async () => {
        const m = copy(await march()), ledger = m.documents.find(d => d.role === 'GENERAL_LEDGER')!;
        ledger.source = { kind: 'OCR', file: 'ledger.jpg', fileSha256: 'b'.repeat(64), pages: 1, confidence: 95, notes: [], disputes: [] };
        ledger.interpretation = { method: 'AI_LAYOUT_PROPOSAL', receipt: null, proposal: null, error: null, decision: 'AUTO_ACCEPTED', summary: '', checks: [{ id: 'anchor', label: 'Anchor', passed: false, detail: '' }],
            mapping: [], disclosures: [], canonicalSha256: null, canonicalNet: null, mappingHash: null };
        const c = processingConfidence(m);
        expect(c).toMatchObject({ percent: 0, band: 'LOW' });
        if (c.status === 'MEASURED') expect(c.explained.reasons.at(-1)).toMatch(/^the ledger is not reliable: the amounts read from .* could not be confirmed/);
        const statement = copy(await march()), bank = statement.documents.find(d => d.role === 'BANK_STATEMENT')!;
        bank.source = { kind: 'OCR', file: 'scan.jpg', fileSha256: 'a'.repeat(64), pages: 1, confidence: 85, notes: [], disputes: [] };
        bank.interpretation = { ...ledger.interpretation };
        expect(processingConfidence(statement)).toMatchObject({ percent: 0 });
    });
    it('the 90% bar is one of the checks, so a low figure never sits beside "every check passed"', async () => {
        const plain = processingConfidence(await march()), m = copy(await march()), ledger = m.documents.find(d => d.role === 'GENERAL_LEDGER')!;
        expect(ocrChecks(await march())).toEqual([]);
        ledger.source = { kind: 'OCR', file: 'ledger.jpg', fileSha256: 'b'.repeat(64), pages: 1, confidence: 85, notes: [], disputes: [] };
        expect(ocrChecks(m)).toEqual([{ id: 'ocr-bar', label: `${ledger.name} read clearly enough to count in full`, passed: false, detail: 'Read by OCR at 85% confidence; the bar is 90%.' }]);
        const c = processingConfidence(m), today = readToday(m)!;
        expect([c.checks.passed, c.checks.total]).toEqual([plain.checks.passed, plain.checks.total + 1]);
        const before = readToday(await march())!.checks;
        expect([today.checks.passed, today.checks.total]).toEqual([before.passed, before.total + 1]);
        ledger.source = { ...ledger.source, confidence: 93 };
        expect(ocrChecks(m)[0]).toMatchObject({ passed: true, detail: 'Read by OCR at 93% confidence; the bar is 90%.' });
    });
    it('a stage behind the figures that did not pass gives no percentage at all', async () => {
        const m = copy(await march());
        m.stages.find(s => s.id === 'RECONCILE')!.decision = 'QUARANTINED';
        expect(processingConfidence(m)).toMatchObject({ status: 'INCOMPLETE', reason: expect.stringContaining('Deterministic reconciliation') });
    });
    it('bands: 98% and above High, 90% to 98% Check advised, below Low; never rounded up to 100%', () => {
        expect([bandOf(100), bandOf(98), bandOf(97.9), bandOf(90), bandOf(89.9)]).toEqual(['HIGH', 'HIGH', 'CHECK', 'CHECK', 'LOW']);
    });
});
