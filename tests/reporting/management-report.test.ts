import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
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
        bytes: new Uint8Array(readFileSync(join('public/demo/quarter', name))),
        provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const,
    }))));
});

describe('deterministic management report download', () => {
    it('uses the existing verified quarter results and includes every decision schedule', () => {
        const report = createManagementReport(context, '2026-11-28T08:00:00.000Z');
        expect(report.reportKind).toBe('Quarterly (Q1 2026)');
        expect(report.periodLabel).toBe('January 2026 to March 2026');
        expect(report.sections.map(section => section.title)).toEqual(expect.arrayContaining([
            'Executive Summary of Verified Results',
            'Monthly Cash Breakdown and Period Total',
            'Previous-Period Comparison and Historical Cash Trends',
            'Complete Reconciliation Summary and Exception Classification',
            'Proposed Bank Reconciliation Statement - January 2026',
            'Proposed Bank Reconciliation Statement - February 2026',
            'Proposed Bank Reconciliation Statement - March 2026',
            'Schedule of All Screened Unusual Bank Records (9)',
            'Management Action and Review Schedule',
            'Historical Baseline Cash Outlook and Backtest',
            'Source Documents, Processing Evidence and Assurance Limitations',
        ]));
        const anomalies = report.sections.find(section => section.title.startsWith('Schedule of All Screened'))!;
        expect(anomalies.tables?.[0].rows).toHaveLength(9);
        expect(anomalies.tables?.[0].rows.some(row => row.includes('BANK-Q1-0101'))).toBe(true);
        const reconciliation = report.sections.find(section => section.title.startsWith('Complete Reconciliation'))!;
        expect(reconciliation.tables?.find(table => table.title.startsWith('Proposed correcting entries'))?.rows).toHaveLength(4);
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
