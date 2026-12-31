/**
 * What the public page shows of the fictional sample: one finished run, read into words and figures. Every value comes
 * from the run and every reason is the reconciliation's own sentence, so the page cannot claim more than FinGence did.
 * Pure: no I/O, no storage.
 */
import { processingConfidence } from '../confidence';
import type { DocumentRole, ProcessingContext } from '../demo/pipeline';
import { qaFacts } from '../demo/questions';
import { groupDigits } from '../poc-anomalies/format';
import { fromCents } from '../poc-anomalies/source';
import { answerQuestion } from '../poc-finance-qa/answer';
import type { ItemCategory } from '../poc-reconciliation/statement';
import { tally } from '../reconciliation/tally';
import { readToday, type Cash } from '../today';
import { dateOf, KIND, weave, type Side, type Stitch, type Woven } from '../woven/stitches';

export { SAMPLE_FILES } from './files';

const TITLE: Partial<Record<ItemCategory, string>> = {
    LEDGER_AMOUNT_ERROR: 'The books have the wrong amount', DUPLICATE_LEDGER_POSTING: 'The books have it twice',
    BANK_CHARGE_NOT_IN_LEDGER: 'The bank took a fee', RECEIPT_NOT_IN_LEDGER: 'The books missed a receipt',
    UNPRESENTED_CHEQUE: 'A cheque has not been cashed', DEPOSIT_IN_TRANSIT: 'A deposit is not at the bank yet',
};

export type Difference = { id: string; day: string; who: string; gap: string; title: string; bank: string; books: string; reason: string };
/** One question to the fixed rules, as the visitor reads it. A refusal is an answer too. */
export type Answer = { question: string; answered: boolean; headline: string; detail: string };
export type Showcase = {
    files: { name: string; as: string }[]; read: { bank: number; books: number; history: number; months: number; checks: { passed: number; total: number }; confidence: string | null };
    unusual: { total: number; explained: number; items: { id: string; day: string; who: string; amount: string; explained: boolean }[] };
    /** Payments by the books' own categories, the largest first; `share` is a percentage of the largest, for its bar. */
    spending: { name: string; amount: string; share: number; thread: number }[];
    plan: { month: string; net: string; range: string | null; line: Cash['line'] } | null; answers: Answer[];
    woven: Woven; both: number; bankRecords: number; bookEntries: number; entries: number; differences: Difference[];
    report: { month: string; currency: string; moneyIn: string; moneyOut: string; bank: string; books: string; difference: string };
};

const ROLE: Record<DocumentRole, string> = { BANK_STATEMENT: 'Bank statement', GENERAL_LEDGER: 'Cash ledger', BANK_HISTORY: 'Bank history', MONTHLY_FIGURES: 'Monthly figures' };
const BAND = { HIGH: 'High', CHECK: 'Check advised', LOW: 'Low' };
const QUESTIONS = ['Which transactions require review?', 'What is net profit?', 'How much cash movement was recorded?'];
/** The kinds of payment shown; the rest of a longer list says little on an introduction. */
const MOST = 5;

const on = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const day = (iso: string) => on(iso, { day: 'numeric', month: 'short' });
const record = (r: Side) => `${day(r.date)}, ${groupDigits(fromCents(r.cents))}`;

