'use client';
import { SPENDING_RULE, spendingOf } from '@/lib/anomalies/spending';
import { SPENDING_CHECK, besideSpending, spendingSentence, spendingTable } from '@/lib/anomalies/words';
import { sourceWords } from '@/lib/document-ingestion/source-words';
import GPTSuggestions from '@/components/reconciliation/gpt-suggestions';
import { longDate } from '@/lib/anomalies/patterns';
import { readToday, withoutUpload } from '@/lib/today';
import { afterEntries, monthsAgree, tally } from '@/lib/reconciliation/tally';
import Link from 'next/link';
import { useTechnicalDetail, useWorkspace } from '@/components/workspace/context';
import { BookedTwice } from '@/components/workspace/join-months';
import { useTeamRuns } from '@/components/workspace/team-runs';
import { useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ChevronRight, Download, Printer, Search, Send, Sparkles } from 'lucide-react';
import { LineChart } from '@/components/charts';
import { canPrint, useCanPrint } from '@/components/can-print';
import { PageHeader, Panel } from '@/components/ui';
import { Fold, More } from '@/components/fold';
import { dispositionOf, paidBack } from '@/lib/anomalies/resolve';
import { ANOMALY_RULES, type AnomalyRuleId } from '@/lib/anomalies/rules';
import { NO_PAYEE, rankPayees } from '@/lib/payees';
import { fromCents, namesCounterparty, toCents } from '@/lib/poc-anomalies/source';
import { finder, foundLine } from '@/lib/transactions/find';
import { cashTotals } from '@/lib/poc-insights/model';
import { reconciliationStatuses, type ReconciliationStatus } from '@/lib/poc-reconciliation/contracts';
import { answerQuestion, suggestions, MAX_QUESTION, type QaAnswer } from '@/lib/poc-finance-qa/answer';
import { qaFacts } from '@/lib/demo/questions';
import { askGrounded, gatewayQaModel, qaGatewayStatus, type GroundedRun, type QaGatewayStatus } from '@/lib/grounded-qa/client';
import { GB10_ID } from '@/lib/ai-models';
import { useModels } from '@/components/fin/models';
import { groundingIndex } from '@/lib/grounded-qa/tools';
import { renderedText } from '@/lib/grounded-qa/commentary';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { stageResult } from '@/lib/demo/stage-result';
import { GroundedAnswer } from './grounded-answer';
import { AiReport, priorPeriod, reportKind } from '@/components/ai-report/ai-report';
import { ReconciliationStatementPanel } from './reconciliation-statement';
import { ReconciliationOutcomePanel } from './reconciliation-outcome';
import { howItCloses, nextIsLedger } from '@/lib/anomalies/explained';
import { CATEGORY_LABEL as STATEMENT_LABEL } from '@/lib/poc-reconciliation/statement';
import { AiCommentary } from './commentary';
import { MlChallenger } from './ml-forecast';
import { ClassifiedAnalytics } from './analytics';
import { CashPlanView } from './forecasting';
import { useDemoProcessing } from './context';
import { TodayPage } from './today';
import { CONFIDENCE_DEFINITION } from './confidence';
import { NeedCard, NeedsMark, NeedsYou, RoutineLine } from './signal';
import { processingConfidence } from '@/lib/confidence';
import { needsYou, openTotal } from '@/lib/demo/attention';
import { itemOf } from '@/lib/workspace/work';
import { PaymentComments } from '@/components/comments/comments';
import { PastDrawn } from '@/components/drawn/past';
import { RisingDrawn } from '@/components/drawn/rising';
import { Field } from '@/components/drawn/field';
import { SidesDrawn } from '@/components/drawn/sides';
import { Sheet } from '@/components/tiles';
import { sidesDots, unusualDots } from '@/lib/drawn/dots';
import { groupDigits, signedDigits } from '@/lib/poc-anomalies/format';
import { FinStop } from '@/components/fin/round';
import { pastOf } from '@/lib/drawn/flows';
import { Handling } from '@/components/workspace/handling';
import { Callout, DecisionBadge, SourceStrip, Stat, Table, Unavailable, resultsEyebrow, button, chip, field, usesOwnDocuments, money, nextButton, outflow, periodLabel, primaryButton } from './shared';
import { createManagementReport, heldBackNote } from '@/lib/reporting/management-report';
import { renderManagementReportPdf } from '@/lib/reporting/management-report-pdf';

export type DemoView = 'today' | 'transactions' | 'reconciliation' | 'analytics' | 'anomalies' | 'forecasting' | 'reports' | 'ai-report' | 'ask';
type Ready = ProcessingContext & { scope: NonNullable<ProcessingContext['scope']>; outputs: ProcessingContext['outputs'] & { reconciliation: NonNullable<ProcessingContext['outputs']['reconciliation']>; totals: NonNullable<ProcessingContext['outputs']['totals']>; forecast: NonNullable<ProcessingContext['outputs']['forecast']>; report: NonNullable<ProcessingContext['outputs']['report']> } };
export const isReady = (c: ProcessingContext | null): c is Ready => !!c?.scope && !!c.outputs.reconciliation && !!c.outputs.totals && !!c.outputs.forecast && !!c.outputs.report;

const STATUS_LABEL: Record<ReconciliationStatus, string> = { MATCH_EXACT: 'Exact match', MATCH_DATE_SHIFT: 'Posting-date shift', BANK_ONLY: 'Bank only', LEDGER_ONLY: 'Ledger only', AMOUNT_MISMATCH_REVIEW: 'Amount review', AMBIGUOUS_DUPLICATE_LEDGER: 'Duplicate ambiguity', REFERENCE_MISMATCH_REVIEW: 'Reference review' };
const matched = (s: ReconciliationStatus) => s === 'MATCH_EXACT' || s === 'MATCH_DATE_SHIFT';
const PAGE = 20;
function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
    const pages = Math.max(1, Math.ceil(total / PAGE));
    return <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-xs sm:px-4"><button type="button" className={`${button} min-h-10 px-3`} disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</button><span className="text-center text-[var(--muted-strong)]">Page {page + 1} of {pages} · {total} rows</span><button type="button" className={`${button} min-h-10 px-3`} disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Next</button></div>;
}

/** A signed amount: money in is blue and money out stays neutral, so direction reads at a glance; the sign is kept. */
function Amount({ currency, value }: { currency: string; value: string }) {
    return <span className={`whitespace-nowrap font-medium tabular-nums ${value.startsWith('-') ? 'text-[var(--ink)]' : 'text-[var(--in-ink)]'}`}>{money(currency, value)}</span>;
}

/** Cumulative net bank movement by day: where the cash position stood through the period. */
function dailyCumulative(rows: Ready['outputs']['bankRows']) {
    const map = new Map<string, bigint>(); for (const r of rows) map.set(r.date, (map.get(r.date) ?? 0n) + toCents(r.signedAmount));
    const points: { d: string; v: number }[] = []; let total = 0n;
    for (const [d, v] of [...map.entries()].sort()) { total += v; points.push({ d, v: Number(total) / 100 }); }
    return points;
}
/** Monthly cash in and out: the accepted history, or else the statement's own months when it covers more than one. */
function monthlyTotals(c: Ready) {
    const o = c.outputs, s = c.scope;
    const rows = o.history.accepted ? o.history.rows : s.months.length > 1 ? o.bankRows : [], months = o.history.accepted ? o.history.months : s.months.length > 1 ? s.months : [];
    return months.map(p => ({ p, ...cashTotals(rows.filter(r => r.period === p)) }));
}

