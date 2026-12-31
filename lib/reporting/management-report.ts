import { spendingOf } from '../anomalies/spending';
import { SPENDING_CHECK, besideSpending, spendingSentence, spendingTable } from '../anomalies/words';
import { monthsWords, variance } from '../monthly-figures';
import { processingConfidence, type Confidence } from '../confidence';
import { needsYou } from '../demo/attention';
import type { ProcessingContext } from '../demo/pipeline';
import { stageResult } from '../demo/stage-result';
import { alsoMarked, dispositionOf, toCheck } from '../anomalies/resolve';
import { ANOMALY_RULES } from '../anomalies/rules';
import { cashTotals, type BankTotals } from '../poc-insights/model';
import { CATEGORY_LABEL, type ReconciliationStatement } from '../poc-reconciliation/statement';
import { reconciliationStatuses } from '../poc-reconciliation/contracts';
import { unidentifiedItems } from '../reconciliation/identify';
import { isUnidentified, RESOLUTION_LABEL } from '../reconciliation/reconcile';
import { monthsAgree, tally } from '../reconciliation/tally';
import { fromCents, toCents } from '../poc-anomalies/source';

export type ReadyReportContext = ProcessingContext & {
    scope: NonNullable<ProcessingContext['scope']>;
    outputs: ProcessingContext['outputs'] & {
        reconciliation: NonNullable<ProcessingContext['outputs']['reconciliation']>;
        totals: NonNullable<ProcessingContext['outputs']['totals']>;
        forecast: NonNullable<ProcessingContext['outputs']['forecast']>;
        report: NonNullable<ProcessingContext['outputs']['report']>;
    };
};

export type ReportRow = (string | number)[];
export type ReportTable = { title: string; columns: string[]; rows: ReportRow[] };
export type ReportSection = { title: string; paragraphs?: string[]; tables?: ReportTable[]; bullets?: string[] };

export type ManagementReport = {
    title: string;
    subtitle: string;
    classification: string;
    generatedAt: string;
    processingId: string;
    businessName: string;
    businessId: string;
    period: string;
    periodLabel: string;
    reportKind: string;
    currency: string;
    confidence: Confidence;
    sections: ReportSection[];
};

const STATUS_LABEL: Record<(typeof reconciliationStatuses)[number], string> = {
    MATCH_EXACT: 'Exact match',
    MATCH_DATE_SHIFT: 'Posting-date shift',
    BANK_ONLY: 'Bank only',
    LEDGER_ONLY: 'Ledger only',
    AMOUNT_MISMATCH_REVIEW: 'Amount review',
    AMBIGUOUS_DUPLICATE_LEDGER: 'Duplicate ambiguity',
    REFERENCE_MISMATCH_REVIEW: 'Reference review',
};

