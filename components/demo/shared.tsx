'use client';
import { sourceWords } from '@/lib/document-ingestion/source-words';
import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, ChevronRight, CircleDashed, CircleSlash, Fingerprint, Info, ShieldAlert, TriangleAlert } from 'lucide-react';
import { groupDigits } from '@/lib/poc-anomalies/format';
import type { Decision, ProcessingContext } from '@/lib/demo/pipeline';
import { MadeWords } from './made';
import { useTechnicalDetail } from '@/components/workspace/context';

export const money = (currency: string, value: string) => `${currency} ${groupDigits(value)}`;
/** An amount that stays on one line, for places where the figure is what the line is for. In a sentence, use money(). */
export const Amount = ({ currency, value }: { currency: string; value: string }) => <span className="whitespace-nowrap tabular-nums">{money(currency, value)}</span>;
/** A month under a chart: the year is marked as one, so it is never read as a day. */
export const monthTick = (ym: string) => `${new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })} ’${ym.slice(2, 4)}`;
export const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** "March 2026", or "January 2026 to March 2026" for a multi-month processing (YYYY-MM/YYYY-MM). */
export const periodLabel = (period: string) => { const [a, b] = period.split('/'); return b ? `${monthName(a)} to ${monthName(b)}` : monthName(a); };
/** Labelled cash-out figures are shown as magnitudes; the signed source value stays in tables and JSON. */
export const outflow = (currency: string, value: string) => money(currency, value.replace(/^-/, ''));
/** True when the current processing includes the visitor's own files rather than only the built-in fictional samples. */
export const usesOwnDocuments = (context: ProcessingContext) => context.documents.some(d => d.provenance === 'USER_SUPPLIED');
export const button = 'press inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--press)] px-4 py-2 text-sm font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--press-hover)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-[var(--press)]';
export const primaryButton = 'press inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--brand-solid)] px-4 py-2 text-sm font-semibold text-[var(--on-brand)] transition-colors hover:bg-[var(--brand-solid-hover)] disabled:cursor-not-allowed disabled:opacity-50';
/** The one next step on a card that needs a person: solid ink, as "See the details" on Today. */
export const nextButton = 'press press-solid inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--ink)] px-5 py-2 text-[15px] font-semibold text-[var(--tone-section)] print:hidden';
/** The button that leads to what needs a person, where no card can stand: yellow, as everything that does. */
export const needButton = 'press inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--need)] px-4 py-2 text-sm font-semibold text-[var(--on-need)] print:text-[var(--ink)]';
/** A text input or select. */
export const field = 'min-h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--brand)] focus:ring-4 focus:ring-[var(--brand-soft)]';
/** A choice (tabs, filters, segmented controls); pass the selected state. */
export const chip = (selected: boolean) => `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border px-3.5 py-1.5 text-note font-semibold transition-colors ${selected ? 'border-transparent bg-[var(--ink)] text-[var(--tone-section)]' : 'border-[var(--border-strong)] bg-[var(--press)] text-[var(--muted-strong)] hover:bg-[var(--press-hover)] hover:text-[var(--ink)]'}`;

