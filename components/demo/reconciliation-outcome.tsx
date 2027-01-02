'use client';
import { ChevronRight, Download } from 'lucide-react';
import { Panel } from '@/components/ui';
import { unidentifiedItems } from '@/lib/reconciliation/identify';
import { entriesCsv, isUnidentified, RESOLUTION_LABEL, RESOLUTIONS, type CorrectingEntry, type ReconciliationOutcome, type ResolvedItem, type Resolution } from '@/lib/reconciliation/reconcile';
import { entryGroups } from '@/lib/reconciliation/entry-groups';
import { Callout, button, money } from './shared';
import { longDate } from '@/lib/anomalies/patterns';
import { FinStop } from '@/components/fin/round';
import { Sign, type SignName } from '@/components/signs';
import { EarlierCount, EarlierNotes, Handling } from '@/components/workspace/handling';
import { namesOf } from '@/lib/history/earlier';
import { BookedTwice } from '@/components/workspace/join-months';
import { itemOf } from '@/lib/workspace/work';
import { KIND } from '@/lib/woven/stitches';

const NOBODY = new Map<string, string>();
/** A correction whose account is still "to be identified" is listed apart from the ones that need nobody. */
type Group = Resolution | 'UNIDENTIFIED';
/** Plain-language order: what needs attention first, then what FinGence did. */
const ORDER: Group[] = ['UNEXPLAINED', 'UNIDENTIFIED', 'ENTRY_PREPARED', 'TIMING_OPEN', 'TIMING_CLEARED', 'MATCHED_LATE', 'MATCHED_BY_AMOUNT'];
const SIGN_OF: Record<Group, SignName> = { UNEXPLAINED: 'unknown', UNIDENTIFIED: 'unknown', ENTRY_PREPARED: 'entry', TIMING_OPEN: 'later', TIMING_CLEARED: 'both', MATCHED_LATE: 'both', MATCHED_BY_AMOUNT: 'both' };
const HEADING: Record<Resolution, string> = {
    UNEXPLAINED: 'For you to check', ENTRY_PREPARED: 'Corrected, without an entry', TIMING_OPEN: KIND.waiting.title,
    TIMING_CLEARED: 'Cleared since, a line in each month', MATCHED_LATE: 'Matched on another day or reference', MATCHED_BY_AMOUNT: 'Matched by amount',
};

/**
 * What the reconciliation layer did, for a Finance user who need not know accounting terms. Every difference is
 * already resolved, except one no rule explains (for Finance to check) and money nothing says the purpose of.
 */
