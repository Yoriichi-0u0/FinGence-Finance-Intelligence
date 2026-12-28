'use client';
import { ChevronRight, Download } from 'lucide-react';
import { Panel } from '@/components/ui';
import { settledDifferences, unidentifiedItems } from '@/lib/reconciliation/identify';
import { entriesCsv, RESOLUTION_LABEL, RESOLUTIONS, type ReconciliationOutcome, type ResolvedItem, type Resolution } from '@/lib/reconciliation/reconcile';
import { entryGroups } from '@/lib/reconciliation/entry-groups';
import { Callout, button, money } from './shared';
import { FinStop } from '@/components/fin/round';
import { EarlierCount, EarlierNotes, Handling } from '@/components/workspace/handling';
import { namesOf } from '@/lib/history/earlier';
import { BookedTwice } from '@/components/workspace/join-months';
import { itemOf } from '@/lib/workspace/work';

const NOBODY = new Map<string, string>();
/** A correction whose account is still "to be identified" is listed apart from the ones that need nobody. */
type Group = Resolution | 'UNIDENTIFIED';
/** Plain-language order: what needs attention first, then what FinGence did. */
const ORDER: Group[] = ['UNEXPLAINED', 'UNIDENTIFIED', 'ENTRY_PREPARED', 'TIMING_OPEN', 'TIMING_CLEARED', 'MATCHED_LATE', 'MATCHED_BY_AMOUNT'];
const HEADING: Record<Resolution, string> = {
    UNEXPLAINED: 'Flagged for your technical team', ENTRY_PREPARED: 'Corrections FinGence prepared for your books', TIMING_OPEN: 'On their way: expected on the next statement',
    TIMING_CLEARED: 'Timing differences that have already cleared', MATCHED_LATE: 'Matched, recorded days apart or under another reference', MATCHED_BY_AMOUNT: 'Matched by amount',
};

/**
 * What the reconciliation layer did, for a Finance user who need not know accounting terms. Every difference is
 * already resolved, except one no rule explains (flagged to the technical team) and money nothing says the purpose of.
 */