const DECISION: Record<Decision, { label: string; className: string; Icon: typeof CheckCircle2 }> = {
    AUTO_ACCEPTED: { label: 'Auto-accepted · verified', className: 'border-[var(--good-line)] bg-[var(--good-soft)] text-[var(--good-ink)]', Icon: CheckCircle2 },
    QUARANTINED: { label: 'Quarantined', className: 'border-[var(--warn-line)] bg-[var(--warn-soft)] text-[var(--warn-ink)]', Icon: ShieldAlert },
    UNAVAILABLE: { label: 'Unavailable', className: 'border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--muted-strong)]', Icon: CircleSlash },
};
export function DecisionBadge({ decision, label }: { decision: Decision; label?: string }) {
    const d = DECISION[decision];
    return <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold ${d.className}`}><d.Icon aria-hidden="true" size={13} />{label ?? d.label}</span>;
}
export function PendingBadge() {
    return <span className="inline-flex items-center gap-1 rounded-md border border-dashed border-[var(--border-strong)] px-2 py-0.5 text-xs font-semibold text-[var(--muted)]"><CircleDashed aria-hidden="true" size={13} />Waiting</span>;
}

/** Money in is blue with an arrow down into the account, money out is orange with an arrow up out of it, on every page. */
export const Flow = ({ to }: { to: 'in' | 'out' }) => <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-md text-[var(--tone-section)] ${to === 'in' ? 'bg-[var(--chart-in)]' : 'bg-[var(--chart-out)]'}`}>{to === 'in' ? <ArrowDownLeft size={15} strokeWidth={2.75} /> : <ArrowUpRight size={15} strokeWidth={2.75} />}</span>;
/** A key figure. Cash in and cash out carry their arrow; a figure that needs a look carries a shield and a problem a triangle, as in Callout. */
export function Stat({ label, value, detail, tone, icon, flow, plain = false }: { /** A figure in a row of figures, without a box of its own. */ plain?: boolean; label: string; value: string; detail?: string; tone?: 'warn' | 'bad'; icon?: React.ReactNode; flow?: 'in' | 'out' }) {
    return <div className={`@container min-w-0 ${plain ? '' : 'panel-shadow rounded-3xl card p-3.5 sm:p-5'}`}>
        <p className="flex items-center gap-2 text-note font-medium text-[var(--muted)]">{flow ? <Flow to={flow} /> : icon}{label}{tone === 'warn' ? <span className="ml-auto shrink-0 text-[var(--warn)]"><ShieldAlert aria-hidden="true" size={15} /><span className="sr-only">Needs a look</span></span>
            : tone === 'bad' ? <span className="ml-auto shrink-0 text-[var(--bad)]"><TriangleAlert aria-hidden="true" size={15} /><span className="sr-only">Problem</span></span> : null}</p>
        <p className="mt-1.5 break-words text-[15px] font-semibold leading-tight tracking-[-0.03em] tabular-nums @[9.75rem]:text-[17px] @[11.5rem]:text-[22px] sm:mt-2 @[13rem]:sm:text-[26px]">{value}</p>
        {detail ? <p className="mt-1 text-xs leading-snug text-[var(--muted)] sm:mt-1.5 sm:leading-relaxed">{detail}</p> : null}
    </div>;
}

/** For Admins: where every figure on a page comes from (processing ID, business, period and source fingerprints). */
export function SourceStrip({ context, made = true }: { context: ProcessingContext; /** False where the page says it itself, as Today does under how FinGence checked. */ made?: boolean }) {
    const s = context.scope, technical = useTechnicalDetail();
    // For a Finance user the status chips above already name the business, period and currency.
    if (!technical) return null;
    const run = <><Fingerprint aria-hidden="true" size={15} className="shrink-0" />Processing <code className="truncate font-medium">{context.processingId}</code></>, from = <>
        {s ? <span className="text-[var(--muted-strong)]">{s.businessName} ({s.businessId}) · {periodLabel(s.period)} · {s.currency}</span> : null}
        <span className="flex min-w-0 flex-wrap gap-1.5">{context.outputs.joined.length ? <span className="text-[var(--muted)]">{sourceWords(context.outputs.report?.sources ?? []).join(' · ')}</span> : context.documents.filter(d => d.decision === 'AUTO_ACCEPTED').map(d => <span key={d.sha256} className="inline-flex min-w-0 items-center gap-1 rounded-md bg-[var(--surface)] px-2 py-0.5 text-[var(--muted)] ring-1 ring-inset ring-[var(--edge)]" title={d.sha256}>{d.role === 'BANK_STATEMENT' ? 'Bank' : d.role === 'GENERAL_LEDGER' ? 'Ledger' : 'History'} <code>{d.sha256.slice(0, 12)}…</code></span>)}</span>
        {made ? <span className="order-last w-full text-pretty text-[var(--muted)]"><MadeWords context={context} own={usesOwnDocuments(context)} /></span> : null}
        <Link href="/data" className="-my-3.5 py-3.5 font-semibold text-[var(--brand-ink)] underline decoration-[var(--brand-line)] underline-offset-2 sm:ml-auto">Processing details</Link>
    </>;
    return <>
        {/* On a phone it is one line that opens. */}
        <details data-fold="" className="mt-6 rounded-2xl card text-xs sm:hidden print:hidden">
            <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 px-3.5 font-semibold text-[var(--brand-ink)]">{run}<ChevronRight aria-hidden="true" size={15} className="disclosure-chevron ml-auto shrink-0 text-[var(--muted)] transition-transform" /></summary>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 pb-3">{from}</div>
        </details>
        <div className="mt-6 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl card px-3.5 py-2.5 text-xs max-sm:hidden print:flex"><span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-[var(--brand-ink)]">{run}</span>
            {from}
        </div>
    </>;
}

