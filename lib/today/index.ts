/**
 * Today, as facts: the one thing to know about a run, what needs a person, what FinGence did, and the cash.
 *
 * It concludes nothing of its own. What is open comes from the shared "Needs you" rule (lib/demo/attention.ts), the cloth and
 * its counts from lib/woven, entries and months from the reconciliation, the plan from lib/cash-forecast, and how far to
 * trust the figures from lib/confidence. The headline says that everything is explained only when nothing is open, every
 * month was compared, no document was set aside, no row was held back and confidence is high.
 *
 * Amounts are exact cents, written here once; they become plain numbers only to draw the cash line. Pure.
 */
import { nextMonth } from '../cash-forecast/next';
import { ocrChecks, processingConfidence } from '../confidence';
import { toCheck } from '../anomalies/resolve';
import { attentionCounts, needsYou, type NeedsYouRecord } from '../demo/attention';
import type { ProcessingContext } from '../demo/pipeline';
import { spendingOf } from '../anomalies/spending';
import { spendingBriefly } from '../anomalies/words';
import { allCandlesOf } from '../drawn/candles';
import { riverOf } from '../drawn/river';
import { groupDigits, signedDigits as signed } from '../poc-anomalies/format';
import { fromCents, namesCounterparty, toCents } from '../poc-anomalies/source';
import { unidentifiedItems, untilKnown } from '../reconciliation/identify';
import { entryGroups } from '../reconciliation/entry-groups';
import { isUnidentified, type ReconciliationOutcome } from '../reconciliation/reconcile';
import { monthsAgree, tally, type MonthTally, type Tally } from '../reconciliation/tally';
import { itemOf } from '../workspace/work';
import { centsOf, dateOf, KIND, weave, type StitchKind, type Woven } from '../woven/stitches';

/** Something to know that is not one payment, so it has no place on the cloth. */
export type Note = { level: 'attention' | 'caution'; count?: string; title: string; detail: string; href: string; verb: string };
/** One open record: `id` is its stitch, `item` the name the team takes it by (lib/workspace/work.ts), and `needs` says why it is open and what to do about it. */
export type Open = { id: string; item: string; date: string; payee: string; amount: string; needs: string; href: string };
export type Point = { label: string; value: number };
export type Planned = Point & { low: number | null; high: number | null };
export type Cash = {
    title: string; cashIn: string; cashOut: string; net: string;
    /** How long each is drawn: of the larger of the two, 0 to 1. */ inOf: number; outOf: number;
    /** The last month-end balance, only when every running balance in the history agrees with its records. */
    closing: { date: string; amount: string } | null;
    next: { month: string; net: string; range: string | null; balance: string | null } | null;
    noPlan: string | null;
    /** Forecasting draws this cash as candles, so the way there says so. */
    candles: boolean;
    line: { of: 'balance' | 'movement'; by: 'month' | 'day'; observed: Point[]; planned: Planned[] };
};
export type Month = { period: string; name: string; state: Extract<StitchKind, 'agrees' | 'loose' | 'apart'>; word: string; /** Payments and receipts that both sides hold and somebody still has to look at. They hold no month back, so a month that agrees can have some. */ look: number;
    /** How its circle is drawn, and which of its halves has nothing: where something waits, the side that does not hold it. */ mark: 'closed' | 'waits' | 'alone' | 'failed'; missing: 'bank' | 'books' | 'both' | null };
