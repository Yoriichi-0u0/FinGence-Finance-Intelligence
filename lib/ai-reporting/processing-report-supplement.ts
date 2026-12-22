import { processingConfidence, type Confidence } from "@/lib/confidence";
import type { ProcessingContext } from "@/lib/demo/pipeline";
import { RULES } from "@/lib/poc-anomalies/detector";
import { fromCents, toCents } from "@/lib/poc-anomalies/source";
import { cashTotals } from "@/lib/poc-insights/model";
import { CATEGORY_LABEL, type ReconciliationStatement } from "@/lib/poc-reconciliation/statement";
import { RESOLUTION_LABEL } from "@/lib/reconciliation/reconcile";
import { precedingPeriodMonths } from "./grounded-report-sections";
import type { LocalManagementReport } from "./local-management-report";
import { formatReportDate, formatReportMoney, formatReportMonth } from "./report-presentation";

export type ProcessingReportPeriodKind = "MONTHLY" | "QUARTERLY" | "MULTI_MONTH";

export interface ProcessingReportStatementItem {
  category: string;
  categoryLabel: string;
  side: "BANK" | "LEDGER" | "NONE";
  adjustment: string;
  effect: string;
  date: string;
  reference: string;
  description: string;
  rule: string;
  note: string | null;
  bankRecordId: string | null;
  ledgerRecordIds: readonly string[];
}

export interface ProcessingReportStatement {
  period: string;
  currency: string;
  bankMovement: string;
  ledgerMovement: string;
  adjustedBank: string;
  adjustedLedger: string;
  unexplained: string;
  explained: boolean;
  items: readonly ProcessingReportStatementItem[];
  checks: readonly { label: string; passed: boolean; detail: string }[];
}

export interface ProcessingReportAnomalyRecord {
  recordId: string;
  date: string;
  reference: string;
  counterparty: string;
  description: string;
  direction: "Credit" | "Debit";
  amount: string;
  signedAmount: string;
  currency: string;
  severity: "HIGH" | "MEDIUM";
  reasonFlagged: string;
  rationale: string;
  proposedTreatment: string;
  currentStatus: string;
  isUnresolved: boolean;
}

export interface ProcessingReportResolvedException {
  id: string;
  period: string;
  date: string;
  reference: string;
  description: string;
  side: "BANK" | "LEDGER" | "NONE";
  categoryLabel: string;
  amount: string;
  resolutionCode: string;
  resolutionLabel: string;
  linkedRecord: string;
  rule: string;
}

export interface ProcessingReportProposedCorrection {
  id: string;
  period: string;
  date: string;
  categoryLabel: string;
  description: string;
  debitAccount: string;
  creditAccount: string;
  amount: string;
  cashEffect: string;
  sourceRecordIds: readonly string[];
  rule: string;
}

export interface ProcessingReportUnresolvedMatter {
  kind: "RECONCILIATION" | "UNUSUAL_RECORD" | "UNRECONCILED_PERIOD";
  dateOrPeriod: string;
  reference: string;
  description: string;
  amount: string;
  reason: string;
  status: string;
}

export interface ProcessingReportManagementAction {
  priority: "HIGH" | "MEDIUM" | "ROUTINE";
  area: string;
  matter: string;
  owner: string;
  recommendedAction: string;
}

export interface ProcessingReportMonthlyCashRow {
  period: string;
  label: string;
  creditRows: number;
  credits: string;
  debitRows: number;
  debits: string;
  net: string;
  totalRows: number;
}

export interface ProcessingReportPriorComparisonRow {
  measure: string;
  isCount?: boolean;
  currentValue: string;
  priorValue: string;
  changeValue: string;
  changePercent: string;
}

export interface ProcessingReportSourceDocument {
  role: string;
  name: string;
  period: string;
  recordCount: string;
  sha256: string;
}

export interface ProcessingReportStageEvidence {
  id: string;
  title: string;
  method: string;
  decision: string;
  summary: string;
  checksPassed: number;
  checksTotal: number;
}

export interface ProcessingReportBacktestRow {
  metricLabel: string;
  wape6m: string;
  mae6m: string;
  wape1m: string;
  tests: number;
}

export interface ProcessingReportSupplement {
  version: "processing-report-supplement-0.1";
  reportTitle: string;
  classificationBadge: "Monthly Report" | "Quarterly Report" | "Multi-Month Report";
  company: { businessId: string; businessName: string };
  processingId: string;
  periodKind: ProcessingReportPeriodKind;
  periodLabel: string;
  months: readonly string[];
  currency: string;
  confidence: Confidence;
  executiveSummary: readonly string[];
  cashAndReconciliationSummary: {
    cashIn: string;
    cashInRows: number;
    cashOut: string;
    cashOutRows: number;
    netCashMovement: string;
    bankMovement: string;
    ledgerMovement: string;
    differenceBeforeReconciliation: string;
    adjustedBankMovement: string;
    adjustedLedgerMovement: string;
    adjustedDifferenceAfterward: string;
  };
  monthlyBreakdown: readonly ProcessingReportMonthlyCashRow[];
  priorPeriodComparison: {
    currentLabel: string;
    priorLabel: string;
    rows: readonly ProcessingReportPriorComparisonRow[];
  } | null;
  historicalTrends: readonly ProcessingReportMonthlyCashRow[];
  sources: readonly { role: string; name: string; sha256: string }[];
  sourceDocuments: readonly ProcessingReportSourceDocument[];
  stageEvidence: readonly ProcessingReportStageEvidence[];
  cash: { rows: number; creditRows: number; debitRows: number; credits: string; debits: string; net: string };
  reconciliation: {
    bankMovement: string;
    ledgerMovement: string;
    signedDifference: string;
    matcherCounts: Readonly<Record<string, number>>;
    status: string;
    summary: string;
    matched: number;
    transactions: number;
    timing: number;
    timingCleared: number;
    timingOpen: number;
    matchedLateOrAmount: number;
    entriesPrepared: number;
    unexplained: string;
    unexplainedCount: number;
    attentionCount: number;
    notReconciled: readonly { side: "BANK" | "LEDGER"; period: string; records: number }[];
  };
  resolvedExceptions: readonly ProcessingReportResolvedException[];
  proposedCorrections: readonly ProcessingReportProposedCorrection[];
  unresolvedMatters: readonly ProcessingReportUnresolvedMatter[];
  statements: readonly ProcessingReportStatement[];
  anomalies: {
    candidates: number;
    corroborated: number;
    flagged: number;
    summary: string;
    allItems: readonly ProcessingReportAnomalyRecord[];
    flaggedItems: readonly { date: string; reference: string; amount: string; currency: string; summary: string }[];
  };
  managementActions: readonly ProcessingReportManagementAction[];
  forecast:
    | {
        status: "AVAILABLE";
        period: string;
        credits: string;
        debits: string;
        net: string;
        basis: string;
        basisFirst: string;
        basisLast: string;
        basisMonths: number;
        backtest: readonly ProcessingReportBacktestRow[];
        assumptions: readonly string[];
        forecastLimitations: readonly string[];
      }
    | { status: "UNAVAILABLE"; detail: string };
  methodologyAndDefinitions: readonly { term: string; definition: string }[];
  limitations: readonly string[];
}