function Transactions({ c }: { c: Ready }) {
    const [tab, setTab] = useState<'bank' | 'ledger'>('bank'), [search, setSearch] = useState(''), [direction, setDirection] = useState(''), [page, setPage] = useState(0);
    const s = c.scope, fits = finder(search), bankTab = tab === 'bank';
    const bank = c.outputs.bankRows.filter(r => (!direction || r.direction === direction) && fits({ text: [r.rowId, r.description, r.counterparty, r.reference], date: r.date, currency: r.currency, signed: r.signedAmount }));
    const ledger = (c.outputs.ledger?.rows ?? []).filter(r => (!direction || (direction === 'Credit') === !r.signedCents.startsWith('-')) && fits({ text: [r.recordId, r.description, r.reference], date: r.date, currency: r.currency, signed: fromCents(BigInt(r.signedCents)) }));
    const found = search.trim() ? foundLine({ side: tab, here: bankTab ? bank.length : ledger.length, there: bankTab ? ledger.length : bank.length, narrowed: !!direction }) : null;
    const totals = cashTotals(bank), rows = tab === 'bank' ? bank.length : ledger.length;
    return <>
        <PageHeader eyebrow={resultsEyebrow(s)} title="Transactions" description="Every bank and ledger record FinGence read and checked." />
        <div className="mb-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 max-sm:[&>:last-child]:col-span-2"><Stat flow="in" label="Cash in" value={money(s.currency, totals.credits)} detail={`${totals.creditRows} bank receipts shown`} /><Stat flow="out" label="Cash out" value={outflow(s.currency, totals.debits)} detail={`${totals.debitRows} bank payments shown`} /><Stat label="Net movement" value={money(s.currency, totals.net)} detail={`${totals.rows} of ${c.outputs.bankRows.length} bank records`} /></div>
        <Panel>
            <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 lg:flex-row lg:items-end">
                <div role="tablist" aria-label="Document" className="flex gap-2">{(['bank', 'ledger'] as const).map(t => <button key={t} type="button" role="tab" aria-selected={tab === t} className={chip(tab === t)} onClick={() => { setTab(t); setPage(0); }}>{t === 'bank' ? 'Bank statement' : 'General ledger'}</button>)}</div>
                <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <label className="relative grid min-w-0 gap-1 text-xs font-medium text-[var(--muted-strong)]"><span className="sr-only sm:not-sr-only">Search</span><Search aria-hidden="true" size={16} className="pointer-events-none absolute bottom-3.5 left-3 text-[var(--muted)]" /><input className={`${field} pl-9`} value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} placeholder="Name, amount, date or reference" /></label>
                    <label className="grid gap-1 text-xs font-medium text-[var(--muted-strong)]"><span className="sr-only sm:not-sr-only">Direction</span><select className={`${field} w-auto pr-8`} value={direction} onChange={e => { setDirection(e.target.value); setPage(0); }}><option value="">All</option><option value="Credit">Cash in</option><option value="Debit">Cash out</option></select></label>
                </div>
            </div>
            <div role="status">{found ? <p className="flex min-h-11 flex-wrap items-center gap-x-3 border-b border-[var(--border)] px-4 py-1 text-sm text-[var(--muted-strong)]"><span className="py-1.5">{found.say}</span>{found.show ? <button type="button" className="min-h-11 font-semibold text-[var(--brand-ink)] underline underline-offset-2" onClick={() => { setTab(bankTab ? 'ledger' : 'bank'); setPage(0); }}>{found.show}</button> : null}</p> : null}</div>
            {tab === 'bank' ? <Table caption="Bank statement records" phone={{ title: 3, sub: 0, value: 4 }} numeric={[4]} columns={['Date', 'Record', 'Description', 'Counterparty', 'Signed amount']} rows={bank.slice(page * PAGE, page * PAGE + PAGE).map(r => [r.date, <span key="i" className="whitespace-nowrap text-xs">{r.rowId}</span>, <span key="d" className="text-xs">{r.description}</span>, r.counterparty, <Amount key="a" currency={r.currency} value={r.signedAmount} />])} />
                : <Table caption="General ledger cash entries" phone={{ title: 2, sub: 0, value: 4 }} numeric={[4]} columns={['Posting date', 'Entry', 'Memo', 'Reference', 'Signed amount']} rows={ledger.slice(page * PAGE, page * PAGE + PAGE).map(r => [r.date, <span key="i" className="whitespace-nowrap text-xs">{r.recordId}</span>, <span key="d" className="text-xs">{r.description}</span>, <span key="r" className="text-xs">{r.reference}</span>, <Amount key="a" currency={r.currency} value={fromCents(BigInt(r.signedCents))} />])} />}
            <Pager page={page} total={rows} onPage={setPage} />
        </Panel>
    </>;
}

