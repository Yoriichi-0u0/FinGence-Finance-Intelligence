/**
 * Grounded AI commentary and multi-section AI report engine over FinGence's verified processing
 * context and C1 report snapshot. FinGence runs fixed deterministic queries and exact-cents
 * derivations; the model writes sentences with {Fn} placeholders only, and `verifyAnswer` fills
 * every figure from verified facts or withholds the text.
 */
import { InterpreterUnavailable } from "../interpretation/contracts";
import type { GroundedRun, QaModel } from "../grounded-qa/client";
import { COMMENTARY_QUESTION, commentaryQueries } from "../grounded-qa/commentary";
import { MAX_FACTS, type ToolCall } from "../grounded-qa/contracts";
import { count, modelView, money, text, type Fact, type Value } from "../grounded-qa/facts";
import { verifyAnswer } from "../grounded-qa/gates";
import { catalogue, runQueries, type GroundingIndex } from "../grounded-qa/tools";
import { toCents, type SourceRow } from "../poc-anomalies/source";
import { CATEGORY_LABEL } from "../poc-reconciliation/statement";
import type { LocalManagementReport } from "./local-management-report";

export const AI_REPORT_RUNS_VERSION = "fingence-ai-reporting-grounded-v2";
export const AI_REPORT_RUNS_STORE = "fingence-ai-reporting-grounded-v2";
export const REPORT_COMMENTARY_STORE = "fingence-report-commentary-v1";

export type FactDraft = Omit<Fact, "id" | "query">;

export type GroundedReportSectionId =
  | "summary"
  | "cashTrend"
  | "counterparties"
  | "reconciliation"
  | "review"
  | "outlook";

export interface GroundedReportSectionSpec {
  id: GroundedReportSectionId;
  number: string;
  shortLabel: string;
  title: string;
  subtitle: string;
  question: string;
  queries: (index: GroundingIndex) => ToolCall[];
  extra?: (index: GroundingIndex, report: LocalManagementReport | null) => FactDraft[];
}

const abs = (value: bigint) => (value < 0n ? -value : value);

/** Preceding YYYY-MM month. */
export function previousMonthKey(ym: string): string {
  const [year, month] = ym.split("-").map(Number);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}

/** Same number of months immediately preceding `months` (oldest first). */
export function precedingPeriodMonths(months: readonly string[]): string[] {
  if (!months.length) return [];
  const out: string[] = [];
  let cursor = [...months].sort()[0];
  for (let i = 0; i < months.length; i++) {
    cursor = previousMonthKey(cursor);
    out.unshift(cursor);
  }
  return out;
}

function percentValue(delta: bigint, base: bigint): Value | null {
  if (base === 0n) return null;
  return { kind: "PERCENT", tenths: Number((delta * 1000n) / abs(base)) };
}

function sumRows(rows: readonly SourceRow[]) {
  let moneyIn = 0n;
  let moneyOut = 0n;
  let inflows = 0;
  let outflows = 0;
  for (const row of rows) {
    const signed = toCents(row.signedAmount);
    if (signed > 0n) {
      moneyIn += signed;
      inflows++;
    } else {
      moneyOut += -signed;
      outflows++;
    }
  }
  return { moneyIn, moneyOut, net: moneyIn - moneyOut, transactions: rows.length, inflows, outflows };
}

/**
 * Preceding period of equal length and exact changes to the current period, computed in integer
 * cents when verified bank history covers every preceding month.
 */
