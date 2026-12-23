"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, Download, Eye, LoaderCircle, ShieldAlert, ShieldCheck, Sparkles } from "lucide-react";
import { describeQuery } from "@/components/demo/grounded-answer";
import { button as demoButton } from "@/components/demo/shared";
import { Panel, StatusBadge } from "@/components/ui";
import type { DocumentInput, ProcessingContext } from "@/lib/demo/pipeline";
import {
  gatewayQaModel,
  qaGatewayStatus,
  type GroundedRun,
  type QaGatewayStatus,
} from "@/lib/grounded-qa/client";
import type { Refusal } from "@/lib/grounded-qa/contracts";
import type { Segment } from "@/lib/grounded-qa/gates";
import { groundingIndex } from "@/lib/grounded-qa/tools";
import {
  createDemoDocumentReport,
  createProcessingReportSupplement,
  formatReportPeriod,
  formatReportTimestamp,
  generateReportCommentary,
  loadCachedReportCommentary,
  renderLocalManagementReportHtml,
  renderManagementReportPdf,
  saveCachedReportCommentary,
  type DemoDocumentReportVerification,
  type LocalManagementReport,
} from "@/lib/ai-reporting";
import {
  createIndexedDbReportRepository,
  isRegisteredSyntheticReport,
  type LocalReportRepository,
  type SavedLocalReport,
} from "@/lib/ai-reporting/local-report-repository";
import { ManagementReportPreview } from "./management-report-preview";
import { SavedReportsLibrary } from "./saved-reports-library";

const action = "inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:w-60";

const REFUSAL_TEXT: Record<Refusal, string> = {
  ADVICE: "Advice is outside what verified cash records can support.",
  ALLEGATION: "Allegations such as fraud or theft cannot be established from cash records.",
  CAUSE_NOT_RECORDED: "The records do not state why this happened.",
  CLASSIFICATION_NOT_RECORDED: "The records name counterparties without classifying them into roles or categories.",
  OUTSIDE_SCOPE: "The request is outside the business, period, or currency of this processing.",
  UNSUPPORTED_MEASURE: "Profit, revenue, accounting expenses, tax, and ratios are not established by cash records.",
  NOT_A_FINANCE_QUESTION: "This is not a question about these financial records.",
};

const formatUsd = (amount: number) => (amount < 0.01 ? `$${amount.toFixed(4)}` : `$${amount.toFixed(3)}`);

