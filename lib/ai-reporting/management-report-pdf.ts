import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import {
  createManagementReportPresentation,
  formatReportDate,
  formatReportMoney,
  formatReportMonth,
  formatReportPeriod,
  formatReportTimestamp,
} from "./report-presentation";
import type { LocalManagementReport, QuarterlyActivityComparison } from "./local-management-report";
import type { ProcessingReportSupplement } from "./processing-report-supplement";
import type { ValidatedFinancialExplanation } from "./financial-explanation-validation";

const PAGE_WIDTH = 595.28; // A4 width (pt)
const PAGE_HEIGHT = 841.89; // A4 height (pt)
const MARGIN_X = 42;
const MARGIN_TOP = 44;
const MARGIN_BOTTOM = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

const INK = rgb(0.067, 0.067, 0.067); // #111111
const MUTED = rgb(0.294, 0.333, 0.388); // #4b5563
const SUBTLE_BG = rgb(0.965, 0.973, 0.984); // #f6f8fb
const RULE_LIGHT = rgb(0.796, 0.835, 0.882); // #cbd5e1
const RULE_DOTTED = rgb(0.62, 0.65, 0.7);

function safeText(value: string | number | null | undefined): string {
  return String(value ?? "Not supplied")
    .replaceAll("\u2018", "'")
    .replaceAll("\u2019", "'")
    .replaceAll("\u201c", '"')
    .replaceAll("\u201d", '"')
    .replaceAll("\u2013", "-")
    .replaceAll("\u2014", "-")
    .replaceAll("\u2212", "-")
    .replaceAll("\u2026", "...")
    .replaceAll("\u2022", "-")
    .replaceAll("\u00b7", "|")
    .replace(/[^\x09\x0A\x0D\x20-\x7E]/g, " ");
}

function wrapLines(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  const safeMax = Math.max(20, maxWidth);
  for (const rawParagraph of safeText(text).split(/\r?\n/)) {
    const paragraph = rawParagraph.trim();
    if (!paragraph) {
      out.push("");
      continue;
    }
    let current = "";
    for (const word of paragraph.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= safeMax) {
        current = candidate;
        continue;
      }
      if (current) out.push(current);
      if (font.widthOfTextAtSize(word, size) <= safeMax) {
        current = word;
        continue;
      }
      let chunk = "";
      for (const ch of word) {
        const next = chunk + ch;
        if (font.widthOfTextAtSize(next, size) > safeMax && chunk) {
          out.push(chunk);
          chunk = ch;
        } else {
          chunk = next;
        }
      }
      current = chunk;
    }
    if (current) out.push(current);
  }
  return out.length ? out : [""];
}

export interface TableColumnSpec {
  header: string;
  widthRatio: number;
  align?: "left" | "right";
  boldBody?: boolean;
}

export interface TableRowSpec {
  cells: readonly string[];
  isTotal?: boolean;
  isSubtotal?: boolean;
  boldFirst?: boolean;
}

class HtmlStylePdfDocument {
  private page: PDFPage;
  private y = PAGE_HEIGHT - MARGIN_TOP;

  constructor(
    private readonly pdf: PDFDocument,
    readonly regular: PDFFont,
    readonly bold: PDFFont,
    readonly italic: PDFFont,
    private readonly runningLeft: string,
    private readonly runningRight: string,
    private readonly footerRef: string,
  ) {
    this.page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  }

  newPage(): void {
    this.page = this.pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    // Running header on continuation pages (pages 2+)
    const topY = PAGE_HEIGHT - 30;
    const leftText = safeText(this.runningLeft).toUpperCase();
    const rightText = safeText(this.runningRight);
    this.page.drawText(leftText, { x: MARGIN_X, y: topY, size: 6.8, font: this.bold, color: MUTED });
    const rightW = this.regular.widthOfTextAtSize(rightText, 6.8);
    this.page.drawText(rightText, { x: PAGE_WIDTH - MARGIN_X - rightW, y: topY, size: 6.8, font: this.regular, color: MUTED });
    this.page.drawLine({
      start: { x: MARGIN_X, y: topY - 5 },
      end: { x: PAGE_WIDTH - MARGIN_X, y: topY - 5 },
      thickness: 0.5,
      color: INK,
    });
    this.y = PAGE_HEIGHT - MARGIN_TOP - 10;
  }

  ensureSpace(requiredHeight: number): boolean {
    if (this.y - requiredHeight < MARGIN_BOTTOM) {
      this.newPage();
      return true;
    }
    return false;
  }

  /** Formal masthead matching the on-screen preview and HTML templates. */
  masthead(options: {
    releaseLeft: string;
    releaseRight: string;
    organization: string;
    title: string;
    subtitle: string;
    periodLine: string;
    currencyAndIdLine: string;
    statusBanner: string;
  }): void {
    const leftText = safeText(options.releaseLeft).toUpperCase();
    const rightText = safeText(options.releaseRight);
    this.page.drawText(leftText, { x: MARGIN_X, y: this.y, size: 7.2, font: this.bold, color: INK });
    const rightWidth = this.regular.widthOfTextAtSize(rightText, 7.2);
    this.page.drawText(rightText, { x: PAGE_WIDTH - MARGIN_X - rightWidth, y: this.y, size: 7.2, font: this.regular, color: INK });
    this.y -= 6;
    this.page.drawLine({ start: { x: MARGIN_X, y: this.y }, end: { x: PAGE_WIDTH - MARGIN_X, y: this.y }, thickness: 0.8, color: INK });

    this.y -= 18;
    this.centeredBlock(options.organization.toUpperCase(), this.bold, 8.8, 12, INK);
    this.y -= 6;
    this.centeredBlock(options.title.toUpperCase(), this.bold, 14, 18, INK, CONTENT_WIDTH - 20);
    this.y -= 5;
    this.centeredBlock(options.subtitle, this.italic, 8.6, 12.5, INK, CONTENT_WIDTH - 36);
    this.y -= 6;
    this.centeredBlock(options.periodLine, this.bold, 9, 12.5, INK);
    this.y -= 2;
    this.centeredBlock(options.currencyAndIdLine, this.regular, 7.8, 11, INK);
    this.y -= 12;

    // Double-ruled status banner
    this.page.drawLine({ start: { x: MARGIN_X, y: this.y }, end: { x: PAGE_WIDTH - MARGIN_X, y: this.y }, thickness: 1.5, color: INK });
    const statusLabel = safeText(options.statusBanner).toUpperCase();
    const statusWidth = this.bold.widthOfTextAtSize(statusLabel, 7.8);
    this.page.drawText(statusLabel, { x: (PAGE_WIDTH - statusWidth) / 2, y: this.y - 11, size: 7.8, font: this.bold, color: INK });
    this.y -= 16;
    this.page.drawLine({ start: { x: MARGIN_X, y: this.y }, end: { x: PAGE_WIDTH - MARGIN_X, y: this.y }, thickness: 1.5, color: INK });
    this.y -= 14;
  }

  private centeredBlock(text: string, font: PDFFont, size: number, leading: number, color = INK, maxWidth = CONTENT_WIDTH): void {
    const lines = wrapLines(text, font, size, maxWidth);
    this.ensureSpace(lines.length * leading);
    for (const line of lines) {
      const w = font.widthOfTextAtSize(line, size);
      this.page.drawText(line, { x: (PAGE_WIDTH - w) / 2, y: this.y, size, font, color });
      this.y -= leading;
    }
  }