export function comparisonFacts(index: GroundingIndex): FactDraft[] {
  const prior = precedingPeriodMonths(index.statementMonths);
  const available = new Set(index.history.map(row => row.period));
  if (!prior.length || !prior.every(month => available.has(month))) return [];
  const before = sumRows(index.history.filter(row => prior.includes(row.period)));
  const now = sumRows(index.rows);
  const cur = index.currency;
  const range = prior.length > 1 ? `${prior[0]}/${prior.at(-1)}` : prior[0];
  const changeFields = (current: bigint, previous: bigint): Record<string, Value> => {
    const delta = current - previous;
    const pct = percentValue(delta, previous);
    return {
      change: money(delta, cur),
      magnitude: money(abs(delta), cur),
      direction: text(delta < 0n ? "decreased" : delta > 0n ? "increased" : "unchanged"),
      ...(pct ? { changePercent: pct } : {}),
    };
  };
  return [
    {
      label: `Preceding period of equal length (${range})`,
      primary: "net",
      fields: {
        period: { kind: "PERIOD", ym: range },
        moneyIn: money(before.moneyIn, cur),
        moneyOut: money(before.moneyOut, cur),
        net: money(before.net, cur),
        transactions: count(before.transactions),
        inflows: count(before.inflows),
        outflows: count(before.outflows),
      },
      sources: [{ kind: "HISTORY", id: range }],
    },
    {
      label: `Change in money in from ${range} to ${index.scope.period}`,
      primary: "change",
      fields: changeFields(now.moneyIn, before.moneyIn),
      sources: [{ kind: "HISTORY", id: range }, { kind: "TOTALS", id: index.scope.period }],
    },
    {
      label: `Change in money out from ${range} to ${index.scope.period}`,
      primary: "change",
      fields: changeFields(now.moneyOut, before.moneyOut),
      sources: [{ kind: "HISTORY", id: range }, { kind: "TOTALS", id: index.scope.period }],
    },
    {
      label: `Change in net cash movement from ${range} to ${index.scope.period}`,
      primary: "change",
      fields: changeFields(now.net, before.net),
      sources: [{ kind: "HISTORY", id: range }, { kind: "TOTALS", id: index.scope.period }],
    },
  ];
}

/**
 * Multi-month trajectory highlights across the verified bank history (window, highest cash-in month,
 * highest cash-out month, and highest net month) so the AI can explain the monthly trend chart directly.
 */
export function historySummaryFacts(index: GroundingIndex): FactDraft[] {
  const singleMonths = index.months.filter(month => !month.includes("/")).sort();
  if (singleMonths.length < 2) return [];
  const cur = index.currency;
  const stats = singleMonths.map(ym => {
    const rows = index.statementMonths.includes(ym)
      ? index.rows.filter(row => row.period === ym)
      : index.history.filter(row => row.period === ym);
    return { ym, ...sumRows(rows) };
  });
  const peakIn = [...stats].sort((a, b) => Number(b.moneyIn - a.moneyIn))[0];
  const peakOut = [...stats].sort((a, b) => Number(b.moneyOut - a.moneyOut))[0];
  const peakNet = [...stats].sort((a, b) => Number(b.net - a.net))[0];
  const lowNet = [...stats].sort((a, b) => Number(a.net - b.net))[0];
  const span = `${singleMonths[0]}/${singleMonths.at(-1)}`;
  return [
    {
      label: `Monthly cash history window (${span})`,
      primary: "monthsCovered",
      fields: {
        window: { kind: "PERIOD", ym: span },
        firstMonth: { kind: "PERIOD", ym: singleMonths[0] },
        lastMonth: { kind: "PERIOD", ym: singleMonths.at(-1)! },
        monthsCovered: count(singleMonths.length),
      },
      sources: [{ kind: "HISTORY", id: span }],
    },
    {
      label: `Highest monthly money in (${peakIn.ym}) and money out (${peakOut.ym}) in history`,
      primary: "peakMoneyIn",
      fields: {
        peakInMonth: { kind: "PERIOD", ym: peakIn.ym },
        peakMoneyIn: money(peakIn.moneyIn, cur),
        peakOutMonth: { kind: "PERIOD", ym: peakOut.ym },
        peakMoneyOut: money(peakOut.moneyOut, cur),
      },
      sources: [{ kind: "HISTORY", id: peakIn.ym }, { kind: "HISTORY", id: peakOut.ym }],
    },
    {
      label: `Monthly net movement range across history (${lowNet.ym} to ${peakNet.ym})`,
      primary: "highestNet",
      fields: {
        highestNetMonth: { kind: "PERIOD", ym: peakNet.ym },
        highestNet: money(peakNet.net, cur),
        lowestNetMonth: { kind: "PERIOD", ym: lowNet.ym },
        lowestNet: money(lowNet.net, cur),
      },
      sources: [{ kind: "HISTORY", id: peakNet.ym }, { kind: "HISTORY", id: lowNet.ym }],
    },
  ];
}

