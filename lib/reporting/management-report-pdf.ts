import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { ManagementReport, ReportTable } from './management-report';

const PAGE_WIDTH = 841.89;
const PAGE_HEIGHT = 595.28;
const MARGIN = 38;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;
const TOP = PAGE_HEIGHT - 44;
const BOTTOM = 38;
const INK = rgb(0.035, 0.055, 0.12);
const MUTED = rgb(0.3, 0.34, 0.42);
const RULE = rgb(0.72, 0.75, 0.8);
const PALE = rgb(0.95, 0.96, 0.98);

function safeText(value: unknown): string {
    return String(value ?? '')
        .replaceAll('\u2212', '-')
        .replaceAll('\u2013', '-')
        .replaceAll('\u2014', '-')
        .replaceAll('\u2018', "'")
        .replaceAll('\u2019', "'")
        .replaceAll('\u201c', '"')
        .replaceAll('\u201d', '"')
        .replaceAll('\u2026', '...')
        .replaceAll('\u2022', '-')
        .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '?');
}

function wrap(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
    const lines: string[] = [];
    for (const paragraph of safeText(text).split(/\r?\n/)) {
        const words = paragraph.split(/\s+/).filter(Boolean);
        if (!words.length) { lines.push(''); continue; }
        let line = '';
        for (const word of words) {
            const candidate = line ? `${line} ${word}` : word;
            if (font.widthOfTextAtSize(candidate, size) <= maxWidth) { line = candidate; continue; }
            if (line) lines.push(line);
            if (font.widthOfTextAtSize(word, size) <= maxWidth) { line = word; continue; }
            let part = '';
            for (const character of word) {
                if (font.widthOfTextAtSize(part + character, size) <= maxWidth) part += character;
                else { if (part) lines.push(part); part = character; }
            }
            line = part;
        }
        if (line) lines.push(line);
    }
    return lines.length ? lines : [''];
}

function columnWeight(label: string): number {
    if (/explanation|evidence|result|rule|description|matter|recommended|source record/i.test(label)) return 2.2;
    if (/counterparty|disposition|outcome|measure|category|filename/i.test(label)) return 1.5;
    if (/amount|movement|adjusted|effect|cash|change/i.test(label)) return 1.25;
    if (/date|month|period|entry|reference|status|priority|owner|records|checks/i.test(label)) return 1;
    return 1.1;
}

class ReportPdf {
    private page!: PDFPage;
    private y = TOP;
    private pageNumber = 0;
    private readonly pages: PDFPage[] = [];

    constructor(
        private readonly pdf: PDFDocument,
        private readonly regular: PDFFont,
        private readonly bold: PDFFont,
        private readonly italic: PDFFont,
        private readonly report: ManagementReport,
    ) { this.addPage(); }

    private addPage() {
        this.page = this.pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
        this.pages.push(this.page);
        this.pageNumber++;
        this.y = TOP;
        this.page.drawText('FINGENCE FINANCE INTELLIGENCE', { x: MARGIN, y: PAGE_HEIGHT - 26, size: 7.2, font: this.bold, color: INK });
        const right = `${this.report.reportKind.toUpperCase()} | ${safeText(this.report.businessName).toUpperCase()}`;
        const rightWidth = this.regular.widthOfTextAtSize(right, 7.2);
        this.page.drawText(right, { x: PAGE_WIDTH - MARGIN - rightWidth, y: PAGE_HEIGHT - 26, size: 7.2, font: this.regular, color: MUTED });
        this.page.drawLine({ start: { x: MARGIN, y: PAGE_HEIGHT - 31 }, end: { x: PAGE_WIDTH - MARGIN, y: PAGE_HEIGHT - 31 }, thickness: 0.8, color: INK });
    }

    private ensure(height: number) {
        if (this.y - height < BOTTOM + 15) this.addPage();
    }