const abs = (v: bigint) => (v < 0n ? -v : v);

function monthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function periodRangeLabel(months: readonly string[]): string {
  if (!months.length) return "Unspecified period";
  const sorted = [...months].sort();
  return sorted.length === 1 ? monthLabel(sorted[0]) : `${monthLabel(sorted[0])} to ${monthLabel(sorted.at(-1)!)}`;
}

function periodKind(report: LocalManagementReport, months: readonly string[]): ProcessingReportPeriodKind {
  if (report.reportType === "QUARTERLY_FINANCIAL_ACTIVITY" || months.length === 3) return "QUARTERLY";
  return months.length === 1 ? "MONTHLY" : "MULTI_MONTH";
}

function deltaPercent(current: string, prior: string): { deltaCents: bigint; pctText: string } {
  const a = toCents(current);
  const b = toCents(prior);
  const deltaCents = a - b;
  if (b === 0n) return { deltaCents, pctText: "N/A" };
  const tenths = (deltaCents * 1000n) / abs(b);
  const absPct = (Number(abs(tenths)) / 10).toFixed(1);
  return { deltaCents, pctText: tenths < 0n ? `(${absPct})%` : `+${absPct}%` };
}

function sumDecimalStrings(values: readonly string[]): string {
  const total = values.reduce((acc, v) => acc + toCents(v), 0n);
  return (total < 0n ? "-" : "") + fromCents(abs(total));
}

function statementView(statement: ReconciliationStatement): ProcessingReportStatement {
  const items = [...statement.bank.items, ...statement.ledger.items, ...statement.other].map(item => ({
    category: item.category,
    categoryLabel: CATEGORY_LABEL[item.category],
    side: item.side,
    adjustment: item.adjustment,
    effect: item.effect,
    date: item.date,
    reference: item.reference,
    description: item.description,
    rule: item.rule,
    note: item.note,
    bankRecordId: item.bankRecordId,
    ledgerRecordIds: item.ledgerRecordIds,
  }));
  return {
    period: statement.period,
    currency: statement.currency,
    bankMovement: statement.bank.movement,
    ledgerMovement: statement.ledger.movement,
    adjustedBank: statement.bank.adjusted,
    adjustedLedger: statement.ledger.adjusted,
    unexplained: statement.unexplained,
    explained: statement.explained,
    items,
    checks: statement.checks.map(check => ({ label: check.label, passed: check.passed, detail: check.detail })),
  };
}

const BOOKED_HOW_LABEL: Readonly<Record<string, string>> = {
  MATCHED: "direct bank-ledger match",
  MATCHED_LATE: "matched across posting dates",
  MATCHED_BY_AMOUNT: "matched by amount and date",
  TIMING_CLEARED: "cleared across statement periods",
};

/**
 * Attach the shared processing results to the independently re-ingested report
 * only when both artifacts identify the exact same bank source. No record is
 * converted between the processing and AI Reporting contracts.
 */