/**
 * Exact share percentages of total cash in and cash out for top counterparties so the AI can
 * explain the concentration donut charts and counterparty tables with verified percentages.
 */
export function counterpartyShareFacts(index: GroundingIndex): FactDraft[] {
  const cur = index.currency;
  const totals = sumRows(index.rows);
  const rank = (direction: "Credit" | "Debit", whole: bigint, limit: number): FactDraft[] => {
    if (whole <= 0n) return [];
    const groups = new Map<string, { total: bigint; rows: SourceRow[] }>();
    for (const row of index.rows) {
      if (row.direction !== direction) continue;
      const entry = groups.get(row.counterparty) ?? { total: 0n, rows: [] };
      entry.total += abs(toCents(row.signedAmount));
      entry.rows.push(row);
      groups.set(row.counterparty, entry);
    }
    return [...groups.entries()]
      .sort((a, b) => Number(b[1].total - a[1].total) || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([name, group], idx) => ({
        label: `Share of ${direction === "Credit" ? "money in" : "money out"} #${idx + 1} (${name})`,
        primary: "share",
        fields: {
          name: text(name),
          amount: money(group.total, cur),
          transactions: count(group.rows.length),
          share: { kind: "PERCENT", tenths: Number((group.total * 1000n) / whole) },
        },
        sources: group.rows.map(row => ({ kind: "BANK_ROW" as const, id: row.rowId })),
      }));
  };
  return [
    ...rank("Credit", totals.moneyIn, 3),
    ...rank("Debit", totals.moneyOut, 3),
  ];
}

/**
 * Reconciliation layer resolution counts and proposed reconciliation statement summary.
 */
export function resolutionFacts(index: GroundingIndex): FactDraft[] {
  const outputs = index.context.outputs;
  const res = outputs.resolution;
  const rec = outputs.reconciliation;
  if (!rec) return [];
  const matched = rec.counts.MATCH_EXACT + rec.counts.MATCH_DATE_SHIFT;
  const exceptions = rec.results.length - matched;
  const matchRateTenths = rec.results.length > 0 ? Math.round((matched * 1000) / rec.results.length) : 0;
  const drafts: FactDraft[] = [
    {
      label: "Direct bank-to-ledger match rate",
      primary: "matchRate",
      fields: {
        matchRate: { kind: "PERCENT", tenths: matchRateTenths },
        matched: count(matched),
        exactMatches: count(rec.counts.MATCH_EXACT),
        dateShiftMatches: count(rec.counts.MATCH_DATE_SHIFT),
        totalItems: count(rec.results.length),
      },
      sources: [{ kind: "RECONCILIATION", id: "summary" }],
    },
  ];
  if (res) {
    const n = res.totals.resolutions;
    const resolvedByRules = exceptions - n.UNEXPLAINED;
    drafts.push({
      label: "Reconciliation outcome after FinGence stated rules",
      primary: "unexplained",
      fields: {
        matcherExceptions: count(exceptions),
        resolvedByRules: count(Math.max(0, resolvedByRules)),
        matchedLate: count(n.MATCHED_LATE + n.MATCHED_BY_AMOUNT),
        timingCleared: count(n.TIMING_CLEARED),
        timingNextStatement: count(n.TIMING_OPEN),
        entriesPrepared: count(res.totals.entries),
        unexplained: count(n.UNEXPLAINED),
        unexplainedAmount: money(toCents(res.totals.unexplained), index.currency),
      },
      sources: [{ kind: "RECONCILIATION", id: "resolution" }],
    });
  }
  const st = outputs.statement ?? outputs.periods[0]?.statement ?? null;
  if (st) {
    const allItems = [...st.bank.items, ...st.ledger.items, ...st.other];
    const categories = [...new Set(allItems.map(item => CATEGORY_LABEL[item.category]))];
    drafts.push({
      label: `Proposed bank reconciliation statement (${st.period})`,
      primary: "adjustedBank",
      fields: {
        adjustedBank: money(toCents(st.bank.adjusted), st.currency),
        adjustedLedger: money(toCents(st.ledger.adjusted), st.currency),
        unexplainedDifference: money(toCents(st.unexplained), st.currency),
        reconcilingItems: count(allItems.length),
        ...(categories.length ? { categories: text(categories.slice(0, 4).join("; ")) } : {}),
      },
      sources: [{ kind: "RECONCILIATION", id: st.period }],
    });
  }
  return drafts;
}

