import {
  formatReportDate,
  formatReportMoney,
  formatReportMonth,
  type ProcessingReportSupplement,
} from "@/lib/ai-reporting";

function SectionHeading({ id, children }: { id: string; children: string }) {
  return (
    <h3
      id={id}
      className="border-b border-black pb-1 text-[13px] font-bold leading-5 text-slate-950 underline decoration-1 underline-offset-2"
    >
      {children}
    </h3>
  );
}

function SubHeading({ children }: { children: string }) {
  return <h4 className="pt-1.5 text-[11px] font-bold uppercase tracking-[0.04em] text-slate-900">{children}</h4>;
}

function money(currency: string, value: string): string {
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

export function ProcessingReportSupplementView({ supplement }: { supplement: ProcessingReportSupplement }) {
  const s = supplement;
  const cur = s.currency;
  const c = s.cashAndReconciliationSummary;
  const confidence = s.confidence;
  const totalMatcherRecords = Object.values(s.reconciliation.matcherCounts).reduce((a, b) => a + b, 0) || 1;

  return (
    <div className="space-y-7">
      {/* 1. Executive Summary of Verified Results */}
      <section aria-labelledby="exec-verified-summary-title" className="space-y-2.5">
        <SectionHeading id="exec-verified-summary-title">
          Executive Summary of Verified Cash and Reconciliation Results
        </SectionHeading>
        <div className="space-y-2 text-justify text-[11px] leading-5">
          {s.executiveSummary.map((para, idx) => (
            <p key={idx}>{para}</p>
          ))}
        </div>
      </section>

      {/* 2. Headline Cash & Reconciliation Position Summary */}
      <section aria-labelledby="cash-reconciliation-position-title" className="space-y-2.5 break-inside-avoid">
        <SectionHeading id="cash-reconciliation-position-title">
          Cash Movement and Reconciliation Position Summary
        </SectionHeading>
        <div className="grid gap-px border border-black bg-black sm:grid-cols-3">
          <div className="bg-white p-2.5">
            <p className="text-[9px] font-bold uppercase tracking-[0.06em]">Bank cash in</p>
            <p className="mt-1 text-[13px] font-bold tabular-nums">{money(cur, c.cashIn)}</p>
            <p className="text-[9px] text-slate-600">{c.cashInRows} verified bank receipts</p>
          </div>
          <div className="bg-white p-2.5">
            <p className="text-[9px] font-bold uppercase tracking-[0.06em]">Bank cash out</p>
            <p className="mt-1 text-[13px] font-bold tabular-nums">{money(cur, c.cashOut)}</p>
            <p className="text-[9px] text-slate-600">{c.cashOutRows} verified bank payments</p>
          </div>
          <div className="bg-white p-2.5">
            <p className="text-[9px] font-bold uppercase tracking-[0.06em]">Net cash movement</p>
            <p className="mt-1 text-[13px] font-bold tabular-nums">{money(cur, c.netCashMovement)}</p>
            <p className="text-[9px] text-slate-600">Cash in less cash out</p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-[10px] leading-[1.45]">
            <thead>
              <tr className="border-y-2 border-black">
                <th scope="col" className="px-2 py-2 text-left font-bold">Cash / reconciliation measure</th>
                <th scope="col" className="px-2 py-2 text-left font-bold">Basis and scope</th>
                <th scope="col" className="px-2 py-2 text-right font-bold">Verified amount ({cur})</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-slate-300">
                <th scope="row" className="px-2 py-1.5 text-left font-normal">Bank cash in (receipts)</th>
                <td className="px-2 py-1.5 text-slate-700">{c.cashInRows} bank statement credit rows</td>
                <td className="px-2 py-1.5 text-right font-bold tabular-nums">{money(cur, c.cashIn)}</td>
              </tr>
              <tr className="border-b border-slate-300">
                <th scope="row" className="px-2 py-1.5 text-left font-normal">Bank cash out (payments)</th>
                <td className="px-2 py-1.5 text-slate-700">{c.cashOutRows} bank statement debit rows</td>
                <td className="px-2 py-1.5 text-right font-bold tabular-nums">{money(cur, c.cashOut)}</td>
              </tr>
              <tr className="border-b border-black bg-slate-50/70">
                <th scope="row" className="px-2 py-1.5 text-left font-bold">Net bank cash movement</th>
                <td className="px-2 py-1.5 text-slate-700">Cash in minus cash out</td>
                <td className="px-2 py-1.5 text-right font-bold tabular-nums">{money(cur, c.netCashMovement)}</td>
              </tr>
              <tr className="border-b border-slate-300">
                <th scope="row" className="px-2 py-1.5 text-left font-normal">Unadjusted bank movement</th>
                <td className="px-2 py-1.5 text-slate-700">Reconciliation period bank cash total</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{money(cur, c.bankMovement)}</td>
              </tr>
              <tr className="border-b border-slate-300">
                <th scope="row" className="px-2 py-1.5 text-left font-normal">Unadjusted general ledger movement</th>
                <td className="px-2 py-1.5 text-slate-700">Cash-account general ledger total</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{money(cur, c.ledgerMovement)}</td>
              </tr>
              <tr className="border-b border-black bg-slate-50/70">
                <th scope="row" className="px-2 py-1.5 text-left font-bold">Difference before reconciliation</th>
                <td className="px-2 py-1.5 text-slate-700">Unadjusted bank movement minus unadjusted ledger movement</td>
                <td className="px-2 py-1.5 text-right font-bold tabular-nums">{money(cur, c.differenceBeforeReconciliation)}</td>
              </tr>
              <tr className="border-b border-slate-300">
                <th scope="row" className="px-2 py-1.5 text-left font-normal">Adjusted bank movement</th>
                <td className="px-2 py-1.5 text-slate-700">After bank-side timing items (deposits in transit / unpresented items)</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{money(cur, c.adjustedBankMovement)}</td>
              </tr>
              <tr className="border-b border-slate-300">
                <th scope="row" className="px-2 py-1.5 text-left font-normal">Adjusted general ledger movement</th>
                <td className="px-2 py-1.5 text-slate-700">After proposed ledger-side adjustments and error corrections</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{money(cur, c.adjustedLedgerMovement)}</td>
              </tr>
              <tr className="border-y-2 border-black font-bold">
                <th scope="row" className="px-2 py-2 text-left">Adjusted difference afterward (unexplained)</th>
                <td className="px-2 py-2">Adjusted bank movement minus adjusted ledger movement</td>
                <td className="px-2 py-2 text-right tabular-nums">{money(cur, c.adjustedDifferenceAfterward)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[10px] leading-4 text-slate-700">
          <strong>Boundary note:</strong> Bank cash movements record cash receipts and payments only; they do not establish accrual revenue, operating expenses, profit, or statutory cash-flow classifications.
        </p>
      </section>

      {/* 3. Monthly Breakdown & Period/Quarterly Total (when multi-month or quarterly) */}
      {s.monthlyBreakdown.length > 1 ? (
        <section aria-labelledby="monthly-breakdown-title" className="space-y-2.5 break-inside-avoid">
          <SectionHeading id="monthly-breakdown-title">
            {s.periodKind === "QUARTERLY"
              ? "Monthly Cash Breakdown and Quarterly Total"
              : "Monthly Cash Breakdown and Period Total"}
          </SectionHeading>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-[10px] leading-[1.45]">
              <thead>
                <tr className="border-y-2 border-black">
                  <th scope="col" className="px-2 py-2 text-left font-bold">Month</th>
                  <th scope="col" className="px-2 py-2 text-right font-bold">Receipts</th>
                  <th scope="col" className="px-2 py-2 text-right font-bold">Cash in</th>
                  <th scope="col" className="px-2 py-2 text-right font-bold">Payments</th>
                  <th scope="col" className="px-2 py-2 text-right font-bold">Cash out</th>
                  <th scope="col" className="px-2 py-2 text-right font-bold">Net movement</th>
                  <th scope="col" className="px-2 py-2 text-right font-bold">Total rows</th>
                </tr>
              </thead>
              <tbody>
                {s.monthlyBreakdown.map(row => (
                  <tr key={row.period} className="border-b border-slate-300">
                    <th scope="row" className="px-2 py-1.5 text-left font-normal">{row.label}</th>
                    <td className="px-2 py-1.5 text-right tabular-nums">{row.creditRows}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{money(cur, row.credits)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{row.debitRows}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{money(cur, row.debits)}</td>
                    <td className="px-2 py-1.5 text-right font-bold tabular-nums">{money(cur, row.net)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{row.totalRows}</td>
                  </tr>
                ))}
                <tr className="border-y-2 border-black font-bold">
                  <th scope="row" className="px-2 py-2 text-left">
                    {s.periodKind === "QUARTERLY" ? "Quarterly total" : "Period total"}
                  </th>
                  <td className="px-2 py-2 text-right tabular-nums">{c.cashInRows}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(cur, c.cashIn)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{c.cashOutRows}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(cur, c.cashOut)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(cur, c.netCashMovement)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{s.cash.rows}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* 4. Previous-Period Comparison & Historical Cash Trends */}
      {(s.priorPeriodComparison || s.historicalTrends.length > 1) ? (
        <section aria-labelledby="historical-trends-title" className="space-y-4">
          <SectionHeading id="historical-trends-title">
            Previous-Period Comparison and Historical Cash Trends
          </SectionHeading>

          {s.priorPeriodComparison ? (
            <div className="space-y-2">
              <SubHeading>
                {`Equal-Length Period Comparison (${s.priorPeriodComparison.currentLabel} vs ${s.priorPeriodComparison.priorLabel})`}
              </SubHeading>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] border-collapse text-[10px] leading-[1.45]">
                  <thead>
                    <tr className="border-y-2 border-black">
                      <th scope="col" className="px-2 py-2 text-left font-bold">Measure</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">{s.priorPeriodComparison.currentLabel}</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">{s.priorPeriodComparison.priorLabel}</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">Change</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">% Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.priorPeriodComparison.rows.map(row => (
                      <tr key={row.measure} className="border-b border-slate-300">
                        <th scope="row" className="px-2 py-1.5 text-left font-normal">{row.measure}</th>
                        <td className="px-2 py-1.5 text-right font-bold tabular-nums">{row.currentValue}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.priorValue}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.changeValue}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.changePercent}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <p className="text-[10.5px] leading-5">
              A complete preceding period of equal length is not present in the supplied bank history, so no prior-period variance is manufactured.
            </p>
          )}

          {s.historicalTrends.length > 1 ? (
            <div className="space-y-2">
              <SubHeading>{`Available Historical Monthly Cash Trend (${s.historicalTrends.length} Verified Months)`}</SubHeading>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[660px] border-collapse text-[10px]">
                  <thead>
                    <tr className="border-y-2 border-black">
                      <th scope="col" className="px-2 py-2 text-left font-bold">Month</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">Receipts</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">Cash in</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">Payments</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">Cash out</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">Net movement</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">Records</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.historicalTrends.map(row => (
                      <tr key={row.period} className="border-b border-slate-300">
                        <th scope="row" className="px-2 py-1.5 text-left font-normal">{row.label}</th>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.creditRows}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{money(cur, row.credits)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.debitRows}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{money(cur, row.debits)}</td>
                        <td className="px-2 py-1.5 text-right font-bold tabular-nums">{money(cur, row.net)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.totalRows}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 5. Complete Reconciliation Summary & Three-Way Separation */}
      <section aria-labelledby="complete-reconciliation-title" className="space-y-4">
        <SectionHeading id="complete-reconciliation-title">
          Complete Reconciliation Summary and Exception Classification
        </SectionHeading>
        <p className="text-[11px] leading-5">
          <strong>Resolution summary:</strong> {s.reconciliation.summary}
        </p>

        <dl className="grid grid-cols-2 gap-px border border-black bg-black text-[10px] sm:grid-cols-6">
          {[
            ["Direct matches", s.reconciliation.matched],
            ["Cross-date matches", s.reconciliation.matchedLateOrAmount],
            ["Timing cleared", s.reconciliation.timingCleared],
            ["Timing open", s.reconciliation.timingOpen],
            ["Entries prepared", s.reconciliation.entriesPrepared],
            ["Unexplained", s.reconciliation.unexplainedCount],
          ].map(([label, val]) => (
            <div key={label} className="bg-white p-2.5">
              <dt className="text-[9px] uppercase text-slate-600">{label}</dt>
              <dd className="mt-1 text-[13px] font-bold tabular-nums">{val}</dd>
            </div>
          ))}
        </dl>

        <div className="space-y-2">
          <SubHeading>Initial Matcher Categories (Before Cross-Date &amp; Rule Resolution)</SubHeading>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[580px] border-collapse text-[10px] leading-[1.45]">
              <thead>
                <tr className="border-y-2 border-black">
                  <th scope="col" className="px-2 py-2 text-left font-bold">Matcher category</th>
                  <th scope="col" className="px-2 py-2 text-right font-bold">Records</th>
                  <th scope="col" className="px-2 py-2 text-right font-bold">Share of population</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(s.reconciliation.matcherCounts).map(([status, cnt]) => (
                  <tr key={status} className="border-b border-slate-300">
                    <th scope="row" className="px-2 py-1.5 text-left font-normal">{MATCHER_LABELS[status] ?? status}</th>
                    <td className="px-2 py-1.5 text-right font-bold tabular-nums">{cnt}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{((cnt / totalMatcherRecords) * 100).toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Part A: Resolved Exceptions */}
        <div className="space-y-2">
          <SubHeading>{`Part A: Resolved Exceptions (Cross-Date Matches & Timing Differences: ${s.resolvedExceptions.length})`}</SubHeading>
          {s.resolvedExceptions.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-[10px] leading-[1.45]">
                <thead>
                  <tr className="border-y-2 border-black">
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Date</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Reference</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Description</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Category</th>
                    <th scope="col" className="px-2 py-1.5 text-right font-bold">Amount</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Linked counter-record</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Resolution status</th>
                  </tr>
                </thead>
                <tbody>
                  {s.resolvedExceptions.map(item => (
                    <tr key={item.id} className="border-b border-slate-300 align-top">
                      <td className="whitespace-nowrap px-2 py-1.5">{formatReportDate(item.date)}</td>
                      <td className="px-2 py-1.5 font-mono text-[9px]">{item.reference}</td>
                      <td className="px-2 py-1.5">{item.description}</td>
                      <td className="px-2 py-1.5">{item.categoryLabel}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-bold tabular-nums">{money(cur, item.amount)}</td>
                      <td className="px-2 py-1.5 text-[9px]">{item.linkedRecord}</td>
                      <td className="px-2 py-1.5 font-bold">{item.resolutionLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[10px] text-slate-700">No cross-date or timing exception items arose in this period.</p>
          )}
        </div>

        {/* Part B: Proposed Ledger Corrections */}
        <div className="space-y-2">
          <SubHeading>{`Part B: Proposed Ledger Correcting Entries (Prepared for Review, Not Posted: ${s.proposedCorrections.length})`}</SubHeading>
          <p className="text-[10px] leading-4 text-slate-700">
            The balanced journal entries below were prepared deterministically to align the cash-account ledger with verified bank records (for example, unrecorded bank fees, unrecorded receipts/payments, duplicate postings, or transposition differences). <strong>Human accounting approval is required before posting.</strong>
          </p>
          {s.proposedCorrections.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-[10px] leading-[1.45]">
                <thead>
                  <tr className="border-y-2 border-black">
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Entry ID</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Date</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Category &amp; description</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Debit account</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Credit account</th>
                    <th scope="col" className="px-2 py-1.5 text-right font-bold">Amount</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Source record(s)</th>
                  </tr>
                </thead>
                <tbody>
                  {s.proposedCorrections.map(entry => (
                    <tr key={entry.id} className="border-b border-slate-300 align-top">
                      <th scope="row" className="whitespace-nowrap px-2 py-1.5 text-left font-mono text-[9px] font-bold">{entry.id}</th>
                      <td className="whitespace-nowrap px-2 py-1.5">{formatReportDate(entry.date)}</td>
                      <td className="px-2 py-1.5">
                        <strong>{entry.categoryLabel}</strong>
                        <span className="mt-0.5 block text-slate-700">{entry.description}</span>
                      </td>
                      <td className="px-2 py-1.5">{entry.debitAccount}</td>
                      <td className="px-2 py-1.5">{entry.creditAccount}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-bold tabular-nums">{money(cur, entry.amount)}</td>
                      <td className="px-2 py-1.5 font-mono text-[9px]">{entry.sourceRecordIds.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[10px] text-slate-700">No proposed ledger correcting entries were required for this period.</p>
          )}
        </div>

        {/* Part C: Unresolved Matters */}
        <div className="space-y-2">
          <SubHeading>{`Part C: Unresolved Matters Requiring Investigation (${s.unresolvedMatters.length})`}</SubHeading>
          {s.unresolvedMatters.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-[10px] leading-[1.45]">
                <thead>
                  <tr className="border-y-2 border-black">
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Category</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Date / Period</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Reference</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Description</th>
                    <th scope="col" className="px-2 py-1.5 text-right font-bold">Amount</th>
                    <th scope="col" className="px-2 py-1.5 text-left font-bold">Reason &amp; current status</th>
                  </tr>
                </thead>
                <tbody>
                  {s.unresolvedMatters.map((matter, idx) => (
                    <tr key={`${matter.kind}:${matter.reference}:${idx}`} className="border-b border-slate-300 align-top">
                      <th scope="row" className="px-2 py-1.5 text-left font-bold">{matter.kind.replaceAll("_", " ")}</th>
                      <td className="whitespace-nowrap px-2 py-1.5">{matter.dateOrPeriod}</td>
                      <td className="px-2 py-1.5 font-mono text-[9px]">{matter.reference}</td>
                      <td className="px-2 py-1.5">{matter.description}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-bold tabular-nums">{matter.amount}</td>
                      <td className="px-2 py-1.5">
                        {matter.reason}
                        <span className="mt-0.5 block font-bold">{matter.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="border border-black p-3 text-[10px] leading-5">
              <strong>Zero unresolved matters.</strong> Every reconciliation difference was explained by stated rules ({money(cur, c.adjustedDifferenceAfterward)} unexplained) and every unusual bank record was independently corroborated against the general ledger.
            </p>
          )}
        </div>
      </section>

      {/* 6. Proposed Bank Reconciliation Statement for Each Included Month */}
      {s.statements.map(statement => (
        <section key={statement.period} aria-labelledby={`reconciliation-${statement.period}`} className="space-y-2.5 break-inside-avoid">
          <SectionHeading id={`reconciliation-${statement.period}`}>
            {`Proposed Bank Reconciliation Statement: ${formatReportMonth(statement.period)}`}
          </SectionHeading>
          <p className="text-[10px] leading-5 text-slate-700">
            Reconciles raw period cash movement to adjusted movement. Proposed adjustments and correcting entries require human review and are never posted automatically.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-[10px] leading-[1.45]">
              <thead>
                <tr className="border-y-2 border-black">
                  <th className="px-2 py-1.5 text-left font-bold">Unadjusted bank</th>
                  <th className="px-2 py-1.5 text-right font-bold">Adjusted bank</th>
                  <th className="px-2 py-1.5 text-right font-bold">Unadjusted ledger</th>
                  <th className="px-2 py-1.5 text-right font-bold">Adjusted ledger</th>
                  <th className="px-2 py-1.5 text-right font-bold">Adjusted unexplained diff</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-slate-300">
                  <td className="px-2 py-1.5 tabular-nums">{money(statement.currency, statement.bankMovement)}</td>
                  <td className="px-2 py-1.5 text-right font-bold tabular-nums">{money(statement.currency, statement.adjustedBank)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{money(statement.currency, statement.ledgerMovement)}</td>
                  <td className="px-2 py-1.5 text-right font-bold tabular-nums">{money(statement.currency, statement.adjustedLedger)}</td>
                  <td className="px-2 py-1.5 text-right font-bold tabular-nums">{money(statement.currency, statement.unexplained)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {statement.items.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-[10px] leading-[1.45]">
                <thead>
                  <tr className="border-y-2 border-black">
                    <th className="px-2 py-1.5 text-left font-bold">Reconciling item</th>
                    <th className="px-2 py-1.5 text-left font-bold">Date and reference</th>
                    <th className="px-2 py-1.5 text-left font-bold">Description</th>
                    <th className="px-2 py-1.5 text-right font-bold">Adjustment</th>
                    <th className="px-2 py-1.5 text-left font-bold">Rule applied</th>
                  </tr>
                </thead>
                <tbody>
                  {statement.items.map((item, index) => (
                    <tr key={`${item.category}:${item.bankRecordId ?? item.ledgerRecordIds.join(":")}:${index}`} className="break-inside-avoid border-b border-slate-300 align-top">
                      <th className="px-2 py-1.5 text-left font-normal">
                        <strong>{item.categoryLabel}</strong>
                        <span className="mt-0.5 block text-[9px] text-slate-600">
                          {item.side === "NONE" ? "Reference-only (no amount adjustment)" : `${item.side.toLowerCase()} side adjustment`}
                        </span>
                      </th>
                      <td className="px-2 py-1.5">
                        {item.date ? formatReportDate(item.date) : "Not supplied"}
                        <span className="mt-0.5 block break-all font-mono text-[9px] text-slate-600">{item.reference || "No reference"}</span>
                      </td>
                      <td className="px-2 py-1.5">{item.description || "No description"}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-bold tabular-nums">{money(statement.currency, item.adjustment)}</td>
                      <td className="px-2 py-1.5">
                        {item.rule}
                        {item.note ? <span className="mt-0.5 block text-slate-600">{item.note}</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[10px]">No reconciliation exception item was required for this month.</p>
          )}
          <ul className="list-disc space-y-1 pl-5 text-[9.5px] leading-4">
            {statement.checks.map(check => (
              <li key={check.label}>
                <strong>{check.passed ? "Identity verified" : "Check failed"} ({check.label}):</strong> {check.detail}
              </li>
            ))}
          </ul>
        </section>
      ))}

      {/* 7. Complete Detailed Schedule of EVERY Unusual Record */}
      <section aria-labelledby="all-unusual-records-title" className="space-y-2.5">
        <SectionHeading id="all-unusual-records-title">
          {`Schedule of All Screened Unusual Bank Records (${s.anomalies.candidates} Total: ${s.anomalies.corroborated} Corroborated, ${s.anomalies.flagged} Open)`}
        </SectionHeading>
        <p className="text-[11px] leading-5">
          {s.anomalies.summary} Every bank record flagged by FinGence&apos;s rule detector is itemized below, covering both transactions independently corroborated by the general ledger and any transactions remaining open for human review. A rule flag is a prompt for inspection, never a conclusion of fraud or error.
        </p>
        {s.anomalies.allItems.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[660px] border-collapse text-[10px] leading-[1.45]">
              <thead>
                <tr className="border-y-2 border-black">
                  <th scope="col" className="px-2 py-1.5 text-left font-bold">Date &amp; ID</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-bold">Reference</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-bold">Counterparty &amp; description</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-bold">Amount</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-bold">Reason flagged</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-bold">Proposed treatment</th>
                  <th scope="col" className="px-2 py-1.5 text-left font-bold">Current status</th>
                </tr>
              </thead>
              <tbody>
                {s.anomalies.allItems.map(item => (
                  <tr key={item.recordId} className="break-inside-avoid border-b border-slate-300 align-top">
                    <th scope="row" className="whitespace-nowrap px-2 py-1.5 text-left font-normal">
                      <strong>{formatReportDate(item.date)}</strong>
                      <span className="mt-0.5 block font-mono text-[9px] text-slate-600">{item.recordId}</span>
                    </th>
                    <td className="px-2 py-1.5 font-mono text-[9px]">{item.reference}</td>
                    <td className="px-2 py-1.5">
                      <strong>{item.counterparty}</strong>
                      <span className="mt-0.5 block text-slate-700">{item.description}</span>
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right font-bold tabular-nums">
                      {item.direction === "Debit" ? "Outflow " : "Inflow "}
                      {money(item.currency, item.amount)}
                    </td>
                    <td className="px-2 py-1.5">
                      <strong>{item.reasonFlagged}</strong>
                      <span className="mt-0.5 block text-[9px] text-slate-600">{item.rationale}</span>
                    </td>
                    <td className="px-2 py-1.5">{item.proposedTreatment}</td>
                    <td className="px-2 py-1.5 font-bold">{item.currentStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[10px]">No unusual bank records were identified by the screening rules in this period.</p>
        )}
      </section>

      {/* 8. Management Action Table with Priority & Recommended Action */}
      <section aria-labelledby="management-actions-title" className="space-y-2.5 break-inside-avoid">
        <SectionHeading id="management-actions-title">
          Management Action and Review Schedule
        </SectionHeading>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-[10px] leading-[1.45]">
            <thead>
              <tr className="border-y-2 border-black">
                <th scope="col" className="px-2 py-2 text-left font-bold">Priority</th>
                <th scope="col" className="px-2 py-2 text-left font-bold">Control area</th>
                <th scope="col" className="px-2 py-2 text-left font-bold">Identified matter</th>
                <th scope="col" className="px-2 py-2 text-left font-bold">Suggested owner</th>
                <th scope="col" className="px-2 py-2 text-left font-bold">Recommended action</th>
              </tr>
            </thead>
            <tbody>
              {s.managementActions.map((act, idx) => (
                <tr key={`${act.area}:${idx}`} className="border-b border-slate-300 align-top">
                  <th scope="row" className="whitespace-nowrap px-2 py-2 text-left font-bold">{act.priority}</th>
                  <td className="px-2 py-2 font-semibold">{act.area}</td>
                  <td className="px-2 py-2">{act.matter}</td>
                  <td className="whitespace-nowrap px-2 py-2">{act.owner}</td>
                  <td className="px-2 py-2">{act.recommendedAction}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 9. Historical Baseline Cash Outlook with Backtest, Assumptions & Limitations */}
      <section aria-labelledby="baseline-outlook-title" className="space-y-3 break-inside-avoid">
        <SectionHeading id="baseline-outlook-title">
          Historical Baseline Cash Outlook, Backtest and Assumptions
        </SectionHeading>
        {s.forecast.status === "AVAILABLE" ? (
          <>
            <p className="text-[11px] leading-5">
              <strong>Baseline projection for {formatReportMonth(s.forecast.period)}:</strong> Computed from {s.forecast.basis}.
            </p>
            <div className="grid gap-px border border-black bg-black sm:grid-cols-3">
              <div className="bg-white p-2.5">
                <p className="text-[9px] font-bold uppercase">Baseline cash in</p>
                <p className="mt-1 text-[13px] font-bold tabular-nums">{money(cur, s.forecast.credits)}</p>
                <p className="text-[9px] text-slate-600">6-month trailing receipts mean</p>
              </div>
              <div className="bg-white p-2.5">
                <p className="text-[9px] font-bold uppercase">Baseline cash out</p>
                <p className="mt-1 text-[13px] font-bold tabular-nums">{money(cur, s.forecast.debits)}</p>
                <p className="text-[9px] text-slate-600">6-month trailing payments mean</p>
              </div>
              <div className="bg-white p-2.5">
                <p className="text-[9px] font-bold uppercase">Baseline net movement</p>
                <p className="mt-1 text-[13px] font-bold tabular-nums">{money(cur, s.forecast.net)}</p>
                <p className="text-[9px] text-slate-600">Baseline cash in less cash out</p>
              </div>
            </div>

            {s.forecast.backtest.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-[10px]">
                  <thead>
                    <tr className="border-y-2 border-black">
                      <th scope="col" className="px-2 py-2 text-left font-bold">Evaluated series</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">6-Month Mean WAPE</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">6-Month Mean MAE</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">Last-Month Naive WAPE</th>
                      <th scope="col" className="px-2 py-2 text-right font-bold">Out-of-sample months</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.forecast.backtest.map(row => (
                      <tr key={row.metricLabel} className="border-b border-slate-300">
                        <th scope="row" className="px-2 py-1.5 text-left font-normal">{row.metricLabel}</th>
                        <td className="px-2 py-1.5 text-right font-bold tabular-nums">{row.wape6m}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.mae6m}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.wape1m}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{row.tests}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            <div className="grid gap-4 pt-1 sm:grid-cols-2">
              <div className="border border-slate-400 p-3 text-[9.5px] leading-4">
                <p className="font-bold uppercase tracking-[0.06em]">Key assumptions</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  {s.forecast.assumptions.map(a => <li key={a}>{a}</li>)}
                </ul>
              </div>
              <div className="border border-slate-400 p-3 text-[9.5px] leading-4">
                <p className="font-bold uppercase tracking-[0.06em]">Outlook limitations</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  {s.forecast.forecastLimitations.map(l => <li key={l}>{l}</li>)}
                </ul>
              </div>
            </div>
          </>
        ) : (
          <p className="border border-black p-3 text-[10.5px] leading-5">
            <strong>Historical cash baseline unavailable:</strong> {s.forecast.detail}
          </p>
        )}
      </section>

      {/* 10. Source Filenames, SHA-256 Fingerprints & Processing Evidence */}
      <section aria-labelledby="source-evidence-title" className="space-y-3">
        <SectionHeading id="source-evidence-title">
          Source Documents and SHA-256 Fingerprints
        </SectionHeading>
        {confidence.status === "MEASURED" ? (
          <div className="grid gap-px border border-black bg-black sm:grid-cols-3">
            <div className="bg-white p-2.5">
              <p className="text-[9px] uppercase tracking-[0.06em]">Processing confidence</p>
              <p className="mt-1 text-[13px] font-bold tabular-nums">{confidence.percent}%</p>
              <p className="text-[9px]">{confidence.band === "HIGH" ? "High" : confidence.band === "CHECK" ? "Check advised" : "Low"}</p>
            </div>
            <div className="bg-white p-2.5">
              <p className="text-[9px] uppercase tracking-[0.06em]">Records accounted for</p>
              <p className="mt-1 text-[13px] font-bold tabular-nums">{confidence.counted} / {confidence.records}</p>
              <p className="text-[9px]">Read reliably, checked and explained</p>
            </div>
            <div className="bg-white p-2.5">
              <p className="text-[9px] uppercase tracking-[0.06em]">Deterministic checks</p>
              <p className="mt-1 text-[13px] font-bold tabular-nums">{confidence.checks.passed} / {confidence.checks.total}</p>
              <p className="text-[9px]">Processing ID: {s.processingId.slice(0, 14)}…</p>
            </div>
          </div>
        ) : (
          <p className="border border-black p-3 text-[11px] leading-5">
            <strong>Confidence unavailable.</strong> {confidence.reason} ({confidence.checks.passed} of {confidence.checks.total} checks passed.)
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-[10px] leading-[1.45]">
            <thead>
              <tr className="border-y-2 border-black">
                <th className="px-2 py-1.5 text-left font-bold">Source role</th>
                <th className="px-2 py-1.5 text-left font-bold">Filename</th>
                <th className="px-2 py-1.5 text-left font-bold">Period covered</th>
                <th className="px-2 py-1.5 text-left font-bold">Verified volume</th>
                <th className="px-2 py-1.5 text-left font-bold">SHA-256 cryptographic fingerprint</th>
              </tr>
            </thead>
            <tbody>
              {s.sourceDocuments.map(source => (
                <tr key={`${source.role}:${source.sha256}`} className="border-b border-slate-300">
                  <td className="px-2 py-1.5 font-semibold">{source.role}</td>
                  <td className="px-2 py-1.5">{source.name}</td>
                  <td className="whitespace-nowrap px-2 py-1.5">{source.period}</td>
                  <td className="whitespace-nowrap px-2 py-1.5">{source.recordCount}</td>
                  <td className="break-all px-2 py-1.5 font-mono text-[8.5px]">{source.sha256}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 11. Methodology, Definitions & Operating Limitations */}
      <section aria-labelledby="methodology-definitions-title" className="space-y-3">
        <SectionHeading id="methodology-definitions-title">
          Methodology, Key Definitions and Operating Limitations
        </SectionHeading>
        <dl className="space-y-2 text-[10px] leading-5">
          {s.methodologyAndDefinitions.map(item => (
            <div key={item.term} className="border-b border-dotted border-slate-400 pb-2">
              <dt className="font-bold">{item.term}</dt>
              <dd className="mt-0.5 text-slate-800">{item.definition}</dd>
            </div>
          ))}
        </dl>
        <div className="pt-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.06em]">Operating &amp; assurance limitations</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[9.5px] leading-4">
            {s.limitations.map(limit => <li key={limit}>{limit}</li>)}
            <li>This document is an Unaudited Management Cash Activity and Reconciliation Report prepared for internal review only; it is not an audited or statutory financial statement.</li>
            <li>Optional AI management commentary on the Reports page is kept strictly outside this document and cannot approve or alter any figure.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}

export function PipelineStagesAppendixTable({
  stages,
}: {
  stages: ProcessingReportSupplement["stageEvidence"];
}) {
  if (!stages.length) return null;
  return (
    <div>
      <h4 className="font-bold">Automated pipeline verification stages</h4>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[580px] border-collapse text-[9.5px] leading-[1.4]">
          <thead>
            <tr className="border-y border-black">
              <th className="px-2 py-1.5 text-left font-bold">Stage</th>
              <th className="px-2 py-1.5 text-left font-bold">Method</th>
              <th className="px-2 py-1.5 text-left font-bold">Decision</th>
              <th className="px-2 py-1.5 text-left font-bold">Summary</th>
            </tr>
          </thead>
          <tbody>
            {stages.map(st => (
              <tr key={st.id} className="border-b border-slate-300 align-top">
                <th scope="row" className="whitespace-nowrap px-2 py-1.5 text-left font-semibold">{st.title}</th>
                <td className="whitespace-nowrap px-2 py-1.5">{st.method}</td>
                <td className="whitespace-nowrap px-2 py-1.5 font-bold">
                  {st.decision === "AUTO_ACCEPTED" ? "ACCEPTED" : st.decision} ({st.checksPassed}/{st.checksTotal})
                </td>
                <td className="px-2 py-1.5">{st.summary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
