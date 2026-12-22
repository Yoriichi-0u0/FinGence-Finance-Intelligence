/**
 * Today, as facts: the one thing to know about a run, what needs a person, what was settled without one, and the cash.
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
import { attentionCounts, needsYou, type NeedsYouRecord } from '../demo/attention';
import type { ProcessingContext } from '../demo/pipeline';
import { groupDigits } from '../poc-anomalies/format';
import { fromCents, namesCounterparty, toCents } from '../poc-anomalies/source';
import { CATEGORY_LABEL, type ItemCategory } from '../poc-reconciliation/statement';
import { CASH_ACCOUNT, TO_BE_IDENTIFIED, type CorrectingEntry, type ReconciliationOutcome } from '../reconciliation/reconcile';
import { itemOf } from '../workspace/work';
import { centsOf, dateOf, weave, type Stitch, type StitchKind, type Woven } from '../woven/stitches';

/** Something to know that is not one payment, so it has no place on the cloth. */
export type Note = { level: 'attention' | 'caution'; count?: string; title: string; detail: string; href: string; verb: string };
/** One open record: `id` is its stitch, `item` the name the team takes it by (lib/workspace/work.ts), and `needs` says why it is open and what to do about it. */
export type Open = { id: string; item: string; date: string; payee: string; amount: string; needs: string; href: string };
export type Point = { label: string; value: number };
export type Planned = Point & { low: number | null; high: number | null };
export type Cash = {
    title: string; cashIn: string; cashOut: string; net: string;
    /** The last month-end balance, only when every running balance in the history agrees with its records. */
    closing: { date: string; amount: string } | null;
    next: { month: string; net: string; range: string | null; balance: string | null } | null;
    noPlan: string | null;
    line: { of: 'balance' | 'movement'; by: 'month' | 'day'; observed: Point[]; planned: Planned[] };
};
export type Month = { period: string; name: string; state: Extract<StitchKind, 'agrees' | 'loose' | 'apart'>; word: string };
export type Today = {
    business: string; currency: string; period: string; headline: string; woven: Woven;
    compared: { bank: number; books: number; both: number };
    open: Open[]; notes: Note[];
    settled: { label: string; value: string; href: string; kind?: StitchKind }[];
    confidence: string; high: boolean; checks: { passed: number; total: number };
    entries: { title: string; count: number; waiting: number; groups: { what: string; how: string; amount: string }[] } | null;
    cash: Cash; months: { title: string; detail: string; list: Month[] } | null;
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
const signed = (v: string) => `${v.startsWith('-') ? '−' : '+'}${plain(v)}`;

/** A period the way a person says it: "March 2026", "January to March 2026" or, for a whole year, "2025". */
export function periodName(months: string[]): string {
    const first = months[0], last = months.at(-1)!;
    if (first === last) return monthName(first);
    if (!oneYear(months)) return `${monthName(first)} to ${monthName(last)}`;
    return first.endsWith('-01') && last.endsWith('-12') ? first.slice(0, 4) : `${monthName(first, false)} to ${monthName(last)}`;
}

const needs = (r: NeedsYouRecord) => r.reconciliation === 'UNIDENTIFIED' ? 'Not in your books. Find out what it was for, record it, then process again.'
    : r.reconciliation === 'UNEXPLAINED' ? 'No rule explains it. Compare it with the original papers, correct your books, then process again.'
    : 'It looks unusual, and your books could not settle it. Check it against the original papers.';

const MARKS: ReadonlySet<string> = new Set(Object.values(TO_BE_IDENTIFIED));
const account = (name: string) => (name === CASH_ACCOUNT ? 'Cash at bank' : name);
/** What a group of entries is, for `n` of them, and whom they were for when that is one payee. */
const WHAT: Partial<Record<ItemCategory, (n: number, whom: string | null) => string>> = {
    BANK_CHARGE_NOT_IN_LEDGER: n => many(n, 'bank charge'),
    RECEIPT_NOT_IN_LEDGER: (n, whom) => `${many(n, 'receipt')}${whom ? ` from ${whom}` : ' your books miss'}`,
    PAYMENT_NOT_IN_LEDGER: (n, whom) => `${many(n, 'payment')}${whom ? ` to ${whom}` : ' your books miss'}`,
    LEDGER_AMOUNT_ERROR: n => `${many(n, 'amount')} corrected to the bank’s`,
    DUPLICATE_LEDGER_POSTING: n => `${many(n, 'entry', 'entries')} your books hold twice`,
    DUPLICATE_BANK_PAYMENT: n => `${many(n, 'payment')} the bank made twice`,
    DUPLICATE_BANK_RECEIPT: n => `${many(n, 'receipt')} the bank shows twice`,
};
/** These change an entry that is already in the books, so they have no account of their own to name. */
const CORRECTION: Partial<Record<ItemCategory, string>> = { LEDGER_AMOUNT_ERROR: 'In the account each entry is already in', DUPLICATE_LEDGER_POSTING: 'The extra one is reversed' };

function entriesOf(r: ReconciliationOutcome | null, payee: Map<string, string>): Today['entries'] {
    const all = r?.entries ?? [], open = (e: CorrectingEntry) => MARKS.has(e.debit.account) || MARKS.has(e.credit.account), named = all.filter(e => !open(e));
    if (!named.length) return null;
    const groups = new Map<string, CorrectingEntry[]>();
    for (const e of named) { const key = CORRECTION[e.category] ? e.category : `${e.category}|${e.debit.account}|${e.credit.account}`; groups.set(key, [...(groups.get(key) ?? []), e]); }
    return {
        title: `${named.length} ${many(named.length, 'entry is', 'entries are')} prepared for your books`, count: named.length, waiting: all.length - named.length,
        groups: [...groups.values()].map(g => {
            const e = g[0], whom = new Set(g.map(x => x.sourceRecordIds.map(id => payee.get(id)).find(Boolean) ?? null));
            return {
                what: `${g.length} ${WHAT[e.category]?.(g.length, whom.size === 1 ? [...whom][0] : null) ?? CATEGORY_LABEL[e.category].toLowerCase()}`,
                how: CORRECTION[e.category] ?? `Debit ${account(e.debit.account)}, credit ${account(e.credit.account)}`,
                amount: signed(fromCents(g.reduce((t, x) => t + toCents(x.cashEffect), 0n))),
            };
        }),
    };
}

/** How many months of history the cash line shows. */
const LOOK_BACK = 24;
function cashOf(c: ProcessingContext, totals: NonNullable<ProcessingContext['outputs']['totals']>, high: boolean): Cash {
    const plan = c.outputs.cashPlan, flows = { cashIn: plain(totals.credits), cashOut: plain(totals.debits), net: signed(totals.net) };
    if (plan?.status !== 'AVAILABLE') {
        const days = new Map<string, bigint>(), last = c.outputs.bankRows.reduce((t, r) => (r.date > t ? r.date : t), ''), observed: Point[] = [];
        for (const r of c.outputs.bankRows) days.set(r.date, (days.get(r.date) ?? 0n) + toCents(r.signedAmount));
        // A point for every day, also the quiet ones, so the same distance on the line is always the same time.
        for (let d = `${c.scope!.months[0]}-01`, running = 0n; d <= last; d = dayAfter(d)) observed.push({ label: format(d, { day: 'numeric', month: 'long' }), value: Number(running += days.get(d) ?? 0n) / 100 });
        return { title: 'What your cash did', ...flows, closing: null, next: null, noPlan: plan?.reason ?? 'This run has no cash plan.', line: { of: 'movement', by: 'day', observed, planned: [] } };
    }
    const last = plan.history.at(-1)!, next = plan.projection[0], history = plan.history.slice(-LOOK_BACK), known = last.balance !== null && last.period === c.scope!.months.at(-1);
    let moved = 0n;
    const observed = known ? history.filter(h => h.balance !== null).map(h => ({ label: monthName(h.period), value: Number(h.balance) })) : history.map(h => ({ label: monthName(h.period), value: Number(moved += toCents(h.net)) / 100 }));
    const planned = plan.projection.map((p): Planned => {
        const at = known && p.balance !== null ? toCents(p.balance) : moved + toCents(p.cumulativeNet), range = p.range === null ? null : toCents(p.range);
        return { label: monthName(p.period), value: Number(at) / 100, low: range === null ? null : Number(at - range) / 100, high: range === null ? null : Number(at + range) / 100 };
    });
    return {
        title: !known ? 'What your cash did' : high ? 'Cash is already right' : 'Cash at the bank', ...flows, noPlan: null,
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

/** How many months that are not settled are named before the rest are counted. */
const NAMED_MONTHS = 3;
function monthsOf(c: ProcessingContext, open: Stitch[]): Today['months'] {
    const r = c.outputs.resolution, alone = new Set(c.outputs.notReconciled.map(n => n.period)), all = [...new Set([...c.scope!.months, ...alone])].sort();
    if (!r || all.length < 2) return null;
    const said: string[] = [];
    const list = all.map((period): Month => {
        const waits = open.filter(s => dateOf(s).startsWith(period)), status = r.periods.find(p => p.period === period)?.status, name = monthName(period, !oneYear(all));
        if (alone.has(period)) { said.push(`${name} was not compared.`); return { period, name, state: 'apart', word: 'Not compared' }; }
        if (waits.length) { said.push(`${name} waits for ${waits.length === 1 ? waits[0].payee : `${waits.length} records`}.`); return { period, name, state: 'loose', word: 'Waits' }; }
        if (r.status !== 'CHECKS_FAILED' && (status === 'BALANCED' || status === 'BALANCED_AFTER_ENTRIES')) return { period, name, state: 'agrees', word: 'Settled' };
        said.push(`The checks for ${name} did not all pass.`);
        return { period, name, state: 'loose', word: 'Not settled' };
    });
    const done = list.filter(m => m.state === 'agrees').length, rest = said.length - NAMED_MONTHS, where = done === all.length ? 'every month' : 'the settled months';
    return {
        title: done === all.length ? `All ${done} months are settled` : done ? `${done} of ${all.length} months are settled` : 'No month is settled yet', list,
        detail: [...(done ? [`${r.entries.length ? 'With the prepared entries, your' : 'Your'} books agree with the bank in ${where}.`] : []), ...said.slice(0, NAMED_MONTHS), ...(rest > 0 ? [`${rest} more ${many(rest, 'month waits', 'months wait')}.`] : [])].join(' '),
    };
}

/** Everything Today shows for a run, or null when the run has no results to show. */
export function readToday(c: ProcessingContext | null): Today | null {
    const woven = weave(c), o = c?.outputs;
    if (!c?.scope || !o?.totals || !woven?.stitches.length) return null;
    const s = c.scope, period = periodName(s.months), during = `${/ to /.test(period) ? 'from' : 'in'} ${period}`, confidence = processingConfidence(c), high = confidence.status === 'MEASURED' && confidence.band === 'HIGH';
    const payee = new Map(o.bankRows.filter(namesCounterparty).map(r => [r.rowId, r.counterparty])), stitchOf = new Map(woven.stitches.flatMap(x => [...(x.bank ? [[`b${x.bank.id}`, x] as const] : []), ...x.books.map(b => [`l${b.id}`, x] as const)]));

    const records = needsYou(c), hung = records.flatMap(r => { const stitch = stitchOf.get(r.bankRecordId ? `b${r.bankRecordId}` : `l${r.ledgerRecordIds[0]}`); return stitch ? [{ r, stitch }] : []; });
    const open = hung.map(({ r, stitch }): Open => ({
        id: stitch.id, item: itemOf(r), date: format(dateOf(stitch), { day: 'numeric', month: 'long', ...(oneYear(s.months) ? {} : { year: 'numeric' }) }), payee: stitch.payee, amount: signed(fromCents(centsOf(stitch))),
        needs: needs(r), href: r.reason === 'FLAGGED' ? '/anomalies' : '/reconciliation',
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
        : n ? `${inWords(n)} ${many(n, kind)} ${during} ${unnamed ? `${many(n, 'has', 'have')} no explanation` : `${many(n, 'needs', 'need')} you`}`
        : one ? `${monthName(one.period)} could not be compared` : alone.length ? `${inWords(alone.length)} months could not be compared`
        : documents ? `${inWords(documents)} ${many(documents, 'document')} could not be used`
        : heldRows ? `${inWords(heldRows)} ${many(heldRows, 'row')} could not be read`
        : explained ? `Every payment and receipt ${during} is explained` : `Most of the money ${during} is accounted for`;

    const k = woven.counts, both = k.agrees + k.dates, entries = entriesOf(o.resolution, payee), known = o.anomalyResolution?.corroborated ?? 0, checks = [...c.stages.flatMap(x => x.checks), ...ocrChecks(c)];
    return {
        business: s.businessName, currency: s.currency, period, headline, woven, open, notes, high, entries,
        compared: { bank: o.bank!.rows.length, books: o.ledger!.rows.length, both },
        settled: [
            { label: 'On both sides', value: String(both), kind: 'agrees' as const, href: '/transactions' },
            ...(entries ? [{ label: 'Entries prepared', value: String(entries.count), kind: 'drafted' as const, href: '#entries' }] : []),
            ...(k.waiting ? [{ label: 'On their way to the bank', value: String(k.waiting), kind: 'waiting' as const, href: '/reconciliation#reconciliation-outcome' }] : []),
            ...(known ? [{ label: 'Looked unusual, in your books', value: String(known), href: '/anomalies' }] : []),
        ],
        confidence: confidence.status === 'MEASURED' ? `${confidence.percent}%` : 'No figure', checks: { passed: checks.filter(x => x.passed).length, total: checks.length },
        cash: cashOf(c, o.totals, high), months: monthsOf(c, hung.map(h => h.stitch)),
    };
}
