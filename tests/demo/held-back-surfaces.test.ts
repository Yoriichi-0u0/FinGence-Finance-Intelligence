import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { readFileSync } from 'node:fs';
import { quiet as quietMonth } from '../fixtures/quiet';
import { join } from 'node:path';
import Papa from 'papaparse';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { attentionCounts } from '../../lib/demo/attention';
import { needsAt } from '../../lib/places';
import { processingConfidence } from '../../lib/confidence';
import { readToday } from '../../lib/today';
import { assistantMood } from '../../lib/fin/mood';
import { createManagementReport, type ReadyReportContext } from '../../lib/reporting/management-report';
import { renderManagementReportPdf } from '../../lib/reporting/management-report-pdf';
import { pdfText } from '../poc-anomalies/support';

// Issue #191, batch 2: held-back rows are counted on Today, keep confidence from High, and are counted in the report.
// The case that matters most: BANK-DEMO-0057 (line 58) held back with its amount still readable, so nothing else is
// flagged. Without these readers looking at held rows, the run would read "every payment is explained" at High.
const BANK = 'demo-bank-statement-2026-03.csv', LEDGER = 'demo-general-ledger-2026-03.csv', HISTORY = 'demo-bank-history-2025-04-to-2026-03.csv';
const text = (name: string) => quietMonth(readFileSync(join('public/demo', name), 'utf8'));
const doc = (name: string, body = text(name)): DocumentInput => ({ name, bytes: new TextEncoder().encode(body), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
function edit(name: string, change: (rows: Record<string, string>[]) => void) {
    const parsed = Papa.parse<Record<string, string>>(text(name), { header: true, skipEmptyLines: 'greedy' }), rows = parsed.data.map(r => ({ ...r }));
    change(rows);
    return Papa.unparse(rows, { columns: parsed.meta.fields, newline: '\n' }) + '\n';
}
const heldDate = edit(BANK, r => { r.find(x => x.BankTransactionID === 'BANK-DEMO-0057')!.ValueDate = '2026-03-32'; });
const heldAmount = edit(BANK, r => { r.find(x => x.BankTransactionID === 'BANK-DEMO-0057')!.BankAmountMYR = 'abc'; });

let clean: ProcessingContext, quiet: ProcessingContext, loud: ProcessingContext;
beforeAll(async () => {
    [clean, quiet, loud] = await Promise.all([[doc(BANK), doc(LEDGER), doc(HISTORY)], [doc(BANK, heldDate), doc(LEDGER), doc(HISTORY)], [doc(BANK, heldAmount), doc(LEDGER), doc(HISTORY)]].map(d => processDocuments(d)));
});

describe('held-back rows are counted where people look (#191)', () => {
    it('the clean sample holds nothing back and is unchanged', () => {
        expect(clean.outputs.heldBack).toEqual([]);
        expect(attentionCounts(clean)).toEqual({ anomalies: 0, reconciliation: 0, documents: 0, rows: 0 });
        expect(readToday(clean)!.headline).toBe('Every payment and receipt in March 2026 is explained');
        expect(processingConfidence(clean)).toMatchObject({ status: 'MEASURED', band: 'HIGH' });
    });
    it('counts the row on the Documents badge and in Fin', () => {
        expect(attentionCounts(quiet)).toEqual({ anomalies: 0, reconciliation: 0, documents: 0, rows: 1 });
        expect(needsAt('/data', attentionCounts(quiet))).toBe(1);
        expect(assistantMood({ processing: false, busy: false, ai: true, issue: null, attention: attentionCounts(quiet), confidence: 'CHECK', period: 'March 2026' })).toMatchObject({ mood: 'found', count: 1, line: '1 row was held back.', link: '/data' });
    });
    it('Today never says everything is explained, and says a row could not be read', () => {
        const t = readToday(quiet)!;
        expect(t.headline).toBe('One row could not be read');
        expect(t.notes).toContainEqual({ level: 'caution', count: '1', title: 'Row held back', detail: 'It is left out of every total. See the line and why on Documents.', href: '/data#held-back', verb: 'See why' });
        expect(t.high).toBe(false);
        // Records that need someone still lead the headline.
        expect(readToday(loud)!.headline).not.toContain('explained');
        expect(readToday(loud)!.notes.map(n => n.title)).toContain('Row held back');
    });
    it('confidence cannot be High while a row is held back, and says why', () => {
        const c = processingConfidence(quiet);
        expect(c).toMatchObject({ status: 'MEASURED', band: 'CHECK' });
        if (c.status !== 'MEASURED') throw Error('measured');
        // The held row's known amount (18.50) is part of the money and was not read.
        expect(c.read.records).toBe(1);
        expect(c.read.cents).toBe('1850');
        expect(c.records).toBe(57);
        expect(c.read.reasons).toContain(`1 row of ${BANK} was held back and is in no total (line 58: invalid date)`);
        // An unknown amount cannot be weighed, but the row is still counted and named.
        const u = processingConfidence(loud);
        if (u.status !== 'MEASURED') throw Error('measured');
        expect(u.band).not.toBe('HIGH');
        expect(u.read.reasons).toContain(`1 row of ${BANK} was held back and is in no total (line 58: invalid amount; amount unknown)`);
    });
    it('the report says its totals exclude the row, and lists it', () => {
        const report = createManagementReport(quiet as ReadyReportContext, '2026-12-18T00:00:00.000Z');
        const summary = report.sections[0].paragraphs!.join(' ');
        expect(summary).toContain(`These totals exclude 1 row held back because it could not be read: ${BANK} line 58 (invalid date), -MYR 18.50.`);
        const evidence = report.sections.at(-1)!;
        expect(evidence.tables!.find(t => t.title === 'Rows held back')).toEqual({ title: 'Rows held back', columns: ['Document', 'Line', 'Reason', 'Record', 'Amount'], rows: [[BANK, 58, 'invalid date', 'BANK-DEMO-0057', '-MYR 18.50']] });
        const unknown = createManagementReport(loud as ReadyReportContext, '2026-12-18T00:00:00.000Z').sections[0].paragraphs!.join(' ');
        expect(unknown).toContain(`${BANK} line 58 (invalid amount), amount unknown.`);
        expect(createManagementReport(clean as ReadyReportContext).sections[0].paragraphs!.join(' ')).not.toContain('held back');
        // Nothing in the summary says that nothing needs attention while a row is held back.
        expect(summary).not.toContain('Nothing needs your attention');
        expect(quiet.outputs.anomalyResolution!.summary).toBe('6 unusual bank records checked against your books: 6 confirmed as known transactions. 1 held-back bank line was not checked.');
        expect(clean.outputs.anomalyResolution!.summary).toContain('Nothing needs your attention');
    });
    it('the PDF says so and lists the row', async () => {
        const text = pdfText(await renderManagementReportPdf(createManagementReport(quiet as ReadyReportContext, '2026-12-18T00:00:00.000Z')));
        expect(text).toContain('These totals exclude 1 row held back');
        expect(text).toContain('Rows held back');
        expect(text).toContain('BANK-DEMO-0057');
    });
    it('shows no month-end balance while a statement line is held back, so balance and movement always foot', () => {
        // The history's running balances include the held row; every total here leaves it out.
        expect(readToday(clean)!.cash.closing).not.toBeNull();
        expect(readToday(quiet)!.cash.closing).toBeNull();
        const plan = quiet.outputs.cashPlan;
        expect(plan?.status).toBe('AVAILABLE');
        if (plan?.status === 'AVAILABLE') expect(plan.history.every(h => h.balance === null)).toBe(true);
        expect(quiet.outputs.forecast!.forecast.status).toBe('AVAILABLE');
    });
});
