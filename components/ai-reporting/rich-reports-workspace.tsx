"use client";

import { useState } from "react";
import { Download, Printer } from "lucide-react";
import { useDemoProcessing } from "@/components/demo/context";
import { button, periodLabel, primaryButton, SourceStrip } from "@/components/demo/shared";
import { BookedTwice } from "@/components/workspace/join-months";
import type { ProcessingContext } from "@/lib/demo/pipeline";
import { ConnectedAiReportPage } from "./connected-ai-report-page";
import { ConnectedDemoAiReport } from "./connected-demo-report";

type ReadyContext = ProcessingContext & { scope: NonNullable<ProcessingContext["scope"]> };
type ReportView = "verified" | "ai";

const TABS: { id: ReportView; title: string; detail: string }[] = [
  { id: "verified", title: "Verified report", detail: "Figures, evidence and PDF" },
  { id: "ai", title: "AI report", detail: "AI overview for each verified section" },
];

export function RichReportsWorkspace({ context, initial = "verified" }: { context: ReadyContext; initial?: ReportView }) {
  const processing = useDemoProcessing();
  const requested = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "ai" ? "ai" : initial;
  const [view, setView] = useState<ReportView>(requested);
  const [opened, setOpened] = useState<ReportView[]>([requested]);

  function select(next: ReportView) {
    setOpened(current => current.includes(next) ? current : [...current, next]);
    setView(next);
    const url = new URL(window.location.href);
    if (next === "ai") url.searchParams.set("view", "ai");
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }

  function downloadEvidence() {
    const payload = {
      processingId: context.processingId,
      scope: context.scope,
      stages: context.stages,
      report: context.outputs.report,
      reconciliation: context.outputs.resolution,
      reconciliationStatements: context.outputs.periods,
      anomalies: context.outputs.anomalyResolution,
      quarantine: context.quarantine,
    };
    const href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = `fingence-report-evidence-${context.processingId}.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 1_000);
  }

  return <>
    <header className="mb-7 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <p className="text-sm font-semibold text-[var(--brand)]">{periodLabel(context.scope.period)} · {context.scope.currency}</p>
        <h1 className="mt-2 text-[clamp(2.75rem,6vw,5.25rem)] font-semibold leading-none tracking-[-0.065em]">{view === "verified" ? "Verified report" : "AI report"}</h1>
        <p className="mt-5 max-w-3xl text-base leading-7 text-[var(--muted-strong)] sm:text-lg">{view === "verified" ? "A complete deterministic management document with verified figures, reconciliation evidence, unusual-record dispositions and a downloadable PDF." : "A management-friendly narrative over the same verified report, with a separately checked AI overview for every section."}</p>
      </div>
      {view === "verified" ? <div className="flex flex-wrap gap-2 print:hidden">
        <button type="button" className={button} onClick={downloadEvidence}><Download aria-hidden="true" size={16} />JSON evidence</button>
        <button type="button" className={primaryButton} onClick={() => window.print()}><Printer aria-hidden="true" size={16} />Print</button>
      </div> : null}
    </header>
    <nav aria-label="Report type" className="mb-6 border-b border-[var(--border)] print:hidden"><div className="flex gap-1 overflow-x-auto">{TABS.map(tab => <button key={tab.id} type="button" aria-pressed={view === tab.id} onClick={() => select(tab.id)} className={`min-w-max border-b-2 px-4 py-3 text-left ${view === tab.id ? "border-[var(--brand)] text-[var(--ink)]" : "border-transparent text-[var(--muted)]"}`}><span className="block text-sm font-semibold">{tab.title}</span><span className="mt-0.5 block text-xs">{tab.detail}</span></button>)}</div></nav>
    <div className="print:hidden"><SourceStrip context={context} /></div>
    {context.outputs.resolution?.entries.length ? <BookedTwice processingId={context.processingId} /> : null}
    <div hidden={view !== "verified"}><ConnectedDemoAiReport context={context} inputs={processing.inputs} processedAt={processing.processedAt} providerProbeEnabled={Boolean(processing.ai?.available)} activeView="UPLOADED_REPORTS" onOpenSavedReport={() => undefined} supportingEvidence={null} /></div>
    {opened.includes("ai") ? <div hidden={view !== "ai"}><ConnectedAiReportPage /></div> : null}
  </>;
}
