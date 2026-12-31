import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { quietBytes } from '../fixtures/quiet';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { createManagementReport, type ReadyReportContext } from '../../lib/reporting/management-report';
import { renderManagementReportPdf } from '../../lib/reporting/management-report-pdf';
import { pdfText } from '../poc-anomalies/support';

const names = [
    'demo-bank-statement-2026-q1-sgd.csv',
    'demo-general-ledger-2026-q1-sgd.csv',
    'demo-bank-history-2025-04-to-2026-03-sgd.csv',
];

const ready = (context: ProcessingContext): ReadyReportContext => {
    if (!context.scope || !context.outputs.reconciliation || !context.outputs.totals || !context.outputs.forecast || !context.outputs.report) throw Error('fixture did not produce a report-ready context');
    return context as ReadyReportContext;
};

let context: ReadyReportContext;
beforeAll(async () => {
    context = ready(await processDocuments(names.map(name => ({
        name,
        bytes: quietBytes(readFileSync(join('public/demo/quarter', name))),
        provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const,
    }))));
});

describe('deterministic management report download', () => {
    it('asks for the purpose of money nobody has named, once for each record', () => {
        const matters = (c: ReadyReportContext) => createManagementReport(c, '2026-11-28T08:00:00.000Z').sections.find(s => s.title === 'Management Action and Review Schedule')!.tables![0].rows.filter(r => r[0] === 'High');
        // Flagged and missing from the books: one matter, not two.
        expect(matters(context).map(r => r[1])).toEqual(['Unusual record']);
        const calm = { ...context, outputs: { ...context.outputs, anomalyResolution: { ...context.outputs.anomalyResolution!, items: [], flagged: 0 } } };
        expect(matters(calm).map(r => r[1])).toEqual(['Reconciliation']);
        expect(matters(calm)[0][2]).toContain('SGD 1,299.00 left the bank');
        expect(matters(calm)[0][4]).toContain('invoice or receipt');
    });
    it('uses the existing verified quarter results and includes every decision schedule', () => {
        const report = createManagementReport(context, '2026-11-28T08:00:00.000Z');
        expect(report.reportKind).toBe('Quarterly (Q1 2026)');
        expect(report.periodLabel).toBe('January 2026 to March 2026');
        expect(report.sections.map(section => section.title)).toEqual(expect.arrayContaining([
            'Executive Summary of Verified Results',
            'Monthly Cash Breakdown and Period Total',
            'Previous-Period Comparison and Historical Cash Trends',
            'Complete Reconciliation Summary and Every Difference',
            'Proposed Bank Reconciliation Statement - January 2026',
            'Proposed Bank Reconciliation Statement - February 2026',
            'Proposed Bank Reconciliation Statement - March 2026',
            'Schedule of All Screened Unusual Bank Records (9)',
            'Management Action and Review Schedule',
            'Cash Outlook and How It Was Tested',
            'Source Documents, Processing Evidence and Assurance Limitations',
        ]));
        const anomalies = report.sections.find(section => section.title.startsWith('Schedule of All Screened'))!;
        expect(anomalies.tables?.[0].rows).toHaveLength(9);
        expect(anomalies.tables?.[0].rows.some(row => row.includes('BANK-Q1-0101'))).toBe(true);
        const reconciliation = report.sections.find(section => section.title.startsWith('Complete Reconciliation'))!;
        // The quarter prepared four entries. One is the payment nobody knows the purpose of, so three are ready, and no line is lost.
        const rows = (title: string) => reconciliation.tables!.find(table => table.title === title)!.rows;
        expect(rows('Correcting entries ready to enter (3; prepared, not posted)')).toHaveLength(3); expect(rows('Entries that wait until somebody knows what they were for (1)')).toHaveLength(1);
        expect(rows('Every difference and how it was settled')).toHaveLength(context.outputs.resolution!.periods.flatMap(p => p.items).length);
        expect(reconciliation.paragraphs).toContain('2 of 3 months agree. With the ready entries, bank and books agree in 2 months. March waits for Lucky Star Trading.');
        expect(JSON.stringify(report)).toContain('3 correcting entries are ready to enter. Nothing is posted.');
    });

    it('creates a multi-page PDF with report controls and complete schedules', async () => {
        const bytes = await renderManagementReportPdf(createManagementReport(context, '2026-11-28T08:00:00.000Z'));
        const pdf = await PDFDocument.load(bytes);
        const text = pdfText(bytes);
        expect(pdf.getPageCount()).toBeGreaterThan(5);
        expect(text).toContain('UNAUDITED MANAGEMENT CASH ACTIVITY AND RECONCILIATION');
        expect(text).toContain('REPORT');
        expect(text).toContain('Monthly Cash Breakdown and Period Total');
        expect(text).toContain('Proposed Bank Reconciliation Statement - March 2026');
        expect(text).toContain('Schedule of All Screened Unusual Bank Records (9)');
        expect(text).toContain('BANK-Q1-0101');
        expect(text).toContain('Optional AI commentary is outside this deterministic report');
    });
});