export function ReconciliationOutcomePanel({ outcome: o, processingId, payees = NOBODY }: { outcome: ReconciliationOutcome; processingId?: string; /** Whom each bank record was for, by its id. */ payees?: Map<string, string> }) {
    const currency = o.scope.currency, items = o.periods.flatMap(p => p.items);
    // A late match is one transaction listed on both sides; show it once.
    const shown = items.filter(i => i.resolution !== 'MATCHED_LATE' || i.bankRecordId);
    const names = namesOf(shown);
    const unidentified = new Set(unidentifiedItems(o).map(i => i.id)), needing = o.attention.length + unidentified.size;
    const groupOf = (i: ResolvedItem): Group => (unidentified.has(i.id) ? 'UNIDENTIFIED' : i.resolution), needs = (g: Group) => g === 'UNEXPLAINED' || g === 'UNIDENTIFIED';
    const heading = (g: Group) => (g === 'UNIDENTIFIED' ? `Needs you: nothing says what ${unidentified.size === 1 ? 'this was' : 'these were'} for` : HEADING[g]);
    const ok = !needing && (o.status === 'BALANCED' || o.status === 'BALANCED_AFTER_ENTRIES');
    const download = () => {
        const url = URL.createObjectURL(new Blob([entriesCsv(o.entries)], { type: 'text/csv' }));
        const a = document.createElement('a'); a.href = url; a.download = `fingence-correcting-entries-${o.scope.periods.replace('/', '-to-')}.csv`; a.click(); URL.revokeObjectURL(url);
    };
    return <Panel title="What FinGence did" eyebrow="Reconciled automatically · no approval needed">
        <div className="space-y-4 p-4 sm:p-5">
            <Callout role="status" tone={ok ? 'good' : 'warn'}>{o.summary}</Callout>
            <ul className="grid grid-cols-3 gap-2">
                {[['Transactions matched', String(o.totals.transactions)], ['Differences resolved', String(settledDifferences(o))], ['Needs you', String(needing)]].map(([label, value]) =>
                    <li key={label} className="flex flex-col justify-between gap-1 rounded-xl bg-[var(--surface-subtle)] px-2.5 py-2 ring-1 ring-inset ring-[var(--border)] sm:px-3.5 sm:py-2.5"><span className="block text-xs leading-snug text-[var(--muted)]">{label}</span> <span className="text-xl font-semibold tracking-[-0.02em] tabular-nums sm:text-2xl">{value}</span></li>)}
            </ul>
            <div className="space-y-2">{ORDER.filter(g => shown.some(i => groupOf(i) === g)).map(g => <details key={g} id={needs(g) ? `open-${g.toLowerCase()}` : undefined} data-fold="" open={needs(g)} className="group scroll-mt-20 rounded-xl border border-[var(--border)]">
                <summary className="flex min-h-12 cursor-pointer items-center gap-2 px-3 py-2"><h3 className={`flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold ${needs(g) ? 'text-[var(--warn-ink)]' : ''}`}><span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${needs(g) ? 'bg-[var(--warn)]' : g === 'ENTRY_PREPARED' || g === 'TIMING_OPEN' ? 'bg-[var(--brand)]' : 'bg-[var(--good)]'}`} />{heading(g)}</h3>{processingId ? <EarlierCount processingId={processingId} names={shown.filter(i => groupOf(i) === g).map(i => names.get(i.id)!)} /> : null}<span className="rounded-full bg-[var(--surface-sunken)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--muted-strong)]">{shown.filter(i => groupOf(i) === g).length}</span><ChevronRight aria-hidden="true" size={16} className="disclosure-chevron shrink-0 text-[var(--muted)] transition-transform" /></summary>
                <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">{shown.filter(i => groupOf(i) === g).map(i => <li key={i.id} className="px-3 py-2.5 text-sm leading-relaxed">{needs(g) ? <FinStop at={itemOf(i)} edge={false} /> : null}{i.summary}
                    {!processingId ? null : needs(g) ? <Handling processingId={processingId} item={itemOf(i)} names={names.get(i.id)} about={i.summary} className="mt-1" /> : <EarlierNotes processingId={processingId} names={names.get(i.id)!} className="mt-1.5" />}
                    <details data-fold="" className="mt-0.5 text-xs text-[var(--muted)]"><summary className="inline-flex min-h-8 cursor-pointer items-center font-semibold text-[var(--brand-ink)]">Details</summary><p>{i.date} · {[i.bankRecordId, ...i.ledgerRecordIds].filter(Boolean).join(', ')} · {i.description}</p><p>{RESOLUTION_LABEL[i.resolution]}: {i.rule}{i.note ? ` ${i.note}` : ''}</p></details>
                </li>)}</ul>
            </details>)}</div>
            {o.entries.length ? <section>
                <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">Correcting entries ({o.entries.length})</h3><button type="button" className={button} onClick={download}><Download size={16} aria-hidden="true" />Download entries (CSV)</button></div>
                {processingId ? <BookedTwice processingId={processingId} /> : null}
                <ul aria-label="Correcting entries prepared by FinGence" className="mt-3 divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)]">{entryGroups(o.entries, payees).map(g => <li key={g.key}><details data-fold="">
                    <summary className="flex min-h-14 cursor-pointer items-center gap-3 px-3.5 py-2.5 hover:bg-[var(--surface-subtle)]">
                        <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold leading-snug">{g.what}</span> <span className="block text-[13px] leading-snug text-[var(--muted)]">{g.how}</span></span>{' '}
                        <span className="shrink-0 whitespace-nowrap text-[15px] font-semibold tabular-nums">{currency} {g.amount}</span><ChevronRight aria-hidden="true" size={16} className="disclosure-chevron shrink-0 text-[var(--muted)] transition-transform print:hidden" />
                    </summary>
                    <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 text-[13px]">{g.entries.map(e => <li key={e.id} className="flex items-start justify-between gap-4 py-2">
                        <span className="min-w-0"><span className="block break-words font-medium">{e.description}</span> <span className="block text-[var(--muted)]"><span className="whitespace-nowrap tabular-nums">{e.date}</span>. Debit {e.debit.account}, credit {e.credit.account}</span></span>{' '}
                        <span className="shrink-0 whitespace-nowrap font-medium tabular-nums">{money(currency, e.debit.amount)}</span>
                    </li>)}</ul>
                </details></li>)}</ul>
                <p className="mt-1 text-xs text-[var(--muted)]">Prepared for your books. FinGence does not post them to an accounting system.</p>
            </section> : null}
            <details data-fold="" className="text-xs text-[var(--muted)]"><summary className="cursor-pointer font-medium">How FinGence decided (for technical users)</summary>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">{o.rules.map(r => <li key={r}>{r}</li>)}</ul>
                <ul className="mt-2 space-y-0.5">{[...o.checks, ...o.periods.flatMap(p => p.checks.map(k => ({ ...k, label: `${p.period}: ${k.label}` })))].map(k => <li key={k.id + k.label}>{k.passed ? '✓' : '!'} {k.label} · {k.detail}</li>)}</ul>
                <p className="mt-2">{RESOLUTIONS.map(r => `${RESOLUTION_LABEL[r]}: ${o.totals.resolutions[r]}`).join(' · ')}</p>
            </details>
        </div>
    </Panel>;
}