  /** Section heading with orphan-heading protection (requires space for heading + initial content). */
  sectionHeading(title: string, pageBreakBefore = false): void {
    if (pageBreakBefore) this.newPage();
    else {
      this.y -= 6;
      this.ensureSpace(52);
    }
    const clean = safeText(title);
    const size = 9.8;
    const lines = wrapLines(clean, this.bold, size, CONTENT_WIDTH);
    for (const line of lines) {
      this.page.drawText(line, { x: MARGIN_X, y: this.y, size, font: this.bold, color: INK });
      const textW = Math.min(CONTENT_WIDTH, this.bold.widthOfTextAtSize(line, size));
      this.page.drawLine({ start: { x: MARGIN_X, y: this.y - 1.6 }, end: { x: MARGIN_X + textW, y: this.y - 1.6 }, thickness: 0.55, color: INK });
      this.y -= 13;
    }
    this.y += 8;
    this.page.drawLine({ start: { x: MARGIN_X, y: this.y }, end: { x: PAGE_WIDTH - MARGIN_X, y: this.y }, thickness: 0.8, color: INK });
    this.y -= 10;
  }

  subHeading(title: string): void {
    this.y -= 3;
    this.ensureSpace(36);
    const lines = wrapLines(title.toUpperCase(), this.bold, 8, CONTENT_WIDTH);
    for (const line of lines) {
      this.page.drawText(line, { x: MARGIN_X, y: this.y, size: 8, font: this.bold, color: INK });
      this.y -= 11;
    }
    this.y -= 1;
  }

  paragraph(text: string, options: { size?: number; leading?: number; font?: PDFFont; color?: ReturnType<typeof rgb>; spacingAfter?: number; indent?: number } = {}): void {
    const size = options.size ?? 8.1;
    const leading = options.leading ?? size * 1.46;
    const font = options.font ?? this.regular;
    const color = options.color ?? INK;
    const indent = options.indent ?? 0;
    const lines = wrapLines(text, font, size, CONTENT_WIDTH - indent);
    this.ensureSpace(Math.min(lines.length, 3) * leading + 5);
    for (const line of lines) {
      if (this.y - leading < MARGIN_BOTTOM) this.newPage();
      this.page.drawText(line, { x: MARGIN_X + indent, y: this.y, size, font, color });
      this.y -= leading;
    }
    this.y -= options.spacingAfter ?? 4.5;
  }

  leadParagraph(lead: string, rest: string, options: { size?: number; spacingAfter?: number; bullet?: boolean } = {}): void {
    const size = options.size ?? 8.6;
    const leading = size * 1.45;
    const indent = options.bullet ? 12 : 0;
    const combined = `${safeText(lead)} ${safeText(rest)}`.trim();
    const lines = wrapLines(combined, this.regular, size, CONTENT_WIDTH - indent);
    this.ensureSpace(Math.min(lines.length, 2) * leading + 4);
    if (options.bullet) {
      this.page.drawCircle({ x: MARGIN_X + 4, y: this.y + 2.8, size: 1.35, color: INK });
    }
    let remainingLead = safeText(lead);
    for (const line of lines) {
      if (this.y - leading < MARGIN_BOTTOM) this.newPage();
      if (remainingLead && line.startsWith(remainingLead)) {
        this.page.drawText(remainingLead, { x: MARGIN_X + indent, y: this.y, size, font: this.bold, color: INK });
        const after = line.slice(remainingLead.length);
        if (after) {
          const leadW = this.bold.widthOfTextAtSize(remainingLead, size);
          this.page.drawText(after, { x: MARGIN_X + indent + leadW, y: this.y, size, font: this.regular, color: INK });
        }
        remainingLead = "";
      } else if (remainingLead) {
        this.page.drawText(line, { x: MARGIN_X + indent, y: this.y, size, font: this.bold, color: INK });
        remainingLead = remainingLead.slice(line.length).trimStart();
      } else {
        this.page.drawText(line, { x: MARGIN_X + indent, y: this.y, size, font: this.regular, color: INK });
      }
      this.y -= leading;
    }
    this.y -= options.spacingAfter ?? 3;
  }

  bullet(text: string, size = 8.4): void {
    const leading = size * 1.44;
    const lines = wrapLines(text, this.regular, size, CONTENT_WIDTH - 12);
    this.ensureSpace(Math.min(lines.length, 2) * leading + 4);
    this.page.drawCircle({ x: MARGIN_X + 4, y: this.y + 2.7, size: 1.35, color: INK });
    for (const line of lines) {
      if (this.y - leading < MARGIN_BOTTOM) this.newPage();
      this.page.drawText(line, { x: MARGIN_X + 12, y: this.y, size, font: this.regular, color: INK });
      this.y -= leading;
    }
    this.y -= 2.5;
  }

  numberedList(items: readonly string[], size = 8.4): void {
    const leading = size * 1.44;
    items.forEach((item, idx) => {
      const lines = wrapLines(item, this.regular, size, CONTENT_WIDTH - 15);
      this.ensureSpace(Math.min(lines.length, 2) * leading + 4);
      this.page.drawText(`${idx + 1}.`, { x: MARGIN_X, y: this.y, size, font: this.bold, color: INK });
      for (const line of lines) {
        if (this.y - leading < MARGIN_BOTTOM) this.newPage();
        this.page.drawText(line, { x: MARGIN_X + 15, y: this.y, size, font: this.regular, color: INK });
        this.y -= leading;
      }
      this.y -= 2.5;
    });
  }

  borderedBox(title: string, linesText: readonly string[], thick = false): void {
    const padX = 8;
    const padY = 7;
    const innerW = CONTENT_WIDTH - padX * 2;
    const titleLines = wrapLines(title, this.bold, 8.6, innerW);
    const bodyLines = linesText.flatMap(t => wrapLines(t, this.regular, 8, innerW));
    const totalH = padY * 2 + titleLines.length * 11.8 + bodyLines.length * 11.2 + 2;
    this.ensureSpace(totalH + 6);
    const topY = this.y + 6;
    this.page.drawRectangle({
      x: MARGIN_X,
      y: topY - totalH,
      width: CONTENT_WIDTH,
      height: totalH,
      borderColor: INK,
      borderWidth: thick ? 1.3 : 0.75,
    });
    let cursorY = topY - padY - 6.5;
    for (const l of titleLines) {
      this.page.drawText(l, { x: MARGIN_X + padX, y: cursorY, size: 8.6, font: this.bold, color: INK });
      cursorY -= 11.8;
    }
    cursorY -= 1;
    for (const l of bodyLines) {
      this.page.drawText(l, { x: MARGIN_X + padX, y: cursorY, size: 8, font: this.regular, color: INK });
      cursorY -= 11.2;
    }
    this.y = topY - totalH - 9;
  }

  statBoxes(boxes: readonly { label: string; value: string; detail: string }[]): void {
    if (!boxes.length) return;
    const boxH = 44;
    this.ensureSpace(boxH + 8);
    const topY = this.y + 6;
    const colW = CONTENT_WIDTH / boxes.length;
    this.page.drawRectangle({
      x: MARGIN_X,
      y: topY - boxH,
      width: CONTENT_WIDTH,
      height: boxH,
      borderColor: INK,
      borderWidth: 0.8,
    });
    boxes.forEach((box, idx) => {
      const colX = MARGIN_X + idx * colW;
      if (idx > 0) {
        this.page.drawLine({ start: { x: colX, y: topY }, end: { x: colX, y: topY - boxH }, thickness: 0.6, color: INK });
      }
      const lblLines = wrapLines(box.label.toUpperCase(), this.regular, 6.5, colW - 10);
      this.page.drawText(lblLines[0] ?? "", { x: colX + 6, y: topY - 11, size: 6.5, font: this.regular, color: MUTED });
      const valSize = boxes.length > 4 ? 8.8 : 9.4;
      this.page.drawText(safeText(box.value), { x: colX + 6, y: topY - 24.5, size: valSize, font: this.bold, color: INK });
      const detLines = wrapLines(box.detail, this.regular, 6.6, colW - 10);
      this.page.drawText(detLines[0] ?? "", { x: colX + 6, y: topY - 36.5, size: 6.6, font: this.regular, color: MUTED });
    });
    this.y = topY - boxH - 9;
  }