export type Today = {
    business: string; currency: string; period: string; headline: string; woven: Woven;
    compared: { bank: number; books: number; both: number };
    open: Open[]; notes: Note[];
    settled: { label: string; value: string; href: string; kind?: StitchKind }[];
    confidence: string; high: boolean; checks: { passed: number; total: number };
    entries: { title: string; count: number; waiting: number; /** What the waiting ones wait for, in one sentence. They are for records that already need a person, so it never sounds like a second thing. Empty where none waits. */ waits: string; groups: { what: string; how: string; amount: string; check?: string }[] } | null;
    /** Set when a kind of spending has run high for months. It asks for a look and is not among what is open. */
    spending: string | null;
    cash: Cash; months: { title: string; detail: string; /** What is left to say beside the title. */ waits: string; list: Month[] } | null;
    /** Every month for the drawing, also when there is only one. */ circles: Month[];
    /** Where each 100 that came in went, by the categories of the books, or null where they name none. */ went: { name: string; percent: number; kept: boolean }[] | null;
};

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
export const inWords = (n: number) => WORDS[n] ?? String(n);
const many = (n: number, one: string, more = `${one}s`) => (n === 1 ? one : more);
const format = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const monthName = (period: string, year = true) => format(`${period}-01`, { month: 'long', ...(year ? { year: 'numeric' } : {}) });
const lastDay = (period: string) => { const [y, m] = period.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const dayAfter = (iso: string) => new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const oneYear = (months: string[]) => new Set(months.map(m => m.slice(0, 4))).size === 1;
const plain = (v: string) => groupDigits(v.replace(/^-/, ''));

/** A period the way a person says it: "March 2026", "January to March 2026" or, for a whole year, "2025". */
export function periodName(months: string[]): string {
    const first = months[0], last = months.at(-1)!;
    if (first === last) return monthName(first);
    if (!oneYear(months)) return `${monthName(first)} to ${monthName(last)}`;
    return first.endsWith('-01') && last.endsWith('-12') ? first.slice(0, 4) : `${monthName(first, false)} to ${monthName(last)}`;
}

/** The last step, which a page with its own button for it need not say. */
const UPLOAD = ' Then upload the new ledger on Documents.';
export const withoutUpload = (needs: string) => needs.endsWith(UPLOAD) ? needs.slice(0, -UPLOAD.length) : needs;
/** What stands out about a payment pattern, then what to do about it. */
const whyAndWhat = (p: ReturnType<typeof toCheck>) => p ? `${p.saw[0].toUpperCase()}${p.saw.slice(1)}. ${p.check}` : undefined;
const needs = (r: NeedsYouRecord, check: string | undefined) => check ? `${check}${r.reconciliation === 'UNIDENTIFIED' ? ' It is not in your books either: do not record it before you know.' : r.reconciliation === 'UNEXPLAINED' ? ' The entry in your books does not agree with it: compare the two as well.' : ''}`
    : r.reconciliation === 'UNIDENTIFIED' ? `Not in your books. Find out what it was for and enter it in your accounting system.${UPLOAD}`
    : r.reconciliation === 'UNEXPLAINED' ? `No rule explains it. Compare it with the original papers and correct your books.${UPLOAD}`
    : 'It looks unusual, and your books could not settle it. Check it against the original papers.';

export function entriesOf(r: ReconciliationOutcome | null, payee: Map<string, string>, needing: Open[]): Today['entries'] {
    // Every record whose entry waits needs a person as well, so it is never a second thing. It is named only where both are the one and the same.
    const open = new Set(needing.map(o => o.id)), waits = unidentifiedItems(r).map(i => `bank:${i.bankRecordId}`).filter(id => open.has(id));
    const all = r?.entries ?? [], named = all.filter(e => !isUnidentified(e)), waiting = all.length - named.length, alone = needing.length === 1 && waits.length === 1 && waiting === 1 ? needing[0] : null;
    if (!named.length) return null;
    return {
        title: `${named.length} ${many(named.length, 'entry', 'entries')} to enter`, count: named.length, waiting,
        waits: !waiting ? '' : alone ? `The entry for ${alone.payee} ${untilKnown(1)}.` : `${inWords(waiting)} more ${many(waiting, 'entry', 'entries')} ${untilKnown(waiting)}${!waits.length ? '' : waits.length > 1 ? ': they are among those that need you' : ': it is one of those that need you'}.`,
        groups: entryGroups(named, payee).map(({ what, how, amount, check }) => ({ what, how, amount, ...(check ? { check } : {}) })),
    };
}

const sizes = (into: bigint, out: bigint) => { const a = Math.abs(Number(into)), b = Math.abs(Number(out)), most = Math.max(a, b) || 1; return { inOf: a / most, outOf: b / most }; };
/** How many months of history the cash line shows. */
const LOOK_BACK = 24;
function cashOf(c: ProcessingContext, totals: NonNullable<ProcessingContext['outputs']['totals']>): Cash {
    const plan = c.outputs.cashPlan, flows = { cashIn: plain(totals.credits), cashOut: plain(totals.debits), net: signed(totals.net), ...sizes(toCents(totals.credits), toCents(totals.debits)) };
    if (plan?.status !== 'AVAILABLE') {
        const days = new Map<string, bigint>(), last = c.outputs.bankRows.reduce((t, r) => (r.date > t ? r.date : t), ''), observed: Point[] = [];
        for (const r of c.outputs.bankRows) days.set(r.date, (days.get(r.date) ?? 0n) + toCents(r.signedAmount));
        // A point for every day, also the quiet ones, so the same distance on the line is always the same time.
        for (let d = `${c.scope!.months[0]}-01`, running = 0n; d <= last; d = dayAfter(d)) observed.push({ label: format(d, { day: 'numeric', month: 'long' }), value: Number(running += days.get(d) ?? 0n) / 100 });
        return { title: 'What your cash did', ...flows, closing: null, next: null, noPlan: plan?.reason ?? 'This run has no cash plan.', candles: false, line: { of: 'movement', by: 'day', observed, planned: [] } };
    }
    const last = plan.history.at(-1)!, next = plan.projection[0], history = plan.history.slice(-LOOK_BACK), known = last.balance !== null && last.period === c.scope!.months.at(-1);
    let moved = 0n;
    const observed = known ? history.filter(h => h.balance !== null).map(h => ({ label: monthName(h.period), value: Number(h.balance) })) : history.map(h => ({ label: monthName(h.period), value: Number(moved += toCents(h.net)) / 100 }));
    const planned = plan.projection.map((p): Planned => {
        const at = known && p.balance !== null ? toCents(p.balance) : moved + toCents(p.cumulativeNet), range = p.range === null ? null : toCents(p.range);
        return { label: monthName(p.period), value: Number(at) / 100, low: range === null ? null : Number(at - range) / 100, high: range === null ? null : Number(at + range) / 100 };
    });
    return {
        title: known ? 'Cash at the bank' : 'What your cash did', ...flows, noPlan: null, candles: allCandlesOf(c) !== null,
        closing: known ? { date: format(lastDay(last.period), { day: 'numeric', month: 'long', year: 'numeric' }), amount: groupDigits(last.balance!) } : null,
        next: { month: monthName(next.period), net: signed(next.net), range: next.range && plain(next.range), balance: known && next.balance !== null ? groupDigits(next.balance) : null },
        line: { of: known ? 'balance' : 'movement', by: 'month', observed, planned },
    };
}

/** Next month's expected net, the same on every page: the cash plan's, or the six-month average when there is no plan. */
export function nextNet(o: ProcessingContext['outputs']): { net: string; detail: string } | null {
    const next = nextMonth(o);
    return next && { net: next.net, detail: `${monthName(next.period)}, ${next.from === 'CASH_PLAN' ? 'from the cash plan' : 'six-month average'}` };
}

const MONTH: Record<MonthTally['state'], Pick<Month, 'state' | 'word'>> = { AGREES: { state: 'agrees', word: 'Agrees' }, WAITS: { state: 'loose', word: 'Waits' }, NOT_COMPARED: { state: 'apart', word: 'Not compared' }, FAILED: { state: 'loose', word: 'Not confirmed' } };
const MARK: Record<MonthTally['state'], Month['mark']> = { AGREES: 'closed', WAITS: 'waits', NOT_COMPARED: 'alone', FAILED: 'failed' };
function circlesOf(t: Tally | null, alone: { period: string; side: 'BANK' | 'LEDGER' }[]): Month[] {
    const year = !!t && !oneYear(t.months.map(m => m.period));
    /** The side without a document, or without what the other one has. */
    const missing = (m: MonthTally): Month['missing'] => {
        if (m.state === 'NOT_COMPARED') return alone.find(a => a.period === m.period)?.side === 'BANK' ? 'books' : 'bank';
        if (m.state !== 'WAITS') return null;
        const noBank = m.open.some(s => !s.bank), noBooks = m.open.some(s => !s.books.length);
        return noBank === noBooks ? 'both' : noBank ? 'bank' : 'books';
    };
    return t ? t.months.map(m => ({ period: m.period, name: monthName(m.period, year), ...MONTH[m.state], look: m.look.length, mark: MARK[m.state], missing: missing(m) })) : [];
}
/** The five largest kinds of spending, the smaller ones together, and what stayed. Only for a period that took in more than went out: otherwise the parts are more than the whole. */
function wentOf(o: ProcessingContext['outputs']): Today['went'] {
    const k = o.classification, r = k && k.booksHaveCategories && k.checks.every(c => c.passed) ? riverOf(k) : null;
    if (!r || r.from.some(b => b.kind === 'balance') || !r.total) return null;
    const kept = r.to.filter(b => b.kind === 'balance'), spent = r.to.filter(b => b.kind !== 'balance'), rest = spent.filter((b, i) => b.kind === 'rest' || i > 3), share = (cents: bigint) => Number(cents * 10_000n / r.total) / 100;
    return [...spent.filter(b => !rest.includes(b)).map(b => ({ name: b.name, percent: share(b.cents), kept: false })), ...(rest.length ? [{ name: rest.length === 1 && rest[0].kind === 'category' ? rest[0].name : 'Everything else', percent: share(rest.reduce((t, b) => t + b.cents, 0n)), kept: false }] : []), ...kept.map(b => ({ name: 'Kept', percent: share(b.cents), kept: true }))];
}

/** Everything Today shows for a run, or null when the run has no results to show. */
export function readToday(c: ProcessingContext | null): Today | null {
    const woven = weave(c), o = c?.outputs;
    if (!c?.scope || !o?.totals || !woven?.stitches.length) return null;
    const s = c.scope, period = periodName(s.months), confidence = processingConfidence(c), high = confidence.status === 'MEASURED' && confidence.band === 'HIGH';
    const payee = new Map(o.bankRows.filter(namesCounterparty).map(r => [r.rowId, r.counterparty])), stitchOf = new Map(woven.stitches.flatMap(x => [...(x.bank ? [[`b${x.bank.id}`, x] as const] : []), ...x.books.map(b => [`l${b.id}`, x] as const)]));

    const records = needsYou(c), hung = records.flatMap(r => { const stitch = stitchOf.get(r.bankRecordId ? `b${r.bankRecordId}` : `l${r.ledgerRecordIds[0]}`); return stitch ? [{ r, stitch }] : []; });
    const open = hung.map(({ r, stitch }): Open => ({
        id: stitch.id, item: itemOf(r), date: format(dateOf(stitch), { day: 'numeric', month: 'long', ...(oneYear(s.months) ? {} : { year: 'numeric' }) }), payee: stitch.payee, amount: signed(fromCents(centsOf(stitch))),
        needs: needs(r, whyAndWhat(toCheck(o.anomalyResolution, r.bankRecordId))), href: r.reason === 'FLAGGED' ? '/anomalies' : '/reconciliation',
    }));

    const alone = o.notReconciled, { documents, rows: heldRows } = attentionCounts(c), one = alone.length === 1 ? alone[0] : null, side = (x: 'BANK' | 'LEDGER') => (x === 'BANK' ? 'bank statement' : 'books');
    const notes: Note[] = [
        ...(confidence.status === 'INCOMPLETE' ? [{ level: 'attention' as const, title: 'No confidence figure', detail: confidence.reason, href: '#how', verb: 'See why' }] : []),
        ...(confidence.status === 'MEASURED' && confidence.band === 'LOW' ? [{ level: 'attention' as const, count: `${confidence.percent}%`, title: 'Low confidence', detail: 'Do not rely on these figures yet.', href: '#how', verb: 'See why' }] : []),
        ...(alone.length ? [{ level: 'caution' as const, count: String(alone.length), title: `${many(alone.length, 'month')} not compared`, href: '/reconciliation#not-reconciled', verb: 'See why',
            detail: one ? `${monthName(one.period)}: only the ${side(one.side)} ${one.side === 'BANK' ? 'covers' : 'cover'} it.` : `Only one document covers each: ${alone.map(n => `${monthName(n.period)} (${side(n.side)})`).join(', ')}.` }] : []),
        ...(documents ? [{ level: 'caution' as const, count: String(documents), title: `${many(documents, 'document')} set aside`, detail: 'See the reason on Documents.', href: '/data', verb: 'See why' }] : []),
        ...(heldRows ? [{ level: 'caution' as const, count: String(heldRows), title: heldRows === 1 ? 'Row held back' : 'Rows held back', detail: `${heldRows === 1 ? 'It is' : 'They are'} left out of every total. See ${heldRows === 1 ? 'the line' : 'each line'} and why on Documents.`, href: '/data#held-back', verb: 'See why' }] : []),
        ...(confidence.status === 'MEASURED' && confidence.band === 'CHECK' ? [{ level: 'caution' as const, count: `${confidence.percent}%`, title: 'Check advised', detail: 'Most of the money is accounted for. Look at what fell short.', href: '#how', verb: 'See why' }] : []),
    ];

    const n = records.length, out = hung.filter(h => centsOf(h.stitch) < 0n).length, kind = out === n ? 'payment' : out === 0 && hung.length === n ? 'receipt' : 'record', unnamed = records.every(r => r.reconciliation);
    const explained = !!o.resolution && o.resolution.status !== 'CHECKS_FAILED' && high && confidence.explained.records === 0 && !heldRows;
    const headline = confidence.status === 'INCOMPLETE' || !o.resolution ? `The figures for ${period} are not confirmed`
        : confidence.band === 'LOW' ? `Do not rely on the figures for ${period} yet`
        : n ? `${inWords(n)} ${many(n, kind)} ${unnamed ? `${many(n, 'has', 'have')} no explanation` : `${many(n, 'needs', 'need')} you`}`
        : one ? `${monthName(one.period)} could not be compared` : alone.length ? `${inWords(alone.length)} months could not be compared`
        : documents ? `${inWords(documents)} ${many(documents, 'document')} could not be used`
        : heldRows ? `${inWords(heldRows)} ${many(heldRows, 'row')} could not be read`
        : explained ? 'Every payment and receipt is explained' : 'Most of the money is accounted for';

    const count = tally(c), circles = circlesOf(count, o.notReconciled), agree = count && monthsAgree(count), both = count?.both ?? 0, waiting = count?.notAtBank ?? 0, entries = entriesOf(o.resolution, payee, open), known = o.anomalyResolution?.corroborated ?? 0, checks = [...c.stages.flatMap(x => x.checks), ...ocrChecks(c)];
    return {
        business: s.businessName, currency: s.currency, period, headline, woven, open, notes, high, entries,
        compared: { bank: o.bank!.rows.length, books: o.ledger!.rows.length, both },
        settled: [
            { label: 'On both sides', value: String(both), kind: 'agrees' as const, href: '/transactions' },
            ...(entries ? [{ label: 'Entries prepared', value: String(entries.count), kind: 'drafted' as const, href: '#entries' }] : []),
            ...(waiting ? [{ label: KIND.waiting.title, value: String(waiting), kind: 'waiting' as const, href: '/reconciliation#reconciliation-outcome' }] : []),
            ...(known ? [{ label: 'Unusual, but in your books', value: String(known), href: '/anomalies' }] : []),
        ],
        confidence: confidence.status === 'MEASURED' ? `${confidence.percent}%` : 'No figure', checks: { passed: checks.filter(x => x.passed).length, total: checks.length },
        spending: spendingBriefly(spendingOf(o)), cash: cashOf(c, o.totals), circles, months: agree && { ...agree, list: circles }, went: wentOf(o),
    };
}