const abs = (value: bigint) => value < 0n ? -value : value;
const previousMonth = (ym: string) => {
    const [year, month] = ym.split('-').map(Number);
    return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`;
};
const precedingMonths = (months: string[]) => {
    const result: string[] = [];
    let current = [...months].sort()[0];
    for (let index = 0; index < months.length; index++) {
        current = previousMonth(current);
        result.unshift(current);
    }
    return result;
};
const monthLabel = (period: string) => new Date(`${period}-01T00:00:00Z`).toLocaleDateString('en-GB', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
});
const periodLabel = (period: string) => {
    const months = period.split('/');
    return months.length === 1 ? monthLabel(months[0]) : `${monthLabel(months[0])} to ${monthLabel(months.at(-1)!)}`;
};
const reportKind = (months: string[]) => {
    const sorted = [...months].sort();
    const [year, month] = (sorted[0] ?? '').split('-').map(Number);
    if (sorted.length === 1) return 'Monthly';
    if (sorted.length === 3 && (month - 1) % 3 === 0 && sorted[2] === `${year}-${String(month + 2).padStart(2, '0')}`) return `Quarterly (Q${(month + 2) / 3} ${year})`;
    if (sorted.length === 12) return 'Annual';
    return `${sorted.length}-month period`;
};
const money = (currency: string, value: string) => {
    const cents = toCents(value);
    const unsigned = fromCents(abs(cents));
    const [whole, decimal] = unsigned.split('.');
    return `${cents < 0n ? '-' : ''}${currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimal}`;
};
const outflowMoney = (currency: string, value: string) => money(currency, fromCents(abs(toCents(value))));
const roundedPercent = (delta: bigint, before: bigint) => {
    if (before === 0n) return 'n/a';
    const denominator = abs(before);
    const numerator = delta * 1000n;
    const tenths = (numerator + (numerator < 0n ? -denominator / 2n : denominator / 2n)) / denominator;
    return `${(Number(tenths) / 10).toFixed(1)}%`;
};
const totalsFor = (context: ReadyReportContext, months: string[]): BankTotals => cashTotals(
    (context.outputs.history.accepted ? context.outputs.history.rows : context.outputs.bankRows).filter(row => months.includes(row.period)),
);
const sourcePeriod = (context: ReadyReportContext, sha256: string) => {
    const document = context.documents.find(item => item.sha256 === sha256);
    if (!document?.periods.length) return periodLabel(context.scope.period);
    const months = [...document.periods].sort();
    return months.length === 1 ? monthLabel(months[0]) : `${monthLabel(months[0])} to ${monthLabel(months.at(-1)!)}`;
};
const statementItems = (statement: ReconciliationStatement) => [
    ...statement.bank.items,
    ...statement.ledger.items,
    ...statement.other,
];

function executiveSummary(context: ReadyReportContext, confidence: Confidence): string[] {
    const { scope, outputs } = context;
    const resolved = outputs.resolution;
    const anomalies = outputs.anomalyResolution, rising = spendingOf(outputs), high = spendingSentence(rising, scope.currency);
    const confidenceText = confidence.status === 'MEASURED'
        ? `Processing confidence is ${confidence.percent}% (${confidence.band === 'HIGH' ? 'high' : confidence.band === 'CHECK' ? 'check advised' : 'low'}): ${confidence.counted} of ${confidence.records} bank records were read reliably, checked and explained.`
        : `No processing confidence percentage is shown: ${confidence.reason}`;
    return [
        ...heldBackSentence(context),
        `${scope.businessName} recorded bank cash receipts of ${money(scope.currency, outputs.totals.credits)}, payments of ${outflowMoney(scope.currency, outputs.totals.debits)}, and net bank cash movement of ${money(scope.currency, outputs.totals.net)} for ${periodLabel(scope.period)}.`,
        resolved ? besideSpending(resolved.summary, rising.length) : 'A completed deterministic reconciliation outcome was not available.',
        anomalies ? besideSpending(anomalies.summary, rising.length) : `${outputs.anomalies.length} unusual-record candidates were identified by transparent rules.`,
        ...(high ? [high] : []),
        confidenceText,
        'These figures describe verified bank cash movement and cash-account reconciliation. They are not revenue, expenses, profit, an audited statement, or a statutory cash-flow statement.',
    ];
}

/**
 * Rows held back (#191) are in no figure of a report: one sentence, written by code, with each row's line, reason and
 * amount where known. The PDF report says it first; the on-screen report says it under its cover.
 */
export function heldBackNote(held: ProcessingContext['outputs']['heldBack'], amount: (signed: string) => string, more = 'listed in the evidence section'): string | null {
    const n = held.length;
    if (!n) return null;
    const shown = held.slice(0, 5).map(h => `${h.document} line ${h.line} (${h.reason}), ${h.signedAmount === null ? 'amount unknown' : amount(h.signedAmount)}`);
    return `These totals exclude ${n} row${n === 1 ? '' : 's'} held back because ${n === 1 ? 'it' : 'they'} could not be read: ${shown.join('; ')}${n > 5 ? `; and ${n - 5} more, ${more}` : ''}.`;
}
const heldBackSentence = (context: ReadyReportContext) => { const note = heldBackNote(context.outputs.heldBack, v => money(context.scope.currency, v)); return note ? [note] : []; };

function monthlySection(context: ReadyReportContext): ReportSection | null {
    if (context.scope.months.length < 2) return null;
    const rows = context.scope.months.map(month => {
        const totals = totalsFor(context, [month]);
        return [monthLabel(month), totals.creditRows, money(context.scope.currency, totals.credits), totals.debitRows, outflowMoney(context.scope.currency, totals.debits), money(context.scope.currency, totals.net), totals.rows];
    });
    const totals = context.outputs.totals;
    rows.push(['Period total', totals.creditRows, money(context.scope.currency, totals.credits), totals.debitRows, outflowMoney(context.scope.currency, totals.debits), money(context.scope.currency, totals.net), totals.rows]);
    return { title: 'Monthly Cash Breakdown and Period Total', tables: [{ title: 'Verified bank cash activity', columns: ['Month', 'Receipts', 'Cash in', 'Payments', 'Cash out', 'Net movement', 'Records'], rows }] };
}

function comparisonSection(context: ReadyReportContext): ReportSection | null {
    if (!context.outputs.history.accepted) return null;
    const priorMonths = precedingMonths(context.scope.months);
    if (!priorMonths.every(month => context.outputs.history.months.includes(month))) return null;
    const current = context.outputs.totals;
    const prior = totalsFor(context, priorMonths);
    const pairs: [string, string, string][] = [
        ['Bank cash in (receipts)', current.credits, prior.credits],
        ['Bank cash out (payments)', fromCents(abs(toCents(current.debits))), fromCents(abs(toCents(prior.debits)))],
        ['Net bank cash movement', current.net, prior.net],
    ];
    const rows: ReportRow[] = pairs.map(([label, nowValue, beforeValue]) => {
        const now = toCents(nowValue), before = toCents(beforeValue), delta = now - before;
        return [label, money(context.scope.currency, nowValue), money(context.scope.currency, beforeValue), money(context.scope.currency, fromCents(delta)), roundedPercent(delta, before)];
    });
    rows.push(['Receipt transactions (count)', current.creditRows, prior.creditRows, current.creditRows - prior.creditRows, 'n/a']);
    rows.push(['Payment transactions (count)', current.debitRows, prior.debitRows, current.debitRows - prior.debitRows, 'n/a']);
    const historyRows = context.outputs.forecast.history.map(month => [monthLabel(month.period), month.creditRows, money(context.scope.currency, month.credits), month.debitRows, outflowMoney(context.scope.currency, month.debits), money(context.scope.currency, month.net), month.rows]);
    return {
        title: 'Previous-Period Comparison and Historical Cash Trends',
        paragraphs: [`The current period is compared only with the immediately preceding period of the same length (${periodLabel(priorMonths.length > 1 ? `${priorMonths[0]}/${priorMonths.at(-1)}` : priorMonths[0])}).`],
        tables: [
            { title: 'Equal-length period comparison', columns: ['Measure', 'Current period', 'Previous period', 'Change', '% change'], rows },
            { title: `Available verified monthly cash history (${historyRows.length} months)`, columns: ['Month', 'Receipts', 'Cash in', 'Payments', 'Cash out', 'Net movement', 'Records'], rows: historyRows },
        ],
    };
}

/** A budget, or the figures of a management report, against the verified cash of the same months. */
function figuresSection(context: ReadyReportContext): ReportSection | null {
    const f = context.outputs.figures, cur = context.scope.currency;
    if (!f) return null;
    const show = (cents: string | null) => cents === null ? 'Not stated' : money(cur, fromCents(BigInt(cents))), side = (d: 'IN' | 'OUT') => d === 'IN' ? 'Money in' : 'Money out';
    const row = (name: string, l: Parameters<typeof variance>[0] & { named?: boolean }, stated: string | null) => { const v = variance(l, stated); return [name, side(l.direction), show(stated), show(l.actualCents), v ? money(cur, fromCents(v.cents)) : 'Not stated', v?.percent == null ? 'n/a' : `${v.percent.toFixed(1)}%`, !v ? 'Not in the budget' : l.named === false ? 'No such category in the books' : v.favorable === null ? 'As stated' : v.favorable ? 'Better for cash' : 'Worse for cash']; };
    return {
        title: 'Budget and Reported Figures Against Verified Cash',
        paragraphs: [`From ${f.files.join(' and ')}. Actual is verified bank cash by the books' own categories, on the day the bank had it. These figures are compared only; no other figure in this report uses them.`],
        tables: [
            ...(f.budgetMonths.length ? [{ title: `Budget against actual, ${monthsWords(f.budgetMonths)}`, columns: ['Category', 'Side', 'Budget', 'Actual', 'Difference', 'Percent', 'Effect'], rows: [...f.lines.map(l => row(l.category, l, l.budgetCents)), ...f.totals.filter(t => t.budgetCents !== null).flatMap(t => [row('All that was budgeted', t, t.budgetCents), ...(t.unbudgetedCents === '0' ? [] : [['Not in the budget', side(t.direction), 'Not stated', show(t.unbudgetedCents), 'Not stated', 'n/a', '']])]), ...f.totals.filter(t => t.unknownCents !== '0').map(t => ['Budgeted under names the books do not use', side(t.direction), show(t.unknownCents), 'Not known', 'Not stated', 'n/a', 'Not in the total'])] }] : []),
            ...(f.reportedMonths.length ? [{ title: `Management report against verified cash, ${monthsWords(f.reportedMonths)}`, columns: ['Category', 'Side', 'Reported', 'Verified', 'Difference'], rows: f.lines.filter(l => l.reportedCents !== null).map(l => l.named ? row(l.category, l, l.reportedCents).slice(0, 5) : [l.category, side(l.direction), show(l.reportedCents), 'Not known', 'No such category in the books']) }] : []),
        ],
    };
}