  metaGrid(rows: readonly (readonly [string, string])[]): void {
    const labelW = 148;
    const valW = CONTENT_WIDTH - labelW - 10;
    const size = 8;
    const leading = 11;
    for (const [label, value] of rows) {
      const valLines = wrapLines(value, this.regular, size, valW);
      const rowH = Math.max(1, valLines.length) * leading + 4.5;
      this.ensureSpace(rowH + 2);
      this.page.drawText(safeText(label), { x: MARGIN_X, y: this.y, size, font: this.bold, color: INK });
      valLines.forEach((line, idx) => {
        const w = this.regular.widthOfTextAtSize(line, size);
        this.page.drawText(line, { x: PAGE_WIDTH - MARGIN_X - w, y: this.y - idx * leading, size, font: this.regular, color: INK });
      });
      this.y -= rowH - 3;
      this.page.drawLine({ start: { x: MARGIN_X, y: this.y }, end: { x: PAGE_WIDTH - MARGIN_X, y: this.y }, thickness: 0.4, color: RULE_DOTTED });
      this.y -= 5.5;
    }
    this.y -= 3;
  }

  /**
   * Ruled table with 1.4pt black header/total rules, subtle subtotal shading, #cbd5e1 row dividers,
   * multi-line cell wrapping, and automatic header repetition across page breaks.
   */
  table(columns: readonly TableColumnSpec[], rows: readonly TableRowSpec[], options: { maxWidth?: number; fontSize?: number } = {}): void {
    const tableW = options.maxWidth ?? CONTENT_WIDTH;
    const size = options.fontSize ?? 7.4;
    const leading = size * 1.36;
    const padX = 3.5;
    const ratioSum = columns.reduce((s, c) => s + c.widthRatio, 0) || 1;
    const colWidths = columns.map(c => (c.widthRatio / ratioSum) * tableW);

    const drawHeader = () => {
      const wrappedCols = columns.map((col, idx) => wrapLines(col.header, this.bold, size, colWidths[idx] - padX * 2));
      const maxLines = Math.max(...wrappedCols.map(l => l.length), 1);
      const headerH = maxLines * leading + 7.5;
      this.ensureSpace(headerH + 22);
      const topY = this.y + 6;
      this.page.drawLine({ start: { x: MARGIN_X, y: topY }, end: { x: MARGIN_X + tableW, y: topY }, thickness: 1.4, color: INK });
      let colX = MARGIN_X;
      columns.forEach((col, idx) => {
        wrappedCols[idx].forEach((line, lineIdx) => {
          const textW = this.bold.widthOfTextAtSize(line, size);
          const x = col.align === "right" ? colX + colWidths[idx] - padX - textW : colX + padX;
          this.page.drawText(line, { x, y: topY - 9.5 - lineIdx * leading, size, font: this.bold, color: INK });
        });
        colX += colWidths[idx];
      });
      const bottomY = topY - headerH;
      this.page.drawLine({ start: { x: MARGIN_X, y: bottomY }, end: { x: MARGIN_X + tableW, y: bottomY }, thickness: 1.4, color: INK });
      this.y = bottomY - 8.5;
    };

    drawHeader();

    for (const row of rows) {
      const wrappedCells = columns.map((col, idx) => {
        const useBold = Boolean(row.isTotal || row.isSubtotal || col.boldBody || (idx === 0 && row.boldFirst));
        const font = useBold ? this.bold : this.regular;
        return { lines: wrapLines(row.cells[idx] ?? "", font, size, colWidths[idx] - padX * 2), font };
      });
      const maxLines = Math.max(...wrappedCells.map(c => c.lines.length), 1);
      const rowH = maxLines * leading + 6.5;

      if (this.y - rowH < MARGIN_BOTTOM) {
        this.newPage();
        drawHeader();
      }

      const rowTopY = this.y + 5.5;
      const bottomY = rowTopY - rowH;

      if (row.isSubtotal) {
        this.page.drawRectangle({ x: MARGIN_X, y: bottomY, width: tableW, height: rowH, color: SUBTLE_BG });
      }
      if (row.isTotal) {
        this.page.drawLine({ start: { x: MARGIN_X, y: rowTopY }, end: { x: MARGIN_X + tableW, y: rowTopY }, thickness: 1.2, color: INK });
      }

      let colX = MARGIN_X;
      columns.forEach((col, idx) => {
        const { lines, font } = wrappedCells[idx];
        lines.forEach((line, lineIdx) => {
          const textW = font.widthOfTextAtSize(line, size);
          const x = col.align === "right" ? colX + colWidths[idx] - padX - textW : colX + padX;
          this.page.drawText(line, { x, y: this.y - lineIdx * leading, size, font, color: INK });
        });
        colX += colWidths[idx];
      });

      this.page.drawLine({
        start: { x: MARGIN_X, y: bottomY },
        end: { x: MARGIN_X + tableW, y: bottomY },
        thickness: row.isTotal ? 1.4 : row.isSubtotal ? 0.8 : 0.45,
        color: row.isTotal || row.isSubtotal ? INK : RULE_LIGHT,
      });
      this.y = bottomY - 8.5;
    }
    this.y -= 3;
  }

  finish(): void {
    const pages = this.pdf.getPages();
    const footerY = 24;
    const lineY = 34;
    pages.forEach((page, idx) => {
      page.drawLine({ start: { x: MARGIN_X, y: lineY }, end: { x: PAGE_WIDTH - MARGIN_X, y: lineY }, thickness: 0.7, color: INK });
      const left = "FINGENCE FINANCE INTELLIGENCE";
      const mid = safeText(this.footerRef).toUpperCase();
      const right = `DRAFT | PAGE ${idx + 1} OF ${pages.length}`;
      page.drawText(left, { x: MARGIN_X, y: footerY, size: 6.8, font: this.regular, color: MUTED });
      const midW = this.regular.widthOfTextAtSize(mid, 6.8);
      page.drawText(mid, { x: (PAGE_WIDTH - midW) / 2, y: footerY, size: 6.8, font: this.regular, color: MUTED });
      const rightW = this.bold.widthOfTextAtSize(right, 6.8);
      page.drawText(right, { x: PAGE_WIDTH - MARGIN_X - rightW, y: footerY, size: 6.8, font: this.bold, color: INK });
    });
  }
}

const MATCHER_LABELS: Readonly<Record<string, string>> = {
  MATCH_EXACT: "Exact match (same date, reference & amount)",
  MATCH_DATE_SHIFT: "Posting-date shift match (within clearing window)",
  BANK_ONLY: "Bank statement only (no direct ledger match)",
  LEDGER_ONLY: "General ledger only (not yet on bank statement)",
  AMOUNT_MISMATCH_REVIEW: "Amount mismatch between bank and ledger",
  AMBIGUOUS_DUPLICATE_LEDGER: "Duplicate ledger posting candidate",
  REFERENCE_MISMATCH_REVIEW: "Reference difference (exact date & amount)",
};