function Reconciliation({ c }: { c: Ready }) {
    const r = c.outputs.reconciliation, s = c.scope, [filter, setFilter] = useState<ReconciliationStatus | 'EXCEPTIONS' | 'ALL'>('EXCEPTIONS'), [page, setPage] = useState(0), [open, setOpen] = useState<number | null>(null);
    const periods = c.outputs.periods, multi = periods.length > 1, [month, setMonth] = useState(periods.length - 1);
    // Every outcome keeps the month it was reconciled in; a multi-month run lists them all with that month.
    const outcomes = periods.length ? periods.flatMap(p => p.snapshot.results.map(x => ({ ...x, period: p.period }))) : r.results.map(x => ({ ...x, period: s.period }));
    const visible = outcomes.filter(x => filter === 'ALL' || (filter === 'EXCEPTIONS' ? !matched(x.status) : x.status === filter)), chosen = open === null ? null : visible[open];
    const statement = multi ? periods[month]?.statement : c.outputs.statement ?? periods[0]?.statement, t = tally(c), months = t && monthsAgree(t);
    const payees = useMemo(() => new Map(c.outputs.bankRows.filter(namesCounterparty).map(b => [b.rowId, b.counterparty])), [c.outputs.bankRows]);
    // `whole`: nothing is missing from the figures, and no check or difference is left to speak of. Then the drawing says it all.
    // Saved GPT matching suggestions (#121) are not switched on for hosted use yet, so the panel would only say
    // "unavailable". Admins and Superadmins see it; Finance users see Reconciliation without it.
    const whole = !c.outputs.heldBack.length && !c.outputs.notReconciled.length && (c.outputs.resolution?.status === 'BALANCED' || c.outputs.resolution?.status === 'BALANCED_AFTER_ENTRIES');
    const technical = useTechnicalDetail(), dots = sidesDots(c), records = needsYou(c), unexplained = openTotal(records.filter(x => x.reconciliation === 'UNEXPLAINED')), unidentified = openTotal(records.filter(x => x.reconciliation === 'UNIDENTIFIED'));
    // The menu counts a record once, on the page of its main reason. So a card that holds more says where the others are counted.
    const elsewhere = (kind: 'UNEXPLAINED' | 'UNIDENTIFIED') => { const all = records.filter(x => x.reconciliation === kind), n = all.filter(x => x.reason === 'FLAGGED').length; return !n ? '' : n === all.length ? ' Also on Anomalies.' : ` ${n} also on Anomalies.`; };
    return <>
        <PageHeader eyebrow={resultsEyebrow(s)} title="Reconciliation" description={months ? <><b className="font-bold">{months.title}{t?.entries && t.agree ? ' with the ready entries' : ''}.</b> Each square is a payment or a receipt.</> : 'Each square is a payment or a receipt.'} drawing={dots.length ? <Field dots={dots} /> : undefined} needs={<NeedsYou items={[
            ...(unexplained.count ? [{ level: 'caution' as const, count: String(unexplained.count), sign: 'compare' as const, title: `difference${unexplained.count === 1 ? '' : 's'} not explained`, detail: `${money(s.currency, unexplained.amount)} in total. Compare with the original papers.${elsewhere('UNEXPLAINED')}`, href: '#open-unexplained', verb: unexplained.count === 1 ? 'See it' : 'See them' }] : []),
            ...(unidentified.count ? [{ level: 'caution' as const, count: String(unidentified.count), title: `bank record${unidentified.count === 1 ? '' : 's'} with no known purpose`, detail: `${money(s.currency, unidentified.amount)}${unidentified.count === 1 ? '' : ' in total'}. Find out what ${unidentified.count === 1 ? 'it was' : 'they were'} for.${elsewhere('UNIDENTIFIED')}`, href: '#open-unidentified', verb: unidentified.count === 1 ? 'See it' : 'See them' }] : []),
            ...(c.outputs.notReconciled.length ? [{ level: 'caution' as const, count: String(c.outputs.notReconciled.length), sign: 'months' as const, title: `month${c.outputs.notReconciled.length === 1 ? '' : 's'} not reconciled`, detail: 'Only one document covers it, so nothing could be matched.', href: '#not-reconciled', verb: 'See why' }] : []),
        ]} />} />
        <Sheet>
        <SidesDrawn context={c} whole={whole} currency={s.currency} bank={groupDigits(r.cashMovement.bank)} books={groupDigits(r.cashMovement.ledger)} difference={{ amount: groupDigits(r.cashMovement.signedDifference.replace(/^-/, '')), says: toCents(r.cashMovement.signedDifference) === 0n ? 'Bank and books moved by the same amount' : `The bank shows ${toCents(r.cashMovement.signedDifference) < 0n ? 'less' : 'more'} than your books` }} />
        {c.outputs.resolution ? <div id="reconciliation-outcome" className="scroll-mt-20 p-0"><ReconciliationOutcomePanel said={whole} outcome={c.outputs.resolution} processingId={c.processingId} payees={payees} closes={i => howItCloses(c, i)} /></div> : null}
        {t && !statement ? <p className="text-[16px]">{afterEntries(t)}</p> : null}
        {c.outputs.notReconciled.length ? <p id="not-reconciled" className="scroll-mt-20 text-[16px]">Not reconciled, because only one document covers {c.outputs.notReconciled.length === 1 ? 'this month' : 'these months'}: {c.outputs.notReconciled.map(n => `${periodLabel(n.period)} (${n.side === 'BANK' ? 'bank statement only' : 'books only'}, ${n.records} records)`).join('; ')}. These records are shown, never matched against nothing.</p> : null}
        {statement ? <Fold title="Reconciliation statement (proposed)" say={months ? months.title : statement.explained ? 'Difference fully explained' : `${money(s.currency, statement.unexplained)} unexplained`}>
            {multi ? <label className="flex flex-wrap items-center gap-2 px-4 pt-4 text-sm font-medium sm:px-5">Statement for<select className={`${field} w-auto pr-8 font-semibold`} value={month} onChange={e => setMonth(Number(e.target.value))}>{periods.map((p, i) => <option key={p.period} value={i}>{periodLabel(p.period)}{t?.months.find(m => m.period === p.period)?.state === 'WAITS' ? ', waits' : ''}</option>)}</select></label> : null}
            {t ? <p className="px-4 pt-4 text-[15px] sm:px-5">{afterEntries(t)}</p> : null}
            <ReconciliationStatementPanel statement={statement} />
        </Fold> : null}
        {c.job ? <GPTSuggestions batchId={c.job.id} websiteJob /> : technical ? <GPTSuggestions batchId={c.processingId} /> : null}
        <Fold title="Every record" say="First pass, month by month"><div className="p-3 sm:p-5">
        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">{reconciliationStatuses.map(k => <button key={k} type="button" aria-pressed={filter === k} onClick={() => { setFilter(k); setPage(0); setOpen(null); }} className={`min-h-11 rounded-xl border p-3 text-left transition-colors ${filter === k ? 'border-[var(--brand)] bg-[var(--brand-soft)] shadow-[inset_0_0_0_1px_var(--brand)]' : 'border-[var(--border-strong)] bg-[var(--surface)] hover:bg-[var(--press-hover)]'} ${r.counts[k] ? '' : 'border-dashed'}`}><span className="block text-xs text-[var(--muted-strong)]">{STATUS_LABEL[k]}</span><span className="text-xl font-semibold tabular-nums">{r.counts[k]}</span></button>)}</div>
        <div className="mb-3 flex flex-wrap gap-2">{([['EXCEPTIONS', 'Not matched in the first pass'], ['ALL', 'All']] as const).map(([k, label]) => <button key={k} type="button" className={chip(filter === k)} onClick={() => { setFilter(k); setPage(0); setOpen(null); }}>{label}</button>)}</div>
        <Panel>
            <Table caption="Reconciliation outcomes" phone={multi ? { title: 1, sub: 0, value: 2 } : { title: 0, value: 1 }} columns={[...(multi ? ['Month'] : []), 'Outcome', 'Bank record', 'Ledger record(s)', 'Reason', 'Evidence']} rows={visible.slice(page * PAGE, page * PAGE + PAGE).map((x, i) => [
                ...(multi ? [<span key="m" className="whitespace-nowrap text-xs">{x.period}</span>] : []),
                <DecisionBadge key="s" decision={matched(x.status) ? 'AUTO_ACCEPTED' : 'QUARANTINED'} label={STATUS_LABEL[x.status]} />, <span key="b" className="whitespace-nowrap text-xs">{x.bankRecordId ?? '—'}</span>, <span key="l" className="text-xs">{x.ledgerRecordIds.length ? x.ledgerRecordIds.map(id => <span key={id} className="block whitespace-nowrap">{id}</span>) : '—'}</span>, <span key="r" className="text-xs">{x.reason}</span>,
                <button key="e" type="button" className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--brand-ink)] underline underline-offset-4 hover:bg-[var(--brand-soft)]" onClick={() => setOpen(page * PAGE + i)}>Inspect<ArrowRight aria-hidden="true" size={13} /></button>])} />
            <Pager page={page} total={visible.length} onPage={p => { setPage(p); setOpen(null); }} />
        </Panel>
        {chosen ? <div className="mt-4"><Panel title={`${STATUS_LABEL[chosen.status]} · source evidence`}><div className="grid gap-3 p-4 md:grid-cols-2">{(['bank', 'ledger'] as const).map(kind => <section key={kind} className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3"><h3 className="text-sm font-semibold">{kind === 'bank' ? 'Bank statement' : 'General ledger'}</h3>
            {(kind === 'bank' ? chosen.bankEvidenceIds : chosen.ledgerEvidenceIds).filter(id => /:(BankTransactionID|LedgerEntryID|ValueDate|PostingDate|BankReference|LedgerReference|SignedCashMovementMYR|BankDescription|LedgerMemo)$/.test(id)).map(id => { const e = r.evidence[id]; return <p key={id} className="mt-2 break-all text-xs"><strong>CSV record {e.row} · {e.field}</strong>: {e.literal}</p>; })}
            {!(kind === 'bank' ? chosen.bankEvidenceIds : chosen.ledgerEvidenceIds).length ? <p className="mt-2 text-xs text-[var(--muted)]">No record on this side.</p> : null}</section>)}</div></Panel></div> : null}
        <p className="mt-4 text-xs text-[var(--muted)]">{multi ? 'Each calendar month is matched separately; timing differences are then linked across months. ' : ''}Matcher rule: a unique reference with equal signed cents within two days matches; every other record goes on to the rules above. This table keeps the first pass as it was.</p>
        </div></Fold>
        </Sheet>
    </>;
}

function Analytics({ c }: { c: Ready }) {
    const s = c.scope, o = c.outputs, days = useMemo(() => dailyCumulative(o.bankRows), [o.bankRows]);
    const months = monthlyTotals(c), multi = s.months.length > 1;
    const parties = useMemo(() => { const r = rankPayees(o.bankRows, 'ANY'); return [...r.payees.slice(0, 8), ...(r.unnamed ? [{ name: null, ...r.unnamed }] : [])]; }, [o.bankRows]);
    const k = o.classification, classified = !!k && k.booksHaveCategories && k.checks.every(x => x.passed);
    const counterparties = <Fold title="Largest counterparties" about={multi ? 'Statement period' : 'Statement month'} say={parties[0] ? `${parties[0].name ?? NO_PAYEE} first, of ${parties.length} listed` : undefined}><Table caption="Counterparties" numeric={[1, 2, 3]} columns={['Counterparty', 'Records', 'Cash in', 'Cash out']} rows={parties.map(({ name, rows, moneyIn, moneyOut, volume }) => { const total = Number(volume) || 1; return [<span key="n" className="grid gap-1.5"><span>{name ?? NO_PAYEE}{classified && name ? <span className="ml-2 text-xs text-[var(--muted)]">{categoryOf(k!, name)}</span> : null}</span><span aria-hidden="true" className="flex h-1.5 w-full max-w-56 overflow-hidden rounded-md bg-[var(--surface-sunken)]"><span className="bg-[var(--chart-in)]" style={{ width: `${(Number(moneyIn) / total) * 100}%` }} /><span className="bg-[var(--chart-out)]" style={{ width: `${(Number(moneyOut) / total) * 100}%` }} /></span></span>, rows.length, <span key="i" className="whitespace-nowrap tabular-nums">{money(s.currency, fromCents(moneyIn))}</span>, <span key="o" className="whitespace-nowrap tabular-nums">{outflow(s.currency, fromCents(-moneyOut))}</span>]; })} /></Fold>;
    if (classified) return <ClassifiedAnalytics c={c} k={k!}>{counterparties}</ClassifiedAnalytics>;
    return <>
        <PageHeader eyebrow={resultsEyebrow(s)} title="Analytics" description="Where cash came from and went, from the checked bank records." />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Stat flow="in" label="Cash in" value={money(s.currency, o.totals.credits)} detail={`${o.totals.creditRows} bank receipts`} /><Stat flow="out" label="Cash out" value={outflow(s.currency, o.totals.debits)} detail={`${o.totals.debitRows} bank payments`} /><Stat label="Net movement" value={money(s.currency, o.totals.net)} /><Stat label="Observed months" value={String(o.history.accepted ? o.history.months.length : s.months.length)} detail={o.history.accepted ? `${o.history.months[0]} to ${o.history.months.at(-1)}` : multi ? `${s.months[0]} to ${s.months.at(-1)}` : 'Statement month only'} /></div>
        <div className="mt-5 grid min-w-0 gap-5 xl:grid-cols-2">
            <Panel title={`Cash position through ${periodLabel(s.period)}`} eyebrow="Running net movement, by day"><div className="p-3 sm:p-4"><LineChart ariaLabel={`Cumulative net bank movement by day in ${periodLabel(s.period)}`} labels={days.map(x => multi ? x.d.slice(5) : x.d.slice(8))} series={[{ label: 'Running net movement', color: 'var(--brand)', values: days.map(x => x.v), fill: true }]} formatValue={v => `${Math.round(v / 1000)}K`} /></div></Panel>
            {months.length ? <Panel title="Cash in and out by month" eyebrow={o.history.accepted ? 'Verified history' : 'Statement months'}><div className="p-3"><LineChart ariaLabel="Monthly cash in, cash out and net" labels={months.map(m => m.p.slice(2))} series={[{ label: 'Cash in', color: 'var(--chart-in)', values: months.map(m => Number(m.credits)) }, { label: 'Cash out', color: 'var(--chart-out)', values: months.map(m => -Number(m.debits)) }, { label: 'Net', color: 'var(--chart-net)', values: months.map(m => Number(m.net)), dashed: true }]} /></div></Panel>
                : <Unavailable title="No monthly trend yet" detail="Only the statement month is available. Add a bank history file on Documents to see month-by-month cash." action={{ href: '/data', label: 'Open Documents' }} />}
        </div>
        <div className="mt-3">{counterparties}</div>
        <p className="mt-4 text-xs text-[var(--muted)]">Receipts and payments are bank cash directions, not revenue or expenses; no ratios or profitability are derived without an accounting classification. {k && !k.booksHaveCategories ? 'Your books carry no category column, so cash is shown by payee only.' : ''}</p>
    </>;
}

/** The categories the books give a payee's records this period, joined when there are several. */
function categoryOf(k: NonNullable<Ready['outputs']['classification']>, payee: string) {
    return [...new Set(k.rows.filter(r => r.counterparty === payee).map(r => r.category))].join(', ');
}

/** How many flagged payments stand on the band itself. */
const ON_BAND = 3;
function Anomalies({ c }: { c: Ready }) {
    const rising = spendingOf(c.outputs), dots = unusualDots(c);
    const list = c.outputs.anomalies, ids = Object.keys(ANOMALY_RULES) as AnomalyRuleId[], ar = c.outputs.anomalyResolution;
    const resolved = ar?.items ?? list.map(x => ({ ...x, resolution: 'FLAGGED' as const, summary: x.findings.map(f => f.rationale).join(' '), rule: '', booked: null }));
    const abs = (v: string) => { const n = toCents(v); return n < 0n ? -n : n; };
    // Signal ledger: what needs a person first, most serious and largest at the top; what the books settled steps back.
    const flagged = resolved.filter(x => x.resolution === 'FLAGGED').sort((a, b) => a.severity !== b.severity ? (a.severity === 'HIGH' ? -1 : 1) : abs(b.row.signedAmount) > abs(a.row.signedAmount) ? 1 : abs(b.row.signedAmount) < abs(a.row.signedAmount) ? -1 : 0);
    const settled = resolved.filter(x => x.resolution === 'CORROBORATED_BY_BOOKS'), byTeam = (x: (typeof settled)[number]) => 'explained' in x && !!x.explained, explained = settled.filter(byTeam), cleared = settled.filter(x => !byTeam(x));
    const atStake = flagged.reduce((t, x) => t + abs(x.row.signedAmount), 0n);
    const findings = (x: typeof resolved[number]) => <details className="mt-2 text-note text-[var(--muted)]"><summary className="inline-flex min-h-10 cursor-pointer items-center gap-1 font-semibold text-[var(--brand-ink)]"><ChevronRight aria-hidden="true" size={14} className="disclosure-chevron transition-transform" />Why it was marked</summary>{x.resolution === 'FLAGGED' ? <p className="mt-1">{x.summary} {byItself(x) ? closesOf(x) : ''}</p> : null}<p className="mt-1">{x.severity === 'HIGH' ? 'High' : 'Medium'} · {x.row.counterparty} · {x.row.description} · <span className="break-all">{x.row.rowId}</span></p><ul className="mt-1 space-y-1">{x.findings.map(f => <li key={f.ruleId}><strong>{ANOMALY_RULES[f.ruleId].title}:</strong> {f.rationale}</li>)}</ul>{x.rule ? <p className="mt-1">Resolution rule: {x.rule}</p> : null}</details>;
    const closes = (r: Parameters<typeof howItCloses>[1]) => howItCloses(c, r), closesOf = (x: { row: { rowId: string } }) => closes({ bankRecordId: x.row.rowId, ledgerRecordIds: [] });
    // Where the new ledger ends it by itself, the button says enough. Anything else that has to happen stays in sight.
    const byItself = (x: { row: { rowId: string } }) => closesOf(x).startsWith('It closes by itself'), says = new Map((readToday(c)?.open ?? []).map(o => [o.id.replace(/^bank:/, ''), o.needs]));
    const past = (id: string) => { const p = pastOf(c, id); return p ? <PastDrawn past={p} currency={c.scope.currency} /> : null; };
    const flaggedCard = (x: typeof resolved[number], i: number) => <li key={x.row.rowId} className="rise-in" style={{ animationDelay: `${i * 50}ms` }}><FinStop at={itemOf({ bankRecordId: x.row.rowId, ledgerRecordIds: [] })} />
                        <NeedCard who={x.row.counterparty} when={longDate(x.row.date)} amount={<><span className="text-[0.45em] tracking-normal">{x.row.currency}</span> {signedDigits(x.row.signedAmount)}</>}
                            tag={<><span>{x.findings.map(f => ANOMALY_RULES[f.ruleId].title).join(', ')}</span>{x.severity === 'HIGH' ? <span className="inline-flex min-h-6 shrink-0 items-center bg-[var(--attention)] px-2.5 text-[14px] font-bold text-[var(--on-attention)] print:text-[var(--ink)] print:ring-[1.5px] print:ring-[var(--attention)]">High</span> : null}</>}>
                        <div className="grid items-center gap-x-10 gap-y-4 lg:grid-cols-2 lg:has-[>:only-child]:grid-cols-1"><p className="text-pretty text-[18px] leading-snug">{says.has(x.row.rowId) ? withoutUpload(says.get(x.row.rowId)!) : x.summary}{byItself(x) ? null : <b className="font-semibold text-[var(--ink)]"> {closesOf(x)}</b>}</p>{past(x.row.rowId)}</div>
                        <Handling processingId={c.processingId} item={itemOf({ bankRecordId: x.row.rowId, ledgerRecordIds: [] })} about={x.row.counterparty} told={closes({ bankRecordId: x.row.rowId, ledgerRecordIds: [] })} className="mt-2" />
                        {nextIsLedger(c, { bankRecordId: x.row.rowId, ledgerRecordIds: [] }) ? <Link href="/data" className={`${nextButton} mt-3 max-sm:w-full`}>Upload new ledger<ArrowRight aria-hidden="true" size={18} /></Link> : null}
                        {findings(x)}
                        </NeedCard></li>;
    return <>
        <PageHeader eyebrow={resultsEyebrow(c.scope)} title="Anomalies" description="A reason to look, not a finding of fraud. Each square is a bank record." drawing={dots.length ? <Field dots={dots} /> : undefined}
            actions={/* One alone says it itself, right below. */ flagged.length > 1 ? <div className="sm:text-right"><p className="text-[16px] font-semibold">Money at stake</p><p className="text-[30px] font-extrabold leading-tight tracking-[-0.045em] tabular-nums sm:text-[40px]">{money(c.scope.currency, fromCents(atStake))}</p></div> : null} 
            needs={flagged.length ? <section aria-labelledby="anomalies-flagged" className="wide-ground selvedge flat-coral py-5 [--ground:var(--need)] sm:py-7">
                <h2 id="anomalies-flagged" className={flagged.length > 1 ? 'mb-3 text-[24px] font-bold leading-tight tracking-[-0.03em]' : 'sr-only'}>{flagged.length === 1 ? '1 needs you' : `${flagged.length} need you`}</h2>
                <ol className="space-y-5">{flagged.slice(0, ON_BAND).map(flaggedCard)}</ol>
            </section> : null} />
        <div className="grid min-w-0 gap-6">
            <div className="min-w-0 space-y-6 empty:hidden">
                {/* As on Today, the first few stand on the band; a long list would make the whole page the colour of an alarm. */}
                {flagged.length > ON_BAND ? <ol start={ON_BAND + 1} aria-label="More that need you" className="space-y-5">{flagged.slice(ON_BAND).map(flaggedCard)}</ol> : null}
                {flagged.length ? null : <RoutineLine label={rising.length ? 'No record flagged' : 'Nothing flagged'} items={[ar ? besideSpending(ar.summary, rising.length) : 'No rule produced a candidate for these records.']} />}
                {rising.length ? <Panel id="spending-high" className="scroll-mt-20" title="Spending that runs high" eyebrow={`Higher in each of the last three months, to ${periodLabel(rising[0].months.at(-1)!)}`}>
                    <p className="border-b border-[var(--border)] px-4 py-3 text-pretty text-[15px] leading-snug text-[var(--muted-strong)] sm:px-5">{SPENDING_CHECK}</p>
                    <ul className="divide-y divide-[var(--border)]">{rising.map(x => <li key={x.category} className="grid items-center gap-x-10 gap-y-4 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
                        <div className="min-w-0"><p className="text-[17px] font-bold leading-snug">{x.category}</p><p className="mt-1 text-[24px] font-extrabold leading-tight tracking-[-0.03em] tabular-nums sm:text-[28px]">{money(c.scope.currency, fromCents(BigInt(x.monthlyCents)))}<span className="text-[15px] font-medium tracking-normal"> a month</span></p>
                            <p className="mt-1 text-[15px] leading-snug text-[var(--muted-strong)]"><b className="font-semibold text-[var(--ink)]">{x.percent.toFixed(0)}% more</b> than the usual <span className="whitespace-nowrap tabular-nums">{money(c.scope.currency, fromCents(BigInt(x.usualCents)))}</span></p></div>
                        <RisingDrawn rising={x} currency={c.scope.currency} />
                    </li>)}</ul>
                </Panel> : null}
                {explained.length ? <section aria-labelledby="anomalies-explained"><h2 id="anomalies-explained" className="level-label mb-2.5 scroll-mt-24">Explained by the team · {explained.length}</h2>
                    <ul className="divide-y divide-[var(--border)] rounded-3xl card">{explained.map(x => <li key={x.row.rowId} className="px-4 py-3 sm:px-5"><p className="flex flex-wrap items-baseline justify-between gap-x-4"><b className="min-w-0 text-[16px] font-bold leading-snug">{x.row.counterparty}</b><b className="text-[16px] font-bold tabular-nums">{money(x.row.currency, x.row.signedAmount)}</b></p><p className="text-[14px] text-[var(--muted)]">{x.row.date}</p>
                        <PaymentComments processingId={c.processingId} item={itemOf({ bankRecordId: x.row.rowId, ledgerRecordIds: [] })} className="mt-1.5" /></li>)}</ul></section> : null}
            </div>
            <Sheet>
            {cleared.length ? <Fold title={`${cleared.length}${flagged.length ? ' more' : ''} looked unusual and ${cleared.length === 1 ? 'is' : 'are'} in your books`} say={cleared.some(paidBack) ? `${cleared.filter(paidBack).length} paid back in full` : undefined}><ul className="divide-y divide-[var(--border)]">{cleared.map(x => <li key={x.row.rowId} className="px-4 py-2.5 sm:px-6"><p className="flex flex-wrap justify-between gap-2 text-[var(--ink)]"><span>{x.row.date} · {x.row.counterparty}</span><span className="tabular-nums">{money(x.row.currency, x.row.signedAmount)}</span></p><p className="text-note text-[var(--muted)]">{x.summary}</p>{findings(x)}</li>)}</ul></Fold> : null}
            <Fold title="How unusual records are found" say={`${ids.length + 1} rules`}><ul className="gap-x-10 p-4 text-note sm:columns-2 sm:p-5 xl:columns-3 [&>li]:mb-3 [&>li]:break-inside-avoid">{ids.map(id => <li key={id}><p className="font-semibold">{ANOMALY_RULES[id].title} · {list.filter(x => x.findings.some(f => f.ruleId === id)).length}</p><p className="text-[var(--muted)]">{ANOMALY_RULES[id].basis}</p></li>)}<li><p className="font-semibold">Spending that runs high · {rising.length}</p><p className="text-[var(--muted)]">{SPENDING_RULE} It is about a kind of spending, not about one payment.</p></li>{ar ? <li className="border-t border-[var(--border)] pt-3"><p className="font-semibold">How a finding is resolved</p><ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--muted)]">{ar.rules.slice(1).map(r => <li key={r}>{r}</li>)}</ul></li> : null}</ul></Fold>
            </Sheet>
        </div>
    </>;
}