function ReportGroundedCommentary({ run }: { run: GroundedRun }) {
  const verdict = run.verdict;
  const sources = verdict?.sentences
    ? [...new Map(verdict.sentences.flat().flatMap(seg => ("value" in seg ? [[seg.ref, seg] as const] : []))).values()]
    : [];
  const cost = run.receipts.reduce((sum, item) => sum + (item.estimatedUsd ?? 0), 0);
  const latency = run.receipts.reduce((sum, item) => sum + item.latencyMs, 0);

  return (
    <div className="space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[var(--muted)]">Commentary on the verified figures below</p>
        {run.status === "ANSWERED" ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--good-line)] bg-[var(--good-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--good-ink)]">
            <CheckCircle2 aria-hidden="true" size={13} />AI answer verified
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--warn-line)] bg-[var(--warn-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--warn-ink)]">
            <ShieldAlert aria-hidden="true" size={13} />
            {run.status === "WITHHELD" ? "AI answer withheld" : "AI unavailable"}
          </span>
        )}
      </header>

      {run.status === "ANSWERED" && verdict?.sentences ? (
        <p className="text-base leading-relaxed text-[var(--ink)]">
          {verdict.sentences.map((segments: Segment[], sIdx: number) => (
            <span key={sIdx}>
              {segments.map((seg: Segment, pIdx: number) =>
                "text" in seg ? (
                  <span key={pIdx}>{seg.text}</span>
                ) : (
                  <mark
                    key={pIdx}
                    title={`${seg.label} (${seg.sources.length} source record${seg.sources.length === 1 ? "" : "s"})`}
                    className="rounded bg-[var(--teal-soft)] px-1.5 py-0.5 font-semibold tabular-nums text-[var(--brand-ink)] ring-1 ring-inset ring-[var(--brand-line)]"
                  >
                    {seg.value}
                  </mark>
                ),
              )}{" "}
            </span>
          ))}
        </p>
      ) : (
        <p className="text-sm text-[var(--muted-strong)]">
          {run.status === "REFUSED" && run.refusal
            ? `${REFUSAL_TEXT[run.refusal.reason]} `
            : run.status === "INSUFFICIENT"
              ? `The verified facts do not answer this${verdict?.missing ? `: ${verdict.missing}` : "."} `
              : run.status === "WITHHELD"
                ? "The model's answer did not pass the checks below, so it is not shown. "
                : `The AI service did not answer (${run.error ?? "unavailable"}). `}
          The management report below is computed without AI and is unaffected.
        </p>
      )}

      {sources.length ? (
        <div className="text-xs">
          <p className="font-semibold text-[var(--ink)]">Every highlighted figure was filled in by FinGence from these verified facts:</p>
          <ul className="mt-1 space-y-0.5 text-[var(--muted)]">
            {sources.map(item => (
              <li key={item.ref}>
                <strong className="tabular-nums text-[var(--muted-strong)]">{item.value}</strong>: {item.label}; source:{" "}
                {item.sources.slice(0, 4).map(src => src.id).join(", ")}
                {item.sources.length > 4 ? ` and ${item.sources.length - 4} more` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <details className="text-xs">
        <summary className="cursor-pointer font-semibold text-[var(--teal-dark)]">
          <Sparkles aria-hidden="true" size={12} className="mr-1 inline" />How this was answered
        </summary>
        <div className="mt-2 space-y-2">
          {run.queries.length ? (
            <p>
              <span className="font-semibold">FinGence ran:</span> {run.queries.map(describeQuery).join("; ")}.
            </p>
          ) : null}
          <ul className="space-y-1">
            {[...run.planChecks, ...(verdict?.checks ?? [])].map(check => (
              <li key={check.id} className="flex gap-2">
                <span aria-hidden="true" className={check.passed ? "text-[var(--good)]" : "text-amber-700"}>
                  {check.passed ? "✓" : "!"}
                </span>
                <span>
                  <strong>{check.label}:</strong>{" "}
                  <span className="sr-only">{check.passed ? "passed" : "not passed"}</span>{check.detail}
                </span>
              </li>
            ))}
          </ul>
          {run.receipts.length ? (
            <p className="text-[var(--muted)]">
              {run.receipts.length} call{run.receipts.length === 1 ? "" : "s"} to {run.receipts[0].model} on Groq,{" "}
              {(latency / 1000).toFixed(1)} s,{" "}
              {run.receipts.map(r => `${r.inputTokens ?? "-"}/${r.outputTokens ?? "-"}`).join(" + ")} tokens,{" "}
              {formatUsd(cost)}
            </p>
          ) : null}
        </div>
      </details>
    </div>
  );
}

interface ConnectedDemoReportProps {
  context: ProcessingContext;
  inputs: readonly DocumentInput[];
  processedAt: string | null;
  providerProbeEnabled: boolean;
  activeView: "UPLOADED_REPORTS" | "REPORT_LIBRARY";
  onOpenSavedReport: () => void;
  supportingEvidence: ReactNode;
}

function replaceSaved(reports: readonly SavedLocalReport[], next: SavedLocalReport) {
  return [next, ...reports.filter(item => item.reportId !== next.reportId)]
    .sort((left, right) => Date.parse(right.savedAt) - Date.parse(left.savedAt));
}

function mergeSaved(reports: readonly SavedLocalReport[], restored: readonly SavedLocalReport[]) {
  const byReportId = new Map<string, SavedLocalReport>();
  for (const entry of [...reports, ...restored]) {
    const current = byReportId.get(entry.reportId);
    if (!current || Date.parse(entry.updatedAt) >= Date.parse(current.updatedAt)) byReportId.set(entry.reportId, entry);
  }
  return [...byReportId.values()].sort((left, right) => Date.parse(right.savedAt) - Date.parse(left.savedAt));
}

function safeMessage(value: unknown): string {
  return value instanceof Error
    ? value.message
    : "AI Reporting could not safely use these Data documents.";
}

function reportFileStem(report: LocalManagementReport): string {
  const source = report.dataset.sourceFile.replace(/\.[^.]+$/, "").replace(/[^a-z0-9_-]+/gi, "-") || "financial";
  const suffix = report.quarterlyActivity ? `-${report.quarterlyActivity.current.period.key}` : "-management-review";
  return `fingence-${source}${suffix}`;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** Exports the deterministic report HTML only (AI commentary is never embedded in the report document). */
function downloadHtml(
  report: LocalManagementReport,
  processingSupplement: ReturnType<typeof createProcessingReportSupplement>,
) {
  const url = URL.createObjectURL(new Blob(
    [renderLocalManagementReportHtml(report, null, processingSupplement)],
    { type: "text/html;charset=utf-8" },
  ));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${reportFileStem(report)}.html`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** Exports the deterministic report PDF matching the formal HTML document layout. */
async function downloadPdf(
  report: LocalManagementReport,
  processingSupplement: ReturnType<typeof createProcessingReportSupplement>,
): Promise<void> {
  const bytes = await renderManagementReportPdf({ report, explanation: null, processingSupplement });
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  downloadBlob(new Blob([arrayBuffer], { type: "application/pdf" }), `${reportFileStem(report)}.pdf`);
}

export function ConnectedDemoAiReport({
  context,
  inputs,
  processedAt,
  providerProbeEnabled,
  activeView,
  onOpenSavedReport,
  supportingEvidence,
}: ConnectedDemoReportProps) {
  const repository = useRef<LocalReportRepository | null>(null);
  const mounted = useRef(true);
  const reportPreview = useRef<HTMLElement | null>(null);
  const commentarySection = useRef<HTMLDivElement | null>(null);
  const [report, setReport] = useState<LocalManagementReport | null>(null);
  const [verification, setVerification] = useState<DemoDocumentReportVerification | null>(null);
  const [commentaryRun, setCommentaryRun] = useState<GroundedRun | null>(null);
  const [waitingRateLimit, setWaitingRateLimit] = useState(false);
  const [qaStatus, setQaStatus] = useState<QaGatewayStatus>({ available: false });
  const [savedReports, setSavedReports] = useState<readonly SavedLocalReport[]>([]);
  const [storageState, setStorageState] = useState<"LOADING" | "READY" | "UNAVAILABLE">("LOADING");
  const [busy, setBusy] = useState<"REPORT" | "AI" | "PDF" | "DELETE" | null>("REPORT");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const index = useMemo(() => groundingIndex(context), [context]);
  const processingSupplement = useMemo(
    () => report ? createProcessingReportSupplement(context, report) : null,
    [context, report],
  );

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const cached = loadCachedReportCommentary(context.processingId);
    queueMicrotask(() => { if (mounted.current) setCommentaryRun(cached); });
  }, [context.processingId]);

  useEffect(() => {
    let active = true;
    const localRepository = createIndexedDbReportRepository();
    repository.current = localRepository;
    void localRepository.listReports().then(value => {
      if (!active) return;
      setSavedReports(current => mergeSaved(current, value.reports));
      setStorageState("READY");
      if (value.issues.length) setNotice(`${value.issues.length} incompatible or expired local report snapshot(s) were discarded safely.`);
    }).catch(() => {
      if (active) setStorageState("UNAVAILABLE");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void qaGatewayStatus().then(status => {
      if (active) setQaStatus(status);
    });
    return () => { active = false; };
  }, [providerProbeEnabled]);

  useEffect(() => {
    let active = true;
    void createDemoDocumentReport({
      context,
      inputs,
      warningPolicy: "include",
      generatedAt: processedAt ?? undefined,
    }).then(async generated => {
      if (!active) return;
      setReport(generated.report);
      setVerification(generated.verification);
      if (!isRegisteredSyntheticReport(generated.report) || !repository.current) {
        setNotice("Report generated for this session.");
        return;
      }
      try {
        const saved = await repository.current.saveReport(generated.report);
        if (active) {
          setSavedReports(current => replaceSaved(current, saved));
          setStorageState("READY");
          setNotice("Report generated and saved in this browser as a registered synthetic draft.");
        }
      } catch {
        if (active) {
          setStorageState("UNAVAILABLE");
          setNotice("Report generated for this session; browser storage was unavailable.");
        }
      }
    }).catch(value => {
      if (active) setError(safeMessage(value));
    }).finally(() => {
      if (active) setBusy(null);
    });
    return () => { active = false; };
  }, [context, inputs, processedAt]);

  const canExplainWithAi = Boolean(report && index && qaStatus.available);
  const modelLabel = qaStatus.available ? qaStatus.model : commentaryRun?.receipts[0]?.model ?? "openai/gpt-oss-120b";

  async function explainReport() {
    if (!index || !qaStatus.available || busy !== null) return;
    setBusy("AI");
    setWaitingRateLimit(false);
    setError("");
    setNotice("");
    window.requestAnimationFrame(() => {
      commentarySection.current?.scrollIntoView({ block: "nearest" });
    });
    try {
      const next = await generateReportCommentary(index, gatewayQaModel, {
        onWaiting: waiting => { if (mounted.current) setWaitingRateLimit(waiting); },
        isCancelled: () => !mounted.current,
      });
      if (!mounted.current) return;
      setCommentaryRun(next);
      saveCachedReportCommentary(context.processingId, next);
      if (next.status === "ANSWERED") {
        setNotice("Verified AI management commentary generated below.");
      }
    } catch (value) {
      if (mounted.current) setError(safeMessage(value));
    } finally {
      if (mounted.current) {
        setWaitingRateLimit(false);
        setBusy(null);
      }
    }
  }

  function openSaved(entry: SavedLocalReport) {
    setReport(entry.report);
    setVerification(null);
    setError("");
    setNotice("Saved synthetic report reopened from this browser.");
    onOpenSavedReport();
  }

  async function deleteSaved(entry: SavedLocalReport) {
    if (!repository.current || busy !== null || !window.confirm("Delete this local synthetic report snapshot?")) return;
    setBusy("DELETE");
    setError("");
    try {
      await repository.current.deleteReport(entry.reportId);
      setSavedReports(current => current.filter(item => item.reportId !== entry.reportId));
      setNotice(report?.reportId === entry.reportId
        ? "Saved record deleted from this browser. The current preview remains available for this session."
        : "Saved report deleted from this browser.");
    } catch {
      setError("The saved report could not be deleted. Browser storage may be unavailable.");
    } finally {
      setBusy(null);
    }
  }

  async function downloadCurrentPdf(): Promise<void> {
    if (!report || busy !== null) return;
    setBusy("PDF");
    setError("");
    try {
      await downloadPdf(report, processingSupplement);
      setNotice("PDF report created locally from the verified report snapshot.");
    } catch {
      setError("The PDF could not be created. The HTML report and on-screen draft remain available.");
    } finally {
      setBusy(null);
    }
  }

  async function downloadSavedPdf(entry: SavedLocalReport): Promise<void> {
    if (busy !== null) return;
    setBusy("PDF");
    setError("");
    try {
      await downloadPdf(entry.report, createProcessingReportSupplement(context, entry.report));
      setNotice("Saved report PDF created locally.");
    } catch {
      setError("The saved report PDF could not be created. Its browser snapshot remains unchanged.");
    } finally {
      setBusy(null);
    }
  }

  function viewReport() {
    reportPreview.current?.scrollIntoView({ block: "start" });
  }

  return (
    <>
      <section
        id="uploaded-reports-panel"
        role="tabpanel"
        aria-labelledby="uploaded-reports-tab"
        aria-hidden={activeView !== "UPLOADED_REPORTS"}
        className={`${activeView === "UPLOADED_REPORTS" ? "mt-6" : "hidden"} space-y-5 print:mt-0 print:block`}
      >
        <Panel className="print:hidden">
          <div className="space-y-4 p-4 sm:p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--brand-ink)]">
                  {processingSupplement ? processingSupplement.classificationBadge : "Management reporting"}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold tracking-[-0.02em]">
                    Unaudited Management Cash Activity and Reconciliation Report
                  </h2>
                  {report ? (
                    <>
                      <StatusBadge status="Draft" />
                      <span className="rounded-full border border-[var(--warn-line)] bg-[var(--warn-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--warn-ink)]">
                        Unaudited
                      </span>
                      <span className="rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--muted-strong)]">
                        Human review required
                      </span>
                    </>
                  ) : null}
                </div>
                {report ? (
                  <p className="mt-1.5 text-xs leading-5 text-[var(--muted-strong)]">
                    {processingSupplement ? `${processingSupplement.company.businessName} (${processingSupplement.company.businessId})` : report.organizationName}
                    {" | "}
                    {formatReportPeriod(report.reportingPeriod.startDate, report.reportingPeriod.endDate)}
                    {" | "}
                    {report.currencyLabel}
                    {" | Generated "}
                    {formatReportTimestamp(report.generatedAt, report.reportingPeriod.timezone)}
                    {" | Processing "}
                    <code className="font-mono text-[11px]">{context.processingId.slice(0, 12)}</code>
                  </p>
                ) : null}
              </div>
              {report ? <div className="grid gap-2 print:hidden sm:flex">
                <button type="button" className={`${action} border border-[var(--border-strong)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)]`} onClick={viewReport}>
                  <Eye aria-hidden="true" size={16} />View Report
                </button>
                <button data-testid="connected-explain-with-ai" type="button" className={`${action} bg-violet-700 text-white hover:bg-violet-800`} disabled={!canExplainWithAi || busy !== null} onClick={() => void explainReport()}>
                  {busy === "AI" ? <LoaderCircle aria-hidden="true" className="animate-spin" size={16} /> : <Sparkles aria-hidden="true" size={16} />}
                  {busy === "AI" ? (waitingRateLimit ? "Waiting for AI rate limit…" : "Writing commentary…") : commentaryRun ? "Regenerate AI explanation" : "Explain with AI"}
                </button>
              </div> : null}
            </div>

            {busy === "REPORT" ? <p role="status" className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 text-sm">
              <LoaderCircle aria-hidden="true" className="animate-spin text-[var(--brand)]" size={17} />Preparing report…
            </p> : null}
            {verification ? <div className="flex items-start gap-3 rounded-xl border border-[var(--good-line)] bg-[var(--good-soft)] p-4 text-sm text-[var(--good-ink)]">
              <ShieldCheck aria-hidden="true" className="mt-0.5 shrink-0" size={18} />
              <div>
                <p className="font-semibold">C1 verification passed</p>
                <p className="mt-1 text-xs leading-5">{verification.acceptedRows} verified rows</p>
                <details className="mt-1"><summary className="cursor-pointer text-xs font-semibold underline underline-offset-2">Verification details</summary><p className="mt-1 break-all text-xs">{verification.sourceFile} | SHA-256 {verification.sourceSha256} | {verification.checks.join(" | ")}</p></details>
              </div>
            </div> : null}
            {notice ? <p role="status" className="sr-only">{notice}</p> : null}
            {error ? <div role="alert" className="rounded-xl border border-[var(--warn-line)] bg-[var(--warn-soft)] p-4 text-sm text-[var(--warn-ink)]"><p className="font-semibold">Saved report records remain available</p><p className="mt-1 leading-6">{error}</p></div> : null}
          </div>
        </Panel>

        {(busy === "AI" || commentaryRun) ? (
          <div ref={commentarySection} id="ai-explanation-summary" className="scroll-mt-6 print:hidden">
            <Panel
              title="AI management commentary"
              eyebrow={`${modelLabel} on Groq | every figure filled in by FinGence`}
            >
              <div className="space-y-4 p-4 text-sm sm:p-6">
                {busy === "AI" && !commentaryRun ? (
                  <p role="status" className="flex items-center gap-2.5 text-sm text-[var(--muted-strong)]">
                    <LoaderCircle aria-hidden="true" className="animate-spin text-[var(--brand)]" size={16} />
                    {waitingRateLimit
                      ? "Waiting briefly for the per-minute AI rate limit to clear…"
                      : "Running fixed queries over verified cash, reconciliation, anomaly, and baseline records…"}
                  </p>
                ) : null}
                {commentaryRun ? <ReportGroundedCommentary run={commentaryRun} /> : null}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    className={demoButton}
                    disabled={busy !== null || !canExplainWithAi}
                    onClick={() => void explainReport()}
                  >
                    {busy === "AI" ? <LoaderCircle aria-hidden="true" className="animate-spin" size={16} /> : <Sparkles aria-hidden="true" size={16} />}
                    {busy === "AI" ? (waitingRateLimit ? "Waiting…" : "Writing…") : "Write again"}
                  </button>
                </div>
              </div>
            </Panel>
          </div>
        ) : null}

        {report ? <section ref={reportPreview} aria-label="AI Reporting generated report" className="scroll-mt-6 space-y-4">
          <div className="flex flex-col gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-4 print:hidden sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--brand-ink)]">
                {processingSupplement ? `${processingSupplement.classificationBadge} | Generated document` : "Generated document"}
              </p>
              <p className="mt-1 text-sm font-semibold text-[var(--ink)]">
                Unaudited Management Cash Activity and Reconciliation Report
              </p>
              <p className="mt-0.5 text-xs text-[var(--muted-strong)]">
                {report.dataset.sourceFile} | {formatReportPeriod(report.reportingPeriod.startDate, report.reportingPeriod.endDate)} | {report.currencyLabel}
              </p>
            </div>
            <div className="grid shrink-0 gap-2 sm:flex">
              <button type="button" disabled={busy !== null} className={`${action} bg-[var(--brand)] text-white hover:bg-[var(--brand-strong)]`} onClick={() => void downloadCurrentPdf()}>
                {busy === "PDF" ? <LoaderCircle aria-hidden="true" className="animate-spin" size={16} /> : <Download aria-hidden="true" size={16} />}{busy === "PDF" ? "Creating PDF…" : "Download PDF"}
              </button>
              <button type="button" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-sm font-semibold hover:bg-[var(--surface-subtle)]" onClick={() => downloadHtml(report, processingSupplement)}>
                <Download aria-hidden="true" size={16} />Download HTML
              </button>
            </div>
          </div>
          <ManagementReportPreview report={report} processingSupplement={processingSupplement} />
        </section> : null}
        {supportingEvidence}
      </section>

      <section
        id="report-library-panel"
        role="tabpanel"
        aria-labelledby="report-library-tab"
        aria-hidden={activeView !== "REPORT_LIBRARY"}
        className={`${activeView === "REPORT_LIBRARY" ? "mt-6" : "hidden"} print:hidden`}
      >
        <SavedReportsLibrary
          reports={savedReports}
          activeReportId={report?.reportId ?? null}
          storageState={storageState}
          onView={openSaved}
          onDownload={entry => void downloadSavedPdf(entry)}
          onRequestDelete={entry => void deleteSaved(entry)}
        />
      </section>
    </>
  );
}