function renderCompleteSupplementBody(doc: HtmlStylePdfDocument, s: ProcessingReportSupplement): void {
  const cur = s.currency;
  const c = s.cashAndReconciliationSummary;
  const totalMatcherRecords = Object.values(s.reconciliation.matcherCounts).reduce((a, b) => a + b, 0) || 1;

  // 1. Executive Summary
  doc.sectionHeading("Executive Summary of Verified Cash and Reconciliation Results");
  for (const para of s.executiveSummary) {
    doc.paragraph(para, { size: 8.1, spacingAfter: 4.5 });
  }

  // 2. Cash Movement & Reconciliation Position Summary
  doc.sectionHeading("Cash Movement and Reconciliation Position Summary");
  doc.statBoxes([
    { label: "Bank cash in", value: formatReportMoney(cur, c.cashIn), detail: `${c.cashInRows} verified bank receipts` },
    { label: "Bank cash out", value: formatReportMoney(cur, c.cashOut), detail: `${c.cashOutRows} verified bank payments` },
    { label: "Net cash movement", value: formatReportMoney(cur, c.netCashMovement), detail: "Cash in less cash out" },
  ]);
  doc.table(
    [
      { header: "Cash / reconciliation measure", widthRatio: 0.36 },
      { header: "Basis and scope", widthRatio: 0.4 },
      { header: `Verified amount (${cur})`, widthRatio: 0.24, align: "right" },
    ],
    [
      { cells: ["Bank cash in (receipts)", `${c.cashInRows} bank statement credit rows`, formatReportMoney(cur, c.cashIn)], boldFirst: true },
      { cells: ["Bank cash out (payments)", `${c.cashOutRows} bank statement debit rows`, formatReportMoney(cur, c.cashOut)], boldFirst: true },
      { cells: ["Net bank cash movement", "Cash in minus cash out", formatReportMoney(cur, c.netCashMovement)], isSubtotal: true },
      { cells: ["Unadjusted bank movement", "Reconciliation period bank cash total", formatReportMoney(cur, c.bankMovement)] },
      { cells: ["Unadjusted general ledger movement", "Cash-account general ledger total", formatReportMoney(cur, c.ledgerMovement)] },
      { cells: ["Difference before reconciliation", "Unadjusted bank minus unadjusted ledger", formatReportMoney(cur, c.differenceBeforeReconciliation)], isSubtotal: true },
      { cells: ["Adjusted bank movement", "After bank-side timing items", formatReportMoney(cur, c.adjustedBankMovement)] },
      { cells: ["Adjusted general ledger movement", "After proposed ledger-side adjustments", formatReportMoney(cur, c.adjustedLedgerMovement)] },
      { cells: ["Adjusted difference afterward (unexplained)", "Adjusted bank minus adjusted ledger", formatReportMoney(cur, c.adjustedDifferenceAfterward)], isTotal: true },
    ],
  );
  doc.leadParagraph(
    "Boundary note:",
    "Bank cash movements record cash receipts and payments only; they do not establish accrual revenue, operating expenses, profit, or statutory cash-flow classifications.",
    { size: 7.8 },
  );

  // 3. Monthly Breakdown & Period/Quarterly Total
  if (s.monthlyBreakdown.length > 1) {
    doc.sectionHeading(
      s.periodKind === "QUARTERLY"
        ? "Monthly Cash Breakdown and Quarterly Total"
        : "Monthly Cash Breakdown and Period Total",
    );
    doc.table(
      [
        { header: "Month", widthRatio: 0.22 },
        { header: "Receipts", widthRatio: 0.1, align: "right" },
        { header: "Cash in", widthRatio: 0.19, align: "right" },
        { header: "Payments", widthRatio: 0.1, align: "right" },
        { header: "Cash out", widthRatio: 0.19, align: "right" },
        { header: "Net movement", widthRatio: 0.2, align: "right", boldBody: true },
      ],
      [
        ...s.monthlyBreakdown.map(m => ({
          cells: [
            m.label,
            String(m.creditRows),
            formatReportMoney(cur, m.credits),
            String(m.debitRows),
            formatReportMoney(cur, m.debits),
            formatReportMoney(cur, m.net),
          ],
        })),
        {
          isTotal: true,
          cells: [
            s.periodKind === "QUARTERLY" ? "Quarterly total" : "Period total",
            String(c.cashInRows),
            formatReportMoney(cur, c.cashIn),
            String(c.cashOutRows),
            formatReportMoney(cur, c.cashOut),
            formatReportMoney(cur, c.netCashMovement),
          ],
        },
      ],
    );
  }

  // 4. Previous-Period Comparison & Historical Cash Trends
  if (s.priorPeriodComparison || s.historicalTrends.length > 1) {
    doc.sectionHeading("Previous-Period Comparison and Historical Cash Trends");
    if (s.priorPeriodComparison) {
      doc.subHeading(`Equal-Length Period Comparison (${s.priorPeriodComparison.currentLabel} vs ${s.priorPeriodComparison.priorLabel})`);
      doc.table(
        [
          { header: "Measure", widthRatio: 0.34 },
          { header: s.priorPeriodComparison.currentLabel, widthRatio: 0.19, align: "right", boldBody: true },
          { header: s.priorPeriodComparison.priorLabel, widthRatio: 0.19, align: "right" },
          { header: "Change", widthRatio: 0.16, align: "right" },
          { header: "% Change", widthRatio: 0.12, align: "right" },
        ],
        s.priorPeriodComparison.rows.map(r => ({
          cells: [r.measure, r.currentValue, r.priorValue, r.changeValue, r.changePercent],
        })),
      );
    } else {
      doc.paragraph("A complete preceding period of equal length is not present in the supplied bank history, so no prior-period variance is manufactured.", { size: 8.2 });
    }

    if (s.historicalTrends.length > 1) {
      doc.subHeading(`Available Historical Monthly Cash Trend (${s.historicalTrends.length} Verified Months)`);
      doc.table(
        [
          { header: "Month", widthRatio: 0.22 },
          { header: "Receipts", widthRatio: 0.1, align: "right" },
          { header: "Cash in", widthRatio: 0.19, align: "right" },
          { header: "Payments", widthRatio: 0.1, align: "right" },
          { header: "Cash out", widthRatio: 0.19, align: "right" },
          { header: "Net movement", widthRatio: 0.2, align: "right", boldBody: true },
        ],
        s.historicalTrends.map(m => ({
          cells: [
            m.label,
            String(m.creditRows),
            formatReportMoney(cur, m.credits),
            String(m.debitRows),
            formatReportMoney(cur, m.debits),
            formatReportMoney(cur, m.net),
          ],
        })),
        { fontSize: 7.5 },
      );
    }
  }

  // 5. Complete Reconciliation Summary & Three-Way Exception Separation
  doc.sectionHeading("Complete Reconciliation Summary and Exception Classification");
  doc.leadParagraph("Resolution summary:", s.reconciliation.summary, { size: 8.4 });
  doc.statBoxes([
    { label: "Direct matches", value: String(s.reconciliation.matched), detail: "Exact + date shift" },
    { label: "Cross-date", value: String(s.reconciliation.matchedLateOrAmount), detail: "Matched late/amount" },
    { label: "Timing cleared", value: String(s.reconciliation.timingCleared), detail: "Settled across period" },
    { label: "Timing open", value: String(s.reconciliation.timingOpen), detail: "Next statement" },
    { label: "Entries prepared", value: String(s.reconciliation.entriesPrepared), detail: "Review required" },
    { label: "Unexplained", value: String(s.reconciliation.unexplainedCount), detail: "Open variance" },
  ]);

  doc.subHeading("Initial Matcher Categories (Before Cross-Date & Rule Resolution)");
  doc.table(
    [
      { header: "Matcher category", widthRatio: 0.66 },
      { header: "Records", widthRatio: 0.17, align: "right", boldBody: true },
      { header: "Share", widthRatio: 0.17, align: "right" },
    ],
    Object.entries(s.reconciliation.matcherCounts).map(([status, cnt]) => ({
      cells: [
        MATCHER_LABELS[status] ?? status,
        String(cnt),
        `${((cnt / totalMatcherRecords) * 100).toFixed(1)}%`,
      ],
    })),
  );

  doc.subHeading(`Part A - Resolved Exceptions (Cross-Date Matches & Timing Differences: ${s.resolvedExceptions.length})`);
  if (s.resolvedExceptions.length) {
    doc.table(
      [
        { header: "Date", widthRatio: 0.12 },
        { header: "Reference", widthRatio: 0.14 },
        { header: "Description", widthRatio: 0.2 },
        { header: "Category", widthRatio: 0.15 },
        { header: "Amount", widthRatio: 0.13, align: "right", boldBody: true },
        { header: "Linked counter-record", widthRatio: 0.13 },
        { header: "Resolution", widthRatio: 0.13 },
      ],
      s.resolvedExceptions.map(item => ({
        cells: [
          formatReportDate(item.date),
          item.reference,
          item.description,
          item.categoryLabel,
          formatReportMoney(cur, item.amount),
          item.linkedRecord,
          item.resolutionLabel,
        ],
      })),
      { fontSize: 7.1 },
    );
  } else {
    doc.paragraph("No cross-date or timing exception items arose in this period.", { size: 8 });
  }

  doc.subHeading(`Part B - Proposed Ledger Correcting Entries (Prepared for Review, Not Posted: ${s.proposedCorrections.length})`);
  doc.paragraph("Human accounting approval is required before posting any proposed journal entry to the general ledger.", { size: 7.8 });
  if (s.proposedCorrections.length) {
    doc.table(
      [
        { header: "Entry ID", widthRatio: 0.11, boldBody: true },
        { header: "Date", widthRatio: 0.12 },
        { header: "Category & description", widthRatio: 0.25 },
        { header: "Debit account", widthRatio: 0.15 },
        { header: "Credit account", widthRatio: 0.15 },
        { header: "Amount", widthRatio: 0.12, align: "right", boldBody: true },
        { header: "Source IDs", widthRatio: 0.1 },
      ],
      s.proposedCorrections.map(e => ({
        cells: [
          e.id,
          formatReportDate(e.date),
          `${e.categoryLabel}: ${e.description}`,
          e.debitAccount,
          e.creditAccount,
          formatReportMoney(cur, e.amount),
          e.sourceRecordIds.join(", "),
        ],
      })),
      { fontSize: 7.1 },
    );
  } else {
    doc.paragraph("No proposed ledger correcting entries were required for this period.", { size: 8 });
  }

  doc.subHeading(`Part C - Unresolved Matters Requiring Investigation (${s.unresolvedMatters.length})`);
  if (s.unresolvedMatters.length) {
    doc.table(
      [
        { header: "Category", widthRatio: 0.14, boldBody: true },
        { header: "Date / Period", widthRatio: 0.12 },
        { header: "Reference", widthRatio: 0.14 },
        { header: "Description", widthRatio: 0.22 },
        { header: "Amount", widthRatio: 0.13, align: "right", boldBody: true },
        { header: "Reason & status", widthRatio: 0.25 },
      ],
      s.unresolvedMatters.map(u => ({
        cells: [
          u.kind.replaceAll("_", " "),
          u.dateOrPeriod,
          u.reference,
          u.description,
          u.amount,
          `${u.reason} (${u.status})`,
        ],
      })),
      { fontSize: 7.1 },
    );
  } else {
    doc.borderedBox("Zero unresolved matters", [
      `Every reconciliation difference was explained by stated rules (${formatReportMoney(cur, c.adjustedDifferenceAfterward)} unexplained) and every unusual bank record was independently corroborated against the general ledger.`,
    ]);
  }

  // 6. Proposed Bank Reconciliation Statement for Each Included Month
  for (const st of s.statements) {
    doc.sectionHeading(`Proposed Bank Reconciliation Statement - ${formatReportMonth(st.period)}`);
    doc.paragraph("Reconciles raw period cash movement to adjusted movement. Proposed adjustments and entries are not posted automatically.", { size: 7.9 });
    doc.table(
      [
        { header: "Unadjusted bank", widthRatio: 0.2 },
        { header: "Adjusted bank", widthRatio: 0.2, align: "right", boldBody: true },
        { header: "Unadjusted ledger", widthRatio: 0.2, align: "right" },
        { header: "Adjusted ledger", widthRatio: 0.2, align: "right", boldBody: true },
        { header: "Adjusted unexplained diff", widthRatio: 0.2, align: "right", boldBody: true },
      ],
      [
        {
          cells: [
            formatReportMoney(st.currency, st.bankMovement),
            formatReportMoney(st.currency, st.adjustedBank),
            formatReportMoney(st.currency, st.ledgerMovement),
            formatReportMoney(st.currency, st.adjustedLedger),
            formatReportMoney(st.currency, st.unexplained),
          ],
        },
      ],
    );
    if (st.items.length) {
      doc.table(
        [
          { header: "Reconciling item", widthRatio: 0.21 },
          { header: "Date & reference", widthRatio: 0.19 },
          { header: "Description", widthRatio: 0.22 },
          { header: "Adjustment", widthRatio: 0.15, align: "right", boldBody: true },
          { header: "Rule applied", widthRatio: 0.23 },
        ],
        st.items.map(item => ({
          cells: [
            `${item.categoryLabel} (${item.side === "NONE" ? "ref only" : `${item.side.toLowerCase()} side`})`,
            `${item.date ? formatReportDate(item.date) : "Not supplied"} | ${item.reference || "No reference"}`,
            item.description || "No description",
            formatReportMoney(st.currency, item.adjustment),
            `${item.rule}${item.note ? ` ${item.note}` : ""}`,
          ],
        })),
        { fontSize: 7.1 },
      );
    } else {
      doc.paragraph("No reconciliation exception item was required for this month.", { size: 8 });
    }
    for (const check of st.checks) {
      doc.leadParagraph(`${check.passed ? "Identity verified" : "Check failed"} - ${check.label}:`, check.detail, { size: 7.8, bullet: true });
    }
  }

  // 7. Detailed Schedule of EVERY Screened Unusual Record
  doc.sectionHeading(
    `Schedule of All Screened Unusual Bank Records (${s.anomalies.candidates} Total: ${s.anomalies.corroborated} Corroborated, ${s.anomalies.flagged} Open)`,
  );
  doc.paragraph(
    `${s.anomalies.summary} Every bank record flagged by FinGence's rule detector is itemized below together with its proposed treatment and current verification status. A rule flag is a prompt for inspection, never a conclusion of fraud or error.`,
    { size: 8.1 },
  );
  if (s.anomalies.allItems.length) {
    doc.table(
      [
        { header: "Date & ID", widthRatio: 0.12 },
        { header: "Reference", widthRatio: 0.11 },
        { header: "Counterparty & description", widthRatio: 0.19 },
        { header: "Amount", widthRatio: 0.13, align: "right", boldBody: true },
        { header: "Reason flagged", widthRatio: 0.16 },
        { header: "Proposed treatment", widthRatio: 0.16 },
        { header: "Current status", widthRatio: 0.13, boldBody: true },
      ],
      s.anomalies.allItems.map(item => ({
        cells: [
          `${formatReportDate(item.date)}\n${item.recordId}`,
          item.reference,
          `${item.counterparty}: ${item.description}`,
          `${item.direction === "Debit" ? "Out " : "In "}${formatReportMoney(item.currency, item.amount)}`,
          `${item.reasonFlagged} - ${item.rationale}`,
          item.proposedTreatment,
          item.currentStatus,
        ],
      })),
      { fontSize: 6.9 },
    );
  } else {
    doc.paragraph("No unusual bank records were identified by the screening rules in this period.", { size: 8.2 });
  }

  // 8. Management Action Table
  doc.sectionHeading("Management Action and Review Schedule");
  doc.table(
    [
      { header: "Priority", widthRatio: 0.1, boldBody: true },
      { header: "Control area", widthRatio: 0.18, boldBody: true },
      { header: "Identified matter", widthRatio: 0.24 },
      { header: "Suggested owner", widthRatio: 0.16 },
      { header: "Recommended action", widthRatio: 0.32 },
    ],
    s.managementActions.map(act => ({
      cells: [act.priority, act.area, act.matter, act.owner, act.recommendedAction],
    })),
    { fontSize: 7.3 },
  );

  // 9. Historical Baseline Cash Outlook, Backtest & Assumptions
  doc.sectionHeading("Historical Baseline Cash Outlook, Backtest and Assumptions");
  if (s.forecast.status === "AVAILABLE") {
    doc.leadParagraph(`Baseline projection for ${formatReportMonth(s.forecast.period)}:`, `Computed from ${s.forecast.basis}.`, { size: 8.3 });
    doc.statBoxes([
      { label: "Baseline cash in", value: formatReportMoney(cur, s.forecast.credits), detail: "6-month trailing receipts mean" },
      { label: "Baseline cash out", value: formatReportMoney(cur, s.forecast.debits), detail: "6-month trailing payments mean" },
      { label: "Baseline net movement", value: formatReportMoney(cur, s.forecast.net), detail: "Baseline cash in less cash out" },
    ]);
    if (s.forecast.backtest.length) {
      doc.table(
        [
          { header: "Evaluated series", widthRatio: 0.32 },
          { header: "6-Month Mean WAPE", widthRatio: 0.17, align: "right", boldBody: true },
          { header: "6-Month Mean MAE", widthRatio: 0.2, align: "right" },
          { header: "Last-Month Naive WAPE", widthRatio: 0.17, align: "right" },
          { header: "Window", widthRatio: 0.14, align: "right" },
        ],
        s.forecast.backtest.map(b => ({
          cells: [b.metricLabel, b.wape6m, b.mae6m, b.wape1m, `${b.tests} months`],
        })),
      );
    }
    doc.subHeading("Key Baseline Assumptions");
    for (const a of s.forecast.assumptions) doc.bullet(a, 7.9);
    doc.subHeading("Baseline Outlook Limitations");
    for (const l of s.forecast.forecastLimitations) doc.bullet(l, 7.9);
  } else {
    doc.borderedBox("Historical cash baseline unavailable", [s.forecast.detail]);
  }

  // 10. Source Filenames & SHA-256 Fingerprints
  doc.sectionHeading("Source Documents and SHA-256 Fingerprints");
  if (s.confidence.status === "MEASURED") {
    doc.statBoxes([
      {
        label: "Processing confidence",
        value: `${s.confidence.percent}%`,
        detail: s.confidence.band === "HIGH" ? "High" : s.confidence.band === "CHECK" ? "Check advised" : "Low",
      },
      {
        label: "Records accounted for",
        value: `${s.confidence.counted} / ${s.confidence.records}`,
        detail: "Read reliably, checked and explained",
      },
      {
        label: "Deterministic checks",
        value: `${s.confidence.checks.passed} / ${s.confidence.checks.total}`,
        detail: `Processing ${s.processingId.slice(0, 14)}`,
      },
    ]);
  }
  doc.table(
    [
      { header: "Source role", widthRatio: 0.16, boldBody: true },
      { header: "Filename", widthRatio: 0.25 },
      { header: "Period", widthRatio: 0.14 },
      { header: "Volume", widthRatio: 0.14 },
      { header: "SHA-256 cryptographic fingerprint", widthRatio: 0.31 },
    ],
    s.sourceDocuments.map(src => ({
      cells: [src.role, src.name, src.period, src.recordCount, src.sha256],
    })),
    { fontSize: 7.1 },
  );

  // 11. Methodology, Key Definitions & Operating Limitations
  doc.sectionHeading("Methodology, Key Definitions and Operating Limitations");
  for (const item of s.methodologyAndDefinitions) {
    doc.leadParagraph(`${item.term}:`, item.definition, { size: 8, spacingAfter: 3.5 });
  }
  doc.subHeading("Operating and Assurance Limitations");
  for (const limit of s.limitations) doc.bullet(limit, 7.9);
  doc.bullet("This document is an Unaudited Management Cash Activity and Reconciliation Report prepared for internal review only; it is not an audited or statutory financial statement.", 7.9);
  doc.bullet("Optional AI management commentary on the Reports page is kept strictly outside this PDF and cannot approve or alter any figure.", 7.9);
}

