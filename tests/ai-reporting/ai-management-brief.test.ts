import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiManagementBrief, type AiReportContext } from "../../components/ai-reporting/ai-management-brief";
import {
  FINANCIAL_EXPLANATION_PROMPT_VERSION,
  createDemoDocumentReport,
  createFinancialExplanationRequest,
  validateFinancialExplanationOutput,
} from "../../lib/ai-reporting";
import { processDocuments, type DocumentInput } from "../../lib/demo/pipeline";

const input = (name: string): DocumentInput => ({
  name,
  bytes: new Uint8Array(readFileSync(join("public/demo", name))),
  provenance: "PUBLIC_SYNTHETIC_SAMPLE",
});

function text(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
}

describe("connected AI management brief", () => {
  it("separates the management narrative from verified figures and links every review category", async () => {
    const inputs = [input("demo-bank-statement-2026-03.csv"), input("demo-general-ledger-2026-03.csv")];
    const context = await processDocuments(inputs);
    if (!context.scope || !context.outputs.reconciliation || !context.outputs.totals || !context.outputs.forecast || !context.outputs.report) {
      throw new Error("Synthetic sample did not produce the required report context.");
    }
    const report = (await createDemoDocumentReport({
      context,
      inputs,
      generatedAt: "2026-11-24T12:00:00.000Z",
    })).report;
    const request = createFinancialExplanationRequest(report);
    const explanation = validateFinancialExplanationOutput(request, {
      promptVersion: FINANCIAL_EXPLANATION_PROMPT_VERSION,
      managementSummary: "The checked source activity is presented as a concise management brief with visible review boundaries.",
      sectionNarratives: {
        reportScope: "This draft explains the checked report scope and how its evidence should be read by management.",
        sourceActivity: "Recorded source activity remains separate from any financial-statement classification.",
        evidenceQuality: "Accepted evidence is presented with its warning policy and structural assurance boundary.",
        reviewFocus: "Statistical review candidates and open source limitations should be checked against supporting records.",
        outlookAndLimits: "The report supports review of recorded activity but does not supply an audit opinion or approval.",
      },
    }, {
      provider: "TEST",
      actualModelRequest: false,
      modelIdentifier: "openai/gpt-oss-120b",
      requestId: null,
      inputTokens: null,
      outputTokens: null,
      generatedAt: "2026-11-24T12:01:00.000Z",
    });

    const html = renderToStaticMarkup(createElement(AiManagementBrief, {
      context: context as AiReportContext,
      report,
      explanation,
      provider: { provider: "GROQ", model: "openai/gpt-oss-120b", ready: true, message: "Ready" },
      generating: false,
      notice: "",
      error: "",
      onGenerate: () => undefined,
      onPrint: () => undefined,
    }));
    const page = text(html);

    for (const heading of ["Executive take", "Cash activity", "Controls and reconciliation", "Review desk", "Outlook and limits"]) {
      expect(page).toContain(heading);
    }
    expect(page).toContain(explanation.managementSummary);
    expect(page).toContain(explanation.sectionNarratives.sourceActivity);
    expect(page).toContain("openai/gpt-oss-120b on Groq");
    expect(page).toContain(`Cash in ${context.scope.currency}`);
    expect(page).toContain("FinGence owns the figures; AI contributes review-required wording.");
    expect(html).toContain('href="/anomalies"');
    expect(html).toContain('href="/reconciliation"');
    expect(html).toContain('href="/data"');
    expect(page).toContain("Not for financial publication");
  });
});