/**
 * Independent C1 verification and statistical amount-review facts from `LocalManagementReport`.
 */
export function c1QualityFacts(report: LocalManagementReport | null): FactDraft[] {
  if (!report) return [];
  const quality = report.evidenceBundle.quality;
  return [
    {
      label: `Independent C1 source check (${report.dataset.sourceFile})`,
      primary: "acceptedRows",
      fields: {
        acceptedRows: count(quality.acceptedCount),
        validRows: count(quality.validCount),
        warningRows: count(quality.warningCount),
        rejectedRows: count(quality.rejectedCount),
        statisticalCandidates: count(report.anomalies.length),
      },
      sources: [{ kind: "TOTALS", id: report.dataset.sourceFile }],
    },
  ];
}

/**
 * Rolling-origin backtest error facts (6-month mean WAPE & MAE) when forecast history supports them.
 */
export function forecastBacktestFacts(index: GroundingIndex): FactDraft[] {
  const f = index.context.outputs.forecast?.forecast;
  if (!f || f.status !== "AVAILABLE") return [];
  const scoreFor = (metric: "credits" | "debits" | "net") =>
    f.backtest[metric].methods.find(item => item.method === "MEAN_6") ?? null;
  const creditsScore = scoreFor("credits");
  const debitsScore = scoreFor("debits");
  const netScore = scoreFor("net");
  if (!creditsScore || !debitsScore || !netScore) return [];
  const fields: Record<string, Value> = {
    backtestMonths: count(f.tests),
    inMae: money(toCents(creditsScore.mae), index.currency),
    outMae: money(toCents(debitsScore.mae), index.currency),
    netMae: money(toCents(netScore.mae), index.currency),
  };
  if (creditsScore.wape !== null) fields.inWape = { kind: "PERCENT", tenths: Math.round(Number(creditsScore.wape) * 10) };
  if (debitsScore.wape !== null) fields.outWape = { kind: "PERCENT", tenths: Math.round(Number(debitsScore.wape) * 10) };
  if (netScore.wape !== null) fields.netWape = { kind: "PERCENT", tenths: Math.round(Number(netScore.wape) * 10) };
  return [
    {
      label: "Six-month mean rolling backtest accuracy",
      primary: "backtestMonths",
      fields,
      sources: [{ kind: "FORECAST", id: f.period }],
    },
  ];
}