    cover() {
        this.page.drawText('FOR INTERNAL REVIEW', { x: MARGIN, y: this.y, size: 8, font: this.bold, color: INK });
        const generated = `Generated ${new Date(this.report.generatedAt).toLocaleString('en-GB', { timeZone: 'UTC', dateStyle: 'long', timeStyle: 'short' })} UTC`;
        this.page.drawText(generated, { x: PAGE_WIDTH - MARGIN - this.regular.widthOfTextAtSize(generated, 8), y: this.y, size: 8, font: this.regular, color: MUTED });
        this.y -= 42;
        const company = safeText(`${this.report.businessName} (${this.report.businessId})`).toUpperCase();
        this.page.drawText(company, { x: (PAGE_WIDTH - this.bold.widthOfTextAtSize(company, 12)) / 2, y: this.y, size: 12, font: this.bold, color: INK });
        this.y -= 46;
        const title = safeText(this.report.title).toUpperCase();
        const titleSize = 21;
        const titleLines = wrap(this.bold, title, titleSize, CONTENT_WIDTH);
        for (const line of titleLines) {
            this.page.drawText(line, { x: (PAGE_WIDTH - this.bold.widthOfTextAtSize(line, titleSize)) / 2, y: this.y, size: titleSize, font: this.bold, color: INK });
            this.y -= 26;
        }
        this.y -= 9;
        const subtitle = safeText(this.report.subtitle);
        this.page.drawText(subtitle, { x: (PAGE_WIDTH - this.italic.widthOfTextAtSize(subtitle, 10)) / 2, y: this.y, size: 10, font: this.italic, color: MUTED });
        this.y -= 34;
        const period = `${this.report.reportKind} | ${this.report.periodLabel} | Currency ${this.report.currency}`;
        this.page.drawText(period, { x: (PAGE_WIDTH - this.bold.widthOfTextAtSize(period, 11)) / 2, y: this.y, size: 11, font: this.bold, color: INK });
        this.y -= 45;
        this.page.drawRectangle({ x: MARGIN, y: this.y - 25, width: CONTENT_WIDTH, height: 40, borderColor: INK, borderWidth: 1.2, color: PALE });
        const classification = safeText(this.report.classification);
        this.page.drawText(classification, { x: (PAGE_WIDTH - this.bold.widthOfTextAtSize(classification, 10)) / 2, y: this.y - 1, size: 10, font: this.bold, color: INK });
        this.y -= 62;
        this.paragraph('This report is produced deterministically from the verified processing run. Optional AI commentary is excluded from the document and cannot change any amount, classification, reconciliation outcome, or source evidence.', { size: 9, align: 'center' });
        this.y -= 10;
        this.meta([
            ['Processing ID', this.report.processingId],
            ['Report basis', 'Verified bank statement, cash-account ledger, and accepted bank history'],
            ['Assurance status', 'Unaudited draft; human review required'],
        ]);
        this.addPage();
    }

    heading(text: string) {
        this.ensure(35);
        this.y -= 2;
        this.page.drawText(safeText(text), { x: MARGIN, y: this.y, size: 13, font: this.bold, color: INK });
        this.page.drawLine({ start: { x: MARGIN, y: this.y - 5 }, end: { x: PAGE_WIDTH - MARGIN, y: this.y - 5 }, thickness: 1.2, color: INK });
        this.y -= 22;
    }

    subheading(text: string) {
        this.ensure(24);
        this.page.drawText(safeText(text), { x: MARGIN, y: this.y, size: 9, font: this.bold, color: INK });
        this.y -= 15;
    }

    paragraph(text: string, options: { size?: number; align?: 'left' | 'center' } = {}) {
        const size = options.size ?? 8.2;
        const leading = size * 1.42;
        const lines = wrap(this.regular, text, size, CONTENT_WIDTH);
        this.ensure(lines.length * leading + 7);
        for (const line of lines) {
            const width = this.regular.widthOfTextAtSize(line, size);
            this.page.drawText(line, { x: options.align === 'center' ? (PAGE_WIDTH - width) / 2 : MARGIN, y: this.y, size, font: this.regular, color: INK });
            this.y -= leading;
        }
        this.y -= 5;
    }

    bullet(text: string) {
        const size = 7.8, leading = 10.8, indent = 12;
        const lines = wrap(this.regular, text, size, CONTENT_WIDTH - indent);
        this.ensure(lines.length * leading + 4);
        this.page.drawText('-', { x: MARGIN + 1, y: this.y, size, font: this.bold, color: INK });
        lines.forEach((line, index) => {
            this.page.drawText(line, { x: MARGIN + indent, y: this.y - index * leading, size, font: this.regular, color: INK });
        });
        this.y -= lines.length * leading + 3;
    }

    meta(rows: [string, string][]) {
        this.table({ title: 'Report control information', columns: ['Field', 'Value'], rows });
    }