function Forecasting({ c }: { c: Ready }) {
    const s = c.scope, bf = c.outputs.forecast, f = bf.forecast, plan = c.outputs.cashPlan;
    if (plan?.status === 'AVAILABLE') return <CashPlanView c={c} plan={plan} technical={<>
        {f.status === 'AVAILABLE' ? <Fold title="The simple baseline, for comparison"><div className="p-4 text-sm sm:p-5">
                        <p className="mt-2 text-[var(--muted-strong)]">{`Six-month average for ${periodLabel(f.period)}: cash in ${money(s.currency, f.credits)}, cash out ${outflow(s.currency, f.debits)}, net ${money(s.currency, f.net)}.`}</p>
            <div className="mt-3"><Table caption="Baseline backtest error" numeric={[1, 2, 3]} columns={['Figure', 'Last month', '3-month average', '6-month average']} rows={(['credits', 'debits', 'net'] as const).map(m => [m === 'credits' ? 'Cash in' : m === 'debits' ? 'Cash out' : 'Net', ...(['LAST_MONTH', 'MEAN_3', 'MEAN_6'] as const).map(k => { const w = f.backtest[m].methods.find(x => x.method === k)?.wape; return w === null || w === undefined ? 'n/a' : `${w}%`; })])} /></div>
        </div></Fold> : null}
        <MlChallenger key={c.processingId} forecast={bf} />
    </>} />;
    return <>
        <PageHeader eyebrow={resultsEyebrow(s)} title="Forecasting" description="Next month's expected cash, shown only when there is enough history to test it." />
        {f.status === 'UNAVAILABLE' ? <Unavailable title="No forecast for these documents" detail={`${f.detail} Available: ${bf.history.length} month${bf.history.length === 1 ? '' : 's'}. A bank history of at least seven consecutive months for the same business and currency is needed.`} action={{ href: '/data', label: 'Open Documents' }} /> : <>
            {plan?.status === 'UNAVAILABLE' ? <Callout role="note" className="mb-5" title="No cash plan by category">{plan.reason} The six-month average below is shown instead.</Callout> : null}
            <div className="grid gap-3 sm:grid-cols-3"><Stat flow="in" label="Expected cash in" value={money(s.currency, f.credits)} detail={periodLabel(f.period)} /><Stat flow="out" label="Expected cash out" value={outflow(s.currency, f.debits)} detail={periodLabel(f.period)} /><Stat label="Expected net" value={money(s.currency, f.net)} detail="Cash in minus cash out; the least reliable of the three" /></div>
            <div className="mt-5 grid min-w-0 gap-5 ">
                <Panel title="Net cash by month, and next month" eyebrow={`Average of ${periodLabel(`${f.basis.first}/${f.basis.last}`)}`}><div className="p-3"><LineChart ariaLabel="Monthly net movement and next-month baseline" labels={[...bf.history.map(m => m.period.slice(2)), f.period.slice(2)]} series={[{ label: 'Observed net', color: 'var(--brand)', values: [...bf.history.map(m => Number(m.net)), null], fill: true }, { label: 'Baseline', color: 'var(--brand)', dashed: true, values: [...bf.history.map((_, i) => i === bf.history.length - 1 ? Number(bf.history[i].net) : null), Number(f.net)] }]} /></div></Panel>
                <Panel title="How accurate this method has been" eyebrow={`Tested on ${f.tests} months already known`}><p className="border-b border-[var(--border)] px-4 py-3 text-xs leading-relaxed text-[var(--muted-strong)] sm:px-5">Average error when each method predicted a month whose real figures were already known (WAPE; lower is better). The forecast above uses the six-month average.</p><Table caption="Backtest error" numeric={[1, 2, 3]} columns={['Figure', 'Last month', '3-month average', '6-month average']} rows={(['credits', 'debits', 'net'] as const).map(m => [m === 'credits' ? 'Cash in' : m === 'debits' ? 'Cash out' : 'Net', ...(['LAST_MONTH', 'MEAN_3', 'MEAN_6'] as const).map(k => { const w = f.backtest[m].methods.find(x => x.method === k)?.wape; return w === null || w === undefined ? 'n/a' : `${w}%`; })])} /></Panel>
            </div>
            <MlChallenger key={c.processingId} forecast={bf} />
        </>}
        <p className="mt-4 text-xs text-[var(--muted)]">The primary forecast is a deterministic statistical baseline (mean of the last six months) with rolling-origin backtests; no trained or AI model produces it. An optional, clearly labelled XGBoost challenger can be shown beside it when the local ML worker is enabled.</p>
    </>;
}

