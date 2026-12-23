import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  FileWarning,
  LoaderCircle,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { LineChart } from "@/components/charts";
import { CONFIDENCE_DEFINITION } from "@/components/demo/confidence";
import { describeQuery } from "@/components/demo/grounded-answer";
import { Table, money, outflow, periodLabel } from "@/components/demo/shared";
import {
  AI_REPORT_SECTIONS,
  FINANCIAL_EXPLANATION_LIMITATION_TEXT,
  formatReportMoney,
  precedingPeriodMonths,
  type GroundedReportSectionId,
  type GroundedSectionRuns,
  type LocalManagementReport,
  type ValidatedFinancialExplanation,
} from "@/lib/ai-reporting";
import { attentionCounts } from "@/lib/demo/attention";
import type { ProcessingContext } from "@/lib/demo/pipeline";
import type { GroundedRun } from "@/lib/grounded-qa/client";
import type { Segment } from "@/lib/grounded-qa/gates";
import { RULES } from "@/lib/poc-anomalies/detector";
import { fromCents, toCents, type SourceRow } from "@/lib/poc-anomalies/source";
import { cashTotals, type BankTotals } from "@/lib/poc-insights/model";
import { CATEGORY_LABEL } from "@/lib/poc-reconciliation/statement";

export type AiReportContext = ProcessingContext & {
  scope: NonNullable<ProcessingContext["scope"]>;
  outputs: ProcessingContext["outputs"] & {
    reconciliation: NonNullable<ProcessingContext["outputs"]["reconciliation"]>;
    totals: NonNullable<ProcessingContext["outputs"]["totals"]>;
    forecast: NonNullable<ProcessingContext["outputs"]["forecast"]>;
    report: NonNullable<ProcessingContext["outputs"]["report"]>;
  };
};

export interface AiReportProviderStatus {
  provider: "GROQ" | null;
  model: string | null;
  ready: boolean;
  message: string;
}

export interface AiReportWritingState {
  sectionId: GroundedReportSectionId;
  completed: number;
  total: number;
  waitingRateLimit: boolean;
}

interface AiManagementBriefProps {
  context: AiReportContext;
  report: LocalManagementReport;
  explanation?: ValidatedFinancialExplanation | null;
  runs?: GroundedSectionRuns;
  writing?: AiReportWritingState | null;
  provider: AiReportProviderStatus | null;
  generating: boolean;
  notice: string;
  error: string;
  processedAt?: string | null;
  onGenerate: () => void;
  onWriteSection?: (sectionId: GroundedReportSectionId) => void;
  onPrint: () => void;
}

const DONUT_COLORS = ["#1d4ed8", "#0891b2", "#8b5cf6", "#0d8a5c", "#f59e0b", "#64748b"];
const OUTFLOW_COLORS = ["#eb6834", "#d97706", "#e11d48", "#8b5cf6", "#0891b2", "#64748b"];

const abs = (value: bigint) => (value < 0n ? -value : value);
const formatUsd = (amount: number) => (amount < 0.01 ? `$${amount.toFixed(4)}` : `$${amount.toFixed(3)}`);

const CHIP_CLASS =
  "rounded bg-[var(--teal-soft)] px-1.5 py-0.5 font-semibold tabular-nums text-[var(--brand-ink)] ring-1 ring-inset ring-[var(--brand-line)]";

/**
 * Highlights currency amounts (e.g. `SGD 74,520.65`, `-MYR 2,692.92`, `SGD -5,387.51`) and
 * percentages (`+3.6%`, `(22.2)%`, `88.8%`) inside deterministic summaries so every section
 * summary gives immediate visual emphasis matching the AI-verified figure chips.
 */
const FIGURE_HIGHLIGHT_PATTERN =
  /((?:[-−+]?\s*)?(?:MYR|SGD|USD|EUR|GBP|AUD|JPY|CNY|HKD|IDR|THB|PHP|RM)\s*[-−+]?\d[\d,]*(?:\.\d+)?|[+-]?\d+(?:\.\d+)?%|\(\d+(?:\.\d+)?\)%)/g;

function HighlightedSummaryText({ text }: { text: string }) {
  const parts = text.split(FIGURE_HIGHLIGHT_PATTERN);
  return (
    <p className="text-[15px] leading-7 text-[var(--ink)] print:text-[12.5px] print:leading-6">
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <mark key={idx} className={CHIP_CLASS}>
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        ),
      )}
    </p>
  );
}

/**
 * Pure SVG donut ring so charts render crisply in both screen and Safari/Chrome print
 * (even when browser "Print backgrounds" is unchecked).
 */