function reconciliationSection(context: ReadyReportContext): ReportSection {
    const { scope, outputs } = context;
    const reconciliation = outputs.reconciliation;
    const resolution = outputs.resolution;
    const count = tally(context), months = count && monthsAgree(count);
    const matcherRows = reconciliationStatuses.map(status => [STATUS_LABEL[status], reconciliation.counts[status]]);
    const resolutionRows = resolution ? Object.entries(resolution.totals.resolutions).map(([status, count]) => [RESOLUTION_LABEL[status as keyof typeof RESOLUTION_LABEL], count]) : [];
    const tables: ReportTable[] = [
        {
            title: 'Cash and reconciliation position',
            columns: ['Measure', 'Verified result'],
            rows: [
                ['Bank cash movement', money(scope.currency, reconciliation.cashMovement.bank)],
                ['Ledger cash movement', money(scope.currency, reconciliation.cashMovement.ledger)],
                ['Difference before reconciliation', money(scope.currency, reconciliation.cashMovement.signedDifference)],
                ['Unexplained after stated rules', money(scope.currency, resolution?.totals.unexplained ?? reconciliation.cashMovement.signedDifference)],
            ],
        },
        { title: 'First pass, month by month', columns: ['Outcome', 'Lines'], rows: matcherRows },
        ...(resolutionRows.length ? [{ title: 'What the first pass left, and what the rules did with it', columns: ['Resolution', 'Lines'], rows: resolutionRows }] : []),
    ];

    if (resolution?.periods.length) {
        const resolvedRows = resolution.periods.flatMap(period => period.items.map(item => [
            monthLabel(period.period),
            CATEGORY_LABEL[item.category],
            item.date,
            item.reference || 'No reference',
            item.description || 'No description',
            money(scope.currency, item.effect),
            RESOLUTION_LABEL[item.resolution],
            item.summary,
        ]));
        tables.push({ title: 'Every difference and how it was settled', columns: ['Month', 'Category', 'Date', 'Reference', 'Description', 'Effect', 'Resolution', 'Explanation'], rows: resolvedRows });
    }

    // An entry whose account nobody knows is the open payment itself, so it stands apart and is not counted with those to enter.
    const waits = resolution?.entries.filter(isUnidentified) ?? [], ready = resolution?.entries.filter(entry => !isUnidentified(entry)) ?? [];
    for (const [title, entries] of [[`Correcting entries ready to enter (${ready.length}; prepared, not posted)`, ready], [`Entries that wait until somebody knows what they were for (${waits.length})`, waits]] as const) if (entries.length) {
        tables.push({
            title,
            columns: ['Entry', 'Month', 'Date', 'Description', 'Debit', 'Credit', 'Cash effect', 'Source records'],
            rows: entries.map(entry => [entry.id, monthLabel(entry.period), entry.date, entry.description, `${entry.debit.account}: ${money(scope.currency, entry.debit.amount)}`, `${entry.credit.account}: ${money(scope.currency, entry.credit.amount)}`, money(scope.currency, entry.cashEffect), entry.sourceRecordIds.join(', ')]),
        });
    }

    return {
        title: 'Complete Reconciliation Summary and Every Difference',
        paragraphs: [
            resolution ? besideSpending(resolution.summary, spendingOf(outputs).length) : 'No completed resolution layer was available.',
            ...(months ? [`${months.title}. ${months.detail}`] : []),
            'Correcting entries are proposals for human accounting review. FinGence does not post them to an accounting system.',
            'The first pass matches one month at a time and by exact reference, amount and date, so it counts lines and leaves more open than there is. The rules settle the rest, and every line of it is listed below.',
        ],
        tables,
    };
}