/** The one empty state for results: what is missing, why, and (when there is one) the single thing to do about it. */
export function Unavailable({ title, detail, action }: { title: string; detail: string; action?: { href: string; label: string } }) {
    return <div className="flex flex-col items-start gap-3 rounded-2xl card border-dashed border-[var(--border-strong)] p-5 text-sm sm:flex-row sm:p-6">
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--surface)] text-[var(--muted)] ring-1 ring-inset ring-[var(--edge)]"><CircleSlash size={17} /></span>
        <div className="min-w-0">
            <p className="font-semibold">{title}</p>
            <p className="mt-1 max-w-2xl leading-relaxed text-[var(--muted-strong)]">{detail}</p>
            {action ? <Link href={action.href} className="mt-3 inline-flex min-h-10 items-center gap-1.5 font-semibold text-[var(--brand-ink)] underline decoration-[var(--brand-line)] underline-offset-2">{action.label}</Link> : null}
        </div>
    </div>;
}

/** Every results page names the same thing above its title: the period and currency the figures are in. */
export const resultsEyebrow = (scope: { period: string; currency: string }) => `${periodLabel(scope.period)} · ${scope.currency}`;

/** A plain-language callout. Tone sets the colour; the words carry the meaning. */
export function Callout({ tone = 'brand', title, children, role, className = '' }: { tone?: 'brand' | 'good' | 'warn' | 'bad'; title?: React.ReactNode; children?: React.ReactNode; role?: 'note' | 'status' | 'alert'; className?: string }) {
    const t = { brand: 'border-[var(--brand-line)] bg-[var(--brand-soft)] text-[var(--ink)]', good: 'border-[var(--good-line)] bg-[var(--good-soft)] text-[var(--ink)]', warn: 'border-[var(--warn-line)] bg-[var(--warn-soft)] text-[var(--ink)]', bad: 'border-[var(--bad-line)] bg-[var(--bad-soft)] text-[var(--ink)]' }[tone];
    const Icon = tone === 'good' ? CheckCircle2 : tone === 'warn' ? ShieldAlert : tone === 'bad' ? TriangleAlert : Info;
    const ink = { brand: 'text-[var(--brand)]', good: 'text-[var(--good)]', warn: 'text-[var(--warn)]', bad: 'text-[var(--bad)]' }[tone];
    return <div role={role} className={`flex gap-3 rounded-2xl border px-4 py-3 text-sm leading-relaxed ${t} ${className}`}>
        <Icon aria-hidden="true" size={18} className={`mt-0.5 shrink-0 ${ink}`} />
        <div className="min-w-0">{title ? <p className="font-semibold">{title}</p> : null}{children}</div>
    </div>;
}

/**
 * A table on wider screens; on a phone each row becomes a card with the column names beside the values, so nothing
 * needs sideways scrolling or wraps into narrow columns. The first column is the card's heading. With `phone`, a row is one
 * line there instead: its name, an optional second word under it and its main figure, and the rest when a person opens it.
 */