    table(table: ReportTable) {
        if (!table.rows.length) {
            this.subheading(table.title);
            this.paragraph('No items to report.');
            return;
        }
        this.subheading(table.title);
        const weights = table.columns.map(columnWeight);
        const totalWeight = weights.reduce((sum, value) => sum + value, 0);
        const widths = weights.map(weight => CONTENT_WIDTH * weight / totalWeight);
        const fontSize = table.columns.length >= 8 ? 5.7 : table.columns.length >= 6 ? 6.2 : 7;
        const leading = fontSize * 1.35;
        const pad = 3;
        const drawHeader = () => {
            const lines = table.columns.map((column, index) => wrap(this.bold, column, fontSize, widths[index] - pad * 2));
            const height = Math.max(...lines.map(value => value.length)) * leading + pad * 2;
            this.ensure(height + 8);
            const topY = this.y;
            this.page.drawRectangle({ x: MARGIN, y: topY - height, width: CONTENT_WIDTH, height, color: PALE });
            let x = MARGIN;
            lines.forEach((cell, index) => {
                cell.forEach((line, lineIndex) => this.page.drawText(line, { x: x + pad, y: topY - pad - fontSize - lineIndex * leading, size: fontSize, font: this.bold, color: INK }));
                x += widths[index];
            });
            this.y = topY - height;
            this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: PAGE_WIDTH - MARGIN, y: this.y }, thickness: 1, color: INK });
        };
        drawHeader();
        table.rows.forEach((row, rowIndex) => {
            const cells = table.columns.map((_, index) => wrap(rowIndex === table.rows.length - 1 && /total/i.test(String(row[0])) ? this.bold : this.regular, safeText(row[index] ?? ''), fontSize, widths[index] - pad * 2));
            const height = Math.max(...cells.map(value => value.length)) * leading + pad * 2;
            if (this.y - height < BOTTOM + 15) { this.addPage(); this.subheading(`${table.title} (continued)`); drawHeader(); }
            const topY = this.y;
            let x = MARGIN;
            cells.forEach((cell, index) => {
                const font = rowIndex === table.rows.length - 1 && /total/i.test(String(row[0])) ? this.bold : this.regular;
                cell.forEach((line, lineIndex) => this.page.drawText(line, { x: x + pad, y: topY - pad - fontSize - lineIndex * leading, size: fontSize, font, color: INK }));
                x += widths[index];
            });
            this.y = topY - height;
            this.page.drawLine({ start: { x: MARGIN, y: this.y }, end: { x: PAGE_WIDTH - MARGIN, y: this.y }, thickness: 0.45, color: RULE });
        });
        this.y -= 9;
    }

    renderSections() {
        for (const section of this.report.sections) {
            this.heading(section.title);
            for (const paragraph of section.paragraphs ?? []) this.paragraph(paragraph);
            for (const table of section.tables ?? []) this.table(table);
            for (const bullet of section.bullets ?? []) this.bullet(bullet);
        }
    }

    finish() {
        this.pages.forEach((page, index) => {
            page.drawLine({ start: { x: MARGIN, y: 27 }, end: { x: PAGE_WIDTH - MARGIN, y: 27 }, thickness: 0.7, color: INK });
            page.drawText(`PROCESSING ${this.report.processingId.slice(0, 16).toUpperCase()}`, { x: MARGIN, y: 16, size: 6.4, font: this.regular, color: MUTED });
            const footer = `DRAFT | PAGE ${index + 1} OF ${this.pages.length}`;
            page.drawText(footer, { x: PAGE_WIDTH - MARGIN - this.bold.widthOfTextAtSize(footer, 6.4), y: 16, size: 6.4, font: this.bold, color: INK });
        });
    }
}

export async function renderManagementReportPdf(report: ManagementReport): Promise<Uint8Array> {
    const pdf = await PDFDocument.create();
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
    pdf.setTitle(`${report.title} - ${report.businessName}`);
    pdf.setAuthor('FinGence Finance Intelligence');
    pdf.setSubject(`${report.reportKind} - deterministic management reporting`);
    pdf.setKeywords(['FinGence', 'management report', 'reconciliation', 'unaudited', 'draft']);
    pdf.setCreationDate(new Date(report.generatedAt));
    const document = new ReportPdf(pdf, regular, bold, italic, report);
    document.cover();
    document.renderSections();
    document.finish();
    return pdf.save();
}