function reconciliationStatements(context: ReadyReportContext): ReportSection[] {
    return context.outputs.periods.map(({ period, statement }) => ({
        title: `Proposed Bank Reconciliation Statement - ${monthLabel(period)}`,
        paragraphs: ['This statement explains how period bank movement is reconciled to ledger movement. Adjustments and correcting entries are proposed for review; nothing is posted automatically.'],
        tables: [
            {
                title: 'Reconciliation position',
                columns: ['Bank movement', 'Adjusted bank', 'Ledger movement', 'Adjusted ledger', 'Unexplained'],
                rows: [[money(context.scope.currency, statement.bank.movement), money(context.scope.currency, statement.bank.adjusted), money(context.scope.currency, statement.ledger.movement), money(context.scope.currency, statement.ledger.adjusted), money(context.scope.currency, statement.unexplained)]],
            },
            {
                title: `Reconciling items (${statementItems(statement).length})`,
                columns: ['Item', 'Date', 'Reference', 'Description', 'Adjustment', 'Rule outcome'],
                rows: statementItems(statement).map(item => [CATEGORY_LABEL[item.category], item.date, item.reference || 'No reference', item.description || 'No description', money(context.scope.currency, item.adjustment), `${item.rule}${item.note ? ` ${item.note}` : ''}`]),
            },
            {
                title: 'Statement identity checks',
                columns: ['Check', 'Status', 'Evidence'],
                rows: statement.checks.map(check => [check.label, check.passed ? 'Passed' : 'Failed', check.detail]),
            },
        ],
    }));
}