export function Table({ columns, rows, caption, stack = true, numeric = [], phone }: { columns: string[]; rows: React.ReactNode[][]; caption: string; stack?: boolean; numeric?: number[]; phone?: { title: number; sub?: number; value: number } }) {
    // Amount columns are right-aligned with figures of equal width, so the digits line up down the column.
    const align = (j: number) => numeric.includes(j) ? 'text-right tabular-nums whitespace-nowrap' : '';
    // A browser may break a date at its hyphens; a date reads as one thing.
    const whole = (cell: React.ReactNode) => typeof cell === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cell) ? <span className="whitespace-nowrap">{cell}</span> : cell;
    return <>
        <div className={`thin-scrollbar overflow-x-auto print:overflow-visible ${stack ? 'hidden md:block' : ''}`}>
            <table className="w-full min-w-[640px] text-left text-sm print:min-w-0 print:text-[11px] print:[&_:is(th,td)]:px-1.5 print:[&_:is(th,td)]:py-1.5">
                <caption className="sr-only">{caption}</caption>
                <thead><tr className="border-b-2 border-[var(--ink)] bg-[var(--surface-subtle)] text-xs text-[var(--ink)]">{columns.map((c, j) => <th key={c} scope="col" className={`border-l border-[var(--border-strong)] px-4 py-2.5 font-semibold first:border-l-0 print:border-l-0 ${align(j)}`}>{c}</th>)}</tr></thead>
                <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-[var(--border)] transition-colors last:border-0 hover:bg-[var(--surface-subtle)]">{r.map((cell, j) => <td key={j} className={`border-l border-[var(--border)] px-4 py-3 align-top first:border-l-0 print:border-l-0 ${align(j)}`}>{whole(cell)}</td>)}</tr>)}</tbody>
            </table>
        </div>
        {stack && phone ? <div className="md:hidden">
            <p className="flex justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-subtle)] py-2 pl-4 pr-11 text-xs font-semibold text-[var(--muted)]"><span>{columns[phone.title]}</span> <span>{columns[phone.value]}</span></p>
            <ul aria-label={caption} className="divide-y divide-[var(--border)]">{rows.map((r, i) => <li key={i} className="text-sm"><details data-fold="">
                <summary className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-1.5 hover:bg-[var(--surface-subtle)]">
                    <span className="min-w-0 flex-1"><span className="block break-words font-semibold">{whole(r[phone.title]) || '—'}</span>{phone.sub === undefined ? null : <span className="block text-xs text-[var(--muted)]">{whole(r[phone.sub])}</span>}</span>{' '}
                    <span className="shrink-0 text-right font-semibold tabular-nums">{whole(r[phone.value])}</span><ChevronRight aria-hidden="true" size={16} className="disclosure-chevron shrink-0 text-[var(--muted)] transition-transform" />
                </summary>
                <dl className="grid grid-cols-[minmax(6.5rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-4 pb-3.5 pt-1">
                    {r.map((cell, j) => [phone.title, phone.sub, phone.value].includes(j) ? null : <div key={j} className="contents"><dt className="text-xs text-[var(--muted)]">{columns[j]}</dt><dd className={`min-w-0 break-words ${numeric.includes(j) ? 'tabular-nums' : ''}`}>{whole(cell)}</dd></div>)}
                </dl>
            </details></li>)}</ul>
        </div> : stack ? <ul aria-label={caption} className="divide-y divide-[var(--border)] md:hidden">
            {rows.map((r, i) => <li key={i} className="px-4 py-3.5 text-sm">
                <div className="mb-2 min-w-0 font-semibold">{whole(r[0])}</div>
                <dl className="grid grid-cols-[minmax(6.5rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-1.5">
                    {r.slice(1).map((cell, j) => <div key={j} className="contents"><dt className="text-xs text-[var(--muted)]">{columns[j + 1]}</dt><dd className={`min-w-0 break-words ${numeric.includes(j + 1) ? 'tabular-nums' : ''}`}>{whole(cell)}</dd></div>)}
                </dl>
            </li>)}
        </ul> : null}
    </>;
}
