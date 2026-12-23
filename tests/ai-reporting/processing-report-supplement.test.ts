import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ManagementReportPreview } from "../../components/ai-reporting/management-report-preview";
import {
  createDemoDocumentReport,
  createProcessingReportSupplement,
  renderLocalManagementReportHtml,
  renderManagementReportPdf,
  type LocalManagementReport,
} from "../../lib/ai-reporting";
import { processDocuments, type DocumentInput } from "../../lib/demo/pipeline";

const generatedAt = "2026-11-25T08:00:00.000Z";

function document(path: string): DocumentInput {
  return {
    name: path.split("/").at(-1)!,
    bytes: new Uint8Array(readFileSync(join("public/demo", path))),
    provenance: "PUBLIC_SYNTHETIC_SAMPLE",
  };
}

describe("complete processing report supplement and PDF", () => {
  it("labels the March sample as monthly and carries the verified processing schedules into HTML and PDF", async () => {
    const inputs = [document("demo-bank-statement-2026-03.csv"), document("demo-general-ledger-2026-03.csv")];
    const context = await processDocuments(inputs);
    const report = (await createDemoDocumentReport({ context, inputs, generatedAt })).report;
    const supplement = createProcessingReportSupplement(context, report);

    expect(supplement).not.toBeNull();
    expect(supplement).toMatchObject({
      periodKind: "MONTHLY",
      months: ["2026-03"],
      cash: context.outputs.totals,
      reconciliation: {
        bankMovement: context.outputs.reconciliation?.cashMovement.bank,
        ledgerMovement: context.outputs.reconciliation?.cashMovement.ledger,
      },
    });
    expect(supplement?.statements).toHaveLength(1);
    expect(supplement?.statements[0].items.length).toBeGreaterThan(0);

    const html = renderLocalManagementReportHtml(report, null, supplement);
    expect(html).toContain("Monthly Report");
    expect(html).toContain("Unaudited Management Cash Activity and Reconciliation Report");
    expect(html).toContain("Executive Summary of Verified Cash &amp; Reconciliation Results");
    expect(html).toContain("Proposed Bank Reconciliation Statement: March 2026");
    const preview = renderToStaticMarkup(createElement(ManagementReportPreview, { report, processingSupplement: supplement }));
    expect(preview).toContain("Monthly Report");
    expect(preview).toContain("Unaudited Management Cash Activity and Reconciliation Report");
    expect(preview).toContain("Executive Summary of Verified Cash and Reconciliation Results");

    const bytes = await renderManagementReportPdf({ report, processingSupplement: supplement });
    expect(new TextDecoder().decode(bytes.slice(0, 8))).toContain("%PDF-");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(2);
    expect(pdf.getTitle()).toContain("Unaudited Management Cash Activity and Reconciliation Report");
  });

  it("labels the registered January-to-March sample as a true quarterly report with three monthly statements", async () => {
    const inputs = [
      document("quarter/demo-bank-statement-2026-q1-sgd.csv"),
      document("quarter/demo-general-ledger-2026-q1-sgd.csv"),
      document("quarter/demo-bank-history-2025-04-to-2026-03-sgd.csv"),
    ];
    const context = await processDocuments(inputs);
    const report = (await createDemoDocumentReport({ context, inputs, generatedAt })).report;
    const supplement = createProcessingReportSupplement(context, report);

    expect(report.reportingPeriod).toMatchObject({ startDate: "2026-01-01", endDate: "2026-03-31" });
    expect(supplement).toMatchObject({
      periodKind: "QUARTERLY",
      periodLabel: "Q1 2026 Quarterly Report",
      months: ["2026-01", "2026-02", "2026-03"],
    });
    expect(supplement?.statements.map(statement => statement.period)).toEqual(["2026-01", "2026-02", "2026-03"]);
  });

  it("refuses to attach processing data when the independent report source fingerprint differs", async () => {
    const inputs = [document("demo-bank-statement-2026-03.csv"), document("demo-general-ledger-2026-03.csv")];
    const context = await processDocuments(inputs);
    const report = (await createDemoDocumentReport({ context, inputs, generatedAt })).report;
    const mismatched: LocalManagementReport = {
      ...report,
      dataset: { ...report.dataset, fileSha256: "0".repeat(64) },
    };
    expect(createProcessingReportSupplement(context, mismatched)).toBeNull();
  });
});
