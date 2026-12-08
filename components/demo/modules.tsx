'use client';
import GPTSuggestions from '@/components/reconciliation/gpt-suggestions';
import Link from 'next/link';
import { useTechnicalDetail } from '@/components/workspace/context';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ArrowRight, ChartNoAxesCombined, ChevronRight, Download, Flag, MessageSquareText, Printer, ReceiptText, RefreshCw, Search, Send, ShieldCheck, SlidersHorizontal, Sparkles, TrendingUp } from 'lucide-react';
import { LineChart } from '@/components/charts';
import { PageHeader, Panel } from '@/components/ui';
import { RULES, type RuleId } from '@/lib/poc-anomalies/detector';
import { fromCents, toCents } from '@/lib/poc-anomalies/source';
import { cashTotals } from '@/lib/poc-insights/model';
import { reconciliationStatuses, type ReconciliationStatus } from '@/lib/poc-reconciliation/contracts';
import { answerQuestion, suggestions, MAX_QUESTION, type QaAnswer } from '@/lib/poc-finance-qa/answer';
import { qaFacts } from '@/lib/demo/questions';
import { askGrounded, gatewayQaModel, qaGatewayStatus, type GroundedRun, type QaGatewayStatus } from '@/lib/grounded-qa/client';
import { groundingIndex } from '@/lib/grounded-qa/tools';
import { renderedText } from '@/lib/grounded-qa/commentary';
import type { ProcessingContext } from '@/lib/demo/pipeline';
import { GroundedAnswer } from './grounded-answer';
import { AiReport, priorPeriod, reportKind } from '@/components/ai-report/ai-report';
import { ReconciliationStatementPanel } from './reconciliation-statement';
import { ReconciliationOutcomePanel } from './reconciliation-outcome';
import { CATEGORY_LABEL as STATEMENT_LABEL } from '@/lib/poc-reconciliation/statement';
import { AiCommentary } from './commentary';
import { MlChallenger } from './ml-forecast';
import { ClassifiedAnalytics } from './analytics';
import { CashPlanView } from './forecasting';
import { useDemoProcessing } from './context';
import { AtAGlanceCard, CounterpartiesCard, DashboardEditor, LastRunsCard, ReconciliationSummaryCard, useDashboardLayout, type GlanceTile } from './dashboard';
import { ConfidenceCard, CONFIDENCE_DEFINITION } from './confidence';
import { HeadlineBand, NeedsYou, RoutineLine, type NeedsItem } from './signal';
import { processingConfidence } from '@/lib/confidence';
import { attentionCounts, needsYou, openTotal } from '@/lib/demo/attention';
import { settledDifferences } from '@/lib/reconciliation/identify';
import { cardSpans, offered, type CardId, type Layout } from '@/lib/dashboard/layout';
import { DecisionBadge, SourceStrip, Stat, Table, Unavailable, resultsEyebrow, button, chip, field, usesOwnDocuments, money, outflow, periodLabel, primaryButton } from './shared';
import { Waiting } from '@/components/waiting';
import { createManagementReport } from '@/lib/reporting/management-report';
import { renderManagementReportPdf } from '@/lib/reporting/management-report-pdf';

export type DemoView = 'overview' | 'transactions' | 'reconciliation' | 'analytics' | 'anomalies' | 'forecasting' | 'reports' | 'ai-report' | 'ask';
type Ready = ProcessingContext & { scope: NonNullable<ProcessingContext['scope']>; outputs: ProcessingContext['outputs'] & { reconciliation: NonNullable<ProcessingContext['outputs']['reconciliation']>; totals: NonNullable<ProcessingContext['outputs']['totals']>; forecast: NonNullable<ProcessingContext['outputs']['forecast']>; report: NonNullable<ProcessingContext['outputs']['report']> } };
export const isReady = (c: ProcessingContext | null): c is Ready => !!c?.scope && !!c.outputs.reconciliation && !!c.outputs.totals && !!c.outputs.forecast && !!c.outputs.report;

const STATUS_LABEL: Record<ReconciliationStatus, string> = { MATCH_EXACT: 'Exact match', MATCH_DATE_SHIFT: 'Posting-date shift', BANK_ONLY: 'Bank only', LEDGER_ONLY: 'Ledger only', AMOUNT_MISMATCH_REVIEW: 'Amount review', AMBIGUOUS_DUPLICATE_LEDGER: 'Duplicate ambiguity', REFERENCE_MISMATCH_REVIEW: 'Reference review' };
const matched = (s: ReconciliationStatus) => s === 'MATCH_EXACT' || s === 'MATCH_DATE_SHIFT';
const PAGE = 20;
function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
    const pages = Math.max(1, Math.ceil(total / PAGE));
    return <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-xs sm:px-4"><button type="button" className={`${button} min-h-10 px-3`} disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</button><span className="text-center text-[var(--muted-strong)]">Page {page + 1} of {pages} · {total} rows</span><button type="button" className={`${button} min-h-10 px-3`} disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Next</button></div>;
}

