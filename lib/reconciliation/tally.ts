import { needsYou } from '../demo/attention';
import type { ProcessingContext } from '../demo/pipeline';
import { centsOf, dateOf, weave, type Stitch } from '../woven/stitches';
import { isUnidentified } from './reconcile';

export { standing } from './reconcile';

/**
 * How much agrees, how much there is to enter and what is open: the one count that every page, report and answer gives. Nobody counts by
 * themselves, because each way of counting is right in its own terms and a reader who meets two of them trusts neither.
 *
 * Every payment and receipt is one thing, however many records it has, and is in exactly one of five groups (`weave`). The first pass of the
 * matcher counts otherwise (one month at a time, lines and not things) and is for the Technical log and the list of every record.
 */
export type MonthTally = {
    period: string;
    /** AGREES: with the ready entries, nothing between bank and books is open in it. FAILED: a check of FinGence itself did not pass. */
    state: 'AGREES' | 'WAITS' | 'NOT_COMPARED' | 'FAILED';
    /** What bank and books do not agree about, and what both hold but somebody has to look at. The second holds no month back. */
    open: Stitch[]; look: Stitch[];
};
export type Tally = {
    /** Payments and receipts, each once. The five groups below add up to it. */
    all: number;
    /** Bank and books hold it with the same amount, whatever the day, the month or the reference. `otherDay`: how many of them on two dates. */
    both: number; otherDay: number;
    /** Payments and receipts that a ready entry corrects. Not the number of entries: one that is booked three times takes two. */
    corrected: number;
    notAtBank: number;
    /** Bank and books do not agree about it, and no rule settles it. A part of what needs a person: that also holds payments that only look unusual. */
    open: number;
    /** In a month that only one of the two documents covers. */
    notCompared: number;
    /** Entries that can be entered now. `drafts`: those of open payments, which wait until somebody knows what they were for. */
    entries: number; drafts: number;
    /** Records in each document. `both` is also how many bank records the books hold. */
    bank: number; books: number;
    /** Every month either document covers, in order. */
    months: MonthTally[]; agree: number;
};

const kept = new WeakMap<ProcessingContext, Tally | null>();
/**
 * Null when nothing was reconciled. The same run gives the same object, so many places may ask. `only`: some months of it, where each payment
 * and receipt counts in the month it is dated, so the months always add up to the whole.
 */
export function tally(c: ProcessingContext | null, only?: string[]): Tally | null {
    if (!c?.scope) return null;
    if (only && c.scope.months.some(m => !only.includes(m))) return count(c, new Set(only));
    if (!kept.has(c)) kept.set(c, count(c));
    return kept.get(c)!;
}
function count(c: ProcessingContext, only?: Set<string>): Tally | null {
    const woven = weave(c), o = c.outputs, r = o.resolution;
    if (!woven || !r) return null;
    const inside = (date: string) => !only || only.has(date.slice(0, 7)), stitches = woven.stitches.filter(s => inside(dateOf(s))), n = (kind: Stitch['kind']) => stitches.filter(s => s.kind === kind).length;
    const entries = r.entries.filter(e => !only || only.has(e.period)), drafts = entries.filter(isUnidentified).length, alone = new Set(o.notReconciled.map(n => n.period)), look = new Set(needsYou(c).filter(x => !x.reconciliation).map(x => x.bankRecordId));
    const months = [...new Set([...c.scope!.months, ...alone])].filter(inside).sort().map((period): MonthTally => {
        const mine = stitches.filter(s => dateOf(s).startsWith(period)), open = mine.filter(s => s.kind === 'loose'), status = r.periods.find(p => p.period === period)?.status;
        return { period, open, look: mine.filter(s => s.bank && look.has(s.bank.id)), state: alone.has(period) || !status ? 'NOT_COMPARED' : r.status === 'CHECKS_FAILED' || status === 'CHECKS_FAILED' ? 'FAILED' : open.length ? 'WAITS' : 'AGREES' };
    });
    return {
        all: stitches.length, both: n('agrees') + n('dates'), otherDay: n('dates'), corrected: n('drafted'), notAtBank: n('waiting'), open: n('loose'), notCompared: n('apart'),
        entries: entries.length - drafts, drafts, bank: o.bank!.rows.filter(x => inside(x.date)).length, books: o.ledger!.rows.filter(x => inside(x.date)).length, months, agree: months.filter(m => m.state === 'AGREES').length,
    };
}