function Reports({ c, navigation }: { c: Ready; navigation?: ReactNode }) {
    const technical = useTechnicalDetail(), confidence = useMemo(() => processingConfidence(c), [c]);
    const [pdfState, setPdfState] = useState<'IDLE' | 'GENERATING' | 'FAILED'>('IDLE');
    const { loading } = useWorkspace(), team = useTeamRuns(), listed = !loading && (!team.signedIn || !!team.data || !!team.error);
    // "Download report" on Today opens /reports?print=1: the browser's Save as PDF dialog opens on the print-ready report, or the PDF itself where nothing can be printed.
    const printable = useCanPrint(), paper = useEffectEvent(() => { if (canPrint()) window.print(); else void downloadPdf(); });
    // It waits for the team's list, which can add a warning beside the entries, but never longer than four seconds.
    useEffect(() => {
        if (new URLSearchParams(window.location.search).get('print') !== '1') return;
        const timer = setTimeout(() => { window.history.replaceState(null, '', '/reports'); paper(); }, listed ? 500 : 4_000);
        return () => clearTimeout(timer);
    }, [listed]);
    const s = c.scope, rep = c.outputs.report, r = c.outputs.reconciliation, periods = c.outputs.periods.length ? c.outputs.periods : c.outputs.statement ? [{ period: s.period, statement: c.outputs.statement }] : [];
    const periodKind = reportKind(s.months), months = monthlyTotals(c).filter(month => s.months.includes(month.p));
    const rising = spendingOf(c.outputs), high = spendingTable(rising, s.currency), prior = priorPeriod(c), anomalyItems = c.outputs.anomalyResolution?.items ?? [];
    const comparisonRows = prior ? ([
        ['Cash in', rep.cash.credits, prior.totals.credits],
        ['Cash out', rep.cash.debits.replace(/^-/, ''), prior.totals.debits.replace(/^-/, '')],
        ['Net movement', rep.cash.net, prior.totals.net],
    ] as const).map(([label, current, previous]) => {
        const now = toCents(current), before = toCents(previous), delta = now - before;
        const den = before < 0n ? -before : before, num = delta * 1000n;
        const tenths = before === 0n ? null : (num + (num < 0n ? -den / 2n : den / 2n)) / den;
        const percent = tenths === null ? 'n/a' : `${(Number(tenths) / 10).toFixed(1)}%`;
        return [label, money(s.currency, current), money(s.currency, previous), money(s.currency, fromCents(delta)), percent];
    }) : [];
    const [accepted, setAccepted] = useState<{ processingId: string; run: GroundedRun } | null>(null);
    function download() {
        // An accepted AI commentary is included as rendered text with its citations and receipt; it is never a source of the figures.
        const commentary = accepted?.processingId === c.processingId ? accepted.run : null;
        const aiCommentary = commentary?.verdict?.sentences ? { model: commentary.receipts[0]?.model ?? null, sentences: renderedText(commentary.verdict.sentences), cites: commentary.verdict.cited.map(id => ({ id, label: commentary.facts.find(f => f.id === id)?.label ?? id })), receipts: commentary.receipts } : null;
        const url = URL.createObjectURL(new Blob([JSON.stringify({ ...rep, processingConfidence: { ...confidence, definition: CONFIDENCE_DEFINITION }, ...(aiCommentary ? { aiCommentary } : {}), ...(c.outputs.statement ? { reconciliationStatement: c.outputs.statement } : {}), ...(c.outputs.periods.length > 1 ? { reconciliationStatements: c.outputs.periods.map(p => ({ period: p.period, statement: p.statement })) } : {}), ...(c.outputs.resolution ? { reconciliation: c.outputs.resolution } : {}), ...(c.outputs.anomalyResolution ? { anomalies: c.outputs.anomalyResolution } : {}), stages: c.stages.map(({ id, decision, summary, checks }) => ({ id, decision, summary, checks })), quarantine: c.quarantine }, null, 2)], { type: 'application/json' }));
        const a = document.createElement('a'); a.href = url; a.download = `fingence-summary-${c.processingId}.json`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    async function downloadPdf() {
        if (pdfState === 'GENERATING') return;
        setPdfState('GENERATING');
        try {
            const report = createManagementReport(c);
            const bytes = await renderManagementReportPdf(report);
            const pdfBuffer = Uint8Array.from(bytes).buffer;
            const url = URL.createObjectURL(new Blob([pdfBuffer], { type: 'application/pdf' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = `fingence-management-report-${c.processingId}.pdf`;
            document.body.append(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setPdfState('IDLE');
        } catch {
            setPdfState('FAILED');
        }
    }
    // A month that no rule fully explains stands open; of several explained ones, one line says so.
    const explained = periods.length > 1 ? periods.filter(p => p.statement.explained) : [], counted = tally(c), agree = counted && monthsAgree(counted);
    const statementOf = ({ period, statement: st }: (typeof periods)[number]) => <section key={period}><h3 className="font-semibold">Reconciliation statement (proposed){periods.length > 1 ? ` · ${periodLabel(period)}` : ''}</h3><p>{st.explained ? `Adjusted bank ${money(s.currency, st.bank.adjusted)} equals adjusted ledger ${money(s.currency, st.ledger.adjusted)}: the items below explain all of the difference.` : `${money(s.currency, st.unexplained)} of the difference is not explained by any rule.`}</p><ul className="mt-1 space-y-0.5 text-xs">{[...st.bank.items, ...st.ledger.items, ...st.other].map(i => <li key={`${i.bankRecordId}:${i.ledgerRecordIds.join('|')}`}>{STATEMENT_LABEL[i.category]} · {[i.bankRecordId, ...i.ledgerRecordIds].filter(Boolean).join(', ')} · {money(s.currency, i.adjustment)}</li>)}</ul></section>;
    return <>
        <PageHeader eyebrow={resultsEyebrow(s)} title="Verified report" description="The complete deterministic management report: verified figures, reconciliation evidence, unusual-record dispositions and downloadable evidence." actions={<div className="flex flex-wrap gap-2 print:hidden"><button type="button" className={button} onClick={download}><Download aria-hidden="true" size={16} />JSON evidence</button>{printable ? <button type="button" className={button} onClick={() => window.print()}><Printer aria-hidden="true" size={16} />Print</button> : null}<button type="button" className={primaryButton} disabled={pdfState === 'GENERATING'} onClick={downloadPdf}><Download aria-hidden="true" size={16} />{pdfState === 'GENERATING' ? 'Preparing PDF…' : 'Download PDF'}</button></div>} />
        {navigation}
        {pdfState === 'FAILED' ? <p role="alert" className="mb-4 rounded-xl border border-[var(--warn-line)] bg-[var(--warn-soft)] px-4 py-3 text-sm text-[var(--warn-ink)]">The PDF could not be created in this browser. The report remains available below{printable ? '; use Print as a fallback' : ''}.</p> : null}
        <AiCommentary key={c.processingId} context={c} onResult={run => setAccepted(run ? { processingId: c.processingId, run } : null)} />
        {/* The figures first. On paper the report itself begins, as before. */}
        <div className="card ruled mb-4 grid-cols-2 rounded-3xl xl:grid-cols-4 print:hidden">
            <Stat plain flow="in" label="Cash in" value={money(s.currency, rep.cash.credits)} detail={`${rep.cash.creditRows} bank receipts`} />
            <Stat plain flow="out" label="Cash out" value={outflow(s.currency, rep.cash.debits)} detail={`${rep.cash.debitRows} bank payments`} />
            <Stat plain label="Net movement" value={money(s.currency, rep.cash.net)} detail={periodLabel(s.period)} />
            <Stat plain label="Processing confidence" value={confidence.status === 'MEASURED' ? `${confidence.percent}%` : 'Incomplete'} detail={confidence.status === 'MEASURED' ? confidence.band === 'HIGH' ? 'High' : confidence.band === 'CHECK' ? 'Check advised' : 'Low' : confidence.reason} />
        </div>
        <Panel title={`${periodKind} · ${s.businessName} · ${periodLabel(s.period)}`} eyebrow={`${usesOwnDocuments(c) ? c.job ? 'Your documents, processed on the FinGence server' : 'Your documents, processed locally' : 'Fictional sample documents'} · unaudited draft · not for financial publication`}>
            <div className="space-y-3.5 p-4 pt-2 text-[15px] leading-normal sm:space-y-5 sm:p-6 sm:leading-relaxed [&>section]:border-b [&>section]:border-[var(--border)] [&>section]:pb-3.5 sm:[&>section]:pb-5 [&>section:last-of-type]:border-0 [&_h3]:mb-0.5 [&_h3]:font-bold [&_h3]:text-[17px] [&_h3]:leading-snug [&_h3]:tracking-[-0.01em] sm:[&_h3]:mb-1 sm:[&_h3]:text-[18px] [&_p.text-xs]:leading-snug screen-ledger">
                <section><h3 className="font-semibold">Report scope and purpose</h3><p>This {periodKind.toLowerCase()} covers {periodLabel(s.period)} in {s.currency}. It is generated by FinGence from the verified processing run and remains available when the AI service is unavailable. The optional commentary above only explains these results; it does not calculate or replace them.</p><p className="mt-1 text-xs print:hidden">For a longer management narrative over the same verified run, choose the AI report tab above.</p></section>
                <section><h3 className="font-semibold">Processing confidence</h3><p>{confidence.status === 'MEASURED' ? <><strong className="tabular-nums">{confidence.percent}%</strong> ({confidence.band === 'HIGH' ? 'High' : confidence.band === 'CHECK' ? 'Check advised' : 'Low'}). {[...confidence.read.reasons, ...confidence.explained.reasons].length ? `Fell short: ${[...confidence.read.reasons, ...confidence.explained.reasons].join('; ')}.` : 'Every bank record was read reliably, checked and explained.'}</> : `Incomplete: ${confidence.reason}`}</p><p className="mt-1 text-xs">{CONFIDENCE_DEFINITION}</p></section>
                <section><h3 className="font-semibold">Sources</h3><ul className="mt-1 space-y-1 text-xs">{c.outputs.joined.length ? sourceWords(rep.sources).map(x => <li key={x} className="break-words">{x}</li>) : rep.sources.map(x => <li key={x.sha256} className="[overflow-wrap:anywhere]">{x.role.replace('_', ' ').toLowerCase()}: {x.name}</li>)}</ul>{technical && !c.outputs.joined.length ? <More show="Show the fingerprints"><ul className="space-y-1 text-xs">{rep.sources.map(x => <li key={x.sha256} className="break-all">{x.name} · SHA-256 {x.sha256}</li>)}</ul></More> : null}</section>
                <section><h3 className="font-semibold">Bank cash movement</h3><p>Cash in {money(s.currency, rep.cash.credits)} ({rep.cash.creditRows} records); cash out {outflow(s.currency, rep.cash.debits)} ({rep.cash.debitRows}); net {money(s.currency, rep.cash.net)}. Not revenue, profit or a cash flow statement.</p>{c.outputs.heldBack.length ? <p className="mt-1">{heldBackNote(c.outputs.heldBack, v => money(s.currency, v), 'listed on Documents')}</p> : null}</section>
                {months.length > 1 ? <section><h3 className="font-semibold">Monthly cash breakdown and period total</h3><p>{months.length} months; net {money(s.currency, rep.cash.net)} over the period.</p><More show={`Show all ${months.length} months`}><Table caption="Monthly cash breakdown" stack={false} numeric={[1, 2, 3, 4, 5, 6]} columns={['Month', 'Receipts', 'Cash in', 'Payments', 'Cash out', 'Net movement', 'Records']} rows={months.map(month => [periodLabel(month.p), String(month.creditRows), money(s.currency, month.credits), String(month.debitRows), outflow(s.currency, month.debits), money(s.currency, month.net), String(month.rows)]).concat([['Period total', String(rep.cash.creditRows), money(s.currency, rep.cash.credits), String(rep.cash.debitRows), outflow(s.currency, rep.cash.debits), money(s.currency, rep.cash.net), String(rep.cash.rows)]])} /></More></section> : null}
                {prior ? <section><h3 className="font-semibold">Equal-length previous-period comparison</h3><p className="mb-3 text-xs">{periodLabel(s.period)} compared with {periodLabel(prior.months.length > 1 ? `${prior.months[0]}/${prior.months.at(-1)}` : prior.months[0])}. No comparison is shown unless every preceding month is present in the verified history.</p><Table caption="Equal-length previous-period comparison" stack={false} numeric={[1, 2, 3, 4]} columns={['Measure', 'Current period', 'Previous period', 'Change', '% change']} rows={comparisonRows} /></section> : null}
                <section><h3 className="font-semibold">Reconciliation</h3><p>Bank {money(s.currency, r.cashMovement.bank)} − ledger {money(s.currency, r.cashMovement.ledger)} = {money(s.currency, r.cashMovement.signedDifference)}.</p>{c.outputs.resolution ? <p>{besideSpending(c.outputs.resolution.summary, rising.length)}</p> : null}<p className="mt-1 text-xs">First pass, month by month: {reconciliationStatuses.map(k => `${STATUS_LABEL[k]} ${r.counts[k]}`).join(' · ')}.</p>{c.outputs.notReconciled.length ? <p className="mt-1 text-xs">Not reconciled (one document only): {c.outputs.notReconciled.map(n => `${n.period} ${n.side === 'BANK' ? 'bank' : 'books'}`).join(', ')}.</p> : null}</section>
                {(periods.length > 1 ? periods.filter(p => !p.statement.explained) : periods).map(statementOf)}
                {explained.length ? <section><h3 className="font-semibold">Reconciliation statements (proposed)</h3><p>{agree ? `${agree.title}. ${agree.detail}` : null}</p>
                    <More show={`Show ${explained.length === 1 ? 'it' : 'each month'}`}><div className="space-y-5 [&>section]:border-b [&>section]:border-[var(--border)] [&>section]:pb-5 [&>section:last-child]:border-0 [&>section:last-child]:pb-0">{explained.map(statementOf)}</div></More></section> : null}
                {periods.length ? <p className="text-xs">Every item comes from a stated rule; correcting entries are prepared for the books, not posted.</p> : null}
                {(c.outputs.resolution?.entries ?? []).filter(e => e.check).map(e => <p key={e.id} className="text-sm">Prepared entry {e.id} of {longDate(e.date)}, {money(s.currency, e.debit.amount)}. {e.check}</p>)}
                {c.outputs.resolution?.entries.length ? <BookedTwice processingId={c.processingId} /> : null}
                <section><h3 className="font-semibold">Unusual bank records and their disposition</h3><p className="mb-3">{c.outputs.anomalyResolution ? `${rep.anomalyCandidates} of ${rep.cash.rows} bank records had a rule finding. ${besideSpending(c.outputs.anomalyResolution.summary, rising.length)}` : `${rep.anomalyCandidates} of ${rep.cash.rows} bank records have a rule finding.`} Findings are reasons to review, never fraud conclusions.</p>{anomalyItems.length ? <Table caption="Every unusual bank record and its disposition" stack={false} numeric={[3]} columns={['Date', 'Counterparty', 'Reference', 'Amount', 'Reason marked', 'Disposition']} rows={anomalyItems.map(item => [item.row.date, item.row.counterparty, item.row.reference, money(s.currency, item.row.signedAmount), item.findings.map(finding => ANOMALY_RULES[finding.ruleId].title).join('; '), item.resolution === 'FLAGGED' ? <NeedsMark key="d">{dispositionOf(item)}</NeedsMark> : `${dispositionOf(item)}${item.resolution === 'CORROBORATED_BY_BOOKS' ? ` (${item.booked?.ledgerRecordIds.join(', ') ?? 'matched'})` : ''}`])} /> : <p className="text-xs text-[var(--muted)]">No bank record was marked by the anomaly rules.</p>}{rising.length ? <><p className="mb-3 mt-4">{spendingSentence(rising, s.currency)}</p><Table caption={high.title} stack={false} numeric={[1, 2, 3]} columns={high.columns} rows={high.rows} /></> : null}</section>
                <section><h3 className="font-semibold">Forecast</h3><p>{rep.forecast.status === 'AVAILABLE' ? `${periodLabel(rep.forecast.period)}: cash in ${money(s.currency, rep.forecast.credits)}, cash out ${outflow(s.currency, rep.forecast.debits)}, net ${money(s.currency, rep.forecast.net)} (${rep.forecast.from === 'CASH_PLAN' ? `from the cash plan${rep.forecast.range ? `, typically off by ${money(s.currency, rep.forecast.range)}` : ''}` : 'average of the last six months, tested on known months'}).` : `Unavailable: ${rep.forecast.detail}`}</p></section>
                <section><h3 className="font-semibold">Verification and processing evidence</h3><p className="mb-3">{c.stages.filter(x => x.decision === 'AUTO_ACCEPTED').length} of {c.stages.length} stages auto-accepted after automated checks; {c.quarantine.length} item{c.quarantine.length === 1 ? '' : 's'} set aside or left for a person.</p><More show={`Show the ${c.stages.length} stages`}><Table caption="Processing stage evidence" stack={false} numeric={[2]} columns={['Stage', 'Decision', 'Checks passed', 'Result']} rows={c.stages.map(stage => [stage.title, stage.decision === 'AUTO_ACCEPTED' ? 'Verified' : stage.decision === 'QUARANTINED' ? 'Quarantined' : 'Unavailable', `${stage.checks.filter(check => check.passed).length} of ${stage.checks.length}`, stageResult(stage)])} /></More></section>
                <section><h3 className="font-semibold">Limitations</h3><p>What these figures are not, and how they were made.</p><More show={`Show all ${rep.limitations.length}`}><ul className="list-disc space-y-1 pl-5 text-xs">{rep.limitations.map(l => <li key={l}>{l}</li>)}</ul></More></section>
                {technical ? <p className="text-xs text-[var(--muted)]">Processing {c.processingId} · {c.version}</p> : null}
            </div>
        </Panel>
    </>;
}

type ReportView = 'verified' | 'ai';
const REPORT_TABS: { id: ReportView; title: string; detail: string }[] = [
    { id: 'verified', title: 'Verified report', detail: 'Figures, evidence and PDF' },
    { id: 'ai', title: 'AI report', detail: 'Management narrative over the same figures' },
];

/** The two reports' tabs. `inside` says which report this copy sits in. */
function ReportTabs({ inside, view, onSelect }: { inside: ReportView; view: ReportView; onSelect: (next: ReportView) => void }) {
    return <nav aria-label="Report type" className="mb-5 print:hidden">
        {/* Two boxes of the same width, joined. */}
        <div className="card inline-grid grid-cols-2 max-sm:grid">
            {REPORT_TABS.map(tab => <button key={tab.id} id={`report-tab-${inside}-${tab.id}`} type="button" aria-pressed={view === tab.id} onClick={() => onSelect(tab.id)} className={`min-h-11 px-4 py-2.5 text-left transition-colors focus-visible:-outline-offset-4 sm:px-5 ${view === tab.id ? 'bg-[var(--ink)] text-[var(--tone-section)] focus-visible:outline-[var(--tone-section)]' : 'text-[var(--muted-strong)] hover:bg-[var(--press-hover)] hover:text-[var(--ink)]'}`}>
                <span className="block text-sm font-semibold">{tab.title}</span>
                <span className="mt-0.5 hidden text-xs sm:block">{tab.detail}</span>
            </button>)}
        </div>
    </nav>;
}

/**
 * One Reports workspace: deterministic evidence and the optional AI-written management narrative share the same run.
 * A report stays mounted once opened and is only hidden, so AI writing in progress (and its quota) survives a look at the
 * other tab. Clearing or replacing the results still unmounts both.
 */
function ReportsWorkspace({ c, initial = 'verified' }: { c: Ready; initial?: ReportView }) {
    const [{ view, opened }, setReport] = useState<{ view: ReportView; opened: ReportView[] }>({ view: initial, opened: [initial] });
    const show = (next: ReportView) => setReport(r => ({ view: next, opened: r.opened.includes(next) ? r.opened : [...r.opened, next] }));
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the legacy URL and copied tab URL are browser navigation state.
        if (new URLSearchParams(window.location.search).get('view') === 'ai') setReport({ view: 'ai', opened: ['ai'] });
    }, []);
    // Each report carries its own copy of the tabs, so keyboard focus moves to the same tab in the report just shown.
    const refocus = useRef(false);
    useEffect(() => { if (refocus.current) { refocus.current = false; document.getElementById(`report-tab-${view}-${view}`)?.focus({ preventScroll: true }); } }, [view]);
    const select = (next: ReportView) => {
        refocus.current = next !== view;
        show(next);
        const url = new URL(window.location.href);
        url.searchParams.delete('print');
        if (next === 'ai') url.searchParams.set('view', 'ai'); else url.searchParams.delete('view');
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    };
    return <>
        {opened.includes('verified') ? <div hidden={view !== 'verified'}><Reports c={c} navigation={<ReportTabs inside="verified" view={view} onSelect={select} />} /></div> : null}
        {opened.includes('ai') ? <div hidden={view !== 'ai'}><AiReport c={c} navigation={<ReportTabs inside="ai" view={view} onSelect={select} />} active={view === 'ai'} /></div> : null}
    </>;
}

const DEMO_LINK: Record<string, string> = { '/transactions': '/transactions', '/anomalies': '/anomalies', '/reconciliation': '/reconciliation', '/forecasting': '/forecasting' };
/** The rule-based answer card (Phase 1); also the fallback under any AI answer that is not accepted. */
function RuleAnswer({ a, href }: { a: QaAnswer; href: (h: string) => string }) {
    return <>
        <header className="flex flex-wrap items-center justify-between gap-2"><p className="text-[var(--muted)]">{a.question}</p><DecisionBadge decision={a.status === 'ANSWERED' ? 'AUTO_ACCEPTED' : a.status === 'REFUSED' ? 'QUARANTINED' : 'UNAVAILABLE'} label={a.status === 'ANSWERED' ? 'Answered from source' : a.status === 'REFUSED' ? 'Refused' : 'Unavailable'} /></header>
        <p className="mt-2 text-base font-semibold">{a.headline}</p><p className="mt-1 leading-relaxed text-[var(--muted-strong)]">{a.interpretation}</p>
        {a.facts.length ? <dl className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{a.facts.filter(f => f.unit !== 'TEXT').map(f => <div key={f.id} className="rounded-xl bg-[var(--surface-subtle)] px-3 py-2 ring-1 ring-inset ring-[var(--edge)]"><dt className="text-xs text-[var(--muted)]">{f.label}</dt><dd className="font-semibold tabular-nums">{f.unit === 'MONEY' ? money(f.currency ?? '', f.value) : f.unit === 'PERCENT' ? `${f.value}%` : f.value}</dd></div>)}</dl> : null}
        {a.evidence.length ? <p className="mt-3 flex flex-wrap gap-3 text-xs">{a.evidence.map(e => <Link key={e.label} href={href(e.href)} className="font-semibold text-[var(--teal-dark)] underline">{e.label}</Link>)}</p> : null}
    </>;
}
type AskItem = { key: number } & ({ kind: 'RULE'; answer: QaAnswer } | { kind: 'AI'; question: string; run: GroundedRun | null; fallback: QaAnswer });
function Ask({ c }: { c: Ready }) {
    const facts = useMemo(() => qaFacts(c), [c]), index = useMemo(() => groundingIndex(c), [c]);
    const [items, setItems] = useState<AskItem[]>([]), [question, setQuestion] = useState(''), [busy, setBusy] = useState(false);
    const [ai, setAi] = useState<QaGatewayStatus>({ available: false }), [mode, setMode] = useState<'RULES' | 'AI'>('RULES'), next = useRef(0);
    // Probe the Q&A route only when the layout gateway already answered (same switch); otherwise nothing is requested.
    const gateway = useDemoProcessing().ai?.available ?? false;
    useEffect(() => { let live = true; if (gateway) qaGatewayStatus().then(s => { if (live) setAi(s); }); return () => { live = false; }; }, [gateway]);
    const { current, chosen } = useModels(), inside = current?.id === GB10_ID || chosen === GB10_ID;
    if (!facts) return <Unavailable title="Questions unavailable" detail="The processing context has no verified facts." />;
    const aiMode = mode === 'AI' && ai.available && !inside && !!index;
    const ask = async (q: string) => {
        if (!q.trim() || q.length > MAX_QUESTION || busy) return;
        const key = next.current++; setQuestion('');
        if (!aiMode) { setItems(list => [{ key, kind: 'RULE' as const, answer: answerQuestion(facts, q) }, ...list].slice(0, 8)); return; }
        setBusy(true);
        setItems(list => [{ key, kind: 'AI' as const, question: q, run: null, fallback: answerQuestion(facts, q) }, ...list].slice(0, 8));
        const run = await askGrounded(index!, q, gatewayQaModel);
        setItems(list => list.map(i => i.key === key && i.kind === 'AI' ? { ...i, run } : i)); setBusy(false);
    };
    // Evidence links point at this demo's pages; the management report lives on Reports here.
    const href = (h: string) => h.includes('#management-report') ? '/reports' : DEMO_LINK[h.split(/[?#]/)[0]] ?? '/data';
    return <>
        <PageHeader eyebrow={resultsEyebrow(c.scope)} title="Finance Q&A" description={aiMode ? 'Ask about these figures. Every number comes from the records; an answer that fails the checks is withheld.' : 'Ask about these figures. A question the records cannot answer is refused, never guessed.'} />
        {aiMode ? <p className="mb-5 rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-soft)] p-4 text-sm leading-relaxed"><strong>AI-assisted ({current?.does === 'ANSWERS' ? current.name : ai.available ? ai.model : ''} on Groq), verified by deterministic checks.</strong> The model chooses which verified queries to run and words the answer; it never types an amount, date or reference. FinGence fills every figure from the records and withholds any answer that fails a check. Sent: {ai.available ? ai.sends : ''}</p>
            : <p className="mb-5 rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-soft)] p-4 text-sm leading-relaxed"><strong>Rule-based source assistant, not live AI.</strong> A fixed set of question types is answered with figures copied from this processing; profit, ratio, advice, fraud and cause questions are refused.{inside && ai.available ? ' Only Groq can answer here with AI, and Qwen4 works for you, so nothing is sent.' : ''}</p>}
        <Panel>
            <div className="space-y-3 p-4 sm:p-5">
                {ai.available && !inside && index ? <div role="group" aria-label="Answer mode" className="flex flex-wrap gap-2">
                    <button type="button" aria-pressed={mode === 'RULES'} className={chip(mode === 'RULES')} onClick={() => setMode('RULES')}>Rule-based</button>
                    <button type="button" aria-pressed={mode === 'AI'} className={chip(mode === 'AI')} onClick={() => setMode('AI')}><Sparkles aria-hidden="true" size={14} />AI-assisted (verified)</button>
                </div> : null}
                <form className="flex flex-col gap-2 sm:flex-row" onSubmit={e => { e.preventDefault(); ask(question); }}><label className="sr-only" htmlFor="demo-question">Question</label><input id="demo-question" className={`${field} min-h-12 min-w-0 flex-1 text-[15px]`} maxLength={MAX_QUESTION} value={question} onChange={e => setQuestion(e.target.value)} placeholder="Ask about this processing, for example: How many transactions were matched?" /><button className={primaryButton} disabled={!question.trim() || busy}><Send aria-hidden="true" size={16} />{busy ? 'Answering…' : 'Ask'}</button></form>
                <div aria-label="Suggested questions" className="flex flex-wrap gap-2"><span className="w-full text-xs font-semibold text-[var(--muted)]">Try asking</span>{(aiMode ? aiSuggestions(c) : suggestions(facts)).map(q => <button key={q} type="button" className="press min-h-10 rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-left text-note font-medium text-[var(--muted-strong)] transition-colors hover:border-[var(--brand-line)] hover:bg-[var(--brand-soft)] hover:text-[var(--ink)] disabled:opacity-50" disabled={busy} onClick={() => ask(q)}>{q}</button>)}</div>
            </div>
        </Panel>
        <section aria-label="Answers" className="mt-4 space-y-3">{items.map(item => <article key={item.key} className="panel-shadow rise-in rounded-2xl card p-4 text-sm sm:p-5">
            {item.kind === 'RULE' ? <RuleAnswer a={item.answer} href={href} />
                : !item.run ? <p className="text-[var(--muted)]" role="status">{item.question} · Answering from the verified records…</p>
                    : <>
                        <GroundedAnswer run={item.run} />
                        {item.run.status !== 'ANSWERED' ? <div className="mt-3 border-t border-[var(--border)] pt-3"><RuleAnswer a={item.fallback} href={href} /></div> : null}
                    </>}
        </article>)}</section>
    </>;
}
/** Suggestions from this processing: its own period wording and its largest money-in counterparty, never a fixed sample name. */
function aiSuggestions(c: Ready) {
    const span = c.scope.months.length > 1 ? 'over these months' : 'this month';
    const top = rankPayees(c.outputs.bankRows, 'IN').payees[0]?.name;
    return [`Who did we pay the most ${span}?`, ...(top ? [`How much did we receive from ${top}?`] : []), 'Which reconciliation items still need review, and what reason was recorded?', 'How much more money came in than went out?'];
}

/** A page of results. Where its figures come from stands at its foot (Today has a foot of its own), so what needs a person comes right after the title. */
export function DemoModule({ view, context }: { view: DemoView; context: Ready }) {
    return <><Page view={view} context={context} />{view === 'today' ? null : <SourceStrip context={context} />}</>;
}
function Page({ view, context }: { view: DemoView; context: Ready }) {
    switch (view) {
        case 'today': return <TodayPage c={context} />;
        case 'transactions': return <Transactions c={context} />;
        case 'reconciliation': return <Reconciliation c={context} />;
        case 'analytics': return <Analytics c={context} />;
        case 'anomalies': return <Anomalies c={context} />;
        case 'forecasting': return <Forecasting c={context} />;
        case 'reports': return <ReportsWorkspace c={context} />;
        case 'ai-report': return <ReportsWorkspace c={context} initial="ai" />;
        case 'ask': return <Ask c={context} />;
    }
}