export const AI_REPORT_SECTIONS: readonly GroundedReportSectionSpec[] = [
  {
    id: "summary",
    number: "01",
    shortLabel: "Executive review",
    title: "Review of period performance",
    subtitle: "Overall cash movement, period-over-period comparison, ledger agreement, and review status",
    question: "Summarise period cash activity in up to four short sentences: money in, money out and net cash movement, change from the preceding period if listed using changed by, bank versus ledger difference after stated rules, and records marked for review. State facts only.",
    queries: index => [
      { tool: "cash_summary", period: index.scope.period },
      { tool: "reconciliation", status: "ALL_EXCEPTIONS" },
      { tool: "anomalies", severity: "ANY" },
    ],
    extra: index => [...comparisonFacts(index), ...resolutionFacts(index)],
  },
  {
    id: "cashTrend",
    number: "02",
    shortLabel: "Monthly trend",
    title: "Monthly cash trajectory & period comparison",
    subtitle: "Multi-month cash-in, cash-out, and net movement curve across the verified history",
    question: "Describe the monthly cash trajectory and period comparison in up to four short sentences: current money in, money out and net movement, changes from the preceding period using changed by, and notable months in the history using placeholders for every period and figure.",
    queries: index => [
      { tool: "cash_summary", period: index.scope.period },
      { tool: "monthly_history" },
    ],
    extra: index => [...comparisonFacts(index), ...historySummaryFacts(index)],
  },
  {
    id: "counterparties",
    number: "03",
    shortLabel: "Counterparties",
    title: "Cash received & paid by counterparty",
    subtitle: "Concentration of receipts and payments across named counterparties",
    question: "Describe cash received and paid by named counterparty in up to four short sentences: total money in across receipts with top payers and their shares, and total money out across payments with top payees and their shares. Cite every named counterparty via placeholders without classifying roles.",
    queries: index => [
      { tool: "cash_summary", period: index.scope.period },
      { tool: "counterparties", direction: "IN", limit: 3 },
      { tool: "counterparties", direction: "OUT", limit: 5 },
    ],
    extra: index => counterpartyShareFacts(index),
  },
  {
    id: "reconciliation",
    number: "04",
    shortLabel: "Reconciliation",
    title: "Reconciliation with the books & controls",
    subtitle: "Bank-versus-ledger movement, match breakdown, and rule-resolved reconciling items",
    question: "Describe the reconciliation between the bank statement and the ledger in up to four short sentences: bank movement, ledger movement and their signed difference without using higher or lower, direct matches, exceptions resolved by stated rules, and unexplained items.",
    queries: () => [{ tool: "reconciliation", status: "ALL_EXCEPTIONS" }],
    extra: index => resolutionFacts(index),
  },
  {
    id: "review",
    number: "05",
    shortLabel: "Review desk",
    title: "Matters for review & C1 data quality",
    subtitle: "Rule-marked anomaly candidates, ledger corroboration, and C1 row-quality checks",
    question: "Summarise the bank records marked for review and data checks in up to four short sentences: how many candidates were marked, how many the books confirm, how many remain open, and C1 accepted and statistical candidate counts if listed. A mark is a reason to review, not a finding.",
    queries: () => [{ tool: "anomalies", severity: "ANY" }],
    extra: (_index, report) => c1QualityFacts(report),
  },
  {
    id: "outlook",
    number: "06",
    shortLabel: "Prospects & baseline",
    title: "Commentary on prospects & cash baseline",
    subtitle: "Mechanical trailing-average baseline for the next period and historical backtest error",
    question: "Describe the next-month cash baseline in up to three short sentences: baseline money in, money out and net cash movement, the months averaged with placeholders for every figure and count, and backtest error if listed. Note it is a recent average, not a prediction.",
    queries: index => [
      { tool: "forecast" },
      { tool: "cash_summary", period: index.scope.period },
    ],
    extra: index => forecastBacktestFacts(index),
  },
];

/**
 * Executes one fixed-query grounded answer run, appending deterministic `extra` facts after tool facts.
 */
export async function writeGroundedSection(
  index: GroundingIndex,
  model: QaModel,
  question: string,
  queries: ToolCall[],
  extra: FactDraft[] = [],
): Promise<GroundedRun> {
  const base = runQueries(index, queries);
  const cat = catalogue(index);
  const remaining = Math.max(0, MAX_FACTS - base.length);
  const facts: Fact[] = [
    ...base,
    ...extra.slice(0, remaining).map((draft, idx) => ({
      ...draft,
      id: `F${base.length + idx + 1}`,
      query: queries.length,
    })),
  ];
  const run: GroundedRun = {
    question,
    status: "UNAVAILABLE",
    refusal: null,
    queries,
    facts,
    verdict: null,
    receipts: [],
    error: null,
    planChecks: [
      {
        id: "fixed-queries",
        label: "Queries chosen by FinGence, not the model",
        passed: true,
        detail: `${queries.length} fixed queries; ${facts.length} verified facts`,
      },
    ],
  };
  try {
    const answered = await model.call({
      stage: "answer",
      question,
      scope: cat.scope,
      facts: modelView(facts),
    });
    run.receipts.push(answered.receipt);
    run.verdict = verifyAnswer(answered.content, facts, { question, catalogue: cat });
    return { ...run, status: run.verdict.decision === "ACCEPTED" ? "ANSWERED" : run.verdict.decision };
  } catch (error) {
    return {
      ...run,
      status: "UNAVAILABLE",
      error: error instanceof InterpreterUnavailable ? error.code : "QA_FAILED",
    };
  }
}