function anomalySection(context: ReadyReportContext): ReportSection {
    const outcome = context.outputs.anomalyResolution, rising = spendingOf(context.outputs), cur = context.scope.currency;
    const items = outcome?.items ?? [];
    return {
        title: `Schedule of All Screened Unusual Bank Records (${items.length})`,
        paragraphs: [outcome ? besideSpending(outcome.summary, rising.length) : 'No anomaly-resolution outcome was available.', 'A rule finding is a reason to inspect a record, never a conclusion of fraud or accounting error.'],
        tables: [{
            title: 'Every unusual record and its disposition',
            columns: ['Date', 'Record ID', 'Counterparty', 'Reference', 'Amount', 'Reason marked', 'Disposition', 'Evidence'],
            rows: items.map(item => [item.row.date, item.row.rowId, item.row.counterparty, item.row.reference, money(context.scope.currency, item.row.signedAmount), item.findings.map(finding => `${ANOMALY_RULES[finding.ruleId].title}: ${finding.rationale}`).join('; '), dispositionOf(item), item.rule]),
        }, ...(rising.length ? [spendingTable(rising, cur)] : [])],
    };
}

function managementActions(context: ReadyReportContext): ReportSection {
    const actions: ReportRow[] = [];
    const resolution = context.outputs.resolution;
    const anomalyOutcome = context.outputs.anomalyResolution;
    // Money nothing says the purpose of, unless the same record is already listed as unusual.
    const unnamed = new Set(needsYou(context).filter(record => record.reason === 'UNIDENTIFIED').map(record => record.bankRecordId));
    for (const item of unidentifiedItems(resolution).filter(candidate => unnamed.has(candidate.bankRecordId))) actions.push(['High', 'Reconciliation', item.summary, 'Finance', 'Find the invoice or receipt, or ask who made the transaction, and enter it under the right account.']);
    for (const item of resolution?.attention ?? []) actions.push(['High', 'Reconciliation', item.summary, 'Finance', 'Investigate the source records and document the resolution before relying on the adjusted position.']);
    for (const item of anomalyOutcome?.items.filter(candidate => candidate.resolution === 'FLAGGED') ?? []) {
        const pattern = toCheck(anomalyOutcome ?? null, item.row.rowId);
        const confirm = !pattern || alsoMarked(item);
        actions.push(['High', pattern ? 'Payment to check' : 'Unusual record', item.summary, 'Finance', [...(pattern ? [pattern.check] : []), ...(confirm ? ['Confirm the transaction with the source owner and supporting documentation.'] : [])].join(' ')]);
    }
    const ready = tally(context)?.entries ?? 0;
    if (ready) actions.push(['Review', 'Proposed ledger entries', `${ready} correcting ${ready === 1 ? 'entry is' : 'entries are'} ready to enter. Nothing is posted.`, 'Finance', 'Review the source records and approve, amend, or reject each proposed entry in the accounting system.']);
    for (const entry of resolution?.entries ?? []) if (entry.check) actions.push(['Review', 'Proposed ledger entry', `${entry.id}, ${money(context.scope.currency, entry.debit.amount)}. ${entry.check}`, 'Finance', 'Compare the two payments with the invoice. Post the entry only if both were due.']);
    const high = spendingSentence(spendingOf(context.outputs), context.scope.currency);
    if (high) actions.push(['Review', 'Spending that runs high', high, 'Finance', SPENDING_CHECK]);
    const timingOpen = resolution?.totals.resolutions.TIMING_OPEN ?? 0;
    if (timingOpen) actions.push(['Monitor', 'Timing items', `${timingOpen} timing item${timingOpen === 1 ? ' remains' : 's remain'} expected on a later statement.`, 'Finance', 'Confirm that each item clears on the next relevant bank statement.']);
    if (!actions.length) actions.push(['Routine', 'Completed review', 'No unresolved reconciliation or unusual-record matter requires escalation.', 'Finance', 'Retain this report and its evidence with the period close records.']);
    return { title: 'Management Action and Review Schedule', tables: [{ title: 'Actions arising from this processing', columns: ['Priority', 'Area', 'Matter', 'Suggested owner', 'Recommended action'], rows: actions }] };
}