export function ReconciliationOutcomePanel({ outcome: o, processingId, payees = NOBODY, said = false, closes }: { /** How an open item gets closed, in one sentence. */ closes?: (i: ResolvedItem) => string; outcome: ReconciliationOutcome; /** The drawing above it says all that the summary does. */ said?: boolean; processingId?: string; /** Whom each bank record was for, by its id. */ payees?: Map<string, string> }) {
    const currency = o.scope.currency, items = o.periods.flatMap(p => p.items);
    // A late match is one transaction listed on both sides; show it once.
    const shown = items.filter(i => i.resolution !== 'MATCHED_LATE' || i.bankRecordId);
    const names = namesOf(shown);
    const unidentified = new Set(unidentifiedItems(o).map(i => i.id));
    const groupOf = (i: ResolvedItem): Group => (unidentified.has(i.id) ? 'UNIDENTIFIED' : i.resolution), needs = (g: Group) => g === 'UNEXPLAINED' || g === 'UNIDENTIFIED';
    const heading = (g: Group) => (g === 'UNIDENTIFIED' ? `Needs you: what ${unidentified.size === 1 ? 'was this' : 'were these'} for?` : HEADING[g]);
    const download = () => {
        const url = URL.createObjectURL(new Blob([entriesCsv(o.entries)], { type: 'text/csv' }));
        const a = document.createElement('a'); a.href = url; a.download = `fingence-correcting-entries-${o.scope.periods.replace('/', '-to-')}.csv`; a.click(); URL.revokeObjectURL(url);
    };
    // What can be entered now, and what waits because nobody knows yet what the money was for. The file holds both.
    const ready = o.entries.filter(e => !isUnidentified(e)), drafts = o.entries.filter(isUnidentified);
    // Each correction stands once: at its entry, with the reason. What an open record still waits to enter stands with that record.
    const itemFor = (e: CorrectingEntry) => shown.find(i => i.entryIds.includes(e.id)), atEntry = new Set(ready.flatMap(e => itemFor(e)?.id ?? []));
    const trail = (i: ResolvedItem) => <span className="mt-0.5 block text-xs text-[var(--muted)]">{i.date} · {[i.bankRecordId, ...i.ledgerRecordIds].filter(Boolean).join(', ')} · {i.description}. {RESOLUTION_LABEL[i.resolution]}: {i.rule}{i.note ? ` ${i.note}` : ''}</span>;
    const entryList = (entries: CorrectingEntry[], label: string) => <ul aria-label={label} className="mt-3 divide-y divide-[var(--border)] overflow-hidden rounded-xl bg-[var(--surface)]">{entryGroups(entries, payees).map(g => <li key={g.key}><details data-fold="">
                    <summary className="flex min-h-14 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 hover:bg-[var(--surface-subtle)]">
                        <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold leading-snug">{g.what}</span> <span className="block text-note leading-snug text-[var(--muted)]">{g.how}</span></span>{' '}
                        <span className="shrink-0 whitespace-nowrap text-[15px] font-semibold tabular-nums">{currency} {g.amount}</span><ChevronRight aria-hidden="true" size={16} className="disclosure-chevron shrink-0 text-[var(--muted)] transition-transform print:hidden" />
                        {g.check ? <span className="block basis-full text-pretty text-note leading-snug">{g.check}</span> : null}
                    </summary>
                    <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 text-note">{g.entries.map(e => { const why = itemFor(e); return <li key={e.id} className="flex items-start justify-between gap-4 py-2">
                        <span className="min-w-0"><span className="block break-words font-medium">{e.description}</span> <span className="block text-[var(--muted)]"><span className="whitespace-nowrap tabular-nums">{e.date}</span>. Debit {e.debit.account}, credit {e.credit.account}</span>{e.check && g.check !== e.check ? <span className="mt-1 block text-pretty leading-snug">{e.check}</span> : null}{why ? <>{' '}<span className="mt-1 block text-pretty leading-snug">{why.summary}</span>{trail(why)}{processingId ? <EarlierNotes processingId={processingId} names={names.get(why.id)!} className="mt-1.5" /> : null}</> : null}</span>{' '}
                        <span className="shrink-0 whitespace-nowrap font-medium tabular-nums">{money(currency, e.debit.amount)}</span>
                    </li>; })}</ul>
                </details></li>)}</ul>;
    const inGroup = (g: Group) => shown.filter(i => groupOf(i) === g && !atEntry.has(i.id));
    const groups = (open: boolean) => { const list = ORDER.filter(g => needs(g) === open && inGroup(g).length); return list.length ? <div className="space-y-1 sm:space-y-2">{list.map(g => <details key={g} id={needs(g) ? `open-${g.toLowerCase()}` : undefined} data-fold="" open={needs(g)} className="group scroll-mt-20 rounded-xl bg-[var(--surface)]">
                <summary className="flex min-h-13 cursor-pointer items-center gap-2 px-3 py-1.5"><h3 className={`flex min-w-0 flex-1 items-center gap-2 text-[14.5px] leading-snug font-semibold sm:text-[15px]`}>{needs(g) ? <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--need)] ring-2 ring-inset ring-[var(--need-edge)]"><Sign name="unknown" size={20} /></span> : <Sign name={SIGN_OF[g]} size={28} />}{heading(g)}</h3>{processingId ? <EarlierCount processingId={processingId} names={inGroup(g).map(i => names.get(i.id)!)} /> : null}<span className="rounded-md bg-[var(--surface-sunken)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--muted-strong)]">{inGroup(g).length}</span><ChevronRight aria-hidden="true" size={16} className="disclosure-chevron shrink-0 text-[var(--muted)] transition-transform" /></summary>
                <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">{inGroup(g).map(i => { const waits = drafts.filter(e => i.entryIds.includes(e.id)), told = closes?.(i), byItself = told?.startsWith('It closes by itself'), who = i.bankRecordId ? payees.get(i.bankRecordId) : undefined, short = g === 'UNIDENTIFIED' && !!who; return <li key={i.id} className="px-3 py-2.5 text-sm leading-relaxed">{needs(g) ? <FinStop at={itemOf(i)} edge={false} /> : null}
                    {/* The record in a line; what FinGence makes of it waits behind "Why". Without a payee, or where no rule explains it, the sentence itself stands there. */}
                    {short ? <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-[15px]"><span><b className="font-semibold">{who}</b>, {longDate(i.date)}</span> <b className="whitespace-nowrap font-semibold tabular-nums">{money(currency, i.effect)}</b></p> : i.summary}
                    {needs(g) && told && !(short && byItself) ? <b className="font-semibold"> {told}</b> : null}
                    {!processingId ? null : needs(g) ? <Handling processingId={processingId} item={itemOf(i)} names={names.get(i.id)} about={i.summary} told={told} className="mt-1" /> : <EarlierNotes processingId={processingId} names={names.get(i.id)!} className="mt-1.5" />}
                    {needs(g) ? <details data-fold="" className="mt-0.5 text-note text-[var(--muted-strong)]"><summary className="inline-flex min-h-10 cursor-pointer items-center font-semibold text-[var(--brand-ink)]">Why</summary>{short ? <p>{i.summary}{byItself ? ` ${told}` : ''}</p> : null}{waits.map(e => <p key={e.id}>Its entry waits: debit {e.debit.account}, credit {e.credit.account}, {money(currency, e.debit.amount)}, {e.date}. {e.description}</p>)}{trail(i)}</details> : trail(i)}
                </li>; })}</ul>
            </details>)}</div> : null; };
    return <Panel sign="compare" title="Every difference">
        <div className="space-y-2.5 p-3.5 sm:space-y-4 sm:p-4 sm:px-6 sm:pb-6">
            {said ? null : <Callout role="status" tone={!o.attention.length && !unidentified.size && (o.status === 'BALANCED' || o.status === 'BALANCED_AFTER_ENTRIES') ? 'good' : 'warn'}>{o.summary}</Callout>}
            {groups(true)}
            {ready.length || drafts.length ? <section>
                <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap items-baseline gap-x-3"><h3 className="text-[15px] font-semibold">Ready to enter ({ready.length})</h3><p className="text-[14px] text-[var(--muted)]">Nothing is posted.</p>{processingId ? <EarlierCount processingId={processingId} names={shown.filter(i => atEntry.has(i.id)).map(i => names.get(i.id)!)} /> : null}</div><button type="button" className={button} onClick={download}><Download size={16} aria-hidden="true" />CSV<span className="sr-only">, download all {o.entries.length} entries</span></button></div>
                {processingId ? <BookedTwice processingId={processingId} /> : null}
                {ready.length ? entryList(ready, 'Entries ready to enter') : null}
            </section> : null}
            {groups(false)}
            <details data-fold="" className="text-xs text-[var(--muted)]"><summary className="cursor-pointer font-medium">Rules and checks</summary>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">{o.rules.map(r => <li key={r}>{r}</li>)}</ul>
                <ul className="mt-2 space-y-0.5">{[...o.checks, ...o.periods.flatMap(p => p.checks.map(k => ({ ...k, label: `${p.period}: ${k.label}` })))].map(k => <li key={k.id + k.label}>{k.passed ? '✓' : '!'} {k.label} · {k.detail}</li>)}</ul>
                <p className="mt-2">{RESOLUTIONS.map(r => `${RESOLUTION_LABEL[r]}: ${o.totals.resolutions[r]}`).join(' · ')}</p>
            </details>
        </div>
    </Panel>;
}