export function isWaitableRateLimit(error: string | null): boolean {
  return error === "RATE_LIMITED" || error === "CLIENT_RATE_LIMITED";
}

const RATE_WAIT_MS = 22_000;
const RATE_TRIES = 4;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function runWithResilience(
  execute: () => Promise<GroundedRun>,
  onWaiting?: (waiting: boolean) => void,
  isCancelled?: () => boolean,
): Promise<GroundedRun> {
  let run = await execute();
  if (isCancelled?.()) return run;
  // Retry once if strict JSON decoding failed or if a single phrasing tripped a gate.
  if ((run.status === "UNAVAILABLE" && run.error?.includes("JSON_VALIDATE")) || run.status === "WITHHELD") {
    run = await execute();
    if (isCancelled?.()) return run;
  }
  for (let tries = 1; tries < RATE_TRIES && run.status === "UNAVAILABLE" && isWaitableRateLimit(run.error); tries++) {
    onWaiting?.(true);
    await pause(RATE_WAIT_MS);
    onWaiting?.(false);
    if (isCancelled?.()) return run;
    run = await execute();
    if (isCancelled?.()) return run;
  }
  return run;
}

/**
 * Generates the verified AI management commentary for the Reports page (logged under `report-commentary`).
 */
export async function generateReportCommentary(
  index: GroundingIndex,
  model: QaModel,
  options?: { onWaiting?: (waiting: boolean) => void; isCancelled?: () => boolean },
): Promise<GroundedRun> {
  const extra = [...comparisonFacts(index), ...resolutionFacts(index)];
  return runWithResilience(
    () => writeGroundedSection(index, model, COMMENTARY_QUESTION, commentaryQueries(index), extra),
    options?.onWaiting,
    options?.isCancelled,
  );
}

/**
 * Generates one section of the AI report page with automatic retry on rate limits or transient schema/gate misses.
 */
export async function generateAiReportSection(
  index: GroundingIndex,
  report: LocalManagementReport | null,
  model: QaModel,
  sectionId: GroundedReportSectionId,
  options?: { onWaiting?: (waiting: boolean) => void; isCancelled?: () => boolean },
): Promise<GroundedRun> {
  const section = AI_REPORT_SECTIONS.find(item => item.id === sectionId);
  if (!section) throw new Error(`Unknown AI report section: ${sectionId}`);
  const extra = section.extra?.(index, report) ?? [];
  return runWithResilience(
    () => writeGroundedSection(index, model, section.question, section.queries(index), extra),
    options?.onWaiting,
    options?.isCancelled,
  );
}

export type GroundedSectionRuns = Partial<Record<GroundedReportSectionId, GroundedRun>>;

export function loadCachedSectionRuns(processingId: string): GroundedSectionRuns {
  try {
    const raw = JSON.parse(sessionStorage.getItem(AI_REPORT_RUNS_STORE) ?? "null") as {
      version?: string;
      processingId?: string;
      runs?: GroundedSectionRuns;
    } | null;
    return raw?.version === AI_REPORT_RUNS_VERSION && raw.processingId === processingId && raw.runs ? raw.runs : {};
  } catch {
    return {};
  }
}

export function saveCachedSectionRuns(processingId: string, runs: GroundedSectionRuns): void {
  try {
    sessionStorage.setItem(AI_REPORT_RUNS_STORE, JSON.stringify({ version: AI_REPORT_RUNS_VERSION, processingId, runs }));
  } catch {
    // Session storage unavailable; state remains in memory for the open view.
  }
}

export function loadCachedReportCommentary(processingId: string): GroundedRun | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(REPORT_COMMENTARY_STORE) ?? "null") as {
      version?: string;
      processingId?: string;
      run?: GroundedRun;
    } | null;
    return raw?.version === AI_REPORT_RUNS_VERSION && raw.processingId === processingId && raw.run ? raw.run : null;
  } catch {
    return null;
  }
}

export function saveCachedReportCommentary(processingId: string, run: GroundedRun): void {
  try {
    sessionStorage.setItem(REPORT_COMMENTARY_STORE, JSON.stringify({ version: AI_REPORT_RUNS_VERSION, processingId, run }));
  } catch {
    // Session storage unavailable.
  }
}