function movementVerb(value: string): "increased" | "decreased" | "was unchanged" {
  if (value.startsWith("-")) return "decreased";
  if (/^0(?:\.0+)?$/.test(value)) return "was unchanged";
  return "increased";
}

function comparisonMoney(item: QuarterlyActivityComparison, value: string): string {
  return item.currency ? formatReportMoney(item.currency, value) : value;
}

function quarterlyComparisonSentence(item: QuarterlyActivityComparison): string {
  const verb = movementVerb(item.absoluteChange);
  if (verb === "was unchanged") return `${item.label} was unchanged compared with the comparison period.`;
  const absAmount = comparisonMoney(item, item.absoluteChange.replace(/^-/, ""));
  const pct = item.percentageChange === null ? "" : ` (${item.percentageChange.replace(/^-/, "")}%)`;
  return `${item.label} ${verb} by ${absAmount}${pct} compared with the comparison period.`;
}

function quarterlyChangeCell(item: QuarterlyActivityComparison): string {
  const verb = movementVerb(item.absoluteChange);
  if (verb === "was unchanged") return "No change";
  const exact = comparisonMoney(item, item.absoluteChange.replace(/^-/, ""));
  const pct = item.percentageChange === null
    ? item.percentageUnavailableReason ?? "Percentage unavailable"
    : `${item.percentageChange.startsWith("-") ? "" : "+"}${item.percentageChange}%`;
  return `${verb === "increased" ? "+" : "-"}${exact} (${pct})`;
}