// ---- The same words everywhere -----------------------------------------------------------------------------------------
const named = (period: string, year: boolean) => new Date(`${period}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const list = (parts: string[]) => parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`;
export const entriesReady = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'} ready to enter`;

/** How many months are named before the rest are counted. */
const NAMED = 3;
/** The months of one kind, by name: "March", or "February and March". With their year where they span two. */
const monthsOf = (t: Tally, state: MonthTally['state']) => { const years = new Set(t.months.map(m => m.period.slice(0, 4))).size > 1; return t.months.filter(m => m.state === state).map(m => named(m.period, years)); };
/**
 * What is left between bank and books once the ready entries are in. It says that they agree only of what was compared, and says nothing of the
 * kind when a check of FinGence itself failed.
 */
export function afterEntries(t: Tally): string {
    if (monthsOf(t, 'FAILED').length) return 'A check of FinGence itself did not pass, so no result here is final.';
    const left = [...(t.open ? [`${t.open} open ${t.open === 1 ? 'record' : 'records'}`] : []), ...(t.notAtBank ? [`${t.notAtBank} that ${t.notAtBank === 1 ? 'is' : 'are'} not at the bank yet`] : [])], one = t.open + t.notAtBank === 1;
    const once = t.entries ? `Once you have entered the ${t.entries === 1 ? 'entry' : `${t.entries} entries`}, ` : '', alone = monthsOf(t, 'NOT_COMPARED'), who = alone.length ? 'the months that were compared' : 'they';
    const said = left.length ? once ? `${once}${list(left)} ${one ? 'is' : 'are'} left.` : `What is left: ${list(left)}.` : once ? `${once}${who} agree.` : `${who[0].toUpperCase()}${who.slice(1)} agree.`;
    return alone.length ? `${said} ${alone.length > NAMED ? `${alone.length} months` : list(alone)} ${alone.length === 1 ? 'was' : 'were'} not compared, because only one document covers ${alone.length === 1 ? 'it' : 'each'}.` : said;
}

/**
 * How many months agree, and what the others wait for. A month can agree and still hold a payment that somebody has to look at, because both
 * sides have it: that is said too, so nobody reads "agrees" as "nothing left to do". Null for a single month.
 */
export function monthsAgree(t: Tally): { title: string; detail: string; /** The same without the sentence that says the title again. */ waits: string } | null {
    const all = t.months.length, years = new Set(t.months.map(m => m.period.slice(0, 4))).size > 1, name = (m: MonthTally) => named(m.period, years), who = (s: Stitch[]) => s.length === 1 ? s[0].payee : `${s.length} records`;
    if (all < 2) return null;
    const waits = t.months.filter(m => m.state !== 'AGREES'), rest = (state: MonthTally['state']) => waits.slice(NAMED).filter(m => m.state === state).length, waiting = rest('WAITS'), alone = rest('NOT_COMPARED'), failed = rest('FAILED');
    const said = (m: MonthTally) => m.state === 'NOT_COMPARED' ? `${name(m)} was not compared.` : m.state === 'FAILED' ? `The checks for ${name(m)} did not all pass.` : `${name(m)} waits for ${who(m.open)}.`, more = (n: number) => `${n} more ${n === 1 ? 'month' : 'months'}`;
    const look = t.months.filter(m => m.state === 'AGREES' && m.look.length), looks = look.reduce((n, m) => n + m.look.length, 0);
    const open = [
        ...waits.slice(0, NAMED).map(said),
        ...(waiting ? [`${more(waiting)} ${waiting === 1 ? 'waits' : 'wait'}.`] : []), ...(alone ? [`${more(alone)} ${alone === 1 ? 'was' : 'were'} not compared.`] : []), ...(failed ? [`The checks for ${more(failed)} did not all pass.`] : []),
        ...(looks === 1 ? [`${name(look[0])} agrees, and its ${centsOf(look[0].look[0]) < 0n ? 'payment to' : 'receipt from'} ${look[0].look[0].payee} still needs you.`] : looks ? [`${looks} records in the months that agree still need you.`] : []),
    ].join(' ');
    return {
        title: t.agree === all ? `All ${all} months agree` : t.agree ? `${t.agree} of ${all} months ${t.agree === 1 ? 'agrees' : 'agree'}` : 'No month agrees yet', waits: open,
        detail: [...(t.agree ? [`${t.entries ? 'With the ready entries, bank' : 'Bank'} and books agree in ${t.agree === all ? 'every month' : `${t.agree} ${t.agree === 1 ? 'month' : 'months'}`}.`] : []), ...(open ? [open] : [])].join(' '),
    };
}