/** A signed amount: money in is tinted green and money out stays neutral, so direction reads at a glance; the sign is kept. */
function Amount({ currency, value }: { currency: string; value: string }) {
    return <span className={`whitespace-nowrap font-medium tabular-nums ${value.startsWith('-') ? 'text-[var(--muted-strong)]' : 'text-[var(--good-ink)]'}`}>{money(currency, value)}</span>;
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

type Attention = { tone: 'warn' | 'brand'; title: string; detail: string; href: string };

function Overview({ c, layout: initial }: { c: Ready; layout?: Layout }) {
    const { scope: s, outputs: o } = c, r = o.reconciliation, f = o.forecast.forecast, ar = o.anomalyResolution;
    const checks = c.stages.flatMap(x => x.checks), passedChecks = checks.filter(k => k.passed).length;
    const matchedCount = r.counts.MATCH_EXACT + r.counts.MATCH_DATE_SHIFT, rate = r.results.length ? Math.round((matchedCount / r.results.length) * 100) : 0;
    const days = useMemo(() => dailyCumulative(o.bankRows), [o.bankRows]), months = monthlyTotals(c);
    const counts = attentionCounts(c), flaggedAnomalies = counts.anomalies, unusedDocuments = counts.documents;
    const entries = o.resolution?.totals.entries ?? 0;
    const open = needsYou(c), { count: unexplained, amount: unexplainedAmount } = openTotal(open.filter(x => x.reason === 'UNEXPLAINED')), unidentified = openTotal(open.filter(x => x.reason === 'UNIDENTIFIED'));
    const unexplainedTotal = money(s.currency, unexplainedAmount), unidentifiedTotal = money(s.currency, unidentified.amount);
    const attention: Attention[] = [
        ...(unexplained ? [{ tone: 'warn' as const, title: `${unexplained} reconciliation item${unexplained === 1 ? '' : 's'} not explained`, detail: `${unexplainedTotal} in total. Flagged for your technical team.`, href: '/reconciliation' }] : []),
        ...(unidentified.count ? [{ tone: 'warn' as const, title: `${unidentified.count} bank record${unidentified.count === 1 ? '' : 's'} with no known purpose`, detail: `${unidentifiedTotal} in total. Not in your books, and nothing says what it was for.`, href: '/reconciliation' }] : []),
        ...(flaggedAnomalies ? [{ tone: 'warn' as const, title: `${flaggedAnomalies} unusual bank record${flaggedAnomalies === 1 ? '' : 's'} flagged`, detail: 'Your books could not settle them. Flagged for your technical team, not treated as fact.', href: '/anomalies' }] : []),
        ...(unusedDocuments ? [{ tone: 'warn' as const, title: `${unusedDocuments} document${unusedDocuments === 1 ? '' : 's'} could not be used`, detail: 'See the reason on Data.', href: '/data' }] : []),
        ...(entries ? [{ tone: 'brand' as const, title: `${entries} correcting entr${entries === 1 ? 'y' : 'ies'} prepared for your books`, detail: 'Prepared from stated rules, not posted. Download them on Reconciliation.', href: '/reconciliation' }] : []),
    ];
    const warnings = attention.filter(a => a.tone === 'warn').length;
    // Signal ledger level 1: only what a person must act on, loud and first.
    const confidence = useMemo(() => processingConfidence(c), [c]);
    const needs: NeedsItem[] = [
        ...(flaggedAnomalies ? [{ level: 'attention' as const, count: String(flaggedAnomalies), title: `unusual bank record${flaggedAnomalies === 1 ? '' : 's'} flagged`, detail: 'Your books could not settle them.', href: '/anomalies', verb: 'Review' }] : []),
        ...(confidence.status === 'MEASURED' && confidence.band === 'LOW' ? [{ level: 'attention' as const, count: `${confidence.percent}%`, title: 'Low confidence', detail: 'Do not rely on these figures yet.', href: '#card-confidence', verb: 'See why' }] : []),
        ...(confidence.status === 'INCOMPLETE' ? [{ level: 'attention' as const, title: 'No confidence figure', detail: confidence.reason, href: '#card-confidence', verb: 'See why' }] : []),
        ...(unexplained ? [{ level: 'caution' as const, count: String(unexplained), title: `reconciliation item${unexplained === 1 ? '' : 's'} not explained`, detail: `${unexplainedTotal} in total.`, href: '/reconciliation', verb: 'Review' }] : []),
        ...(unidentified.count ? [{ level: 'caution' as const, count: String(unidentified.count), title: `bank record${unidentified.count === 1 ? '' : 's'} with no known purpose`, detail: `${unidentifiedTotal} in total.`, href: '/reconciliation', verb: 'Review' }] : []),
        ...(unusedDocuments ? [{ level: 'caution' as const, count: String(unusedDocuments), title: `document${unusedDocuments === 1 ? '' : 's'} set aside`, detail: 'See the reason on Data.', href: '/data', verb: 'See why' }] : []),
        ...(confidence.status === 'MEASURED' && confidence.band === 'CHECK' ? [{ level: 'caution' as const, count: `${confidence.percent}%`, title: 'Check advised', detail: 'Most of the money is accounted for. Look at what fell short.', href: '#card-confidence', verb: 'See why' }] : []),
    ];
    // One line per results page, for "Your results at a glance".
    const top = useMemo(() => { const by = new Map<string, { cents: bigint; n: number }>(); for (const row of o.bankRows) { const t = by.get(row.counterparty) ?? { cents: 0n, n: 0 }, v = toCents(row.signedAmount); by.set(row.counterparty, { cents: t.cents + (v < 0n ? -v : v), n: t.n + 1 }); } return [...by.entries()].sort((a, b) => (b[1].cents > a[1].cents ? 1 : b[1].cents < a[1].cents ? -1 : a[0].localeCompare(b[0])))[0] ?? null; }, [o.bankRows]);
    const tiles: GlanceTile[] = [
        { href: '/transactions', label: 'Transactions', icon: <ReceiptText aria-hidden="true" size={14} />, value: `${o.totals.rows} bank records`, detail: `${o.ledger?.rows.length ?? 0} ledger entries · ${o.totals.creditRows} in, ${o.totals.debitRows} out` },
        { href: '/reconciliation', label: 'Reconciliation', icon: <RefreshCw aria-hidden="true" size={14} />, value: `${rate}% matched automatically`, detail: [
            ...(unexplained ? [`${unexplainedTotal} not explained (${unexplained} item${unexplained === 1 ? '' : 's'})`] : []),
            ...(unidentified.count ? [`${unidentifiedTotal} with no known purpose (${unidentified.count} record${unidentified.count === 1 ? '' : 's'})`] : []),
            // A month only one document covers is never reconciled: say so, and never claim everything was explained.
            ...(o.notReconciled.length ? [`Not reconciled: ${o.notReconciled.map(n => `${periodLabel(n.period)} (${n.side === 'BANK' ? 'bank statement only' : 'books only'})`).join(', ')}`] : []),
        ].join(' · ') || 'Every difference matched or explained' },
        { href: '/analytics', label: 'Analytics', icon: <ChartNoAxesCombined aria-hidden="true" size={14} />, value: top ? top[0] : 'No counterparties', detail: top ? `Largest counterparty · ${money(s.currency, fromCents(top[1].cents))} across ${top[1].n} record${top[1].n === 1 ? '' : 's'}` : 'No bank records' },
        { href: '/anomalies', label: 'Anomalies', icon: <AlertTriangle aria-hidden="true" size={14} />, value: flaggedAnomalies ? `${flaggedAnomalies} flagged` : 'None flagged', detail: ar ? `${ar.corroborated} unusual record${ar.corroborated === 1 ? '' : 's'} confirmed by your books` : `${o.anomalies.length} rule-based candidates` },
        { href: '/forecasting', label: 'Forecasting', icon: <TrendingUp aria-hidden="true" size={14} />, value: f.status === 'AVAILABLE' ? money(s.currency, f.net) : 'Not available yet', detail: f.status === 'AVAILABLE' ? `Expected net, ${periodLabel(f.period)}` : 'Needs seven months of bank history' },
        { href: '/ask', label: 'Finance Q&A', icon: <MessageSquareText aria-hidden="true" size={14} />, value: 'Ask a question', detail: 'Answers come only from these figures' },
    ];
    const dashboard = useDashboardLayout(initial);
    const [draft, setDraft] = useState<Layout | null>(null), [saving, setSaving] = useState(false), [error, setError] = useState<string | null>(null), [status, setStatus] = useState('');
    const customise = useRef<HTMLButtonElement>(null), editing = draft !== null, shown = draft ?? dashboard.layout;
    const close = () => { setDraft(null); setError(null); requestAnimationFrame(() => customise.current?.focus()); };
    const done = async () => {
        if (!draft) return;
        setSaving(true); setError(null);
        const failed = await dashboard.save(draft);
        setSaving(false);
        if (failed) { setError(failed); return; }
        setStatus(dashboard.where === 'workspace' ? 'Layout saved. It follows you on any device.' : 'Layout saved in this browser.');
        close();
    };
    const cards: Record<CardId, ReactNode> = {
        figures: <HeadlineBand
            figures={[
                { label: 'Cash in', value: money(s.currency, o.totals.credits), detail: `${o.totals.creditRows} bank receipts` },
                { label: 'Cash out', value: outflow(s.currency, o.totals.debits), detail: `${o.totals.debitRows} bank payments` },
                { label: 'Net movement', value: money(s.currency, o.totals.net), detail: 'Cash in minus cash out' },
            ]}
            reconciled={{ label: 'Reconciled automatically', percent: rate, detail: `${matchedCount} of ${r.results.length} records matched${o.resolution ? ` · ${settledDifferences(o.resolution)} differences resolved` : ''}` }}
            report={{ href: '/reports?print=1', detail: `The ${periodLabel(s.period)} report is ready${warnings ? `, with the ${warnings} open item${warnings === 1 ? '' : 's'} marked` : ''}.` }} />,
        'cash-chart': months.length > 1
            ? <Panel className="h-full" title="Cash in and out by month" eyebrow={o.history.accepted ? 'Verified bank history' : 'Statement months'} action={<Link href="/analytics" className="text-xs font-semibold text-[var(--brand-ink)] underline decoration-[var(--brand-line)] underline-offset-2">Analytics</Link>}>
                <div className="p-3 sm:p-4"><LineChart ariaLabel="Monthly bank cash in and cash out" labels={months.map(m => m.p.slice(2))} series={[{ label: 'Cash in', color: 'var(--chart-in)', values: months.map(m => Number(m.credits)) }, { label: 'Cash out', color: 'var(--chart-out)', values: months.map(m => -Number(m.debits)) }]} /></div>
            </Panel>
            : <Panel className="h-full" title={`Cash position through ${periodLabel(s.period)}`} eyebrow="Running net movement, by day" action={<Link href="/analytics" className="text-xs font-semibold text-[var(--brand-ink)] underline decoration-[var(--brand-line)] underline-offset-2">Analytics</Link>}>
                <div className="p-3 sm:p-4"><LineChart ariaLabel={`Running net bank movement by day in ${periodLabel(s.period)}`} labels={days.map(x => s.months.length > 1 ? x.d.slice(5) : x.d.slice(8))} series={[{ label: 'Running net movement', color: 'var(--chart-in)', values: days.map(x => x.v), fill: true }]} /></div>
            </Panel>,
        flagged: <Panel className="h-full" title={warnings ? 'Flagged by FinGence' : 'Nothing flagged'} eyebrow={warnings ? `${warnings} to know about` : 'All clear'}>
            {attention.length ? <ul className="divide-y divide-[var(--border)]">{attention.map(a => <li key={a.title}><Link href={a.href} className="group flex min-h-16 items-start gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-subtle)] sm:px-5">
                <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg ${a.tone === 'warn' ? 'bg-[var(--warn-soft)] text-[var(--warn)]' : 'bg-[var(--brand-soft)] text-[var(--brand)]'}`}>{a.tone === 'warn' ? <Flag aria-hidden="true" size={16} /> : <ReceiptText aria-hidden="true" size={16} />}</span>
                <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{a.title}</span><span className="block text-xs leading-relaxed text-[var(--muted)]">{a.detail}</span></span>
                <ChevronRight aria-hidden="true" size={16} className="mt-1 shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-0.5" />
            </Link></li>)}</ul> : null}
            {warnings ? null : <p className="flex items-start gap-2.5 px-4 py-3.5 text-sm text-[var(--muted-strong)] sm:px-5"><ShieldCheck aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-[var(--good)]" />FinGence explained every difference with a stated rule. Nothing was sent to your technical team.</p>}
        </Panel>,
        forecast: <Stat tone="plain" label="Next month, expected net" value={f.status === 'AVAILABLE' ? money(s.currency, f.net) : 'Not available yet'} detail={f.status === 'AVAILABLE' ? `${periodLabel(f.period)} · average of the last six months` : f.detail} />,
        checks: <details className="group rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-panel)]">
            <summary className="flex min-h-12 cursor-pointer items-center gap-2.5 px-4 py-3 text-sm sm:px-5">
                <ChevronRight aria-hidden="true" size={16} className="disclosure-chevron shrink-0 text-[var(--muted)] transition-transform" />
                <ShieldCheck aria-hidden="true" size={17} className="shrink-0 text-[var(--good)]" />
                <span className="font-semibold">How FinGence checked these figures</span>
                <span className="ml-auto text-xs text-[var(--muted)] tabular-nums">{passedChecks} of {checks.length} checks passed</span>
            </summary>
            <div className="space-y-3 border-t border-[var(--border)] p-4 text-sm sm:p-5">
                <p className="text-[var(--muted-strong)]">{c.stages.filter(x => x.decision === 'AUTO_ACCEPTED').length} of {c.stages.length} stages passed their automated checks. No manual approval was needed; anything FinGence could not explain is flagged, never treated as fact.</p>
                <ol className="grid gap-1.5 sm:grid-cols-2">{c.stages.map((x, i) => <li key={x.id} className="flex min-w-0 items-center gap-3 rounded-xl bg-[var(--surface-subtle)] px-3 py-2 ring-1 ring-inset ring-[var(--border)]"><span className="w-4 text-xs font-semibold text-[var(--muted)] tabular-nums">{i + 1}</span><span className="min-w-0 flex-1 text-[13px] font-medium">{x.title}</span><DecisionBadge decision={x.decision} label={x.decision === 'AUTO_ACCEPTED' ? 'Verified' : undefined} /></li>)}</ol>
            </div>
        </details>,
        counterparties: <CounterpartiesCard currency={s.currency} rows={o.bankRows} />,
        'reconciliation-summary': <ReconciliationSummaryCard currency={s.currency} counts={r.counts} records={r.results.length} resolution={o.resolution} />,
        'last-runs': <LastRunsCard />,
        // High confidence is routine, so it steps back to one line; anything lower keeps the full card (and is listed under Needs you).
        confidence: confidence.status === 'MEASURED' && confidence.band === 'HIGH'
            ? <RoutineLine label="Processing confidence" items={[<>Processing confidence <b className="font-semibold text-[var(--ink)]">{confidence.percent}%</b> High confidence</>, `${passedChecks} of ${checks.length} checks passed`, ...(unusedDocuments ? [] : ['No documents set aside'])]}
                more={<details className="group text-[14px]"><summary className="flex min-h-11 cursor-pointer items-center font-semibold text-[var(--brand-ink)]">How is this measured?</summary><p className="max-w-md pb-2 text-[var(--muted-strong)]">{CONFIDENCE_DEFINITION}</p></details>} />
            : <ConfidenceCard context={c} className="shadow-[var(--shadow-panel)]" />,
        'at-a-glance': <AtAGlanceCard tiles={tiles} report={{ detail: `Management summary for ${s.businessName}, ${periodLabel(s.period)}: every figure, the reconciliation statement, flagged items and the processing confidence.` }} />,
    };
    const visible = offered(shown, dashboard.admin).filter(x => x.visible), spans = cardSpans(visible.map(x => x.id));
    return <>
        <PageHeader eyebrow={`Overview · ${periodLabel(s.period)}`} title={s.businessName} description={`Cash movement and reconciliation for ${periodLabel(s.period)}, in ${s.currency}.`}
            actions={editing ? null : <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:justify-end">
                <p role="status" className="text-xs text-[var(--muted)]">{dashboard.failed ? <>Your saved layout could not be loaded, so the default is shown. <button type="button" className="inline-flex min-h-10 items-center font-semibold text-[var(--brand-ink)] underline decoration-[var(--brand-line)] underline-offset-2" onClick={dashboard.retry}>Try again</button></> : status}</p>
                <button ref={customise} type="button" className={button} disabled={!dashboard.ready || dashboard.failed} onClick={() => { setStatus(''); setDraft(dashboard.layout); }}><SlidersHorizontal aria-hidden="true" size={16} />Customise dashboard</button>
            </div>} />
        <SourceStrip context={c} />
        {editing ? null : <NeedsYou items={needs} />}
        {editing ? <DashboardEditor draft={draft} admin={dashboard.admin} where={dashboard.where} saving={saving} error={error} onChange={update => { if (!saving) setDraft(d => d && update(d)); }} onDone={() => void done()} onCancel={close} /> : null}
        {!dashboard.ready ? <Waiting what="Loading your dashboard" shape="cards" count={6} />
            : visible.length ? <div className="grid min-w-0 gap-5 xl:grid-cols-3">{visible.map((x, i) => <div key={x.id} id={`card-${x.id}`} data-card={x.id} className={`grid min-w-0 scroll-mt-20 ${spans[i]}`}>{cards[x.id]}</div>)}</div>
            : <p className="rounded-2xl border border-dashed border-[var(--border-strong)] px-4 py-8 text-center text-sm text-[var(--muted-strong)]">Every card is hidden. Use Customise dashboard to show them again.</p>}
        <p className="mt-4 text-xs text-[var(--muted)]">Bank cash movement is not revenue, expenses or profit. No accounting classification is inferred from bank receipts or payments.</p>
    </>;
}

function Transactions({ c }: { c: Ready }) {
    const [tab, setTab] = useState<'bank' | 'ledger'>('bank'), [search, setSearch] = useState(''), [direction, setDirection] = useState(''), [page, setPage] = useState(0);
    const q = search.trim().toLowerCase(), s = c.scope;
    const bank = c.outputs.bankRows.filter(r => (!direction || r.direction === direction) && (!q || [r.rowId, r.description, r.counterparty, r.reference].some(v => v.toLowerCase().includes(q))));
    const ledger = (c.outputs.ledger?.rows ?? []).filter(r => (!direction || (direction === 'Credit') === !r.signedCents.startsWith('-')) && (!q || [r.recordId, r.description, r.reference].some(v => v.toLowerCase().includes(q))));
    const totals = cashTotals(bank), rows = tab === 'bank' ? bank.length : ledger.length;
    return <>
        <PageHeader eyebrow={resultsEyebrow(s)} title="Transactions" description="Every bank and ledger record FinGence read and checked." />
        <SourceStrip context={c} />
        <div className="mb-5 grid gap-3 sm:grid-cols-3"><Stat tone="brand" label="Cash in" value={money(s.currency, totals.credits)} detail={`${totals.creditRows} bank receipts shown`} /><Stat tone="plain" label="Cash out" value={outflow(s.currency, totals.debits)} detail={`${totals.debitRows} bank payments shown`} /><Stat tone="brand" label="Net movement" value={money(s.currency, totals.net)} detail={`${totals.rows} of ${c.outputs.bankRows.length} bank records`} /></div>
        <Panel>
            <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4 lg:flex-row lg:items-end">
                <div role="tablist" aria-label="Document" className="flex gap-2">{(['bank', 'ledger'] as const).map(t => <button key={t} type="button" role="tab" aria-selected={tab === t} className={chip(tab === t)} onClick={() => { setTab(t); setPage(0); }}>{t === 'bank' ? 'Bank statement' : 'General ledger'}</button>)}</div>
                <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <label className="relative grid min-w-0 gap-1 text-xs font-medium text-[var(--muted-strong)]"><span className="sr-only sm:not-sr-only">Search</span><Search aria-hidden="true" size={16} className="pointer-events-none absolute bottom-3.5 left-3 text-[var(--muted)]" /><input className={`${field} pl-9`} value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} placeholder="ID, description, counterparty or reference" /></label>
                    <label className="grid gap-1 text-xs font-medium text-[var(--muted-strong)]"><span className="sr-only sm:not-sr-only">Direction</span><select className={`${field} w-auto pr-8`} value={direction} onChange={e => { setDirection(e.target.value); setPage(0); }}><option value="">All</option><option value="Credit">Cash in</option><option value="Debit">Cash out</option></select></label>
                </div>
            </div>
            {tab === 'bank' ? <Table caption="Bank statement records" numeric={[4]} columns={['Date', 'Record', 'Description', 'Counterparty', 'Signed amount']} rows={bank.slice(page * PAGE, page * PAGE + PAGE).map(r => [r.date, <span key="i" className="whitespace-nowrap text-xs">{r.rowId}</span>, <span key="d" className="text-xs">{r.description}</span>, r.counterparty, <Amount key="a" currency={r.currency} value={r.signedAmount} />])} />
                : <Table caption="General ledger cash entries" numeric={[4]} columns={['Posting date', 'Entry', 'Memo', 'Reference', 'Signed amount']} rows={ledger.slice(page * PAGE, page * PAGE + PAGE).map(r => [r.date, <span key="i" className="whitespace-nowrap text-xs">{r.recordId}</span>, <span key="d" className="text-xs">{r.description}</span>, <span key="r" className="text-xs">{r.reference}</span>, <Amount key="a" currency={r.currency} value={fromCents(BigInt(r.signedCents))} />])} />}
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
    const statement = multi ? periods[month]?.statement : c.outputs.statement ?? periods[0]?.statement;
    // Saved GPT matching suggestions (#121) are not switched on for hosted use yet, so the panel would only say
    // "unavailable". Admins and Superadmins see it; Finance users see Reconciliation without it.
    const technical = useTechnicalDetail(), records = needsYou(c), unexplained = openTotal(records.filter(x => x.reconciliation === 'UNEXPLAINED')), unidentified = openTotal(records.filter(x => x.reconciliation === 'UNIDENTIFIED'));
    return <>
        <PageHeader eyebrow={resultsEyebrow(s)} title="Reconciliation" description="Your bank statement matched against your books, with every difference explained or flagged." />
        <SourceStrip context={c} />
        <NeedsYou items={[
            ...(unexplained.count ? [{ level: 'caution' as const, count: String(unexplained.count), title: `difference${unexplained.count === 1 ? '' : 's'} not explained`, detail: `${money(s.currency, unexplained.amount)} in total. Flagged for your technical team.`, href: '#reconciliation-outcome', verb: 'See them' }] : []),
            ...(unidentified.count ? [{ level: 'caution' as const, count: String(unidentified.count), title: `bank record${unidentified.count === 1 ? '' : 's'} with no known purpose`, detail: `${money(s.currency, unidentified.amount)} in total. Find the invoice or receipt.`, href: '#reconciliation-outcome', verb: unidentified.count === 1 ? 'See it' : 'See them' }] : []),
            ...(c.outputs.notReconciled.length ? [{ level: 'caution' as const, count: String(c.outputs.notReconciled.length), title: `month${c.outputs.notReconciled.length === 1 ? '' : 's'} not reconciled`, detail: 'Only one document covers it, so nothing could be matched.', href: '#not-reconciled', verb: 'See why' }] : []),
        ]} />
        <div className="mb-5"><HeadlineBand
            figures={[
                { label: 'Bank cash movement', value: money(s.currency, r.cashMovement.bank), detail: multi ? `${periods.length} reconciled months` : 'From your bank statement' },
                { label: 'Ledger cash movement', value: money(s.currency, r.cashMovement.ledger), detail: 'From your books' },
                { label: 'Bank − ledger difference', value: money(s.currency, r.cashMovement.signedDifference), detail: periods.every(p => p.statement.explained) ? 'Explained by the reconciling items below' : 'Cause is not inferred' },
            ]}
            reconciled={{ label: 'Reconciled automatically', percent: r.results.length ? Math.round(((r.counts.MATCH_EXACT + r.counts.MATCH_DATE_SHIFT) / r.results.length) * 100) : 0, detail: `${r.counts.MATCH_EXACT + r.counts.MATCH_DATE_SHIFT} of ${r.results.length} records matched` }} /></div>
        {c.outputs.resolution ? <div id="reconciliation-outcome" className="mb-5 scroll-mt-20"><ReconciliationOutcomePanel outcome={c.outputs.resolution} /></div> : null}
        {c.outputs.notReconciled.length ? <p id="not-reconciled" className="mb-5 scroll-mt-20 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">Not reconciled, because only one document covers {c.outputs.notReconciled.length === 1 ? 'this month' : 'these months'}: {c.outputs.notReconciled.map(n => `${periodLabel(n.period)} (${n.side === 'BANK' ? 'bank statement only' : 'books only'}, ${n.records} records)`).join('; ')}. These records are shown, never matched against nothing.</p> : null}
        {multi ? <div role="tablist" aria-label="Statement month" className="mb-3 flex flex-wrap items-center gap-2"><span className="mr-1 text-xs font-semibold text-[var(--muted)]">Statement for</span>{periods.map((p, i) => <button key={p.period} type="button" role="tab" aria-selected={month === i} className={chip(month === i)} onClick={() => setMonth(i)}>{periodLabel(p.period)}</button>)}</div> : null}
        {statement ? <div className="mb-5"><ReconciliationStatementPanel statement={statement} /></div> : null}
        {c.job ? <GPTSuggestions batchId={c.job.id} websiteJob /> : technical ? <GPTSuggestions batchId={c.processingId} /> : null}
        <h2 className="mb-3 mt-7 text-lg font-semibold tracking-[-0.02em]">Every record, matched</h2>
        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">{reconciliationStatuses.map(k => <button key={k} type="button" aria-pressed={filter === k} onClick={() => { setFilter(k); setPage(0); setOpen(null); }} className={`min-h-11 rounded-xl border p-3 text-left transition-colors ${filter === k ? 'border-[var(--brand)] bg-[var(--brand-soft)] shadow-[inset_0_0_0_1px_var(--brand)]' : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--brand-line)]'} ${r.counts[k] ? '' : 'opacity-60'}`}><span className="block text-xs text-[var(--muted-strong)]">{STATUS_LABEL[k]}</span><span className="text-xl font-semibold tabular-nums">{r.counts[k]}</span></button>)}</div>
        <div className="mb-3 flex flex-wrap gap-2">{([['EXCEPTIONS', 'Matcher exceptions'], ['ALL', 'All outcomes']] as const).map(([k, label]) => <button key={k} type="button" className={chip(filter === k)} onClick={() => { setFilter(k); setPage(0); setOpen(null); }}>{label}</button>)}</div>
        <Panel>
            <Table caption="Reconciliation outcomes" columns={[...(multi ? ['Month'] : []), 'Outcome', 'Bank record', 'Ledger record(s)', 'Reason', 'Evidence']} rows={visible.slice(page * PAGE, page * PAGE + PAGE).map((x, i) => [
                ...(multi ? [<span key="m" className="whitespace-nowrap text-xs">{x.period}</span>] : []),
                <DecisionBadge key="s" decision={matched(x.status) ? 'AUTO_ACCEPTED' : 'QUARANTINED'} label={STATUS_LABEL[x.status]} />, <span key="b" className="whitespace-nowrap text-xs">{x.bankRecordId ?? '—'}</span>, <span key="l" className="text-xs">{x.ledgerRecordIds.length ? x.ledgerRecordIds.map(id => <span key={id} className="block whitespace-nowrap">{id}</span>) : '—'}</span>, <span key="r" className="text-xs">{x.reason}</span>,
                <button key="e" type="button" className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[var(--brand-ink)] hover:bg-[var(--brand-soft)]" onClick={() => setOpen(page * PAGE + i)}>Inspect<ArrowRight aria-hidden="true" size={13} /></button>])} />
            <Pager page={page} total={visible.length} onPage={p => { setPage(p); setOpen(null); }} />
        </Panel>
        {chosen ? <div className="mt-4"><Panel title={`${STATUS_LABEL[chosen.status]} · source evidence`}><div className="grid gap-3 p-4 md:grid-cols-2">{(['bank', 'ledger'] as const).map(kind => <section key={kind} className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3"><h3 className="text-sm font-semibold">{kind === 'bank' ? 'Bank statement' : 'General ledger'}</h3>
            {(kind === 'bank' ? chosen.bankEvidenceIds : chosen.ledgerEvidenceIds).filter(id => /:(BankTransactionID|LedgerEntryID|ValueDate|PostingDate|BankReference|LedgerReference|SignedCashMovementMYR|BankDescription|LedgerMemo)$/.test(id)).map(id => { const e = r.evidence[id]; return <p key={id} className="mt-2 break-all text-xs"><strong>CSV record {e.row} · {e.field}</strong>: {e.literal}</p>; })}
            {!(kind === 'bank' ? chosen.bankEvidenceIds : chosen.ledgerEvidenceIds).length ? <p className="mt-2 text-xs text-[var(--muted)]">No record on this side.</p> : null}</section>)}</div></Panel></div> : null}
        <p className="mt-4 text-xs text-[var(--muted)]">{multi ? 'Each calendar month is matched separately; timing differences are then linked across months. ' : ''}Matcher rule: a unique reference with equal signed cents within two days matches; every other record is an exception, which the reconciliation layer then resolves by the rules shown above. The matcher outcomes in this table are never changed.</p>
    </>;
}

function Analytics({ c }: { c: Ready }) {
    const s = c.scope, o = c.outputs, days = useMemo(() => dailyCumulative(o.bankRows), [o.bankRows]);
    const months = monthlyTotals(c), multi = s.months.length > 1;
    const parties = useMemo(() => { const map = new Map<string, { in: bigint; out: bigint; n: number }>(); for (const r of o.bankRows) { const e = map.get(r.counterparty) ?? { in: 0n, out: 0n, n: 0 }; const v = toCents(r.signedAmount); if (v >= 0n) e.in += v; else e.out += v; e.n++; map.set(r.counterparty, e); } return [...map.entries()].sort((a, b) => Number((b[1].in - b[1].out) - (a[1].in - a[1].out))).slice(0, 8); }, [o.bankRows]);
    const k = o.classification, classified = !!k && k.booksHaveCategories && k.checks.every(x => x.passed);
    const counterparties = <div className="mt-5"><Panel title="Largest counterparties" eyebrow={multi ? 'Statement period' : 'Statement month'}><Table caption="Counterparties" numeric={[1, 2, 3]} columns={['Counterparty', 'Records', 'Cash in', 'Cash out']} rows={parties.map(([name, e]) => { const total = Number(e.in - e.out) || 1; return [<span key="n" className="grid gap-1.5"><span>{name}{classified ? <span className="ml-2 text-xs text-[var(--muted)]">{categoryOf(k!, name)}</span> : null}</span><span aria-hidden="true" className="flex h-1.5 w-full max-w-56 overflow-hidden rounded-full bg-[var(--surface-sunken)]"><span className="bg-[var(--chart-in)]" style={{ width: `${(Number(e.in) / total) * 100}%` }} /><span className="bg-[var(--chart-out)]" style={{ width: `${(Number(-e.out) / total) * 100}%` }} /></span></span>, e.n, <span key="i" className="whitespace-nowrap tabular-nums">{money(s.currency, fromCents(e.in))}</span>, <span key="o" className="whitespace-nowrap tabular-nums">{outflow(s.currency, fromCents(e.out))}</span>]; })} /></Panel></div>;
    if (classified) return <><ClassifiedAnalytics c={c} k={k!} />{counterparties}</>;
    return <>
        <PageHeader eyebrow={resultsEyebrow(s)} title="Analytics" description="Where cash came from and went, from the checked bank records." />
        <SourceStrip context={c} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Stat tone="brand" label="Cash in" value={money(s.currency, o.totals.credits)} detail={`${o.totals.creditRows} bank receipts`} /><Stat tone="plain" label="Cash out" value={outflow(s.currency, o.totals.debits)} detail={`${o.totals.debitRows} bank payments`} /><Stat tone="brand" label="Net movement" value={money(s.currency, o.totals.net)} /><Stat label="Observed months" value={String(o.history.accepted ? o.history.months.length : s.months.length)} detail={o.history.accepted ? `${o.history.months[0]} to ${o.history.months.at(-1)}` : multi ? `${s.months[0]} to ${s.months.at(-1)}` : 'Statement month only'} /></div>
        <div className="mt-5 grid min-w-0 gap-5 xl:grid-cols-2">
            <Panel title={`Cash position through ${periodLabel(s.period)}`} eyebrow="Running net movement, by day"><div className="p-3 sm:p-4"><LineChart ariaLabel={`Cumulative net bank movement by day in ${periodLabel(s.period)}`} labels={days.map(x => multi ? x.d.slice(5) : x.d.slice(8))} series={[{ label: 'Running net movement', color: 'var(--chart-in)', values: days.map(x => x.v), fill: true }]} formatValue={v => `${Math.round(v / 1000)}K`} /></div></Panel>
            {months.length ? <Panel title="Cash in and out by month" eyebrow={o.history.accepted ? 'Verified history' : 'Statement months'}><div className="p-3"><LineChart ariaLabel="Monthly cash in, cash out and net" labels={months.map(m => m.p.slice(2))} series={[{ label: 'Cash in', color: 'var(--chart-in)', values: months.map(m => Number(m.credits)) }, { label: 'Cash out', color: 'var(--chart-out)', values: months.map(m => -Number(m.debits)) }, { label: 'Net', color: 'var(--chart-net)', values: months.map(m => Number(m.net)), dashed: true }]} /></div></Panel>
                : <Unavailable title="No monthly trend yet" detail="Only the statement month is available. Add a bank history file on Data to see month-by-month cash." action={{ href: '/data', label: 'Open Data' }} />}
        </div>
        {counterparties}
        <p className="mt-4 text-xs text-[var(--muted)]">Receipts and payments are bank cash directions, not revenue or expenses; no ratios or profitability are derived without an accounting classification. {k && !k.booksHaveCategories ? 'Your books carry no category column, so cash is shown by payee only.' : ''}</p>
    </>;
}

/** The categories the books give a payee's records this period, joined when there are several. */
function categoryOf(k: NonNullable<Ready['outputs']['classification']>, payee: string) {
    return [...new Set(k.rows.filter(r => r.counterparty === payee).map(r => r.category))].join(', ');
}

function Anomalies({ c }: { c: Ready }) {
    const list = c.outputs.anomalies, ids = Object.keys(RULES) as RuleId[], ar = c.outputs.anomalyResolution;
    const resolved = ar?.items ?? list.map(x => ({ ...x, resolution: 'FLAGGED' as const, summary: x.findings.map(f => f.rationale).join(' '), rule: '', booked: null }));
    const abs = (v: string) => { const n = toCents(v); return n < 0n ? -n : n; };
    // Signal ledger: what needs a person first, most serious and largest at the top; what the books settled steps back.
    const flagged = resolved.filter(x => x.resolution === 'FLAGGED').sort((a, b) => a.severity !== b.severity ? (a.severity === 'HIGH' ? -1 : 1) : abs(b.row.signedAmount) > abs(a.row.signedAmount) ? 1 : abs(b.row.signedAmount) < abs(a.row.signedAmount) ? -1 : 0);
    const cleared = resolved.filter(x => x.resolution === 'CORROBORATED_BY_BOOKS');
    const atStake = flagged.reduce((t, x) => t + abs(x.row.signedAmount), 0n);
    const findings = (x: typeof resolved[number]) => <details className="mt-2 text-[13px] text-[var(--muted)]"><summary className="inline-flex min-h-10 cursor-pointer items-center gap-1 font-semibold text-[var(--brand-ink)]"><ChevronRight aria-hidden="true" size={14} className="disclosure-chevron transition-transform" />Rule findings</summary><p className="mt-1">{x.row.counterparty} · {x.row.description} · <span className="break-all">{x.row.rowId}</span></p><ul className="mt-1 space-y-1">{x.findings.map(f => <li key={f.ruleId}><strong>{RULES[f.ruleId].title}:</strong> {f.rationale}</li>)}</ul>{x.rule ? <p className="mt-1">Resolution rule: {x.rule}</p> : null}</details>;
    return <>
        <PageHeader eyebrow={resultsEyebrow(c.scope)} title="Anomalies" description="Unusual bank records, each checked against your books. A finding is never a fraud conclusion."
            actions={flagged.length ? <div className="sm:text-right"><p className="text-[14px] font-semibold text-[var(--muted-strong)]">Money at stake</p><p className="text-[28px] font-extrabold leading-tight tracking-[-0.03em] text-[var(--bad-ink)] tabular-nums sm:text-[34px]">{money(c.scope.currency, fromCents(atStake))}</p></div> : null} />
        <SourceStrip context={c} />
        <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-5">
                {flagged.length ? <section aria-labelledby="anomalies-flagged">
                    <h2 id="anomalies-flagged" className="level-label mb-2.5 text-[var(--bad-ink)]">Needs you · {flagged.length} flagged</h2>
                    <ol className="space-y-3">{flagged.map((x, i) => <li key={x.row.rowId} className={`rise-in rounded-[20px] bg-[var(--surface)] p-4 sm:p-5 ${x.severity === 'HIGH' ? 'shadow-[0_0_0_2px_var(--attention),0_18px_36px_-22px_rgb(196_42_74/0.6)]' : 'shadow-[0_0_0_1.5px_var(--caution),var(--shadow-panel)]'}`} style={{ animationDelay: `${i * 50}ms` }}>
                        <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                            <span className={`inline-flex min-h-7 shrink-0 items-center rounded-full px-3 text-[12px] font-extrabold uppercase tracking-[0.06em] text-[var(--on-solid)] ${x.severity === 'HIGH' ? 'bg-[var(--attention)]' : 'bg-[var(--caution)]'}`}>{x.severity === 'HIGH' ? 'High' : 'Medium'}</span>
                            <div className="min-w-0 flex-[1_1_16rem]"><p className="text-[17px] font-bold leading-snug">{x.row.counterparty}</p><p className="text-[14px] text-[var(--muted-strong)]">{x.row.date}</p></div>
                            <p className="ml-auto text-[24px] font-extrabold tracking-[-0.03em] tabular-nums sm:text-[28px]">{money(x.row.currency, x.row.signedAmount)}</p>
                        </div>
                        <p className="mt-2 text-[15px] leading-relaxed text-[var(--muted-strong)]">{x.summary}</p>
                        {findings(x)}
                    </li>)}</ol>
                </section> : <RoutineLine label="Nothing flagged" items={[ar ? ar.summary : 'No rule produced a candidate for these records.']} />}
                {resolved.length ? <RoutineLine label="Already settled" items={[`${list.length} of ${c.outputs.bankRows.length} records looked unusual`, `${cleared.length} confirmed by your books, no action needed`]} /> : null}
                {cleared.length ? <details className="-mt-3 text-[14px]"><summary className="flex min-h-11 cursor-pointer items-center font-semibold text-[var(--brand-ink)]">Show the {cleared.length} settled</summary>
                        <ul className="mb-2 divide-y divide-[var(--border)] rounded-xl bg-[var(--surface)] ring-1 ring-inset ring-[var(--border)]">{cleared.map(x => <li key={x.row.rowId} className="px-3 py-2.5"><p className="flex flex-wrap justify-between gap-2 text-[var(--ink)]"><span>{x.row.date} · {x.row.counterparty}</span><span className="tabular-nums">{money(x.row.currency, x.row.signedAmount)}</span></p><p className="text-[13px] text-[var(--muted)]">{x.summary}</p>{findings(x)}</li>)}</ul>
                    </details> : null}
            </div>
            <Panel title="Rules" eyebrow="How candidates are found"><ul className="space-y-3 p-4 text-xs sm:p-5">{ids.map(id => <li key={id}><p className="font-semibold">{RULES[id].title} · {list.filter(x => x.findings.some(f => f.ruleId === id)).length}</p><p className="text-[var(--muted)]">{RULES[id].basis}</p></li>)}{ar ? <li className="border-t border-[var(--border)] pt-3"><p className="font-semibold">How a finding is resolved</p><ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--muted)]">{ar.rules.slice(1).map(r => <li key={r}>{r}</li>)}</ul></li> : null}</ul></Panel>
        </div>
    </>;
}

function Forecasting({ c }: { c: Ready }) {
    const s = c.scope, bf = c.outputs.forecast, f = bf.forecast, plan = c.outputs.cashPlan;
    if (plan?.status === 'AVAILABLE') return <CashPlanView c={c} plan={plan} technical={<>
        {f.status === 'AVAILABLE' ? <details className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm sm:p-5">
            <summary className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 font-semibold text-[var(--brand-ink)]"><ChevronRight aria-hidden="true" size={15} className="disclosure-chevron transition-transform" />The simple baseline, for comparison</summary>
            <p className="mt-2 text-[var(--muted-strong)]">{`Six-month average for ${periodLabel(f.period)}: cash in ${money(s.currency, f.credits)}, cash out ${outflow(s.currency, f.debits)}, net ${money(s.currency, f.net)}.`}</p>
            <div className="mt-3"><Table caption="Baseline backtest error" numeric={[1, 2, 3]} columns={['Figure', 'Last month', '3-month average', '6-month average']} rows={(['credits', 'debits', 'net'] as const).map(m => [m === 'credits' ? 'Cash in' : m === 'debits' ? 'Cash out' : 'Net', ...(['LAST_MONTH', 'MEAN_3', 'MEAN_6'] as const).map(k => { const w = f.backtest[m].methods.find(x => x.method === k)?.wape; return w === null || w === undefined ? 'n/a' : `${w}%`; })])} /></div>
        </details> : null}
        <MlChallenger key={c.processingId} forecast={bf} />
    </>} />;
    return <>
        <PageHeader eyebrow={resultsEyebrow(s)} title="Forecasting" description="Next month's expected cash, shown only when there is enough history to test it." />
        <SourceStrip context={c} />
        {f.status === 'UNAVAILABLE' ? <Unavailable title="No forecast for these documents" detail={`${f.detail} Available: ${bf.history.length} month${bf.history.length === 1 ? '' : 's'}. A bank history of at least seven consecutive months for the same business and currency is needed.`} action={{ href: '/data', label: 'Open Data' }} /> : <>
            <div className="grid gap-3 sm:grid-cols-3"><Stat tone="brand" label="Expected cash in" value={money(s.currency, f.credits)} detail={periodLabel(f.period)} /><Stat tone="plain" label="Expected cash out" value={outflow(s.currency, f.debits)} detail={periodLabel(f.period)} /><Stat tone="brand" label="Expected net" value={money(s.currency, f.net)} detail="Cash in minus cash out; the least reliable of the three" /></div>
            <div className="mt-5 grid min-w-0 gap-5 ">
                <Panel title="Net cash by month, and next month" eyebrow={`Average of ${periodLabel(`${f.basis.first}/${f.basis.last}`)}`}><div className="p-3"><LineChart ariaLabel="Monthly net movement and next-month baseline" labels={[...bf.history.map(m => m.period.slice(2)), f.period.slice(2)]} series={[{ label: 'Observed net', color: 'var(--chart-in)', values: [...bf.history.map(m => Number(m.net)), null], fill: true }, { label: 'Baseline', color: 'var(--chart-net)', dashed: true, values: [...bf.history.map((_, i) => i === bf.history.length - 1 ? Number(bf.history[i].net) : null), Number(f.net)] }]} /></div></Panel>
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
    // "Download report" on the Overview opens /reports?print=1: the browser's Save as PDF dialog opens on the print-ready report.
    useEffect(() => {
        if (new URLSearchParams(window.location.search).get('print') !== '1') return;
        const timer = setTimeout(() => { window.history.replaceState(null, '', '/reports'); window.print(); }, 500);
        return () => clearTimeout(timer);
    }, []);
    const s = c.scope, rep = c.outputs.report, r = c.outputs.reconciliation, periods = c.outputs.periods.length ? c.outputs.periods : c.outputs.statement ? [{ period: s.period, statement: c.outputs.statement }] : [];
    const periodKind = reportKind(s.months), months = monthlyTotals(c).filter(month => s.months.includes(month.p));
    const prior = priorPeriod(c), anomalyItems = c.outputs.anomalyResolution?.items ?? [];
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
    return <>
        <PageHeader eyebrow={resultsEyebrow(s)} title="Verified report" description="The complete deterministic management report: verified figures, reconciliation evidence, unusual-record dispositions and downloadable evidence." actions={<div className="flex flex-wrap gap-2 print:hidden"><button type="button" className={button} onClick={download}><Download aria-hidden="true" size={16} />JSON evidence</button><button type="button" className={button} onClick={() => window.print()}><Printer aria-hidden="true" size={16} />Print</button><button type="button" className={primaryButton} disabled={pdfState === 'GENERATING'} onClick={downloadPdf}><Download aria-hidden="true" size={16} />{pdfState === 'GENERATING' ? 'Preparing PDF…' : 'Download PDF'}</button></div>} />
        {navigation}
        {pdfState === 'FAILED' ? <p role="alert" className="mb-4 rounded-xl border border-[var(--warn-line)] bg-[var(--warn-soft)] px-4 py-3 text-sm text-[var(--warn-ink)]">The PDF could not be created in this browser. The report remains available below; use Print as a fallback.</p> : null}
        <SourceStrip context={c} />
        <AiCommentary key={c.processingId} context={c} onResult={run => setAccepted(run ? { processingId: c.processingId, run } : null)} />
        <Panel title={`${periodKind} · ${s.businessName} · ${periodLabel(s.period)}`} eyebrow={`${usesOwnDocuments(c) ? c.job ? 'Your documents, processed on the FinGence server' : 'Your documents, processed locally' : 'Fictional sample documents'} · unaudited draft · not for financial publication`}>
            <div className="space-y-5 p-4 text-sm leading-relaxed sm:p-6 [&>section]:border-b [&>section]:border-[var(--border)] [&>section]:pb-5 [&>section:last-of-type]:border-0 [&_h3]:mb-1 [&_h3]:text-[13px] [&_h3]:uppercase [&_h3]:tracking-[0.08em] [&_h3]:text-[var(--brand-ink)]">
                <section><h3 className="font-semibold">Report scope and purpose</h3><p>This {periodKind.toLowerCase()} covers {periodLabel(s.period)} in {s.currency}. It is generated by FinGence from the verified processing run and remains available when the AI service is unavailable. The optional commentary above only explains these results; it does not calculate or replace them.</p><p className="mt-1 text-xs print:hidden">For a longer management narrative over the same verified run, choose the AI report tab above.</p></section>
                <section><h3 className="font-semibold">Processing confidence</h3><p>{confidence.status === 'MEASURED' ? <><strong className="tabular-nums">{confidence.percent}%</strong> ({confidence.band === 'HIGH' ? 'High' : confidence.band === 'CHECK' ? 'Check advised' : 'Low'}). {[...confidence.read.reasons, ...confidence.explained.reasons].length ? `Fell short: ${[...confidence.read.reasons, ...confidence.explained.reasons].join('; ')}.` : 'Every bank record was read reliably, checked and explained.'}</> : `Incomplete: ${confidence.reason}`}</p><p className="mt-1 text-xs">{CONFIDENCE_DEFINITION}</p></section>
                <section><h3 className="font-semibold">Sources</h3><ul className="mt-1 space-y-1 text-xs">{rep.sources.map(x => <li key={x.sha256} className="break-all">{x.role.replace('_', ' ').toLowerCase()}: {x.name}{technical ? ` · SHA-256 ${x.sha256}` : ''}</li>)}</ul></section>
                <section><h3 className="font-semibold">Bank cash movement</h3><p>Cash in {money(s.currency, rep.cash.credits)} ({rep.cash.creditRows} records); cash out {outflow(s.currency, rep.cash.debits)} ({rep.cash.debitRows}); net {money(s.currency, rep.cash.net)}. Not revenue, profit or a cash flow statement.</p></section>
                {months.length > 1 ? <section><h3 className="font-semibold">Monthly cash breakdown and period total</h3><Table caption="Monthly cash breakdown" stack={false} numeric={[1, 2, 3, 4, 5, 6]} columns={['Month', 'Receipts', 'Cash in', 'Payments', 'Cash out', 'Net movement', 'Records']} rows={months.map(month => [periodLabel(month.p), String(month.creditRows), money(s.currency, month.credits), String(month.debitRows), outflow(s.currency, month.debits), money(s.currency, month.net), String(month.rows)]).concat([['Period total', String(rep.cash.creditRows), money(s.currency, rep.cash.credits), String(rep.cash.debitRows), outflow(s.currency, rep.cash.debits), money(s.currency, rep.cash.net), String(rep.cash.rows)]])} /></section> : null}
                {prior ? <section><h3 className="font-semibold">Equal-length previous-period comparison</h3><p className="mb-3 text-xs">{periodLabel(s.period)} compared with {periodLabel(prior.months.length > 1 ? `${prior.months[0]}/${prior.months.at(-1)}` : prior.months[0])}. No comparison is shown unless every preceding month is present in the verified history.</p><Table caption="Equal-length previous-period comparison" stack={false} numeric={[1, 2, 3, 4]} columns={['Measure', 'Current period', 'Previous period', 'Change', '% change']} rows={comparisonRows} /></section> : null}
                <section><h3 className="font-semibold">Reconciliation</h3><p>Bank {money(s.currency, r.cashMovement.bank)} − ledger {money(s.currency, r.cashMovement.ledger)} = {money(s.currency, r.cashMovement.signedDifference)}.</p><p className="mt-1 text-xs">Matcher outcomes: {reconciliationStatuses.map(k => `${STATUS_LABEL[k]} ${r.counts[k]}`).join(' · ')}. {c.outputs.resolution ? c.outputs.resolution.summary : ''}</p>{c.outputs.notReconciled.length ? <p className="mt-1 text-xs">Not reconciled (one document only): {c.outputs.notReconciled.map(n => `${n.period} ${n.side === 'BANK' ? 'bank' : 'books'}`).join(', ')}.</p> : null}</section>
                {periods.map(({ period, statement: st }) => <section key={period}><h3 className="font-semibold">Reconciliation statement (proposed){periods.length > 1 ? ` · ${periodLabel(period)}` : ''}</h3><p>{st.explained ? `Adjusted bank ${money(s.currency, st.bank.adjusted)} equals adjusted ledger ${money(s.currency, st.ledger.adjusted)}: the difference is fully explained by ${st.bank.items.length} bank-side timing items and ${st.ledger.items.length} proposed ledger corrections.` : `${money(s.currency, st.unexplained)} of the difference is not explained by any rule.`}</p><ul className="mt-1 space-y-0.5 text-xs">{[...st.bank.items, ...st.ledger.items, ...st.other].map(i => <li key={`${i.bankRecordId}:${i.ledgerRecordIds.join('|')}`}>{STATEMENT_LABEL[i.category]} · {[i.bankRecordId, ...i.ledgerRecordIds].filter(Boolean).join(', ')} · {money(s.currency, i.adjustment)}</li>)}</ul></section>)}
                {periods.length ? <p className="text-xs">Every item comes from a stated rule; correcting entries are prepared for the books, not posted.</p> : null}
                <section><h3 className="font-semibold">Unusual bank records and their disposition</h3><p className="mb-3">{c.outputs.anomalyResolution ? `${rep.anomalyCandidates} of ${rep.cash.rows} bank records had a rule finding. ${c.outputs.anomalyResolution.summary}` : `${rep.anomalyCandidates} of ${rep.cash.rows} bank records have a rule finding.`} Findings are reasons to review, never fraud conclusions.</p>{anomalyItems.length ? <Table caption="Every unusual bank record and its disposition" stack={false} numeric={[3]} columns={['Date', 'Counterparty', 'Reference', 'Amount', 'Reason marked', 'Disposition']} rows={anomalyItems.map(item => [item.row.date, item.row.counterparty, item.row.reference, money(s.currency, item.row.signedAmount), item.findings.map(finding => RULES[finding.ruleId].title).join('; '), item.resolution === 'CORROBORATED_BY_BOOKS' ? `Confirmed by books (${item.booked?.ledgerRecordIds.join(', ') ?? 'matched'})` : 'Open for technical review'])} /> : <p className="text-xs text-[var(--muted)]">No bank record was marked by the anomaly rules.</p>}</section>
                <section><h3 className="font-semibold">Forecast</h3><p>{rep.forecast.status === 'AVAILABLE' ? `${rep.forecast.period} baseline: cash in ${money(s.currency, rep.forecast.credits)}, cash out ${outflow(s.currency, rep.forecast.debits)}, derived net ${money(s.currency, rep.forecast.net)} (six-month mean, backtested).` : `Unavailable: ${rep.forecast.detail}`}</p></section>
                <section><h3 className="font-semibold">Verification and processing evidence</h3><p className="mb-3">{c.stages.filter(x => x.decision === 'AUTO_ACCEPTED').length} of {c.stages.length} stages auto-accepted after automated checks; {c.quarantine.length} items quarantined.</p><Table caption="Processing stage evidence" stack={false} numeric={[2]} columns={['Stage', 'Decision', 'Checks passed', 'Result']} rows={c.stages.map(stage => [stage.title, stage.decision === 'AUTO_ACCEPTED' ? 'Verified' : stage.decision === 'QUARANTINED' ? 'Quarantined' : 'Unavailable', `${stage.checks.filter(check => check.passed).length} of ${stage.checks.length}`, stage.summary])} /></section>
                <section><h3 className="font-semibold">Limitations</h3><ul className="mt-1 list-disc space-y-1 pl-5 text-xs">{rep.limitations.map(l => <li key={l}>{l}</li>)}</ul></section>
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
    return <nav aria-label="Report type" className="mb-6 border-b border-[var(--border)] print:hidden">
        <div className="flex gap-1 overflow-x-auto">
            {REPORT_TABS.map(tab => <button key={tab.id} id={`report-tab-${inside}-${tab.id}`} type="button" aria-pressed={view === tab.id} onClick={() => onSelect(tab.id)} className={`min-w-max border-b-2 px-4 py-3 text-left transition-colors ${view === tab.id ? 'border-[var(--brand)] text-[var(--ink)]' : 'border-transparent text-[var(--muted)] hover:text-[var(--ink)]'}`}>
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
        {a.facts.length ? <dl className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{a.facts.filter(f => f.unit !== 'TEXT').map(f => <div key={f.id} className="rounded-xl bg-[var(--surface-subtle)] px-3 py-2 ring-1 ring-inset ring-[var(--border)]"><dt className="text-xs text-[var(--muted)]">{f.label}</dt><dd className="font-semibold tabular-nums">{f.unit === 'MONEY' ? money(f.currency ?? '', f.value) : f.unit === 'PERCENT' ? `${f.value}%` : f.value}</dd></div>)}</dl> : null}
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
    if (!facts) return <Unavailable title="Questions unavailable" detail="The processing context has no verified facts." />;
    const aiMode = mode === 'AI' && ai.available && !!index;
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
        {aiMode ? <p className="mb-5 rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-soft)] p-4 text-sm leading-relaxed"><strong>AI-assisted ({ai.available ? ai.model : ''} on Groq), verified by deterministic checks.</strong> The model chooses which verified queries to run and words the answer; it never types an amount, date or reference. FinGence fills every figure from the records and withholds any answer that fails a check. Sent: {ai.available ? ai.sends : ''}</p>
            : <p className="mb-5 rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-soft)] p-4 text-sm leading-relaxed"><strong>Rule-based source assistant, not live AI.</strong> A fixed set of question types is answered with figures copied from this processing; profit, ratio, advice, fraud and cause questions are refused.</p>}
        <SourceStrip context={c} />
        <Panel>
            <div className="space-y-3 p-4 sm:p-5">
                {ai.available && index ? <div role="group" aria-label="Answer mode" className="flex flex-wrap gap-2">
                    <button type="button" aria-pressed={mode === 'RULES'} className={chip(mode === 'RULES')} onClick={() => setMode('RULES')}>Rule-based</button>
                    <button type="button" aria-pressed={mode === 'AI'} className={chip(mode === 'AI')} onClick={() => setMode('AI')}><Sparkles aria-hidden="true" size={14} />AI-assisted (verified)</button>
                </div> : null}
                <form className="flex flex-col gap-2 sm:flex-row" onSubmit={e => { e.preventDefault(); ask(question); }}><label className="sr-only" htmlFor="demo-question">Question</label><input id="demo-question" className={`${field} min-h-12 min-w-0 flex-1 text-[15px]`} maxLength={MAX_QUESTION} value={question} onChange={e => setQuestion(e.target.value)} placeholder="Ask about this processing, for example: How many transactions were matched?" /><button className={primaryButton} disabled={!question.trim() || busy}><Send aria-hidden="true" size={16} />{busy ? 'Answering…' : 'Ask'}</button></form>
                <div aria-label="Suggested questions" className="flex flex-wrap gap-2"><span className="w-full text-xs font-semibold text-[var(--muted)]">Try asking</span>{(aiMode ? aiSuggestions(c) : suggestions(facts)).map(q => <button key={q} type="button" className="min-h-10 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-left text-[13px] font-medium text-[var(--muted-strong)] transition-colors hover:border-[var(--brand-line)] hover:bg-[var(--brand-soft)] hover:text-[var(--ink)] disabled:opacity-50" disabled={busy} onClick={() => ask(q)}>{q}</button>)}</div>
            </div>
        </Panel>
        <section aria-label="Answers" className="mt-4 space-y-3">{items.map(item => <article key={item.key} className="panel-shadow rise-in rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm sm:p-5">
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
    const inflow = new Map<string, bigint>(); for (const r of c.outputs.bankRows) if (r.direction === 'Credit') inflow.set(r.counterparty, (inflow.get(r.counterparty) ?? 0n) + toCents(r.amount));
    const top = [...inflow.entries()].sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0))[0]?.[0];
    return [`Who did we pay the most ${span}?`, ...(top ? [`How much did we receive from ${top}?`] : []), 'Which reconciliation items still need review, and what reason was recorded?', 'How much more money came in than went out?'];
}

/** `layout` renders the Overview with a saved layout (tests); otherwise the signed-in person's own layout is loaded. */
export function DemoModule({ view, context, layout }: { view: DemoView; context: Ready; layout?: Layout }) {
    switch (view) {
        case 'overview': return <Overview c={context} layout={layout} />;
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