function renderQuarterlyReportBody(
  doc: HtmlStylePdfDocument,
  report: LocalManagementReport,
  processingSupplement: ProcessingReportSupplement | null,
): void {
  const activity = report.quarterlyActivity!;
  const { current, comparison, comparisons } = activity;

  doc.masthead({
    releaseLeft: `Quarterly Report (${current.period.label}) | Unaudited, for internal management review`,
    releaseRight: `Generated ${formatReportTimestamp(report.generatedAt, report.reportingPeriod.timezone)}${processingSupplement ? ` | Processing ${processingSupplement.processingId.slice(0, 12)}` : ""}`,
    organization: `${activity.business.displayName} (${activity.business.identifier})`,
    title: processingSupplement ? processingSupplement.reportTitle : report.title,
    subtitle: processingSupplement
      ? `Quarterly Report (${current.period.label}): Verified bank cash activity, general ledger reconciliation, unusual-record review, and baseline outlook (not a statutory financial statement)`
      : report.subtitle,
    periodLine: `Quarter ended ${formatReportDate(current.period.endDate)} (${formatReportPeriod(current.period.startDate, current.period.endDate)})`,
    currencyAndIdLine: `Currency: ${current.currency}${processingSupplement ? ` | Processing ID: ${processingSupplement.processingId}` : ""}`,
    statusBanner: "Draft",
  });

  if (processingSupplement) {
    renderCompleteSupplementBody(doc, processingSupplement);

    doc.sectionHeading("Independent C1 Source Check");
    doc.paragraph(
      `Independent row-by-row re-verification of ${report.dataset.sourceFile} through FinGence's C1 ingestion contract confirming exact source totals and cryptographic integrity.`,
      { size: 7.9 },
    );
    doc.table(
      [
        { header: "C1 verification check", widthRatio: 0.34 },
        { header: "Scope / basis", widthRatio: 0.36 },
        { header: "Verified result", widthRatio: 0.3, align: "right", boldBody: true },
      ],
      [
        {
          cells: [
            "Accepted & included bank records",
            `Entity ${activity.business.identifier} (${activity.calculation.warningPolicy} warning policy)`,
            `${current.includedTransactionCount} / ${current.acceptedTransactionCount} rows`,
          ],
        },
        {
          cells: [
            "C1 directional bank credits / debits",
            `${current.period.label} raw bank statement fields`,
            `${formatReportMoney(current.currency, current.bankCredits)} / ${formatReportMoney(current.currency, current.bankDebits)}`,
          ],
        },
        {
          cells: [
            "Source warnings & statistical outliers",
            "C1 import warnings and magnitude outliers",
            `${current.includedWarningCount} warning(s), ${current.statisticalFlagCount} flag(s)`,
          ],
        },
        {
          isTotal: true,
          cells: [
            "C1 structural precheck & SHA-256 match",
            "Matches active processing bank source",
            report.structuralPrecheck,
          ],
        },
      ],
    );

    doc.sectionHeading("Technical Appendix: Report Controls and Pipeline Verification");
    doc.metaGrid([
      ["Report classification", "Quarterly Report: Unaudited Management Cash Activity and Reconciliation Report"],
      ["Business identifier", `${activity.business.displayName} (${activity.business.identifier})`],
      ["Processing ID", processingSupplement.processingId],
      ["Primary C1 source file", `${report.dataset.sourceFile} (${report.dataset.sourceSheet ?? "CSV"})`],
      ["Bank source SHA-256", report.dataset.fileSha256],
      ["C1 producer batch", report.dataset.ingestionBatchId],
      ["Evidence snapshot", report.evidenceBundle.snapshot.snapshotId],
      ["Automated pipeline stages", `${processingSupplement.stageEvidence.filter(st => st.decision === "AUTO_ACCEPTED").length} / ${processingSupplement.stageEvidence.length} stages accepted`],
      ["Structural precheck", report.structuralPrecheck],
      ["Publication authorized", String(report.publicationAuthorized)],
    ]);
    return;
  }

  doc.sectionHeading("Independent C1 Quarterly Source Verification Schedule");
  doc.paragraph(
    `Independent C1 ingestion checked ${current.acceptedTransactionCount} bank transaction records for ${activity.business.displayName} from ${formatReportPeriod(current.period.startDate, current.period.endDate)} (${current.includedTransactionCount} included under the ${activity.calculation.warningPolicy} warning policy; ${current.statisticalFlagCount} statistical amount outliers noted).`,
    { size: 8.3 },
  );
  doc.table(
    [
      { header: "C1 directional source measure", widthRatio: 0.62 },
      { header: current.period.label, widthRatio: 0.38, align: "right", boldBody: true },
    ],
    [
      { cells: ["Recorded bank credits", formatReportMoney(current.currency, current.bankCredits)] },
      { cells: ["Recorded bank debits", formatReportMoney(current.currency, current.bankDebits)] },
      { cells: ["Accepted transactions (C1)", String(current.acceptedTransactionCount)] },
      { cells: ["Included transactions", String(current.includedTransactionCount)] },
      { cells: ["Included warnings", String(current.includedWarningCount)] },
      { cells: ["C1 statistical review flags", String(current.statisticalFlagCount)] },
      { cells: ["Monetary basis", current.monetaryBasis] },
    ],
    { maxWidth: CONTENT_WIDTH * 0.78 },
  );

  if (comparison) {
    doc.subHeading("C1 Directional Quarterly Comparison");
    doc.table(
      [
        { header: "Directional measure", widthRatio: 0.36 },
        { header: current.period.label, widthRatio: 0.21, align: "right", boldBody: true },
        { header: comparison.period.label, widthRatio: 0.21, align: "right" },
        { header: "Change", widthRatio: 0.22, align: "right" },
      ],
      comparisons.map(item => ({
        cells: [
          item.label,
          comparisonMoney(item, item.currentExactValue),
          comparisonMoney(item, item.comparisonExactValue),
          quarterlyChangeCell(item),
        ],
      })),
    );
    for (const item of comparisons) doc.bullet(quarterlyComparisonSentence(item), 8);
  }

  if (report.anomalies.length > 0) {
    doc.subHeading(`C1 Statistical Amount Outlier Schedule (${report.anomalies.length})`);
    doc.table(
      [
        { header: "Row", widthRatio: 0.1 },
        { header: "Date", widthRatio: 0.16 },
        { header: "Reference", widthRatio: 0.16 },
        { header: "Magnitude", widthRatio: 0.18, align: "right", boldBody: true },
        { header: "Statistical basis", widthRatio: 0.4 },
      ],
      report.anomalies.slice(0, 15).map(f => ({
        cells: [
          `#${f.source_row_number}`,
          formatReportDate(f.canonical_date),
          f.reference || "None",
          formatReportMoney(f.currency, f.magnitude),
          f.reason,
        ],
      })),
      { fontSize: 7.2 },
    );
  }

  doc.sectionHeading("Report Controls and Audit Trail");
  doc.metaGrid([
    ["Report classification", "Quarterly Report - Unaudited Management Cash Activity and Reconciliation Report"],
    ["Business identifier", `${activity.business.displayName} (${activity.business.identifier})`],
    ["Primary C1 source file", `${report.dataset.sourceFile} (${report.dataset.sourceSheet ?? "CSV"})`],
    ["Bank source SHA-256", report.dataset.fileSha256],
    ["C1 producer batch", report.dataset.ingestionBatchId],
    ["Evidence snapshot", report.evidenceBundle.snapshot.snapshotId],
    ["Calculation engine", `${activity.calculation.functionId} ${activity.calculation.version}`],
    ["Structural precheck", report.structuralPrecheck],
    ["Publication authorized", String(report.publicationAuthorized)],
  ]);
}