export function createProcessingReportSupplement(
  context: ProcessingContext,
  report: LocalManagementReport,
): ProcessingReportSupplement | null {
  const scope = context.scope;
  const summary = context.outputs.report;
  const bank = context.outputs.bank;
  const ledger = context.outputs.ledger;
  const totals = context.outputs.totals;
  const reconciliation = context.outputs.reconciliation;
  const resolution = context.outputs.resolution;
  if (!scope || !summary || !bank || !totals || !reconciliation || !resolution) return null;
  if (bank.sha256 !== report.dataset.fileSha256 || scope.currency !== report.currencyLabel) return null;

  const months = [...scope.months].sort();
  const kind = periodKind(report, months);
  const classificationBadge = kind === "MONTHLY"
    ? "Monthly Report"
    : kind === "QUARTERLY"
      ? "Quarterly Report"
      : "Multi-Month Report";
  const label = kind === "MONTHLY"
    ? `${monthLabel(months[0])} Monthly Report`
    : kind === "QUARTERLY"
      ? `${report.quarterlyActivity?.current.period.label ?? periodRangeLabel(months)} Quarterly Report`
      : `${periodRangeLabel(months)} Multi-Month Report`;

  const cur = scope.currency;
  const confidence = processingConfidence(context);
  const statements = context.outputs.periods.map(period => statementView(period.statement));

  // Adjusted bank & ledger movements across all reconciled periods
  const adjustedBankMovement = statements.length
    ? sumDecimalStrings(statements.map(st => st.adjustedBank))
    : reconciliation.cashMovement.bank;
  const adjustedLedgerMovement = statements.length
    ? sumDecimalStrings(statements.map(st => st.adjustedLedger))
    : reconciliation.cashMovement.ledger;
  const adjustedDifferenceAfterward = resolution.totals.unexplained;

  // Monthly breakdown across statement months
  const monthlyBreakdown: ProcessingReportMonthlyCashRow[] = months.map(ym => {
    const t = cashTotals(context.outputs.bankRows.filter(row => row.period === ym));
    return {
      period: ym,
      label: monthLabel(ym),
      creditRows: t.creditRows,
      credits: t.credits,
      debitRows: t.debitRows,
      debits: t.debits.replace(/^-/, ""),
      net: t.net,
      totalRows: t.rows,
    };
  });

  // Historical cash trends from verified bank history (or multi-month bank rows)
  const historyRows = context.outputs.history.accepted
    ? context.outputs.history.rows
    : months.length > 1
      ? context.outputs.bankRows
      : [];
  const historyMonths = context.outputs.history.accepted
    ? [...context.outputs.history.months].sort()
    : months.length > 1
      ? months
      : [];
  const historicalTrends: ProcessingReportMonthlyCashRow[] = historyMonths.map(ym => {
    const t = cashTotals(historyRows.filter(row => row.period === ym));
    return {
      period: ym,
      label: monthLabel(ym),
      creditRows: t.creditRows,
      credits: t.credits,
      debitRows: t.debitRows,
      debits: t.debits.replace(/^-/, ""),
      net: t.net,
      totalRows: t.rows,
    };
  });

  // Equal-length previous-period comparison when bank history covers every preceding month
  const priorMonths = precedingPeriodMonths(months);
  const priorPeriodComparison = (() => {
    if (!context.outputs.history.accepted || !priorMonths.length) return null;
    if (!priorMonths.every(ym => context.outputs.history.months.includes(ym))) return null;
    const priorTotals = cashTotals(context.outputs.history.rows.filter(row => priorMonths.includes(row.period)));
    const curCredits = totals.credits;
    const prevCredits = priorTotals.credits;
    const curDebits = totals.debits.replace(/^-/, "");
    const prevDebits = priorTotals.debits.replace(/^-/, "");
    const curNet = totals.net;
    const prevNet = priorTotals.net;

    const cIn = deltaPercent(curCredits, prevCredits);
    const cOut = deltaPercent(curDebits, prevDebits);
    const cNet = deltaPercent(curNet, prevNet);
    const signedMoneyStr = (c: bigint) => (c < 0n ? "-" : c > 0n ? "+" : "") + formatReportMoney(cur, fromCents(abs(c)));

    return {
      currentLabel: periodRangeLabel(months),
      priorLabel: periodRangeLabel(priorMonths),
      rows: [
        {
          measure: "Bank cash in (receipts)",
          currentValue: formatReportMoney(cur, curCredits),
          priorValue: formatReportMoney(cur, prevCredits),
          changeValue: signedMoneyStr(cIn.deltaCents),
          changePercent: cIn.pctText,
        },
        {
          measure: "Bank cash out (payments)",
          currentValue: formatReportMoney(cur, curDebits),
          priorValue: formatReportMoney(cur, prevDebits),
          changeValue: signedMoneyStr(cOut.deltaCents),
          changePercent: cOut.pctText,
        },
        {
          measure: "Net bank cash movement",
          currentValue: formatReportMoney(cur, curNet),
          priorValue: formatReportMoney(cur, prevNet),
          changeValue: signedMoneyStr(cNet.deltaCents),
          changePercent: cNet.pctText,
        },
        {
          measure: "Receipt transactions (count)",
          isCount: true,
          currentValue: String(totals.creditRows),
          priorValue: String(priorTotals.creditRows),
          changeValue: `${totals.creditRows - priorTotals.creditRows >= 0 ? "+" : ""}${totals.creditRows - priorTotals.creditRows}`,
          changePercent: "N/A",
        },
        {
          measure: "Payment transactions (count)",
          isCount: true,
          currentValue: String(totals.debitRows),
          priorValue: String(priorTotals.debitRows),
          changeValue: `${totals.debitRows - priorTotals.debitRows >= 0 ? "+" : ""}${totals.debitRows - priorTotals.debitRows}`,
          changePercent: "N/A",
        },
      ] satisfies ProcessingReportPriorComparisonRow[],
    };
  })();

  // Complete separation of Resolved Exceptions, Proposed Corrections, and Unresolved Matters
  const allResolutionItems = resolution.periods.flatMap(period => period.items);
  const resolvedExceptions: ProcessingReportResolvedException[] = allResolutionItems
    .filter(item =>
      item.resolution === "MATCHED_LATE"
      || item.resolution === "MATCHED_BY_AMOUNT"
      || item.resolution === "TIMING_CLEARED"
      || item.resolution === "TIMING_OPEN",
    )
    .map(item => ({
      id: item.id,
      period: item.period,
      date: item.date || item.period,
      reference: item.reference || item.bankRecordId || item.ledgerRecordIds[0] || "Not supplied",
      description: item.description || "No description supplied",
      side: item.side,
      categoryLabel: CATEGORY_LABEL[item.category],
      amount: item.effect,
      resolutionCode: item.resolution,
      resolutionLabel: RESOLUTION_LABEL[item.resolution],
      linkedRecord: item.link
        ? `${item.link.side === "BANK" ? "Bank" : "Ledger"} ${item.link.recordId} (${item.link.date})`
        : item.ledgerRecordIds.length && item.bankRecordId
          ? `Bank ${item.bankRecordId} / Ledger ${item.ledgerRecordIds.join(", ")}`
          : "Awaiting next statement",
      rule: item.rule,
    }));

  const proposedCorrections: ProcessingReportProposedCorrection[] = resolution.entries.map(entry => ({
    id: entry.id,
    period: entry.period,
    date: entry.date,
    categoryLabel: CATEGORY_LABEL[entry.category],
    description: entry.description,
    debitAccount: entry.debit.account,
    creditAccount: entry.credit.account,
    amount: entry.debit.amount,
    cashEffect: entry.cashEffect,
    sourceRecordIds: entry.sourceRecordIds,
    rule: entry.rule,
  }));

  // Complete table of EVERY unusual record (all candidates, both corroborated and flagged)
  const anomalyOutcome = context.outputs.anomalyResolution;
  const allAnomalyRecords: ProcessingReportAnomalyRecord[] = anomalyOutcome
    ? anomalyOutcome.items.map(item => {
        const reasonTitles = item.findings.map(f => RULES[f.ruleId].title).join("; ");
        const rationale = item.findings.map(f => f.rationale).join(" ");
        const unresolved = item.resolution === "FLAGGED";
        const ledgerRef = item.booked
          ? `${item.booked.ledgerRecordIds.join(", ")} (${BOOKED_HOW_LABEL[item.booked.how] ?? item.booked.how})`
          : null;
        return {
          recordId: item.row.rowId,
          date: item.row.date,
          reference: item.row.reference || "No reference",
          counterparty: item.row.counterparty || "Unspecified counterparty",
          description: item.row.description || "No description",
          direction: item.row.direction,
          amount: item.row.amount,
          signedAmount: item.row.signedAmount,
          currency: item.row.currency,
          severity: item.severity,
          reasonFlagged: `${reasonTitles} (${item.severity})`,
          rationale,
          proposedTreatment: unresolved
            ? "Inspect original bank advice and supporting voucher; confirm validity or prepare ledger entry before period close."
            : `Retain as verified known transaction; cross-referenced to cash ledger ${ledgerRef}.`,
          currentStatus: unresolved
            ? "Unresolved - Open for human review"
            : `Resolved - Corroborated by ledger (${item.booked?.ledgerRecordIds.join(", ") ?? "matched"})`,
          isUnresolved: unresolved,
        };
      })
    : context.outputs.anomalies.map(candidate => ({
        recordId: candidate.row.rowId,
        date: candidate.row.date,
        reference: candidate.row.reference || "No reference",
        counterparty: candidate.row.counterparty || "Unspecified counterparty",
        description: candidate.row.description || "No description",
        direction: candidate.row.direction,
        amount: candidate.row.amount,
        signedAmount: candidate.row.signedAmount,
        currency: candidate.row.currency,
        severity: candidate.severity,
        reasonFlagged: `${candidate.findings.map(f => RULES[f.ruleId].title).join("; ")} (${candidate.severity})`,
        rationale: candidate.findings.map(f => f.rationale).join(" "),
        proposedTreatment: "Compare against general ledger and supporting source documentation.",
        currentStatus: "Pending human review",
        isUnresolved: true,
      }));

  // Consolidated Unresolved Matters schedule
  const unresolvedMatters: ProcessingReportUnresolvedMatter[] = [
    ...resolution.attention.map(item => ({
      kind: "RECONCILIATION" as const,
      dateOrPeriod: item.date || item.period,
      reference: item.reference || item.bankRecordId || item.ledgerRecordIds[0] || "Unreferenced",
      description: item.description || CATEGORY_LABEL[item.category],
      amount: formatReportMoney(cur, item.effect),
      reason: item.rule,
      status: "Unexplained reconciliation variance - requires investigation",
    })),
    ...allAnomalyRecords
      .filter(rec => rec.isUnresolved)
      .map(rec => ({
        kind: "UNUSUAL_RECORD" as const,
        dateOrPeriod: rec.date,
        reference: `${rec.reference} (${rec.recordId})`,
        description: `${rec.counterparty}: ${rec.description}`,
        amount: formatReportMoney(rec.currency, rec.amount),
        reason: rec.reasonFlagged,
        status: "Unusual bank record not corroborated by ledger - requires review",
      })),
    ...context.outputs.notReconciled.map(nr => ({
      kind: "UNRECONCILED_PERIOD" as const,
      dateOrPeriod: nr.period,
      reference: nr.side === "BANK" ? "Bank statement only" : "General ledger only",
      description: `${nr.records} record(s) present on one side only; cannot reconcile without counterpart document.`,
      amount: "Not applicable",
      reason: "Counterpart source document missing for this month",
      status: "Excluded from two-sided reconciliation",
    })),
  ];

  // Management Action Table with Priority & Recommended Action
  const timingOpenCount = resolution.totals.resolutions.TIMING_OPEN;
  const unexplainedCount = resolution.totals.resolutions.UNEXPLAINED;
  const flaggedAnomalyCount = allAnomalyRecords.filter(r => r.isUnresolved).length;
  const managementActions: ProcessingReportManagementAction[] = [];

  if (unexplainedCount > 0) {
    managementActions.push({
      priority: "HIGH",
      area: "Bank-to-Ledger Reconciliation",
      matter: `${unexplainedCount} unexplained reconciliation item(s) (${formatReportMoney(cur, adjustedDifferenceAfterward)})`,
      owner: "Finance & Accounting Lead",
      recommendedAction: "Obtain missing bank/ledger documentation, identify root cause of the unexplained variance, and record the required adjustment.",
    });
  }
  if (flaggedAnomalyCount > 0) {
    managementActions.push({
      priority: "HIGH",
      area: "Unusual Bank Records",
      matter: `${flaggedAnomalyCount} unusual bank record(s) not corroborated by the general ledger`,
      owner: "Treasury / Financial Controller",
      recommendedAction: "Inspect original payment/receipt vouchers and counterparty authorisations for every uncorroborated record in the Unusual Records schedule.",
    });
  }
  if (proposedCorrections.length > 0) {
    managementActions.push({
      priority: "MEDIUM",
      area: "Proposed Ledger Corrections",
      matter: `${proposedCorrections.length} proposed correcting journal entr${proposedCorrections.length === 1 ? "y" : "ies"} prepared by deterministic rules`,
      owner: "General Ledger Accountant",
      recommendedAction: "Review each proposed debit/credit journal entry against bank advices and post approved entries in the accounting system (FinGence never posts entries automatically).",
    });
  }
  if (timingOpenCount > 0) {
    managementActions.push({
      priority: "MEDIUM",
      area: "Open Timing Differences",
      matter: `${timingOpenCount} end-of-period deposit(s) in transit or unpresented payment(s) awaiting next statement`,
      owner: "Cash & Banking Analyst",
      recommendedAction: "Track open timing items against the subsequent month's bank statement to confirm settlement within standard clearing windows.",
    });
  }
  if (report.anomalies.length > 0 || report.warnings.length > 0) {
    managementActions.push({
      priority: "ROUTINE",
      area: "Statistical & Source Data Checks",
      matter: `${report.anomalies.length} C1 statistical amount outlier(s) and ${report.warnings.length} source warning row(s)`,
      owner: "Finance Reviewer",
      recommendedAction: "Spot-check large-magnitude transactions against contracts/settlement statements and confirm source metadata completeness.",
    });
  }
  managementActions.push({
    priority: "ROUTINE",
    area: "Report Sign-Off & Governance",
    matter: "Draft Unaudited Management Cash Activity and Reconciliation Report",
    owner: "Management Reviewer",
    recommendedAction: "Complete human review of reconciliation statements, corroborated unusual records, and limitations before circulating internally.",
  });

  // Source documents with row counts & SHA-256 fingerprints
  const sourceDocuments: ProcessingReportSourceDocument[] = summary.sources.map(src => {
    const isBank = src.role === "BANK_STATEMENT";
    const isLedger = src.role === "GENERAL_LEDGER";
    const countText = isBank
      ? `${bank.rows.length} bank records`
      : isLedger && ledger
        ? `${ledger.rows.length} ledger entries`
        : context.outputs.history.accepted
          ? `${context.outputs.history.rows.length} historical bank rows`
          : "Verified source";
    const srcPeriod = isBank
      ? bank.period
      : isLedger && ledger
        ? ledger.period
        : context.outputs.history.accepted && context.outputs.history.months.length
          ? `${context.outputs.history.months[0]} to ${context.outputs.history.months.at(-1)}`
          : scope.period;
    return {
      role: src.role.replaceAll("_", " "),
      name: src.name,
      period: srcPeriod,
      recordCount: countText,
      sha256: src.sha256,
    };
  });

  // Pipeline stage evidence
  const stageEvidence: ProcessingReportStageEvidence[] = context.stages.map(st => ({
    id: st.id,
    title: st.title,
    method: st.method,
    decision: st.decision,
    summary: st.summary.replaceAll(" \u00b7 ", ", ").replaceAll("\u00b7", " "),
    checksPassed: st.checks.filter(c => c.passed).length,
    checksTotal: st.checks.length,
  }));

  // Forecast outlook with backtest, assumptions, and limitations
  const rawForecast = context.outputs.forecast?.forecast;
  const forecast: ProcessingReportSupplement["forecast"] = rawForecast?.status === "AVAILABLE"
    ? {
        status: "AVAILABLE",
        period: rawForecast.period,
        credits: rawForecast.credits,
        debits: rawForecast.debits.replace(/^-/, ""),
        net: rawForecast.net,
        basis: `6-month trailing arithmetic mean (${monthLabel(rawForecast.basis.first)} to ${monthLabel(rawForecast.basis.last)})`,
        basisFirst: rawForecast.basis.first,
        basisLast: rawForecast.basis.last,
        basisMonths: rawForecast.basis.months,
        backtest: (["credits", "debits", "net"] as const).flatMap(metric => {
          const m6 = rawForecast.backtest[metric].methods.find(m => m.method === "MEAN_6");
          const m1 = rawForecast.backtest[metric].methods.find(m => m.method === "LAST_MONTH");
          if (!m6) return [];
          const metricLabel = metric === "credits"
            ? "Bank cash in (receipts)"
            : metric === "debits"
              ? "Bank cash out (payments)"
              : "Net cash movement";
          return [{
            metricLabel,
            wape6m: m6.wape !== null ? `${m6.wape}%` : "N/A",
            mae6m: formatReportMoney(cur, m6.mae),
            wape1m: m1?.wape !== null && m1?.wape !== undefined ? `${m1.wape}%` : "N/A",
            tests: m6.tests,
          }];
        }),
        assumptions: [
          `Future monthly bank receipts and payments follow the arithmetic mean of the most recent ${rawForecast.basis.months} consecutive verified months (${monthLabel(rawForecast.basis.first)} to ${monthLabel(rawForecast.basis.last)}).`,
          `Operating scale, payment timing, and counterparty settlement patterns remain broadly consistent with the historical window, in ${cur} without currency conversion.`,
          "Rolling walk-forward error metrics (WAPE and MAE) score historical months strictly out-of-sample using only prior months.",
        ],
        forecastLimitations: [
          "This baseline is a mechanical trailing average, not a predictive AI model, cash budget, or management commitment.",
          "One-off capital items, seasonal spikes, contract changes, or upcoming financing events are not anticipated by a trailing mean.",
          "Projected bank movements do not represent forecasted accounting revenue, expenses, or net profit.",
        ],
      }
    : { status: "UNAVAILABLE", detail: rawForecast?.detail ?? "Insufficient consecutive historical months (minimum 7 required)." };

  // Executive Summary paragraphs
  const matchedDirect = reconciliation.counts.MATCH_EXACT + reconciliation.counts.MATCH_DATE_SHIFT;
  const totalMatcherItems = reconciliation.results.length;
  const resolvedRuleCount = resolvedExceptions.length + proposedCorrections.length;
  const execPara1 = `This Unaudited Management Cash Activity and Reconciliation Report (${classificationBadge}) covers ${scope.businessName} (${scope.businessId}) for ${periodRangeLabel(months)} in ${cur}. Across ${totals.rows} verified bank statement records, bank cash in totalled ${formatReportMoney(cur, totals.credits)} (${totals.creditRows} receipts) and bank cash out totalled ${formatReportMoney(cur, totals.debits.replace(/^-/, ""))} (${totals.debitRows} payments), resulting in a net bank cash movement of ${formatReportMoney(cur, totals.net)}.${priorPeriodComparison ? ` Against the preceding equal-length period (${priorPeriodComparison.priorLabel}), net bank cash movement changed by ${priorPeriodComparison.rows[2].changeValue} (${priorPeriodComparison.rows[2].changePercent}).` : ""}`;
  const execPara2 = `Before reconciliation adjustments, bank cash movement (${formatReportMoney(cur, reconciliation.cashMovement.bank)}) minus general ledger cash movement (${formatReportMoney(cur, reconciliation.cashMovement.ledger)}) showed an unadjusted difference of ${formatReportMoney(cur, reconciliation.cashMovement.signedDifference)}. Of ${totalMatcherItems} reconciliation records, ${matchedDirect} matched directly, ${resolvedExceptions.length} exception item(s) were resolved as cross-date matches or timing differences, and ${proposedCorrections.length} balanced correcting journal entr${proposedCorrections.length === 1 ? "y was" : "ies were"} prepared for review (${resolvedRuleCount} rule resolutions in total), leaving an adjusted unexplained difference of ${formatReportMoney(cur, adjustedDifferenceAfterward)}.`;
  const execPara3 = `Rule-based anomaly screening identified ${allAnomalyRecords.length} unusual bank record(s): ${anomalyOutcome?.corroborated ?? 0} were independently corroborated by the general ledger as known transactions and ${flaggedAnomalyCount} remain open for human review.${forecast.status === "AVAILABLE" ? ` For ${monthLabel(forecast.period)}, the six-month historical baseline projects cash in of ${formatReportMoney(cur, forecast.credits)}, cash out of ${formatReportMoney(cur, forecast.debits)}, and net movement of ${formatReportMoney(cur, forecast.net)}.` : ""} Processing confidence is ${confidence.status === "MEASURED" ? `${confidence.percent}% (${confidence.band})` : "incomplete"}. These figures describe cash movements only and do not represent accounting revenue, expenses, or profit.`;

  const methodologyAndDefinitions: readonly { term: string; definition: string }[] = [
    {
      term: "Bank Cash Movement (Cash In, Cash Out, Net)",
      definition: "Exact integer-cent sums of verified bank statement credits (receipts) and debits (payments) for the period. Bank cash movement is not accrual revenue, accounting expense, net income, or a statutory IAS 7 / MFRS 107 cash flow statement.",
    },
    {
      term: "Difference Before vs Adjusted Difference After Reconciliation",
      definition: "Difference before reconciliation equals raw bank cash movement minus raw cash-ledger movement. Adjusted difference afterward reflects the remaining unexplained gap after applying deterministic bank-side timing items (deposits in transit, unpresented payments) and proposed ledger-side correcting entries.",
    },
    {
      term: "Independent C1 Source Verification",
      definition: "The original bank CSV/XLSX bytes are independently re-read through FinGence's C1 ingestion contract (schema 0.1 / ruleset 0.1) and verified row-by-row and SHA-256-by-SHA-256 against the active processing context before report generation.",
    },
    {
      term: "Unusual Record Screening & Ledger Corroboration",
      definition: "Transparent fixed-threshold rules screen every bank row for duplicate/irregular references, direction conflicts, amount outliers (modified z-score > 3.5), unverified counterparties, and description mismatches. When the cash-account general ledger records the exact same signed transaction, it is marked corroborated; otherwise it remains open for human review.",
    },
    {
      term: "Processing Confidence",
      definition: "The proportion of period bank cash movement (by monetary value) that was read reliably without unresolved OCR disputes, passed deterministic stage checks, and was explained by reconciliation rules. It is an operational completeness metric, not a statistical probability of audit correctness.",
    },
    {
      term: "Historical Cash Baseline Outlook",
      definition: "A deterministic six-month trailing arithmetic mean computed in integer cents over verified monthly bank history, scored out-of-sample via rolling-origin WAPE (Weighted Absolute Percentage Error) and MAE (Mean Absolute Error).",
    },
  ];

  return {
    version: "processing-report-supplement-0.1",
    reportTitle: "Unaudited Management Cash Activity and Reconciliation Report",
    classificationBadge,
    company: { businessId: scope.businessId, businessName: scope.businessName },
    processingId: context.processingId,
    periodKind: kind,
    periodLabel: label,
    months,
    currency: cur,
    confidence,
    executiveSummary: [execPara1, execPara2, execPara3],
    cashAndReconciliationSummary: {
      cashIn: totals.credits,
      cashInRows: totals.creditRows,
      cashOut: totals.debits.replace(/^-/, ""),
      cashOutRows: totals.debitRows,
      netCashMovement: totals.net,
      bankMovement: reconciliation.cashMovement.bank,
      ledgerMovement: reconciliation.cashMovement.ledger,
      differenceBeforeReconciliation: reconciliation.cashMovement.signedDifference,
      adjustedBankMovement,
      adjustedLedgerMovement,
      adjustedDifferenceAfterward,
    },
    monthlyBreakdown,
    priorPeriodComparison,
    historicalTrends,
    sources: summary.sources,
    sourceDocuments,
    stageEvidence,
    cash: totals,
    reconciliation: {
      bankMovement: reconciliation.cashMovement.bank,
      ledgerMovement: reconciliation.cashMovement.ledger,
      signedDifference: reconciliation.cashMovement.signedDifference,
      matcherCounts: reconciliation.counts,
      status: resolution.status,
      summary: resolution.summary,
      matched: resolution.totals.matched,
      transactions: resolution.totals.transactions,
      timing: resolution.totals.timing,
      timingCleared: resolution.totals.resolutions.TIMING_CLEARED,
      timingOpen: timingOpenCount,
      matchedLateOrAmount: resolution.totals.resolutions.MATCHED_LATE + resolution.totals.resolutions.MATCHED_BY_AMOUNT,
      entriesPrepared: resolution.totals.entries,
      unexplained: resolution.totals.unexplained,
      unexplainedCount,
      attentionCount: resolution.attention.length,
      notReconciled: context.outputs.notReconciled.map(nr => ({ side: nr.side, period: nr.period, records: nr.records })),
    },
    resolvedExceptions,
    proposedCorrections,
    unresolvedMatters,
    statements,
    anomalies: {
      candidates: allAnomalyRecords.length,
      corroborated: anomalyOutcome?.corroborated ?? 0,
      flagged: flaggedAnomalyCount,
      summary: anomalyOutcome?.summary ?? "No anomaly-resolution result is available.",
      allItems: allAnomalyRecords,
      flaggedItems: allAnomalyRecords
        .filter(item => item.isUnresolved)
        .map(item => ({
          date: item.date,
          reference: item.reference,
          amount: item.amount,
          currency: item.currency,
          summary: `${item.counterparty} (${item.reasonFlagged}): ${item.proposedTreatment}`,
        })),
    },
    managementActions,
    forecast,
    methodologyAndDefinitions,
    limitations: summary.limitations,
  };
}