/** The page's view of a finished run, or null when there is none to show. */
export function readShowcase(c: ProcessingContext | null): Showcase | null {
    const woven = weave(c), count = tally(c), o = c?.outputs;
    if (!c || !woven || !count || !o?.totals || !o.reconciliation || !o.resolution) return null;
    const items = o.resolution.periods.flatMap(p => p.items);
    const differences = woven.stitches.filter(s => s.kind !== 'agrees' && s.kind !== 'dates').map((s: Stitch): Difference => {
        const item = items.find(i => (s.bank ? i.bankRecordId === s.bank.id : s.books.some(b => i.ledgerRecordIds.includes(b.id))));
        const [first] = s.books;
        return {
            id: s.id, day: day(dateOf(s)), who: s.payee, gap: groupDigits((item?.effect ?? '0.00').replace('-', '')), title: (item && TITLE[item.category]) ?? KIND[s.kind].title,
            bank: s.bank ? record(s.bank) : 'Nothing', books: first ? `${record(first)}${s.books.length > 1 ? ', twice' : ''}` : 'Nothing', reason: item?.summary ?? KIND[s.kind].detail,
        };
    });
    const cash = o.reconciliation.cashMovement, sure = processingConfidence(c), month = on(`${woven.months[0]}-01`, { month: 'long', year: 'numeric' });
    const looked = o.anomalyResolution?.items ?? [], thread = new Map(woven.groups.map(g => [g.name, g.thread]));
    const paid = (o.classification?.current.categories ?? []).map(x => ({ name: x.category, cents: -BigInt(x.outCents) })).filter(x => x.cents > 0n).sort((a, b) => (a.cents < b.cents ? 1 : a.cents > b.cents ? -1 : a.name.localeCompare(b.name))).slice(0, MOST);
    const plain = (x: string) => x.replaceAll(here, month).replaceAll('uploaded bank source', 'bank statement');
    const today = readToday(c)?.cash, facts = qaFacts(c), here = `${c.scope!.businessId} · ${c.scope!.period}`;
    return {
        files: c.documents.flatMap(d => (d.role ? [{ name: d.name, as: ROLE[d.role] }] : [])),
        read: { bank: o.bankRows.length, books: o.ledger!.rows.length, history: o.history.accepted ? o.history.rows.length : 0, months: o.history.accepted ? new Set(o.history.rows.map(r => r.period)).size : 0, checks: sure.checks, confidence: sure.status === 'MEASURED' ? `${sure.percent}%, ${BAND[sure.band]}` : null },
        unusual: {
            total: looked.length, explained: looked.filter(a => a.resolution === 'CORROBORATED_BY_BOOKS').length,
            items: looked.map(a => ({ id: a.row.rowId, day: day(a.row.date), who: a.row.counterparty, amount: groupDigits(a.row.amount), explained: a.resolution === 'CORROBORATED_BY_BOOKS' })),
        },
        spending: paid.map(x => ({ name: x.name, amount: groupDigits(fromCents(x.cents)), share: Number((x.cents * 100n) / paid[0].cents), thread: thread.get(x.name) ?? 5 })),
        plan: today?.next ? { month: today.next.month, net: today.next.net, range: today.next.range, line: today.line } : null,
        // The rules name a run by its business and month codes, and a document as uploaded. A visitor knows the month, and uploaded nothing.
        answers: facts ? QUESTIONS.map(q => answerQuestion(facts, q)).map(a => ({ question: a.question, answered: a.status === 'ANSWERED', headline: plain(a.headline), detail: plain(a.interpretation) })) : [],
        woven, differences, both: count.both, entries: count.entries,
        bankRecords: woven.stitches.filter(s => s.bank).length, bookEntries: woven.stitches.reduce((n, s) => n + s.books.length, 0),
        report: {
            month, currency: woven.currency, moneyIn: groupDigits(o.totals.credits), moneyOut: groupDigits(o.totals.debits),
            bank: groupDigits(cash.bank), books: groupDigits(cash.ledger), difference: groupDigits(cash.signedDifference),
        },
    };
}

/** The same run for the report a visitor takes away: the app keeps documents in the tab, and the public page keeps nothing. */
export function forVisitor(c: ProcessingContext): ProcessingContext {
    const report = c.outputs.report;
    if (!report) return c;
    const limitations = report.limitations.map(x => (x.startsWith('Processed in this browser only') ? 'Processed in the browser of the person who downloaded it. Nothing was uploaded or kept.' : x));
    return { ...c, outputs: { ...c.outputs, report: { ...report, limitations } } };
}