function renderTransactionReviewBody(
  doc: HtmlStylePdfDocument,
  report: LocalManagementReport,
  processingSupplement: ProcessingReportSupplement | null,
): void {
  const presentation = createManagementReportPresentation(report);
  const companyDisplay = processingSupplement
    ? `${processingSupplement.company.businessName} (${processingSupplement.company.businessId})`
    : report.organizationName;

  doc.masthead({
    releaseLeft: processingSupplement
      ? `${processingSupplement.classificationBadge} | Unaudited, for internal management review`
      : "For internal review",
    releaseRight: `Generated ${formatReportTimestamp(report.generatedAt, report.reportingPeriod.timezone)}${processingSupplement ? ` | Processing ${processingSupplement.processingId.slice(0, 12)}` : ""}`,
    organization: companyDisplay,
    title: processingSupplement ? processingSupplement.reportTitle : report.title,
    subtitle: processingSupplement
      ? `${processingSupplement.classificationBadge}: Verified bank cash activity, general ledger reconciliation, unusual-record review, and baseline outlook (not a statutory financial statement)`
      : report.subtitle,
    periodLine: presentation.reportingPeriodLabel,
    currencyAndIdLine: `Currency: ${report.currencyLabel}${processingSupplement ? ` | Processing ID: ${processingSupplement.processingId}` : ""}`,
    statusBanner: "Draft",
  });

  if (processingSupplement) {
    renderCompleteSupplementBody(doc, processingSupplement);

    doc.sectionHeading("Independent C1 Source Check");
    doc.paragraph(
      `Independent row-by-row re-verification of ${report.dataset.sourceFile} through FinGence's C1 ingestion contract confirming exact source totals and cryptographic integrity.`,
      { size: 7.9 },
    );
    doc.table(
      [
        { header: "C1 verification check", widthRatio: 0.3 },
        { header: "Result", widthRatio: 0.16, align: "right", boldBody: true },
        { header: "Meaning", widthRatio: 0.54 },
      ],
      [
        ...presentation.qualityCards.map(card => ({
          cells: [card.label, String(card.value), card.note],
        })),
        {
          isTotal: true,
          cells: [
            "C1 structural precheck",
            report.structuralPrecheck,
            `Matches active processing bank source (${report.dataset.fileSha256.slice(0, 16)}...)`,
          ],
        },
      ],
    );

    doc.sectionHeading("Technical Appendix: Report Controls and Pipeline Verification");
    doc.metaGrid([
      ["Report classification", `${processingSupplement.classificationBadge}: ${processingSupplement.reportTitle}`],
      ["Company", companyDisplay],
      ["Reporting period", formatReportPeriod(report.reportingPeriod.startDate, report.reportingPeriod.endDate)],
      ["Currency scope", report.currencyLabel],
      ["Generated at", formatReportTimestamp(report.generatedAt, report.reportingPeriod.timezone)],
      ["Processing ID", processingSupplement.processingId],
      ["Report ID", report.reportId],
      ["Primary bank source", `${report.dataset.sourceFile} (${report.dataset.sourceSheet ?? "CSV"})`],
      ["Bank source SHA-256", report.dataset.fileSha256],
      ["Automated pipeline stages", `${processingSupplement.stageEvidence.filter(st => st.decision === "AUTO_ACCEPTED").length} / ${processingSupplement.stageEvidence.length} stages accepted`],
      ["Structural precheck", report.structuralPrecheck],
      ["Publication authorized", String(report.publicationAuthorized)],
    ]);
    return;
  }

  doc.sectionHeading("Independent C1 Bank Source Verification Schedule");
  doc.paragraph(presentation.overviewSummary, { size: 8.5, spacingAfter: 6 });
  for (const finding of presentation.findings) {
    doc.leadParagraph(`${finding.title}.`, finding.detail, { bullet: true, size: 8.2 });
  }

  const visibleColumns = [
    { label: "Supplied amount", key: "sourceAmountTotal" as const },
    { label: "Supplied debit", key: "debitTotal" as const },
    { label: "Supplied credit", key: "creditTotal" as const },
  ].filter(col => presentation.figureRows.some(row => row[col.key] !== null));

  doc.subHeading("C1 Source-Field Totals and Data Quality");
  doc.table(
    [
      { header: "Month", widthRatio: 0.28 },
      { header: "Currency", widthRatio: 0.16, align: "right" },
      ...visibleColumns.map(col => ({
        header: col.label,
        widthRatio: 0.56 / Math.max(1, visibleColumns.length),
        align: "right" as const,
        boldBody: true,
      })),
    ],
    presentation.figureRows.map(row => ({
      cells: [
        formatReportMonth(row.period),
        row.currency ?? "Not specified",
        ...visibleColumns.map(col => {
          const val = row[col.key];
          return val === null ? "-" : formatReportMoney(row.currency, val);
        }),
      ],
    })),
  );

  doc.table(
    [
      { header: "C1 quality check", widthRatio: 0.3 },
      { header: "Count", widthRatio: 0.14, align: "right", boldBody: true },
      { header: "Meaning", widthRatio: 0.56 },
    ],
    presentation.qualityCards.map(card => ({
      cells: [card.label, String(card.value), card.note],
    })),
  );

  if (presentation.attentionItems.length) {
    doc.subHeading("C1 Statistical Amount Outlier Candidates");
    for (const item of presentation.attentionItems) {
      const sourceDetails = [
        item.sourceRowNumber === null ? null : `Source row ${item.sourceRowNumber}`,
        item.date ? formatReportDate(item.date) : null,
        item.reference ? `Reference: ${item.reference}` : null,
      ].filter(Boolean).join(" | ");
      doc.leadParagraph(
        `${item.title}${sourceDetails ? ` (${sourceDetails})` : ""}:`,
        `${item.summary} Suggested action: ${item.suggestedAction}`,
        { size: 8, bullet: true },
      );
    }
  }

  doc.sectionHeading("Report Basis, Technical Controls and Audit Trail");
  doc.metaGrid([
    ["Report classification", "Monthly / Source-Data Transaction Review"],
    ["Company", companyDisplay],
    ["Reporting period", formatReportPeriod(report.reportingPeriod.startDate, report.reportingPeriod.endDate)],
    ["Currency scope", report.currencyLabel],
    ["Generated at", formatReportTimestamp(report.generatedAt, report.reportingPeriod.timezone)],
    ["Report ID", report.reportId],
    ["Primary bank source", `${report.dataset.sourceFile} (${report.dataset.sourceSheet ?? "CSV"})`],
    ["Bank source SHA-256", report.dataset.fileSha256],
    ["C1 producer batch", report.dataset.ingestionBatchId],
    ["Evidence bundle", report.evidenceBundle.bundleId],
    ["Structural precheck", report.structuralPrecheck],
    ["Warning policy", report.evidenceBundle.warningPolicy],
    ["Assurance status", "Draft - Unaudited - Human review required (not a statutory financial statement)"],
  ]);
}