function forecastSection(context: ReadyReportContext): ReportSection {
    const plan = context.outputs.cashPlan, cur = context.scope.currency;
    if (plan?.status === 'AVAILABLE') {
        const next = plan.projection[0], tested = plan.accuracy, percent = (v: string | null) => (v === null ? 'n/a' : `${v}%`);
        return {
            title: 'Cash Outlook and How It Was Tested',
            paragraphs: [...(plan.fewReceipts ? [`A few receipts carry the year: the ${plan.fewReceipts.receipts} largest were ${plan.fewReceipts.share}% of all money received in the last twelve months. One of that size coming early or late would move the real figures far from this plan.`] : []), `The cash plan for ${monthLabel(next.period)} is cash in ${money(cur, next.receipts)}, cash out ${outflowMoney(cur, next.payments)}, and net movement ${money(cur, next.net)}${next.range ? `. On months already known, its net was typically off by ${money(cur, next.range)}` : ''}. It is built category by category from the verified bank history. It is not a promise or an AI prediction.`],
            tables: [
                { title: `Planned cash, ${plan.projection.length} months`, columns: ['Month', 'Cash in', 'Cash out', 'Net movement', 'Typically off by', 'Planned balance'], rows: plan.projection.map(p => [monthLabel(p.period), money(cur, p.receipts), outflowMoney(cur, p.payments), money(cur, p.net), p.range ? money(cur, p.range) : 'Not tested', p.balance ? money(cur, p.balance) : 'n/a']) },
                ...(plan.revenue ? [{ title: 'Revenue received: money from customers', columns: ['Month', 'Planned revenue', 'A year earlier'], rows: plan.revenue.months.map(m => { const was = plan.revenue!.history.find(h => h.period === `${Number(m.period.slice(0, 4)) - 1}${m.period.slice(4)}`); return [monthLabel(m.period), money(cur, m.amount), was ? money(cur, was.amount) : 'Not known']; }) }] : []),
                ...(tested ? [{ title: `How the plan did on ${tested.tests} months already known`, columns: ['Measure', 'This plan', 'Plain six-month average'], rows: [
                    ['Cash in, average error', percent(tested.receiptsWape), percent(tested.baseline.receiptsWape)], ['Cash out, average error', percent(tested.paymentsWape), percent(tested.baseline.paymentsWape)], ...(plan.revenue?.accuracy ? [['Revenue received, average error', percent(plan.revenue.accuracy.wape), percent(plan.revenue.accuracy.baseline)]] : []),
                    ['Net movement, average miss', money(cur, tested.netMiss), money(cur, tested.baseline.netMiss)]] }] : []),
            ],
        };
    }
    const forecast = context.outputs.forecast.forecast;
    if (forecast.status === 'UNAVAILABLE') return { title: 'Historical Baseline Cash Outlook', paragraphs: [`Unavailable: ${forecast.detail}`] };
    const methods = ['LAST_MONTH', 'MEAN_3', 'MEAN_6'] as const;
    const rows = (['credits', 'debits', 'net'] as const).flatMap(metric => methods.map(method => {
        const score = forecast.backtest[metric].methods.find(item => item.method === method)!;
        return [metric === 'credits' ? 'Cash in' : metric === 'debits' ? 'Cash out' : 'Net movement', method === 'LAST_MONTH' ? 'Last month' : method === 'MEAN_3' ? '3-month mean' : '6-month mean', score.tests, score.wape === null ? 'n/a' : `${score.wape}%`, money(context.scope.currency, score.mae)];
    }));
    return {
        title: 'Historical Baseline Cash Outlook and Backtest',
        paragraphs: [`The deterministic six-month mean baseline for ${monthLabel(forecast.period)} is cash in ${money(context.scope.currency, forecast.credits)}, cash out ${outflowMoney(context.scope.currency, forecast.debits)}, and net movement ${money(context.scope.currency, forecast.net)}. It is a historical baseline, not a promise or an AI prediction.`],
        tables: [{ title: 'Rolling-origin backtest results', columns: ['Measure', 'Method', 'Test months', 'WAPE', 'MAE'], rows }],
    };
}