function escapeHtml(value: string | number): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function amount(currency: string, value: string): string {
  return formatReportMoney(currency, value);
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

/** Self-contained report HTML fragment for the downloadable HTML artifact. */
export function renderProcessingReportSupplementHtml(supplement: ProcessingReportSupplement): string {
  const s = supplement;
  const cur = s.currency;
  const c = s.cashAndReconciliationSummary;

  const execHtml = s.executiveSummary.map(p => `<p>${escapeHtml(p)}</p>`).join("");

  const monthlyHtml = s.monthlyBreakdown.length > 1
    ? `<section class="section"><h2>Monthly Cash Activity Breakdown &amp; Period Total</h2><div class="table-wrap"><table><thead><tr><th>Month</th><th>Receipts</th><th>Cash in</th><th>Payments</th><th>Cash out</th><th>Net movement</th><th>Total rows</th></tr></thead><tbody>${s.monthlyBreakdown.map(m => `<tr><th scope="row">${escapeHtml(m.label)}</th><td>${m.creditRows}</td><td>${escapeHtml(amount(cur, m.credits))}</td><td>${m.debitRows}</td><td>${escapeHtml(amount(cur, m.debits))}</td><td>${escapeHtml(amount(cur, m.net))}</td><td>${m.totalRows}</td></tr>`).join("")}<tr class="total"><th scope="row">Period total</th><td>${c.cashInRows}</td><td>${escapeHtml(amount(cur, c.cashIn))}</td><td>${c.cashOutRows}</td><td>${escapeHtml(amount(cur, c.cashOut))}</td><td>${escapeHtml(amount(cur, c.netCashMovement))}</td><td>${s.cash.rows}</td></tr></tbody></table></div></section>`
    : "";

  const priorHtml = s.priorPeriodComparison
    ? `<section class="section"><h2>Previous-Period Cash Activity Comparison</h2><p class="note">Equal-length comparison of ${escapeHtml(s.priorPeriodComparison.currentLabel)} against ${escapeHtml(s.priorPeriodComparison.priorLabel)} from verified bank history.</p><div class="table-wrap"><table><thead><tr><th>Cash activity measure</th><th>${escapeHtml(s.priorPeriodComparison.currentLabel)}</th><th>${escapeHtml(s.priorPeriodComparison.priorLabel)}</th><th>Change</th><th>% Change</th></tr></thead><tbody>${s.priorPeriodComparison.rows.map(r => `<tr><th scope="row">${escapeHtml(r.measure)}</th><td><strong>${escapeHtml(r.currentValue)}</strong></td><td>${escapeHtml(r.priorValue)}</td><td>${escapeHtml(r.changeValue)}</td><td>${escapeHtml(r.changePercent)}</td></tr>`).join("")}</tbody></table></div></section>`
    : "";

  const trendsHtml = s.historicalTrends.length > 1
    ? `<section class="section"><h2>Historical Monthly Cash Trend Schedule (${s.historicalTrends.length} Months)</h2><div class="table-wrap"><table><thead><tr><th>Month</th><th>Receipts</th><th>Cash in</th><th>Payments</th><th>Cash out</th><th>Net movement</th><th>Records</th></tr></thead><tbody>${s.historicalTrends.map(m => `<tr><th scope="row">${escapeHtml(m.label)}</th><td>${m.creditRows}</td><td>${escapeHtml(amount(cur, m.credits))}</td><td>${m.debitRows}</td><td>${escapeHtml(amount(cur, m.debits))}</td><td>${escapeHtml(amount(cur, m.net))}</td><td>${m.totalRows}</td></tr>`).join("")}</tbody></table></div></section>`
    : "";

  const totalMatcherRecords = Object.values(s.reconciliation.matcherCounts).reduce((a, b) => a + b, 0) || 1;
  const matcherRows = Object.entries(s.reconciliation.matcherCounts)
    .map(([status, cnt]) => `<tr><th scope="row">${escapeHtml(MATCHER_LABELS[status] ?? status)}</th><td>${cnt}</td><td>${((cnt / totalMatcherRecords) * 100).toFixed(1)}%</td></tr>`)
    .join("");

  const resolvedRows = s.resolvedExceptions.length
    ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Reference</th><th>Description</th><th>Category</th><th>Amount</th><th>Linked record</th><th>Resolution</th></tr></thead><tbody>${s.resolvedExceptions.map(item => `<tr><th scope="row">${escapeHtml(formatReportDate(item.date))}</th><td>${escapeHtml(item.reference)}</td><td>${escapeHtml(item.description)}</td><td>${escapeHtml(item.categoryLabel)}</td><td>${escapeHtml(amount(cur, item.amount))}</td><td>${escapeHtml(item.linkedRecord)}</td><td>${escapeHtml(item.resolutionLabel)}</td></tr>`).join("")}</tbody></table></div>`
    : `<p class="note">No cross-date or timing exception items arose in this period.</p>`;

  const correctionsRows = s.proposedCorrections.length
    ? `<div class="table-wrap"><table><thead><tr><th>Entry ID</th><th>Date</th><th>Category &amp; description</th><th>Debit account</th><th>Credit account</th><th>Amount</th><th>Source records</th></tr></thead><tbody>${s.proposedCorrections.map(e => `<tr><th scope="row">${escapeHtml(e.id)}</th><td>${escapeHtml(formatReportDate(e.date))}</td><td><strong>${escapeHtml(e.categoryLabel)}</strong><br>${escapeHtml(e.description)}</td><td>${escapeHtml(e.debitAccount)}</td><td>${escapeHtml(e.creditAccount)}</td><td><strong>${escapeHtml(amount(cur, e.amount))}</strong></td><td><code>${escapeHtml(e.sourceRecordIds.join(", "))}</code></td></tr>`).join("")}</tbody></table></div>`
    : `<p class="note">No proposed ledger correcting entries were required for this period.</p>`;

  const unresolvedRows = s.unresolvedMatters.length
    ? `<div class="table-wrap"><table><thead><tr><th>Type</th><th>Date / Period</th><th>Reference</th><th>Description</th><th>Amount</th><th>Reason &amp; status</th></tr></thead><tbody>${s.unresolvedMatters.map(u => `<tr><th scope="row">${escapeHtml(u.kind.replaceAll("_", " "))}</th><td>${escapeHtml(u.dateOrPeriod)}</td><td>${escapeHtml(u.reference)}</td><td>${escapeHtml(u.description)}</td><td>${escapeHtml(u.amount)}</td><td>${escapeHtml(u.reason)}: <strong>${escapeHtml(u.status)}</strong></td></tr>`).join("")}</tbody></table></div>`
    : `<p class="notice"><strong>Zero unresolved matters.</strong> Every reconciliation difference was explained by stated rules and every unusual bank record was corroborated against the general ledger.</p>`;

  const statementsHtml = s.statements.map(statement => {
    const items = statement.items.map(item => `<tr><th scope="row">${escapeHtml(item.categoryLabel)} (${escapeHtml(item.side.toLowerCase())})</th><td>${escapeHtml(item.date ? formatReportDate(item.date) : "Not supplied")}<br><small>${escapeHtml(item.reference || "No reference")}</small></td><td>${escapeHtml(item.description || "No description")}</td><td>${escapeHtml(amount(statement.currency, item.adjustment))}</td><td>${escapeHtml(item.rule)}${item.note ? `<br><small>${escapeHtml(item.note)}</small>` : ""}</td></tr>`).join("");
    const checks = statement.checks.map(check => `<li><strong>${check.passed ? "Passed" : "Failed"} (${escapeHtml(check.label)}):</strong> ${escapeHtml(check.detail)}</li>`).join("");
    return `<section class="section"><h2>Proposed Bank Reconciliation Statement: ${escapeHtml(monthLabel(statement.period))}</h2><p class="note">Reconciles period cash movement. Proposed adjustments and journal entries require human review and are not posted automatically.</p><div class="table-wrap"><table><thead><tr><th>Unadjusted bank</th><th>Adjusted bank</th><th>Unadjusted ledger</th><th>Adjusted ledger</th><th>Adjusted unexplained diff</th></tr></thead><tbody><tr><td>${escapeHtml(amount(statement.currency, statement.bankMovement))}</td><td><strong>${escapeHtml(amount(statement.currency, statement.adjustedBank))}</strong></td><td>${escapeHtml(amount(statement.currency, statement.ledgerMovement))}</td><td><strong>${escapeHtml(amount(statement.currency, statement.adjustedLedger))}</strong></td><td><strong>${escapeHtml(amount(statement.currency, statement.unexplained))}</strong></td></tr></tbody></table></div>${items ? `<div class="table-wrap"><table><thead><tr><th>Reconciling item</th><th>Date &amp; reference</th><th>Description</th><th>Adjustment</th><th>Rule applied</th></tr></thead><tbody>${items}</tbody></table></div>` : "<p class=\"note\">No reconciling exception items were required for this month.</p>"}<ul>${checks}</ul></section>`;
  }).join("");

  const unusualRows = s.anomalies.allItems.length
    ? `<div class="table-wrap"><table><thead><tr><th>Date &amp; ID</th><th>Reference</th><th>Counterparty &amp; description</th><th>Amount</th><th>Reason flagged</th><th>Proposed treatment</th><th>Current status</th></tr></thead><tbody>${s.anomalies.allItems.map(item => `<tr><th scope="row">${escapeHtml(formatReportDate(item.date))}<br><small>${escapeHtml(item.recordId)}</small></th><td>${escapeHtml(item.reference)}</td><td><strong>${escapeHtml(item.counterparty)}</strong><br>${escapeHtml(item.description)}</td><td>${escapeHtml(item.direction)} ${escapeHtml(amount(item.currency, item.amount))}</td><td><strong>${escapeHtml(item.reasonFlagged)}</strong><br><small>${escapeHtml(item.rationale)}</small></td><td>${escapeHtml(item.proposedTreatment)}</td><td><strong>${escapeHtml(item.currentStatus)}</strong></td></tr>`).join("")}</tbody></table></div>`
    : `<p class="note">No unusual bank records were flagged by the screening rules in this period.</p>`;

  const actionRows = `<div class="table-wrap"><table><thead><tr><th>Priority</th><th>Area</th><th>Matter</th><th>Owner</th><th>Recommended management action</th></tr></thead><tbody>${s.managementActions.map(act => `<tr><th scope="row"><strong>${escapeHtml(act.priority)}</strong></th><td>${escapeHtml(act.area)}</td><td>${escapeHtml(act.matter)}</td><td>${escapeHtml(act.owner)}</td><td>${escapeHtml(act.recommendedAction)}</td></tr>`).join("")}</tbody></table></div>`;

  const forecastHtml = s.forecast.status === "AVAILABLE"
    ? `<p><strong>Projected baseline for ${escapeHtml(monthLabel(s.forecast.period))}:</strong> Cash in ${escapeHtml(amount(cur, s.forecast.credits))} | Cash out ${escapeHtml(amount(cur, s.forecast.debits))} | Net cash movement ${escapeHtml(amount(cur, s.forecast.net))}. Basis: ${escapeHtml(s.forecast.basis)}.</p>${s.forecast.backtest.length ? `<div class="table-wrap"><table><thead><tr><th>Series</th><th>6-Month Mean WAPE</th><th>6-Month Mean MAE</th><th>Last-Month Naive WAPE</th><th>Backtest months</th></tr></thead><tbody>${s.forecast.backtest.map(b => `<tr><th scope="row">${escapeHtml(b.metricLabel)}</th><td>${escapeHtml(b.wape6m)}</td><td>${escapeHtml(b.mae6m)}</td><td>${escapeHtml(b.wape1m)}</td><td>${b.tests}</td></tr>`).join("")}</tbody></table></div>` : ""}<h3>Key baseline assumptions</h3><ul>${s.forecast.assumptions.map(a => `<li>${escapeHtml(a)}</li>`).join("")}</ul><h3>Baseline outlook limitations</h3><ul>${s.forecast.forecastLimitations.map(l => `<li>${escapeHtml(l)}</li>`).join("")}</ul>`
    : `<p class="notice"><strong>Historical cash baseline unavailable:</strong> ${escapeHtml(s.forecast.detail)}</p>`;

  const sourceDocRows = s.sourceDocuments.map(src => `<tr><th scope="row">${escapeHtml(src.role)}</th><td>${escapeHtml(src.name)}</td><td>${escapeHtml(src.period)}</td><td>${escapeHtml(src.recordCount)}</td><td><code>${escapeHtml(src.sha256)}</code></td></tr>`).join("");
  const defsHtml = s.methodologyAndDefinitions.map(d => `<li><strong>${escapeHtml(d.term)}:</strong> ${escapeHtml(d.definition)}</li>`).join("");

  return `<div class="supplement-sections">
<section class="section"><h2>Executive Summary of Verified Cash &amp; Reconciliation Results</h2>${execHtml}</section>
<section class="section"><h2>Cash Movement &amp; Reconciliation Position Summary</h2><div class="table-wrap"><table><thead><tr><th>Measure</th><th>Basis / detail</th><th>Verified amount</th></tr></thead><tbody>
<tr><th scope="row">Bank cash in (receipts)</th><td>${c.cashInRows} verified bank credit records</td><td><strong>${escapeHtml(amount(cur, c.cashIn))}</strong></td></tr>
<tr><th scope="row">Bank cash out (payments)</th><td>${c.cashOutRows} verified bank debit records</td><td><strong>${escapeHtml(amount(cur, c.cashOut))}</strong></td></tr>
<tr><th scope="row">Net bank cash movement</th><td>Cash in less cash out</td><td><strong>${escapeHtml(amount(cur, c.netCashMovement))}</strong></td></tr>
<tr><th scope="row">Unadjusted bank movement</th><td>Reconciliation snapshot bank total</td><td>${escapeHtml(amount(cur, c.bankMovement))}</td></tr>
<tr><th scope="row">Unadjusted general ledger movement</th><td>Cash-account ledger total</td><td>${escapeHtml(amount(cur, c.ledgerMovement))}</td></tr>
<tr><th scope="row">Difference before reconciliation</th><td>Unadjusted bank minus unadjusted ledger</td><td><strong>${escapeHtml(amount(cur, c.differenceBeforeReconciliation))}</strong></td></tr>
<tr><th scope="row">Adjusted bank movement</th><td>After bank-side timing items</td><td>${escapeHtml(amount(cur, c.adjustedBankMovement))}</td></tr>
<tr><th scope="row">Adjusted general ledger movement</th><td>After proposed ledger-side adjustments</td><td>${escapeHtml(amount(cur, c.adjustedLedgerMovement))}</td></tr>
<tr class="total"><th scope="row">Adjusted unexplained difference afterward</th><td>Adjusted bank minus adjusted ledger</td><td><strong>${escapeHtml(amount(cur, c.adjustedDifferenceAfterward))}</strong></td></tr>
</tbody></table></div></section>
${monthlyHtml}${priorHtml}${trendsHtml}
<section class="section"><h2>Complete Reconciliation Summary &amp; Exception Classification</h2><p>${escapeHtml(s.reconciliation.summary)}</p><div class="table-wrap"><table><thead><tr><th>Matcher category</th><th>Records</th><th>Share</th></tr></thead><tbody>${matcherRows}</tbody></table></div><h3>Part A: Resolved Exceptions (Cross-Date Matches &amp; Timing Differences: ${s.resolvedExceptions.length})</h3>${resolvedRows}<h3>Part B: Proposed Ledger Correcting Entries (Prepared for Review, Not Posted: ${s.proposedCorrections.length})</h3>${correctionsRows}<h3>Part C: Unresolved Matters Requiring Investigation (${s.unresolvedMatters.length})</h3>${unresolvedRows}</section>
${statementsHtml}
<section class="section"><h2>Schedule of All Screened Unusual Bank Records (${s.anomalies.candidates} Total: ${s.anomalies.corroborated} Corroborated, ${s.anomalies.flagged} Open)</h2><p class="note">${escapeHtml(s.anomalies.summary)} Every rule-flagged bank record is listed below together with its proposed treatment and current verification status.</p>${unusualRows}</section>
<section class="section"><h2>Management Action &amp; Review Schedule</h2>${actionRows}</section>
<section class="section"><h2>Historical Baseline Cash Outlook, Assumptions &amp; Backtest</h2>${forecastHtml}</section>
<section class="section"><h2>Source Documents &amp; SHA-256 Fingerprints</h2><p class="note">Processing ID: <code>${escapeHtml(s.processingId)}</code></p><div class="table-wrap"><table><thead><tr><th>Role</th><th>Filename</th><th>Period</th><th>Volume</th><th>SHA-256 fingerprint</th></tr></thead><tbody>${sourceDocRows}</tbody></table></div></section>
<section class="section"><h2>Methodology, Key Definitions &amp; Report Limitations</h2><h3>Definitions &amp; methodology</h3><ul>${defsHtml}</ul><h3>Operating &amp; scope limitations</h3><ul>${s.limitations.map(l => `<li>${escapeHtml(l)}</li>`).join("")}</ul></section>
</div>`;
}

export function renderProcessingStagesAppendixHtml(supplement: ProcessingReportSupplement | null): string {
  if (!supplement || !supplement.stageEvidence.length) return "";
  const stageRows = supplement.stageEvidence
    .map(st => `<tr><th scope="row">${escapeHtml(st.title)}</th><td>${escapeHtml(st.method)}</td><td><strong>${escapeHtml(st.decision === "AUTO_ACCEPTED" ? "ACCEPTED" : st.decision)}</strong> (${st.checksPassed}/${st.checksTotal})</td><td>${escapeHtml(st.summary)}</td></tr>`)
    .join("");
  return `<h3>Automated pipeline verification stages</h3><div class="table-wrap"><table><thead><tr><th>Stage</th><th>Method</th><th>Decision</th><th>Verification summary</th></tr></thead><tbody>${stageRows}</tbody></table></div>`;
}