export interface ManagementReportPdfOptions {
  report: LocalManagementReport;
  explanation?: ValidatedFinancialExplanation | null;
  processingSupplement?: ProcessingReportSupplement | null;
}

/**
 * Generates a direct offline PDF positioned as an "Unaudited Management Cash Activity
 * and Reconciliation Report" matching the formal black-and-white ruled-table HTML layout,
 * with running headers, repeated table headers, orphan-heading protection, and page numbers.
 * AI commentary stays strictly outside the PDF.
 */
export async function renderManagementReportPdf({
  report,
  processingSupplement = null,
}: ManagementReportPdfOptions): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);

  const companyName = processingSupplement
    ? processingSupplement.company.businessName
    : report.quarterlyActivity?.business.displayName ?? report.organizationName;
  const badge = processingSupplement
    ? processingSupplement.classificationBadge
    : report.reportType === "QUARTERLY_FINANCIAL_ACTIVITY"
      ? "Quarterly Report"
      : "Monthly Report";
  const runningLeft = "Unaudited Management Cash Activity and Reconciliation Report";
  const runningRight = `${companyName} | ${badge}`;
  const baseRef = report.reportType === "QUARTERLY_FINANCIAL_ACTIVITY"
    ? `Ref ${report.evidenceBundle.snapshot.snapshotSha256.slice(0, 10).toUpperCase()}`
    : `Report ${report.reportId.slice(0, 16)}`;
  const footerRef = processingSupplement
    ? `${baseRef} | Proc ${processingSupplement.processingId.slice(0, 10)}`
    : baseRef;

  const doc = new HtmlStylePdfDocument(pdf, regular, bold, italic, runningLeft, runningRight, footerRef);

  pdf.setTitle(`Unaudited Management Cash Activity and Reconciliation Report - ${companyName}`);
  pdf.setAuthor("FinGence Finance Intelligence");
  pdf.setSubject(`${badge} - Unaudited Management Cash Activity and Reconciliation Report`);
  pdf.setKeywords(["FinGence", "management report", badge, "unaudited", "draft"]);
  pdf.setCreationDate(new Date(report.generatedAt));

  if (report.reportType === "QUARTERLY_FINANCIAL_ACTIVITY" && report.quarterlyActivity) {
    renderQuarterlyReportBody(doc, report, processingSupplement);
  } else {
    renderTransactionReviewBody(doc, report, processingSupplement);
  }

  doc.finish();
  return pdf.save();
}
