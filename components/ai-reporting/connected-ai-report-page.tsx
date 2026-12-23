"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, FileBarChart2, LoaderCircle } from "lucide-react";
import { useDemoProcessing } from "@/components/demo/context";
import type { ProcessingContext } from "@/lib/demo/pipeline";
import {
  gatewayQaModel,
  qaGatewayStatus,
  type QaGatewayStatus,
} from "@/lib/grounded-qa/client";
import { groundingIndex } from "@/lib/grounded-qa/tools";
import {
  AI_REPORT_SECTIONS,
  createDemoDocumentReport,
  generateAiReportSection,
  loadCachedSectionRuns,
  saveCachedSectionRuns,
  type GroundedReportSectionId,
  type GroundedSectionRuns,
  type LocalManagementReport,
} from "@/lib/ai-reporting";
import {
  createIndexedDbReportRepository,
  isRegisteredSyntheticReport,
  type LocalReportRepository,
} from "@/lib/ai-reporting/local-report-repository";
import {
  AiManagementBrief,
  type AiReportContext,
  type AiReportProviderStatus,
  type AiReportWritingState,
} from "./ai-management-brief";

function isAiReportReady(context: ProcessingContext | null): context is AiReportContext {
  return Boolean(
    context?.scope
    && context.outputs.reconciliation
    && context.outputs.totals
    && context.outputs.forecast
    && context.outputs.report,
  );
}

function safeMessage(value: unknown, fallback: string): string {
  return value instanceof Error ? value.message : fallback;
}

function EmptyAiReport({ status }: { status: "loading" | "empty" | "processing" | "ready" | "failed" }) {
  const working = status === "loading" || status === "processing";
  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--brand)]">Management intelligence</p>
        <h1 className="mt-2 text-[36px] font-semibold leading-none tracking-[-0.055em] sm:text-[48px]">AI report</h1>
        <p className="mt-4 max-w-2xl text-base leading-7 text-[var(--muted-strong)]">A period management report written by AI over FinGence&apos;s verified figures, charts, and schedules.</p>
      </header>
      <section className="relative overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[0_24px_80px_rgb(15_23_42/0.08)] sm:p-9">
        <div aria-hidden="true" className="ledger-grid pointer-events-none absolute inset-0 opacity-50 [mask-image:linear-gradient(120deg,black,transparent_65%)]" />
        <div className="relative flex max-w-2xl flex-col items-start">
          <span className="grid size-11 place-items-center rounded-2xl bg-[var(--brand-soft)] text-[var(--brand)]"><FileBarChart2 aria-hidden="true" size={21} /></span>
          <h2 className="mt-5 text-2xl font-semibold tracking-[-0.035em]">{working ? "Preparing the processing context" : "Process the reporting sample first"}</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted-strong)]">{working ? "FinGence is checking the current documents. The AI report will appear only after the verified figures are ready." : "Open Data, process the synthetic March or quarter sample, then return here. Reports and AI Report will use that same processing output."}</p>
          {working ? <p role="status" className="mt-5 flex items-center gap-2 text-sm font-semibold text-[var(--brand)]"><LoaderCircle aria-hidden="true" className="animate-spin" size={16} />{status === "processing" ? "Processing documents…" : "Loading saved processing…"}</p> : <Link href="/data" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--brand-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-solid-hover)]">Open Data <ArrowRight aria-hidden="true" size={16} /></Link>}
        </div>
      </section>
    </div>
  );
}