function SvgDonutRing({
  segments,
  centerTop,
  centerBottom,
  ariaLabel,
}: {
  segments: readonly { label: string; value: number; color: string }[];
  centerTop: string;
  centerBottom: string;
  ariaLabel: string;
}) {
  const size = 128;
  const strokeWidth = 20;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = segments.reduce((sum, seg) => sum + Math.max(0, seg.value), 0) || 100;
  const arcs = segments.map((seg, index) => {
    const fraction = Math.max(0, seg.value) / total;
    const before = segments.slice(0, index).reduce((sum, item) => sum + Math.max(0, item.value) / total, 0);
    return { ...seg, dashLength: fraction * circumference, dashOffset: -before * circumference };
  });

  return (
    <div className="relative grid size-32 shrink-0 place-items-center print:size-28">
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="size-full -rotate-90" role="img" aria-label={ariaLabel}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#e4e6ec" strokeWidth={strokeWidth} />
        {arcs.map(seg => {
          return (
            <circle
              key={seg.label}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={strokeWidth}
              strokeDasharray={`${seg.dashLength} ${circumference}`}
              strokeDashoffset={seg.dashOffset}
            />
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        <div>
          <div className="text-sm font-bold tabular-nums text-[var(--ink)]">{centerTop}</div>
          <div className="text-[10px] font-medium text-[var(--muted)]">{centerBottom}</div>
        </div>
      </div>
    </div>
  );
}

function topCounterparties(rows: readonly SourceRow[], direction: "Credit" | "Debit", limit = 5) {
  const groups = new Map<string, { total: bigint; count: number }>();
  for (const row of rows) {
    if (row.direction !== direction) continue;
    const entry = groups.get(row.counterparty) ?? { total: 0n, count: 0 };
    entry.total += abs(toCents(row.signedAmount));
    entry.count += 1;
    groups.set(row.counterparty, entry);
  }
  return [...groups.entries()]
    .map(([name, group]) => ({ name, ...group }))
    .sort((a, b) => Number(b.total - a.total) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

function sharePercent(part: bigint, whole: string): { number: number; text: string } {
  const denom = abs(toCents(whole));
  if (denom === 0n) return { number: 0, text: "N/A" };
  const tenths = Number((part * 1000n) / denom);
  return { number: tenths / 10, text: `${(tenths / 10).toFixed(1)}%` };
}

function donutSegments(
  items: readonly { name: string; total: bigint }[],
  whole: string,
  palette: readonly string[],
): Array<{ label: string; value: number; color: string; amountCents: bigint }> {
  const denom = abs(toCents(whole));
  if (denom === 0n || !items.length) return [{ label: "No activity", value: 100, color: "#cbd5e1", amountCents: 0n }];
  const topSum = items.reduce((acc, item) => acc + item.total, 0n);
  const remainder = denom > topSum ? denom - topSum : 0n;
  const raw = [
    ...items.map((item, idx) => ({
      label: item.name,
      rawPct: Number((item.total * 10000n) / denom) / 100,
      color: palette[idx % palette.length],
      amountCents: item.total,
    })),
    ...(remainder > 0n
      ? [{
          label: "Other counterparties",
          rawPct: Number((remainder * 10000n) / denom) / 100,
          color: palette[palette.length - 1],
          amountCents: remainder,
        }]
      : []),
  ];
  const totalPct = raw.reduce((acc, item) => acc + item.rawPct, 0) || 100;
  return raw.map(item => ({
    label: item.label,
    value: Math.max(0.5, (item.rawPct / totalPct) * 100),
    color: item.color,
    amountCents: item.amountCents,
  }));
}

function priorPeriodTotals(context: AiReportContext): { months: string[]; totals: BankTotals } | null {
  const history = context.outputs.history;
  if (!history.accepted || !context.scope.months.length) return null;
  const prior = precedingPeriodMonths(context.scope.months);
  if (!prior.every(month => history.months.includes(month))) return null;
  return {
    months: prior,
    totals: cashTotals(history.rows.filter(row => prior.includes(row.period))),
  };
}

function deltaChange(current: string, previous: string): { delta: bigint; percent: string } {
  const a = toCents(current);
  const b = toCents(previous);
  const delta = a - b;
  if (b === 0n) return { delta, percent: "N/A" };
  const tenths = (delta * 1000n) / abs(b);
  const formatted = (Number(abs(tenths)) / 10).toFixed(1);
  return { delta, percent: tenths < 0n ? `(${formatted})%` : `+${formatted}%` };
}

function reportClassification(months: readonly string[]): string {
  const sorted = [...months].sort();
  const [year, firstMonth] = (sorted[0] ?? "").split("-").map(Number);
  if (sorted.length === 1) return "Monthly report";
  if (sorted.length === 3 && (firstMonth - 1) % 3 === 0 && sorted[2] === `${year}-${String(firstMonth + 2).padStart(2, "0")}`) {
    return `Quarterly report (Q${(firstMonth + 2) / 3} ${year})`;
  }
  if (sorted.length === 12) return "Annual report";
  return "Period report";
}

function lastDayLabel(ym: string): string {
  const [year, month] = ym.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function periodEndedLabel(months: readonly string[]): string {
  const sorted = [...months].sort();
  const end = lastDayLabel(sorted.at(-1) ?? "");
  const kind = reportClassification(sorted);
  const ordinals = ["first", "second", "third", "fourth"];
  if (kind.startsWith("Quarterly")) {
    const firstMonth = Number(sorted[0].split("-")[1]);
    return `for the ${ordinals[(firstMonth - 1) / 3]} quarter ended ${end}`;
  }
  if (kind === "Monthly report") return `for the month ended ${end}`;
  if (kind === "Annual report") return `for the twelve months ended ${end}`;
  return `for the ${sorted.length} months ended ${end}`;
}

function compactAxisMoney(currency: string) {
  return (value: number) => {
    const absVal = Math.abs(value);
    const sign = value < 0 ? "−" : "";
    if (absVal >= 1_000_000) return `${sign}${currency} ${(absVal / 1_000_000).toFixed(1)}M`;
    if (absVal >= 1_000) return `${sign}${Math.round(absVal / 1_000)}K`;
    return `${sign}${Math.round(absVal)}`;
  };
}

function VerifiedParagraph({ sentences }: { sentences: Segment[][] }) {
  return (
    <p className="text-[15px] leading-7 text-[var(--ink)] print:text-[12.5px] print:leading-6">
      {sentences.map((segments, sIdx) => (
        <span key={sIdx}>
          {segments.map((segment, pIdx) =>
            "text" in segment ? (
              <span key={pIdx}>{segment.text}</span>
            ) : (
              <mark
                key={pIdx}
                title={`${segment.label} (${segment.sources.length} verified source${segment.sources.length === 1 ? "" : "s"})`}
                className={CHIP_CLASS}
              >
                {segment.value}
              </mark>
            ),
          )}{" "}
        </span>
      ))}
    </p>
  );
}

function GroundedProvenanceDrawer({ run }: { run: GroundedRun }) {
  const verdict = run.verdict;
  const sources = verdict?.sentences
    ? [...new Map(verdict.sentences.flat().flatMap(seg => ("value" in seg ? [[seg.ref, seg] as const] : []))).values()]
    : [];
  const cost = run.receipts.reduce((sum, item) => sum + (item.estimatedUsd ?? 0), 0);
  const latency = run.receipts.reduce((sum, item) => sum + item.latencyMs, 0);

  return (
    <details className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-xs print:hidden">
      <summary className="cursor-pointer font-semibold text-[var(--brand-ink)]">
        <Sparkles aria-hidden="true" size={12} className="mr-1.5 inline" />
        Verified facts &amp; gate checks ({sources.length} figure{sources.length === 1 ? "" : "s"} filled in by FinGence)
      </summary>
      <div className="mt-3 space-y-2.5 border-t border-[var(--border)] pt-2.5 text-[var(--muted-strong)]">
        {sources.length ? (
          <div>
            <p className="font-semibold text-[var(--ink)]">Every highlighted value was substituted by FinGence from these verified facts:</p>
            <ul className="mt-1.5 space-y-1 text-[var(--muted)]">
              {sources.map(item => (
                <li key={item.ref}>
                  <strong className="tabular-nums text-[var(--ink)]">{item.value}</strong>: {item.label}; source:{" "}
                  {item.sources.slice(0, 4).map(src => src.id).join(", ")}
                  {item.sources.length > 4 ? ` and ${item.sources.length - 4} more` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {run.queries.length ? (
          <p>
            <strong className="text-[var(--ink)]">Deterministic queries run:</strong>{" "}
            {run.queries.map(describeQuery).join("; ")}.
          </p>
        ) : null}
        <ul className="grid gap-1 sm:grid-cols-2">
          {[...run.planChecks, ...(verdict?.checks ?? [])].map(check => (
            <li key={check.id} className="flex items-start gap-1.5">
              <span aria-hidden="true" className={check.passed ? "font-bold text-[var(--good)]" : "font-bold text-[var(--warn)]"}>
                {check.passed ? "✓" : "!"}
              </span>
              <span>
                <strong className="text-[var(--ink)]">{check.label}:</strong> {check.detail}
              </span>
            </li>
          ))}
        </ul>
        {run.receipts.length ? (
          <p className="text-[11px] text-[var(--muted)]">
            {run.receipts.length} call{run.receipts.length === 1 ? "" : "s"} to {run.receipts[0].model} on Groq,{" "}
            {(latency / 1000).toFixed(1)} s,{" "}
            {run.receipts.map(r => `${r.inputTokens ?? "-"}/${r.outputTokens ?? "-"}`).join(" + ")} tokens,{" "}
            {formatUsd(cost)}
          </p>
        ) : null}
      </div>
    </details>
  );
}

function SectionNarrativeBox({
  sectionId,
  run,
  legacyText,
  fallbackText,
  isWritingThis,
  waitingRateLimit,
  canWrite,
  busyAny,
  onRewrite,
}: {
  sectionId: GroundedReportSectionId;
  run?: GroundedRun;
  legacyText?: string;
  fallbackText: string;
  isWritingThis: boolean;
  waitingRateLimit: boolean;
  canWrite: boolean;
  busyAny: boolean;
  onRewrite?: (sectionId: GroundedReportSectionId) => void;
}) {
  const accepted = run?.status === "ANSWERED" && run.verdict?.sentences ? run.verdict.sentences : null;

  return (
    <div className="rounded-2xl border border-[var(--brand-line)]/75 bg-[var(--brand-soft)]/40 p-4 sm:p-5 print:rounded-xl print:border-slate-300 print:bg-transparent print:p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.11em] text-[var(--brand-ink)]">
          <Sparkles aria-hidden="true" size={13} />
          {accepted ? "AI commentary" : legacyText ? "AI management perspective" : "Section summary"}
        </span>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {isWritingThis ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--brand-ink)]">
              <LoaderCircle aria-hidden="true" className="animate-spin" size={12} />
              {waitingRateLimit ? "Waiting for rate limit…" : "Writing…"}
            </span>
          ) : accepted || legacyText ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--good-line)] bg-[var(--good-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--good-ink)]">
              <CheckCircle2 aria-hidden="true" size={12} />
              AI verified
            </span>
          ) : run ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--warn-line)] bg-[var(--warn-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--warn-ink)]">
              <ShieldAlert aria-hidden="true" size={12} />
              {run.status === "UNAVAILABLE" ? "AI unavailable" : "AI withheld"}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--muted-strong)]">
              <ShieldCheck aria-hidden="true" size={12} />
              Figures verified
            </span>
          )}
          {canWrite && onRewrite ? (
            <button
              type="button"
              disabled={busyAny}
              onClick={() => onRewrite(sectionId)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw aria-hidden="true" size={11} />
              {run ? "Rewrite" : "Explain section"}
            </button>
          ) : null}
        </div>
      </div>

      {accepted ? (
        <VerifiedParagraph sentences={accepted} />
      ) : legacyText ? (
        <HighlightedSummaryText text={legacyText} />
      ) : (
        <HighlightedSummaryText text={fallbackText} />
      )}

      {run && !accepted ? (
        <p className="mt-2 text-xs text-[var(--muted)] print:hidden">
          {run.status === "UNAVAILABLE"
            ? `AI service unavailable (${run.error ?? "unavailable"}); showing FinGence's verified summary.`
            : "AI draft did not pass every verification gate; showing FinGence's verified summary."}
        </p>
      ) : null}

      {run ? <GroundedProvenanceDrawer run={run} /> : null}
    </div>
  );
}

function Metric({
  label,
  value,
  detail,
  deltaBadge,
  tone = "brand",
}: {
  label: string;
  value: string;
  detail: string;
  deltaBadge?: string | null;
  tone?: "brand" | "teal" | "amber" | "plain";
}) {
  const colour = {
    brand: "bg-[var(--brand)]",
    teal: "bg-[var(--good)]",
    amber: "bg-[var(--warn)]",
    plain: "bg-[var(--border-strong)]",
  }[tone];
  return (
    <div className="relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-4 print:break-inside-avoid print:rounded-xl print:p-3">
      <span aria-hidden="true" className={`absolute inset-y-4 left-0 w-[3px] rounded-r-full ${colour} print:hidden`} />
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-[var(--muted)] print:text-[10px]">{label}</p>
        {deltaBadge ? (
          <span className="rounded-full bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--muted-strong)] ring-1 ring-inset ring-[var(--border)] print:px-1.5 print:text-[9px]">
            {deltaBadge}
          </span>
        ) : null}
      </div>
      <p className="mt-2 whitespace-nowrap text-xl font-semibold tracking-[-0.03em] tabular-nums text-[var(--ink)] sm:text-2xl print:mt-1 print:text-[15px]">
        {value}
      </p>
      <p className="mt-1 text-xs leading-5 text-[var(--muted)] print:text-[10px] print:leading-4">{detail}</p>
    </div>
  );
}

function ReviewCard({
  icon,
  label,
  count,
  detail,
  href,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  count: number;
  detail: string;
  href: string;
  tone: "warn" | "good" | "plain";
}) {
  const colour =
    tone === "warn"
      ? "border-[var(--warn-line)] bg-[var(--warn-soft)] text-[var(--warn-ink)]"
      : tone === "good"
        ? "border-[var(--good-line)] bg-[var(--good-soft)] text-[var(--good-ink)]"
        : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)]";
  return (
    <Link href={href} className={`group rounded-2xl border p-4 transition-transform hover:-translate-y-0.5 print:break-inside-avoid print:rounded-xl print:p-3 ${colour}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-9 place-items-center rounded-xl bg-white/65 text-slate-900 print:hidden">{icon}</span>
        <span className="text-2xl font-semibold tabular-nums print:text-lg">{count}</span>
      </div>
      <p className="mt-3 text-sm font-semibold print:mt-1 print:text-xs">{label}</p>
      <p className="mt-1 text-xs leading-5 opacity-85 print:text-[10px] print:leading-4">{detail}</p>
      <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold print:hidden">
        Open details <ArrowRight aria-hidden="true" size={13} className="transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}

/** Pure SVG horizontal bar so bar fills print cleanly even without "Print backgrounds". */
function ProportionalBar({
  label,
  valueLabel,
  sublabel,
  ratio,
  color,
}: {
  label: string;
  valueLabel: string;
  sublabel?: string;
  ratio: number;
  color: string;
}) {
  const pct = Math.min(100, Math.max(2, ratio * 100));
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="font-medium text-[var(--ink)]">{label}</span>
        <span className="font-semibold tabular-nums text-[var(--ink)]">
          {valueLabel}
          {sublabel ? <span className="ml-1.5 font-normal text-[var(--muted)]">({sublabel})</span> : null}
        </span>
      </div>
      <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="block h-2.5 w-full overflow-hidden rounded-full" aria-hidden="true">
        <rect x="0" y="0" width="100" height="4" rx="2" fill="#e4e6ec" />
        <rect x="0" y="0" width={pct} height="4" rx="2" fill={color} />
      </svg>
    </div>
  );
}

const navAnchors = [
  ["01", "Executive take", "#executive-take"],
  ["02", "Cash activity", "#cash-activity"],
  ["03", "Counterparties", "#counterparties"],
  ["04", "Controls & reconciliation", "#controls"],
  ["05", "Review desk", "#review-desk"],
  ["06", "Outlook & limits", "#outlook"],
] as const;

export function AiManagementBrief({
  context,
  report,
  explanation = null,
  runs = {},
  writing = null,
  provider,
  generating,
  notice,
  error,
  onGenerate,
  onWriteSection,
  onPrint,
}: AiManagementBriefProps) {
  const scope = context.scope;
  const output = context.outputs;
  const reconciliation = output.reconciliation;
  const rep = output.report;
  const cur = scope.currency;
  const attention = attentionCounts(context);

  const matched = reconciliation.counts.MATCH_EXACT + reconciliation.counts.MATCH_DATE_SHIFT;
  const exceptions = reconciliation.results.length - matched;
  const unexplained = output.resolution ? output.resolution.totals.resolutions.UNEXPLAINED : exceptions;
  const resolvedByRules = Math.max(0, exceptions - unexplained);
  const matchRate = reconciliation.results.length
    ? Math.round((matched / reconciliation.results.length) * 1000) / 10
    : 0;

  const prior = priorPeriodTotals(context);
  const inDelta = prior ? deltaChange(rep.cash.credits, prior.totals.credits) : null;
  const outDelta = prior ? deltaChange(rep.cash.debits.replace(/^-/, ""), prior.totals.debits.replace(/^-/, "")) : null;
  const netDelta = prior ? deltaChange(rep.cash.net, prior.totals.net) : null;

  const monthlySeries = (() => {
    const sourceRows = output.history.accepted
      ? output.history.rows
      : scope.months.length > 1
        ? output.bankRows
        : [];
    const monthKeys = output.history.accepted
      ? output.history.months
      : scope.months.length > 1
        ? scope.months
        : [];
    return monthKeys.map(ym => ({ ym, ...cashTotals(sourceRows.filter(row => row.period === ym)) }));
  })();

  const dailySeries = (() => {
    if (monthlySeries.length > 1) return [];
    const byDate = new Map<string, { credits: bigint; debits: bigint }>();
    for (const row of output.bankRows) {
      const bucket = byDate.get(row.date) ?? { credits: 0n, debits: 0n };
      const signed = toCents(row.signedAmount);
      if (signed > 0n) bucket.credits += signed;
      else bucket.debits += -signed;
      byDate.set(row.date, bucket);
    }
    let cumulative = 0n;
    return [...byDate.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, bucket]) => {
        cumulative += bucket.credits - bucket.debits;
        return {
          date,
          label: date.slice(5),
          credits: Number(bucket.credits) / 100,
          debits: Number(bucket.debits) / 100,
          cumulativeNet: Number(cumulative) / 100,
        };
      });
  })();

  const topIn = topCounterparties(output.bankRows, "Credit", 5);
  const topOut = topCounterparties(output.bankRows, "Debit", 5);
  const inDonut = donutSegments(topIn, rep.cash.credits, DONUT_COLORS);
  const outDonut = donutSegments(topOut, rep.cash.debits, OUTFLOW_COLORS);

  const reconTotal = Math.max(1, reconciliation.results.length);
  const reconDonut = [
    { label: "Matched directly (exact)", value: (reconciliation.counts.MATCH_EXACT / reconTotal) * 100, color: "#0d8a5c" },
    { label: "Matched (posting-date shift)", value: (reconciliation.counts.MATCH_DATE_SHIFT / reconTotal) * 100, color: "#0891b2" },
    { label: "Resolved by stated rules", value: (resolvedByRules / reconTotal) * 100, color: "#1d4ed8" },
    { label: "Unexplained", value: (unexplained / reconTotal) * 100, color: "#c42a4a" },
  ].filter(seg => seg.value > 0);

  const statements = output.periods.length
    ? output.periods
    : output.statement
      ? [{ period: scope.period, statement: output.statement }]
      : [];
  const statementItems = statements.flatMap(({ period, statement }) =>
    [...statement.bank.items, ...statement.ledger.items, ...statement.other].map(item => ({
      period,
      ...item,
    })),
  );

  const anomalyRes = output.anomalyResolution;
  const anomalyItems = anomalyRes?.items ?? [];
  const flaggedAnomalies = anomalyItems.filter(item => item.resolution === "FLAGGED");
  const confirmedAnomalies = anomalyItems.length - flaggedAnomalies.length;

  const forecast = output.forecast.forecast;
  const forecastChartPoints = (() => {
    if (forecast.status !== "AVAILABLE" || monthlySeries.length === 0) return null;
    const recent = monthlySeries.slice(-6);
    const labels = [...recent.map(m => m.ym.slice(2)), `${forecast.period.slice(2)} (base)`];
    const actualIn = [...recent.map(m => Number(m.credits)), null];
    const actualOut = [...recent.map(m => Math.abs(Number(m.debits))), null];
    const baselineIn = recent.map((_, idx) => (idx === recent.length - 1 ? Number(recent[idx].credits) : null)).concat(Number(forecast.credits));
    const baselineOut = recent.map((_, idx) => (idx === recent.length - 1 ? Math.abs(Number(recent[idx].debits)) : null)).concat(Math.abs(Number(forecast.debits)));
    return { labels, actualIn, actualOut, baselineIn, baselineOut };
  })();

  const backtestRows = (() => {
    if (forecast.status !== "AVAILABLE") return [];
    const pick = (metric: "credits" | "debits" | "net", label: string) => {
      const m6 = forecast.backtest[metric].methods.find(item => item.method === "MEAN_6");
      const last = forecast.backtest[metric].methods.find(item => item.method === "LAST_MONTH");
      if (!m6) return null;
      return [
        label,
        m6.wape !== null ? `${m6.wape}%` : "N/A",
        money(cur, m6.mae),
        last?.wape !== null && last?.wape !== undefined ? `${last.wape}%` : "N/A",
        `${m6.tests} months`,
      ];
    };
    return [
      pick("credits", "Cash in (receipts)"),
      pick("debits", "Cash out (payments)"),
      pick("net", "Net cash movement"),
    ].filter((row): row is string[] => Boolean(row));
  })();

  const model = provider?.model ?? explanation?.generation.modelIdentifier ?? "openai/gpt-oss-120b";
  const reportPeriod = report.quarterlyActivity?.current.period.label ?? periodLabel(scope.period);
  const canWrite = Boolean(provider?.ready);
  const writtenCount = AI_REPORT_SECTIONS.filter(sec => runs[sec.id]?.status === "ANSWERED").length;
  const attemptedCount = Object.keys(runs).length;

  const fallback: Record<GroundedReportSectionId, string> = {
    summary: `In ${periodLabel(scope.period)}, cash in was ${money(cur, rep.cash.credits)} across ${rep.cash.creditRows} receipts and cash out was ${outflow(cur, rep.cash.debits)} across ${rep.cash.debitRows} payments, leaving a net cash movement of ${money(cur, rep.cash.net)}.${prior && netDelta ? ` Net cash movement changed by ${money(cur, fromCents(netDelta.delta))} (${netDelta.percent}) against ${periodLabel(prior.months.length > 1 ? `${prior.months[0]}/${prior.months.at(-1)}` : prior.months[0])}.` : ""} ${matched} of ${reconciliation.results.length} records matched the books directly (${matchRate}%)${output.resolution ? `, FinGence's stated rules resolved ${resolvedByRules} of the ${exceptions} matcher exceptions, and ${unexplained} remain unexplained` : ""}. ${attention.anomalies} bank record${attention.anomalies === 1 ? " remains" : "s remain"} open for review.`,
    cashTrend: monthlySeries.length > 1
      ? `Verified bank history spans ${monthlySeries.length} months from ${periodLabel(monthlySeries[0].ym)} to ${periodLabel(monthlySeries.at(-1)!.ym)}. In ${periodLabel(scope.period)}, cash in totalled ${money(cur, rep.cash.credits)} and cash out totalled ${outflow(cur, rep.cash.debits)} (net ${money(cur, rep.cash.net)}).${prior && inDelta && outDelta ? ` Compared with the preceding period, cash in changed by ${money(cur, fromCents(inDelta.delta))} (${inDelta.percent}) and cash out changed by ${money(cur, fromCents(outDelta.delta))} (${outDelta.percent}).` : ""}`
      : `Across ${periodLabel(scope.period)}, ${rep.cash.creditRows} receipts contributed ${money(cur, rep.cash.credits)} and ${rep.cash.debitRows} payments totalled ${outflow(cur, rep.cash.debits)}, resulting in cumulative net movement of ${money(cur, rep.cash.net)}.`,
    counterparties: `Cash in of ${money(cur, rep.cash.credits)} came across ${rep.cash.creditRows} receipts${topIn[0] ? `, led by ${topIn[0].name} at ${money(cur, fromCents(topIn[0].total))} (${sharePercent(topIn[0].total, rep.cash.credits).text} of cash in)` : ""}. Cash out of ${outflow(cur, rep.cash.debits)} spanned ${rep.cash.debitRows} payments${topOut[0] ? `, led by ${topOut[0].name} at ${money(cur, fromCents(topOut[0].total))} (${sharePercent(topOut[0].total, rep.cash.debits).text} of cash out)` : ""}.`,
    reconciliation: `Bank cash movement of ${money(cur, reconciliation.cashMovement.bank)} compared against ledger movement of ${money(cur, reconciliation.cashMovement.ledger)} gives a signed difference of ${money(cur, reconciliation.cashMovement.signedDifference)}. ${matched} records matched directly (${matchRate}%: ${reconciliation.counts.MATCH_EXACT} exact and ${reconciliation.counts.MATCH_DATE_SHIFT} posting-date shift)${output.resolution ? `; stated rules resolved ${resolvedByRules} of ${exceptions} exceptions and left ${unexplained} unexplained` : ""}.`,
    review: `${anomalyRes ? `${anomalyItems.length} bank record${anomalyItems.length === 1 ? " was" : "s were"} marked by anomaly rules: the general ledger confirms ${confirmedAnomalies}, and ${flaggedAnomalies.length} remain open for review.` : `${output.anomalies.length} bank record${output.anomalies.length === 1 ? " is" : "s are"} marked for review.`} Independent C1 verification checked ${report.evidenceBundle.quality.acceptedCount} accepted rows (${report.evidenceBundle.quality.rejectedCount} rejected excluded) and noted ${report.anomalies.length} statistical amount candidate${report.anomalies.length === 1 ? "" : "s"}.`,
    outlook: forecast.status === "AVAILABLE"
      ? `For ${periodLabel(forecast.period)}, the six-month mechanical baseline (${periodLabel(forecast.basis.first)} to ${periodLabel(forecast.basis.last)}) is cash in ${money(cur, forecast.credits)}, cash out ${outflow(cur, forecast.debits)}, and net movement ${money(cur, forecast.net)}.`
      : `Next-period cash baseline is unavailable: ${forecast.detail}`,
  };

  const maxCashBridge = Math.max(
    Number(abs(toCents(rep.cash.credits))),
    Number(abs(toCents(rep.cash.debits))),
    Number(abs(toCents(reconciliation.cashMovement.ledger))),
    1,
  );

  const limitations = explanation?.limitationCodes.slice(0, 4).map(code => FINANCIAL_EXPLANATION_LIMITATION_TEXT[code]) ?? [
    "Prepared on a cash movement basis from the verified bank statement, general ledger, and bank history; not an audited financial statement.",
    "FinGence owns the figures; AI contributes review-required wording.",
    "Counterparties are grouped strictly by source name without accounting classification.",
    CONFIDENCE_DEFINITION,
  ];

  return (
    <div className="space-y-6 print:space-y-0">
      <header className="print:hidden">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--brand)]">Management intelligence</p>
            <h1 className="mt-2 text-[36px] font-semibold leading-none tracking-[-0.055em] text-[var(--ink)] sm:text-[48px]">AI report</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted-strong)]">FinGence owns the figures; AI contributes review-required wording.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onPrint}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-4 text-sm font-semibold hover:bg-[var(--surface-subtle)]"
            >
              <Printer aria-hidden="true" size={17} />Print or save PDF
            </button>
            <button
              type="button"
              onClick={onGenerate}
              disabled={generating || !canWrite}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--brand-solid)] px-4 text-sm font-semibold text-white hover:bg-[var(--brand-solid-hover)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {generating ? <LoaderCircle aria-hidden="true" className="animate-spin" size={17} /> : <Sparkles aria-hidden="true" size={17} />}
              {writing
                ? writing.waitingRateLimit
                  ? "Waiting for AI rate limit…"
                  : writing.total > 1
                    ? `Writing section ${writing.completed + 1} of ${writing.total}…`
                    : "Writing section…"
                : attemptedCount > 0 || explanation
                  ? "Write all sections again"
                  : "Write all sections with AI"}
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-semibold">
            <BrainCircuit aria-hidden="true" size={14} />{model} on Groq
          </span>
          <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5">{reportPeriod} ({cur})</span>
          <span className="rounded-full border border-[var(--good-line)] bg-[var(--good-soft)] px-3 py-1.5 font-semibold text-[var(--good-ink)]">
            Independent C1 check passed ({report.evidenceBundle.quality.acceptedCount} rows)
          </span>
          <span className="rounded-full border border-[var(--warn-line)] bg-[var(--warn-soft)] px-3 py-1.5 text-[var(--warn-ink)]">
            Draft for review
          </span>
          {attemptedCount > 0 && !generating ? (
            <span className="rounded-full border border-[var(--brand-line)] bg-[var(--brand-soft)] px-3 py-1.5 font-semibold text-[var(--brand-ink)]">
              {writtenCount} of {AI_REPORT_SECTIONS.length} sections AI-written
            </span>
          ) : null}
        </div>

        {!canWrite && provider?.message ? (
          <p className="mt-4 rounded-2xl border border-[var(--warn-line)] bg-[var(--warn-soft)] p-4 text-sm leading-6 text-[var(--warn-ink)]">
            {provider.message}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="mt-4 rounded-2xl border border-[var(--good-line)] bg-[var(--good-soft)] p-4 text-sm text-[var(--good-ink)]">
            {notice}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-4 rounded-2xl border border-[var(--bad-line)] bg-[var(--bad-soft)] p-4 text-sm text-[var(--bad-ink)]">
            {error}
          </p>
        ) : null}
      </header>

      <article className="overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_24px_80px_rgb(15_23_42/0.08)] print:overflow-visible print:rounded-none print:border-0 print:shadow-none">
        {/* Clean report masthead */}
        <div className="border-b border-[var(--border)] bg-[linear-gradient(135deg,var(--brand-soft),var(--surface)_55%,var(--good-soft))] px-5 py-7 sm:px-8 sm:py-8 lg:px-10 print:bg-none print:px-0 print:pb-5 print:pt-0">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--brand)]">
              {reportClassification(scope.months)}
            </p>
            <h2 className="mt-2 text-3xl font-extrabold tracking-[-0.04em] text-[var(--ink)] sm:text-4xl print:text-2xl">
              {scope.businessName}
            </h2>
            <p className="mt-1 text-base font-medium text-[var(--muted-strong)] print:text-xs">
              Cash &amp; reconciliation report {periodEndedLabel(scope.months)} ({cur})
            </p>
          </div>

          {/* Top-level KPI summary strip */}
          <dl className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4 print:mt-4 print:grid-cols-4 print:gap-2.5">
            <Metric
              label={`Cash in ${cur}`}
              value={money(cur, rep.cash.credits)}
              detail={`${rep.cash.creditRows} bank receipts`}
              deltaBadge={inDelta ? inDelta.percent : null}
              tone="teal"
            />
            <Metric
              label={`Cash out ${cur}`}
              value={outflow(cur, rep.cash.debits)}
              detail={`${rep.cash.debitRows} bank payments`}
              deltaBadge={outDelta ? outDelta.percent : null}
              tone="amber"
            />
            <Metric
              label="Net cash movement"
              value={money(cur, rep.cash.net)}
              detail="Cash in minus cash out"
              deltaBadge={netDelta ? netDelta.percent : null}
              tone="brand"
            />
            <Metric
              label="Matched with the books"
              value={`${matchRate}%`}
              detail={`${matched} of ${reconciliation.results.length} directly, ${unexplained} unexplained`}
              tone={unexplained > 0 ? "amber" : "teal"}
            />
          </dl>
        </div>

        {/* IMPORTANT: `print:block` prevents the hidden <aside> from trapping the main content in the 220px column when printing */}
        <div className="grid lg:grid-cols-[220px_minmax(0,1fr)] print:block">
          <aside className="hidden border-r border-[var(--border)] bg-[var(--surface-subtle)] p-6 lg:block print:hidden">
            <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[var(--muted)]">Report outline</p>
            <nav aria-label="AI report sections" className="mt-4 space-y-1">
              {navAnchors.map(([number, label, href]) => (
                <a
                  key={href}
                  href={href}
                  className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-[var(--muted-strong)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                >
                  <span className="font-mono text-[10px] text-[var(--brand)]">{number}</span>
                  <span className="font-medium">{label}</span>
                </a>
              ))}
            </nav>
            <div className="mt-8 space-y-3 border-t border-[var(--border)] pt-5 text-xs leading-5 text-[var(--muted)]">
              <div>
                <p className="font-semibold text-[var(--ink)]">Verified sources</p>
                <ul className="mt-1 space-y-1">
                  {rep.sources.map(src => (
                    <li key={src.sha256} className="break-words">
                      <span className="font-medium text-[var(--muted-strong)]">{src.role.replace("_", " ").toLowerCase()}:</span>{" "}
                      {src.name}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="font-semibold text-[var(--ink)]">C1 check fingerprint</p>
                <p className="mt-0.5 font-mono text-[10px]">{report.dataset.fileSha256.slice(0, 16)}…</p>
              </div>
            </div>
          </aside>

          <div className="min-w-0 px-5 sm:px-8 lg:px-10 print:px-0">
            {/* Period-over-period Summary of Results table */}
            {prior ? (
              <section aria-labelledby="summary-of-results-heading" className="border-b border-[var(--border)] py-7 print:break-inside-avoid print:py-5">
                <h2 id="summary-of-results-heading" className="mb-3 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--brand-ink)]">
                  Summary of results vs preceding period
                </h2>
                <Table
                  caption={`${periodLabel(scope.period)} against ${periodLabel(prior.months.length > 1 ? `${prior.months[0]}/${prior.months.at(-1)}` : prior.months[0])}`}
                  stack={false}
                  numeric={[1, 2, 3, 4]}
                  columns={[
                    `In ${cur}`,
                    periodLabel(scope.period),
                    periodLabel(prior.months.length > 1 ? `${prior.months[0]}/${prior.months.at(-1)}` : prior.months[0]),
                    "Increase (decrease)",
                    "%",
                  ]}
                  rows={(
                    [
                      ["Cash in", rep.cash.credits, prior.totals.credits],
                      ["Cash out", rep.cash.debits.replace(/^-/, ""), prior.totals.debits.replace(/^-/, "")],
                      ["Net movement", rep.cash.net, prior.totals.net],
                    ] as const
                  )
                    .map(([label, nowVal, prevVal]) => {
                      const d = deltaChange(nowVal, prevVal);
                      return [label, money(cur, nowVal), money(cur, prevVal), money(cur, fromCents(d.delta)), d.percent];
                    })
                    .concat([
                      [
                        "Receipts (count)",
                        String(rep.cash.creditRows),
                        String(prior.totals.creditRows),
                        String(rep.cash.creditRows - prior.totals.creditRows),
                        "N/A",
                      ],
                      [
                        "Payments (count)",
                        String(rep.cash.debitRows),
                        String(prior.totals.debitRows),
                        String(rep.cash.debitRows - prior.totals.debitRows),
                        "N/A",
                      ],
                    ])}
                />
              </section>
            ) : null}

            {/* 01. Executive take */}
            <section id="executive-take" className="scroll-mt-24 border-b border-[var(--border)] py-8 sm:py-9 print:py-5">
              <div className="mb-4 flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-[var(--brand)]">01</span>
                <h2 className="text-xl font-semibold tracking-[-0.025em] text-[var(--ink)] print:text-base">Executive take</h2>
              </div>

              <SectionNarrativeBox
                sectionId="summary"
                run={runs.summary}
                legacyText={explanation ? `${explanation.managementSummary} ${explanation.sectionNarratives.reportScope}` : undefined}
                fallbackText={fallback.summary}
                isWritingThis={writing?.sectionId === "summary"}
                waitingRateLimit={Boolean(writing?.waitingRateLimit)}
                canWrite={canWrite}
                busyAny={generating}
                onRewrite={onWriteSection}
              />

              <div className="mt-5 grid gap-4 lg:grid-cols-2 print:mt-4 print:grid-cols-2">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 sm:p-5 print:break-inside-avoid print:rounded-xl print:bg-transparent print:p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
                    Cash &amp; book movement bridge
                  </p>
                  <div className="mt-4 space-y-3.5">
                    <ProportionalBar
                      label="Bank cash in (receipts)"
                      valueLabel={money(cur, rep.cash.credits)}
                      sublabel={`${rep.cash.creditRows} rows`}
                      ratio={Number(abs(toCents(rep.cash.credits))) / maxCashBridge}
                      color="#1d4ed8"
                    />
                    <ProportionalBar
                      label="Bank cash out (payments)"
                      valueLabel={outflow(cur, rep.cash.debits)}
                      sublabel={`${rep.cash.debitRows} rows`}
                      ratio={Number(abs(toCents(rep.cash.debits))) / maxCashBridge}
                      color="#eb6834"
                    />
                    <ProportionalBar
                      label="Net bank cash movement"
                      valueLabel={money(cur, rep.cash.net)}
                      ratio={Number(abs(toCents(rep.cash.net))) / maxCashBridge}
                      color="#1baf7a"
                    />
                    <ProportionalBar
                      label="General ledger cash movement"
                      valueLabel={money(cur, reconciliation.cashMovement.ledger)}
                      sublabel={`Diff ${money(cur, reconciliation.cashMovement.signedDifference)}`}
                      ratio={Number(abs(toCents(reconciliation.cashMovement.ledger))) / maxCashBridge}
                      color="#8b5cf6"
                    />
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-4 sm:p-5 print:break-inside-avoid print:rounded-xl print:bg-transparent print:p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
                    Pipeline verification ({context.stages.filter(st => st.decision === "AUTO_ACCEPTED").length}/{context.stages.length} passed)
                  </p>
                  <ul className="mt-3 space-y-2 text-xs">
                    {context.stages.slice(0, 6).map(stage => (
                      <li key={stage.id} className="flex items-start justify-between gap-3 rounded-xl bg-[var(--surface)] px-3 py-2 print:border print:border-slate-200 print:py-1.5">
                        <div>
                          <p className="font-semibold text-[var(--ink)]">{stage.title}</p>
                          <p className="mt-0.5 text-[11px] text-[var(--muted)] print:hidden">{stage.summary.replaceAll(" \u00b7 ", ", ").replaceAll("\u00b7", " ")}</p>
                        </div>
                        <span className="shrink-0 rounded-full bg-[var(--good-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--good-ink)]">
                          {stage.decision === "AUTO_ACCEPTED" ? "Verified" : stage.decision}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>

            {/* 02. Cash activity */}
            <section id="cash-activity" className="scroll-mt-24 border-b border-[var(--border)] py-8 sm:py-9 print:py-5">
              <div className="mb-4 flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-[var(--brand)]">02</span>
                <h2 className="text-xl font-semibold tracking-[-0.025em] text-[var(--ink)] print:text-base">Cash activity</h2>
              </div>

              <SectionNarrativeBox
                sectionId="cashTrend"
                run={runs.cashTrend}
                legacyText={explanation?.sectionNarratives.sourceActivity}
                fallbackText={fallback.cashTrend}
                isWritingThis={writing?.sectionId === "cashTrend"}
                waitingRateLimit={Boolean(writing?.waitingRateLimit)}
                canWrite={canWrite}
                busyAny={generating}
                onRewrite={onWriteSection}
              />

              {monthlySeries.length > 1 ? (
                <div className="mt-5 space-y-5 print:mt-4 print:space-y-4">
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 print:break-inside-avoid print:rounded-xl print:p-3.5">
                    <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
                      Monthly cash in, cash out &amp; net movement ({monthlySeries.length} months)
                    </h3>
                    <LineChart
                      ariaLabel="Monthly cash in, cash out, and net cash movement"
                      labels={monthlySeries.map(item => item.ym.slice(2))}
                      formatValue={compactAxisMoney(cur)}
                      height={240}
                      series={[
                        { label: "Cash in", color: "#1d4ed8", values: monthlySeries.map(item => Number(item.credits)), fill: true },
                        { label: "Cash out", color: "#eb6834", values: monthlySeries.map(item => Math.abs(Number(item.debits))) },
                        { label: "Net movement", color: "#1baf7a", values: monthlySeries.map(item => Number(item.net)), dashed: true },
                      ]}
                    />
                  </div>

                  <div className="print:break-inside-avoid">
                    <Table
                      caption={`Monthly cash schedule (most recent ${Math.min(8, monthlySeries.length)} months)`}
                      stack={false}
                      numeric={[1, 2, 3, 4, 5]}
                      columns={["Month", "Receipts", "Cash in", "Payments", "Cash out", "Net movement"]}
                      rows={monthlySeries.slice(-8).map(item => [
                        periodLabel(item.ym),
                        String(item.creditRows),
                        money(cur, item.credits),
                        String(item.debitRows),
                        outflow(cur, item.debits),
                        money(cur, item.net),
                      ])}
                    />
                  </div>
                </div>
              ) : dailySeries.length > 1 ? (
                <div className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 print:mt-4 print:break-inside-avoid print:rounded-xl print:p-3.5">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
                    Daily cash activity &amp; cumulative net movement ({periodLabel(scope.period)})
                  </h3>
                  <LineChart
                    ariaLabel="Daily cash in, cash out, and cumulative net movement"
                    labels={dailySeries.map(d => d.label)}
                    formatValue={compactAxisMoney(cur)}
                    height={230}
                    series={[
                      { label: "Daily cash in", color: "#1d4ed8", values: dailySeries.map(d => d.credits) },
                      { label: "Daily cash out", color: "#eb6834", values: dailySeries.map(d => d.debits) },
                      { label: "Cumulative net", color: "#1baf7a", values: dailySeries.map(d => d.cumulativeNet), dashed: true, fill: true },
                    ]}
                  />
                </div>
              ) : null}
            </section>

            {/* 03. Counterparties & concentration */}
            <section id="counterparties" className="scroll-mt-24 border-b border-[var(--border)] py-8 sm:py-9 print:py-5">
              <div className="mb-4 flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-[var(--brand)]">03</span>
                <h2 className="text-xl font-semibold tracking-[-0.025em] text-[var(--ink)] print:text-base">Counterparties &amp; cash concentration</h2>
              </div>

              <SectionNarrativeBox
                sectionId="counterparties"
                run={runs.counterparties}
                fallbackText={fallback.counterparties}
                isWritingThis={writing?.sectionId === "counterparties"}
                waitingRateLimit={Boolean(writing?.waitingRateLimit)}
                canWrite={canWrite}
                busyAny={generating}
                onRewrite={onWriteSection}
              />

              <div className="mt-5 grid gap-5 xl:grid-cols-2 print:mt-4 print:grid-cols-2 print:gap-4">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 print:break-inside-avoid print:rounded-xl print:p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--good-ink)]">
                    Sources of cash in ({money(cur, rep.cash.credits)})
                  </p>
                  <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row print:flex-row print:gap-3">
                    <SvgDonutRing
                      segments={inDonut}
                      centerTop={String(rep.cash.creditRows)}
                      centerBottom="receipts"
                      ariaLabel="Sources of cash in donut chart"
                    />
                    <ul className="w-full space-y-2 text-xs">
                      {inDonut.map(seg => (
                        <li key={seg.label} className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-2">
                            <svg width="10" height="10" className="shrink-0" aria-hidden="true">
                              <circle cx="5" cy="5" r="5" fill={seg.color} />
                            </svg>
                            <span className="truncate font-medium text-[var(--ink)]">{seg.label}</span>
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums text-[var(--muted-strong)]">
                            {sharePercent(seg.amountCents, rep.cash.credits).text}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mt-4">
                    <Table
                      caption="Top counterparties by cash received"
                      stack={false}
                      numeric={[1, 2, 3]}
                      columns={["Received from", "Txns", "Amount", "Share"]}
                      rows={topIn.map(item => [
                        item.name,
                        String(item.count),
                        money(cur, fromCents(item.total)),
                        sharePercent(item.total, rep.cash.credits).text,
                      ])}
                    />
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 print:break-inside-avoid print:rounded-xl print:p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--warn-ink)]">
                    Uses of cash out ({outflow(cur, rep.cash.debits)})
                  </p>
                  <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row print:flex-row print:gap-3">
                    <SvgDonutRing
                      segments={outDonut}
                      centerTop={String(rep.cash.debitRows)}
                      centerBottom="payments"
                      ariaLabel="Uses of cash out donut chart"
                    />
                    <ul className="w-full space-y-2 text-xs">
                      {outDonut.map(seg => (
                        <li key={seg.label} className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-2">
                            <svg width="10" height="10" className="shrink-0" aria-hidden="true">
                              <circle cx="5" cy="5" r="5" fill={seg.color} />
                            </svg>
                            <span className="truncate font-medium text-[var(--ink)]">{seg.label}</span>
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums text-[var(--muted-strong)]">
                            {sharePercent(seg.amountCents, rep.cash.debits).text}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mt-4">
                    <Table
                      caption="Top counterparties by cash paid"
                      stack={false}
                      numeric={[1, 2, 3]}
                      columns={["Paid to", "Txns", "Amount", "Share"]}
                      rows={topOut.map(item => [
                        item.name,
                        String(item.count),
                        money(cur, fromCents(item.total)),
                        sharePercent(item.total, rep.cash.debits).text,
                      ])}
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* 04. Controls and reconciliation */}
            <section id="controls" className="scroll-mt-24 border-b border-[var(--border)] py-8 sm:py-9 print:py-5">
              <div className="mb-4 flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-[var(--brand)]">04</span>
                <h2 className="text-xl font-semibold tracking-[-0.025em] text-[var(--ink)] print:text-base">Controls and reconciliation</h2>
              </div>

              <SectionNarrativeBox
                sectionId="reconciliation"
                run={runs.reconciliation}
                legacyText={explanation?.sectionNarratives.evidenceQuality}
                fallbackText={fallback.reconciliation}
                isWritingThis={writing?.sectionId === "reconciliation"}
                waitingRateLimit={Boolean(writing?.waitingRateLimit)}
                canWrite={canWrite}
                busyAny={generating}
                onRewrite={onWriteSection}
              />

              <div className="mt-5 grid gap-4 lg:grid-cols-[1.15fr_0.85fr] print:mt-4 print:grid-cols-2">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 print:break-inside-avoid print:rounded-xl print:p-3.5">
                  <p className="text-xs font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
                    Matcher &amp; rule-resolution breakdown ({reconciliation.results.length} records)
                  </p>
                  <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row print:flex-row print:gap-3">
                    <SvgDonutRing
                      segments={reconDonut}
                      centerTop={`${matchRate}%`}
                      centerBottom="direct"
                      ariaLabel="Reconciliation match breakdown donut chart"
                    />
                    <ul className="w-full space-y-2 text-xs">
                      <li className="flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill="#0d8a5c" /></svg>
                          Exact matches
                        </span>
                        <strong className="tabular-nums">{reconciliation.counts.MATCH_EXACT}</strong>
                      </li>
                      <li className="flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill="#0891b2" /></svg>
                          Posting-date shift matches
                        </span>
                        <strong className="tabular-nums">{reconciliation.counts.MATCH_DATE_SHIFT}</strong>
                      </li>
                      <li className="flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill="#1d4ed8" /></svg>
                          Exceptions resolved by stated rules
                        </span>
                        <strong className="tabular-nums">{resolvedByRules}</strong>
                      </li>
                      <li className="flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill="#c42a4a" /></svg>
                          Unexplained after rules
                        </span>
                        <strong className="tabular-nums">{unexplained}</strong>
                      </li>
                    </ul>
                  </div>
                  <Link
                    href="/reconciliation"
                    className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-ink)] underline decoration-[var(--brand-line)] underline-offset-4 print:hidden"
                  >
                    See every reconciliation record <ArrowRight aria-hidden="true" size={14} />
                  </Link>
                </div>

                <dl className="grid gap-2 rounded-2xl bg-[var(--surface-subtle)] p-4 ring-1 ring-inset ring-[var(--border)] print:break-inside-avoid print:rounded-xl print:bg-transparent print:p-3">
                  {[
                    ["Bank cash movement", money(cur, reconciliation.cashMovement.bank)],
                    ["Ledger cash movement", money(cur, reconciliation.cashMovement.ledger)],
                    ["Signed difference (bank − ledger)", money(cur, reconciliation.cashMovement.signedDifference)],
                    ...(statements[0]
                      ? [
                          ["Adjusted bank / ledger movement", money(cur, statements[0].statement.bank.adjusted)],
                          ["Unexplained difference", money(cur, statements[0].statement.unexplained)],
                        ]
                      : []),
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-4 rounded-xl bg-[var(--surface)] px-4 py-2.5 print:border print:border-slate-200 print:px-3 print:py-1.5">
                      <dt className="text-xs text-[var(--muted)]">{label}</dt>
                      <dd className="whitespace-nowrap text-sm font-semibold tabular-nums text-[var(--ink)]">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>

              {statementItems.length ? (
                <div className="mt-5 print:mt-4 print:break-inside-avoid">
                  <Table
                    caption={`Proposed bank reconciliation statement items (${statementItems.length} exception${statementItems.length === 1 ? "" : "s"})`}
                    stack={false}
                    numeric={[3]}
                    columns={["Date", "Reference", "Classification", "Effect on difference", "Stated rule"]}
                    rows={statementItems.slice(0, 8).map(item => [
                      item.date || "Not supplied",
                      item.reference || item.bankRecordId || item.ledgerRecordIds[0] || "None",
                      CATEGORY_LABEL[item.category],
                      money(cur, item.effect),
                      item.rule,
                    ])}
                  />
                </div>
              ) : null}
            </section>

            {/* 05. Review desk */}
            <section id="review-desk" className="scroll-mt-24 border-b border-[var(--border)] py-8 sm:py-9 print:py-5">
              <div className="mb-4 flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-[var(--brand)]">05</span>
                <h2 className="text-xl font-semibold tracking-[-0.025em] text-[var(--ink)] print:text-base">Review desk</h2>
              </div>

              <SectionNarrativeBox
                sectionId="review"
                run={runs.review}
                legacyText={explanation?.sectionNarratives.reviewFocus}
                fallbackText={fallback.review}
                isWritingThis={writing?.sectionId === "review"}
                waitingRateLimit={Boolean(writing?.waitingRateLimit)}
                canWrite={canWrite}
                busyAny={generating}
                onRewrite={onWriteSection}
              />

              <div className="mt-5 grid gap-3 sm:grid-cols-3 print:mt-4 print:grid-cols-3">
                <ReviewCard
                  icon={<AlertTriangle aria-hidden="true" size={18} />}
                  label="Unusual records open"
                  count={attention.anomalies}
                  detail={
                    attention.anomalies
                      ? "The books did not corroborate these rule findings."
                      : `All ${confirmedAnomalies} rule-marked candidates were confirmed by the books.`
                  }
                  href="/anomalies"
                  tone={attention.anomalies ? "warn" : "good"}
                />
                <ReviewCard
                  icon={<RefreshCw aria-hidden="true" size={18} />}
                  label="Reconciliation items open"
                  count={attention.reconciliation}
                  detail={
                    attention.reconciliation
                      ? "Differences still needing a recorded explanation."
                      : "Every matcher exception was resolved by stated rules."
                  }
                  href="/reconciliation"
                  tone={attention.reconciliation ? "warn" : "good"}
                />
                <ReviewCard
                  icon={<FileWarning aria-hidden="true" size={18} />}
                  label="Documents set aside"
                  count={attention.documents}
                  detail={
                    attention.documents
                      ? "Quarantined documents excluded from figures."
                      : `C1 check passed: ${report.evidenceBundle.quality.acceptedCount} accepted, ${report.evidenceBundle.quality.rejectedCount} rejected.`
                  }
                  href="/data"
                  tone={attention.documents ? "warn" : "good"}
                />
              </div>

              {anomalyItems.length ? (
                <div className="mt-5 print:mt-4 print:break-inside-avoid">
                  <Table
                    caption={`Rule-marked bank records & ledger corroboration (${anomalyItems.length} candidate${anomalyItems.length === 1 ? "" : "s"})`}
                    stack={false}
                    numeric={[2]}
                    columns={["Date", "Counterparty", "Amount", "Detector rule", "Ledger verification"]}
                    rows={anomalyItems.slice(0, 8).map(item => [
                      item.row.date,
                      item.row.counterparty,
                      money(cur, item.row.amount),
                      item.findings.map(f => RULES[f.ruleId].title).join("; "),
                      item.resolution === "CORROBORATED_BY_BOOKS"
                        ? `Confirmed by books (${item.booked?.ledgerRecordIds.join(", ") ?? "matched"})`
                        : "Open for human review",
                    ])}
                  />
                </div>
              ) : null}

              {report.anomalies.length ? (
                <div className="mt-4 rounded-2xl border border-[var(--warn-line)] bg-[var(--warn-soft)] p-4 print:break-inside-avoid print:rounded-xl print:p-3">
                  <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--warn-ink)]">
                    C1 statistical amount review candidates ({report.anomalies.length})
                  </p>
                  <ul className="mt-2.5 grid gap-2 sm:grid-cols-2 print:grid-cols-2">
                    {report.anomalies.slice(0, 4).map(item => (
                      <li key={item.source_row_id} className="rounded-xl bg-white/75 px-3 py-2 text-xs text-slate-800 print:border print:border-amber-200">
                        <span className="font-semibold">Source row {item.source_row_number}</span> ({item.canonical_date}):{" "}
                        {formatReportMoney(item.currency, item.magnitude)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>

            {/* 06. Outlook and limits */}
            <section id="outlook" className="scroll-mt-24 py-8 sm:py-9 print:py-5">
              <div className="mb-4 flex items-center gap-3">
                <span className="font-mono text-xs font-semibold text-[var(--brand)]">06</span>
                <h2 className="text-xl font-semibold tracking-[-0.025em] text-[var(--ink)] print:text-base">Outlook and limits</h2>
              </div>

              <SectionNarrativeBox
                sectionId="outlook"
                run={runs.outlook}
                legacyText={explanation?.sectionNarratives.outlookAndLimits}
                fallbackText={fallback.outlook}
                isWritingThis={writing?.sectionId === "outlook"}
                waitingRateLimit={Boolean(writing?.waitingRateLimit)}
                canWrite={canWrite}
                busyAny={generating}
                onRewrite={onWriteSection}
              />

              {forecastChartPoints && forecast.status === "AVAILABLE" ? (
                <div className="mt-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5 print:mt-4 print:break-inside-avoid print:rounded-xl print:p-3.5">
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
                    Six-month history &amp; {periodLabel(forecast.period)} mechanical cash baseline
                  </h3>
                  <LineChart
                    ariaLabel="Recent six months and next-month mechanical cash baseline"
                    labels={forecastChartPoints.labels}
                    formatValue={compactAxisMoney(cur)}
                    height={220}
                    series={[
                      { label: "Actual cash in", color: "#1d4ed8", values: forecastChartPoints.actualIn },
                      { label: "Baseline cash in", color: "#1d4ed8", values: forecastChartPoints.baselineIn, dashed: true },
                      { label: "Actual cash out", color: "#eb6834", values: forecastChartPoints.actualOut },
                      { label: "Baseline cash out", color: "#eb6834", values: forecastChartPoints.baselineOut, dashed: true },
                    ]}
                  />
                </div>
              ) : null}

              <div className="mt-5 grid gap-4 lg:grid-cols-2 print:mt-4 print:grid-cols-2">
                <div className="rounded-2xl border border-[var(--border)] p-5 print:break-inside-avoid print:rounded-xl print:p-3.5">
                  <div className="flex items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand)] print:hidden">
                      <TrendingUp aria-hidden="true" size={20} />
                    </span>
                    <div>
                      <p className="text-sm font-semibold">
                        {forecast.status === "AVAILABLE" ? `Next-period baseline (${periodLabel(forecast.period)})` : "Next-period baseline"}
                      </p>
                      <p className="mt-0.5 text-xs leading-5 text-[var(--muted)]">
                        Deterministic six-month trailing mean
                      </p>
                    </div>
                  </div>
                  {forecast.status === "AVAILABLE" ? (
                    <>
                      <dl className="mt-4 grid gap-2 sm:grid-cols-3 print:grid-cols-3">
                        {[
                          ["Baseline cash in", money(cur, forecast.credits)],
                          ["Baseline cash out", outflow(cur, forecast.debits)],
                          ["Baseline net", money(cur, forecast.net)],
                        ].map(([label, value]) => (
                          <div key={label} className="rounded-xl bg-[var(--surface-subtle)] p-3 print:border print:border-slate-200 print:p-2">
                            <dt className="text-[10px] uppercase tracking-wide text-[var(--muted)]">{label}</dt>
                            <dd className="mt-1 whitespace-nowrap text-sm font-semibold tabular-nums text-[var(--ink)] print:text-xs">{value}</dd>
                          </div>
                        ))}
                      </dl>
                      {backtestRows.length ? (
                        <div className="mt-4">
                          <Table
                            caption="Rolling-origin walk-forward backtest error"
                            stack={false}
                            numeric={[1, 2, 3, 4]}
                            columns={["Series", "6M WAPE", "6M MAE", "1M WAPE", "Window"]}
                            rows={backtestRows}
                          />
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <p className="mt-4 rounded-xl bg-[var(--surface-subtle)] p-4 text-sm leading-6 text-[var(--muted-strong)]">
                      Unavailable: {forecast.detail}
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-[var(--warn-line)] bg-[var(--warn-soft)] p-5 print:break-inside-avoid print:rounded-xl print:p-3.5">
                  <p className="flex items-center gap-2 text-sm font-semibold text-[var(--warn-ink)]">
                    <AlertTriangle aria-hidden="true" size={17} />Basis of preparation &amp; limitations
                  </p>
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-5 text-[var(--warn-ink)] print:space-y-1 print:text-[10.5px] print:leading-4">
                    {limitations.map(item => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          </div>
        </div>

        <footer className="border-t border-[var(--border)] bg-[var(--surface-subtle)] px-5 py-4 text-xs text-[var(--muted)] sm:px-8 lg:px-10 print:bg-transparent print:px-0 print:py-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between print:flex-row">
            <p>
              FinGence AI report | Processing {context.processingId.slice(0, 12)}…
              {writtenCount > 0 ? ` (${writtenCount}/${AI_REPORT_SECTIONS.length} sections AI-written with ${model})` : ""}
            </p>
            <p>Not for financial publication</p>
          </div>
        </footer>
      </article>
    </div>
  );
}