function evidenceSection(context: ReadyReportContext, confidence: Confidence): ReportSection {
    const sources = context.outputs.report.sources;
    return {
        title: 'Source Documents, Processing Evidence and Assurance Limitations',
        paragraphs: [
            confidence.status === 'MEASURED'
                ? `Processing confidence ${confidence.percent}% (${confidence.band}); ${confidence.checks.passed} of ${confidence.checks.total} figure-producing checks passed.`
                : `Processing confidence is incomplete: ${confidence.reason}`,
            `Processing ID: ${context.processingId}. Pipeline version: ${context.version}.`,
        ],
        tables: [
            { title: 'Source documents', columns: ['Role', 'Filename', 'Source period', 'SHA-256'], rows: sources.map(source => [source.role.replaceAll('_', ' '), source.name, sourcePeriod(context, source.sha256), source.sha256]) },
            { title: 'Processing stages', columns: ['Stage', 'Decision', 'Checks passed', 'Result'], rows: context.stages.map(stage => [stage.title, stage.decision, `${stage.checks.filter(check => check.passed).length} of ${stage.checks.length}`, stageResult(stage)]) },
            ...(context.outputs.heldBack.length ? [{ title: 'Rows held back', columns: ['Document', 'Line', 'Reason', 'Record', 'Amount'], rows: context.outputs.heldBack.map(h => [h.document, h.line, h.reason, h.recordId ?? 'Unreadable', h.signedAmount === null ? 'Unknown' : money(context.scope.currency, h.signedAmount)]) }] : []),
        ],
        bullets: [
            ...context.outputs.report.limitations,
            'This is an unaudited management cash activity and reconciliation report for internal review. It is not a statutory financial statement.',
            'Optional AI commentary is outside this deterministic report and cannot alter, approve, or replace any figure.',
        ],
    };
}