export function ConnectedAiReportPage() {
  const processing = useDemoProcessing();
  const repository = useRef<LocalReportRepository | null>(null);
  const mounted = useRef(true);
  const [prepared, setPrepared] = useState<{ processingId: string; report: LocalManagementReport } | null>(null);
  const [qaStatus, setQaStatus] = useState<QaGatewayStatus>({ available: false });
  const [runs, setRuns] = useState<GroundedSectionRuns>({});
  const [writing, setWriting] = useState<AiReportWritingState | null>(null);
  const [preparationError, setPreparationError] = useState<{ processingId: string; message: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    mounted.current = true;
    repository.current = createIndexedDbReportRepository();
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void qaGatewayStatus().then(status => {
      if (active) setQaStatus(status);
    });
    return () => { active = false; };
  }, [processing.ai?.available]);

  const readyContext = isAiReportReady(processing.context) ? processing.context : null;
  const index = useMemo(
    () => (readyContext ? groundingIndex(readyContext) : null),
    [readyContext],
  );

  useEffect(() => {
    if (!readyContext) return;
    const cached = loadCachedSectionRuns(readyContext.processingId);
    queueMicrotask(() => { if (mounted.current) setRuns(cached); });
  }, [readyContext]);

  useEffect(() => {
    if (!readyContext) return;
    let active = true;
    const processingId = readyContext.processingId;
    void createDemoDocumentReport({
      context: readyContext,
      inputs: processing.inputs,
      warningPolicy: "include",
      generatedAt: processing.processedAt ?? undefined,
    }).then(async generated => {
      if (!active) return;
      setPrepared({ processingId, report: generated.report });
      setPreparationError(null);
      setError("");
      if (!repository.current || !isRegisteredSyntheticReport(generated.report)) return;
      try {
        await repository.current.saveReport(generated.report);
      } catch {
        // Browser IndexedDB unavailable; report remains ready in memory.
      }
    }).catch(value => {
      if (active) setPreparationError({
        processingId,
        message: safeMessage(value, "The AI report could not be prepared from this processing."),
      });
    });
    return () => { active = false; };
  }, [readyContext, processing.inputs, processing.processedAt]);

  const report = readyContext && prepared?.processingId === readyContext.processingId
    ? prepared.report
    : null;
  const currentPreparationError = readyContext && preparationError?.processingId === readyContext.processingId
    ? preparationError.message
    : "";

  const provider: AiReportProviderStatus = qaStatus.available
    ? {
        provider: "GROQ",
        model: qaStatus.model,
        ready: Boolean(index),
        message: qaStatus.sends,
      }
    : {
        provider: null,
        model: "openai/gpt-oss-120b",
        ready: false,
        message: "AI writing is not switched on in this session, so each section displays FinGence's own deterministic summary.",
      };

  async function writeAllSections() {
    if (!readyContext || !index || !qaStatus.available || writing) return;
    setError("");
    setNotice("");
    const next: GroundedSectionRuns = {};
    setRuns({});
    saveCachedSectionRuns(readyContext.processingId, {});
    let completed = 0;
    for (const section of AI_REPORT_SECTIONS) {
      setWriting({ sectionId: section.id, completed, total: AI_REPORT_SECTIONS.length, waitingRateLimit: false });
      const run = await generateAiReportSection(index, report, gatewayQaModel, section.id, {
        onWaiting: waitingRateLimit => {
          if (mounted.current) {
            setWriting({ sectionId: section.id, completed, total: AI_REPORT_SECTIONS.length, waitingRateLimit });
          }
        },
        isCancelled: () => !mounted.current,
      });
      if (!mounted.current) return;
      next[section.id] = run;
      completed += 1;
      setRuns({ ...next });
      saveCachedSectionRuns(readyContext.processingId, next);
    }
    if (!mounted.current) return;
    setWriting(null);
    const acceptedCount = AI_REPORT_SECTIONS.filter(section => next[section.id]?.status === "ANSWERED").length;
    setNotice(
      acceptedCount === AI_REPORT_SECTIONS.length
        ? `All ${acceptedCount} report sections were written by AI and verified against the source figures.`
        : `${acceptedCount} of ${AI_REPORT_SECTIONS.length} sections passed every gate; FinGence's deterministic summary is shown for the rest.`,
    );
  }

  async function writeSingleSection(sectionId: GroundedReportSectionId) {
    if (!readyContext || !index || !qaStatus.available || writing) return;
    setError("");
    setNotice("");
    setWriting({ sectionId, completed: 0, total: 1, waitingRateLimit: false });
    const run = await generateAiReportSection(index, report, gatewayQaModel, sectionId, {
      onWaiting: waitingRateLimit => {
        if (mounted.current) {
          setWriting({ sectionId, completed: 0, total: 1, waitingRateLimit });
        }
      },
      isCancelled: () => !mounted.current,
    });
    if (!mounted.current) return;
    setRuns(current => {
      const updated = { ...current, [sectionId]: run };
      saveCachedSectionRuns(readyContext.processingId, updated);
      return updated;
    });
    setWriting(null);
  }

  if (!readyContext) return <EmptyAiReport status={processing.status} />;
  if (!report && !currentPreparationError) {
    return (
      <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-8 shadow-[0_24px_80px_rgb(15_23_42/0.08)]">
        <p role="status" className="flex items-center gap-3 text-sm font-semibold"><LoaderCircle aria-hidden="true" className="animate-spin text-[var(--brand)]" size={18} />Independently checking the source rows and preparing the AI report…</p>
      </div>
    );
  }
  if (!report) {
    return (
      <section className="rounded-3xl border border-[var(--bad-line)] bg-[var(--bad-soft)] p-6 text-[var(--bad-ink)] sm:p-8">
        <h1 className="text-2xl font-semibold tracking-[-0.035em]">AI report unavailable for this processing</h1>
        <p role="alert" className="mt-2 max-w-2xl text-sm leading-6">{currentPreparationError || "The independent report check did not produce a compatible report."}</p>
        <Link href="/reports" className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold underline underline-offset-4">Return to Reports <ArrowRight aria-hidden="true" size={14} /></Link>
      </section>
    );
  }

  return (
    <AiManagementBrief
      context={readyContext}
      report={report}
      explanation={null}
      runs={runs}
      writing={writing}
      provider={provider}
      generating={writing !== null}
      notice={notice}
      error={error}
      processedAt={processing.processedAt}
      onGenerate={() => void writeAllSections()}
      onWriteSection={sectionId => void writeSingleSection(sectionId)}
      onPrint={() => window.print()}
    />
  );
}