export function createManagementReport(context: ReadyReportContext, generatedAt = new Date().toISOString()): ManagementReport {
    const confidence = processingConfidence(context);
    const sections: ReportSection[] = [
        { title: 'Executive Summary of Verified Results', paragraphs: executiveSummary(context, confidence) },
        {
            title: 'Cash Movement and Reconciliation Position Summary',
            tables: [{
                title: 'Period headline figures',
                columns: ['Measure', 'Records', 'Verified result'],
                rows: [
                    ['Bank cash in', context.outputs.totals.creditRows, money(context.scope.currency, context.outputs.totals.credits)],
                    ['Bank cash out', context.outputs.totals.debitRows, outflowMoney(context.scope.currency, context.outputs.totals.debits)],
                    ['Net bank cash movement', context.outputs.totals.rows, money(context.scope.currency, context.outputs.totals.net)],
                ],
            }],
        },
        monthlySection(context),
        comparisonSection(context),
        figuresSection(context),
        reconciliationSection(context),
        ...reconciliationStatements(context),
        anomalySection(context),
        managementActions(context),
        forecastSection(context),
        evidenceSection(context, confidence),
    ].filter((section): section is ReportSection => section !== null);
    return {
        title: 'Unaudited Management Cash Activity and Reconciliation Report',
        subtitle: 'Verified bank cash activity, ledger reconciliation, unusual-record review, and cash outlook',
        classification: 'DRAFT - INTERNAL REVIEW - NOT FOR FINANCIAL PUBLICATION',
        generatedAt,
        processingId: context.processingId,
        businessName: context.scope.businessName,
        businessId: context.scope.businessId,
        period: context.scope.period,
        periodLabel: periodLabel(context.scope.period),
        reportKind: reportKind(context.scope.months),
        currency: context.scope.currency,
        confidence,
        sections,
    };
}
