import { patternsOf } from '../anomalies/rules';
import { needsYou } from '../demo/attention';
import type { ProcessingContext } from '../demo/pipeline';
import { formatValue, money } from '../grounded-qa/facts';
import { toCents, type SourceRow } from '../poc-anomalies/source';
import { payeeKeyOf } from '../reconciliation/links';

/**
 * What Fin asks a person, and what it remembers of the answers. Code chooses and words every question, from the verified records: only what
 * a person knows, no paper is needed for, and will still be true the next time. No model is asked. An answer is a person's word beside a
 * record: it changes no figure and closes no item.
 *
 * - PURPOSE: a payment the books do not hold, to someone the earlier months do not know. What was it for?
 * - LARGER: a payment far above what the payee was ever paid, which the books hold. Why?
 */
export const ASK_KINDS = ['PURPOSE', 'LARGER'] as const;
export type AskKind = typeof ASK_KINDS[number];
export type Direction = 'IN' | 'OUT';
export type Ask = { key: string; kind: AskKind; direction: Direction; /** Who or what it is about (`subjectOf`). */ subject: string; bankRecordId: string; question: string; why: string };
/** One question of this business that the team has answered, or that was skipped (`answer` is null). */
export type TeamAnswer = {
    id: string; kind: AskKind; direction: Direction; subject: string; question: string; answer: string | null;
    by: string | null; mine: boolean; /** Nobody with access holds it, so anyone may change it. */ open: boolean; at: string;
};
/** The database holds the same numbers (workspace-v18-fin-answers.sql). */
export const ANSWER_MAX = 300, SUBJECT_MAX = 160;

/** A payee seen in this many earlier months is a regular one: when the books miss it, that is a gap to fill, not something to explain. */
const REGULAR_MONTHS = 2;
const MONTH = /\b(jan(?:uary|uari)?|feb(?:ruary|ruari)?|mar(?:ch)?|mac|apr(?:il)?|may|mei|june?|july?|julai|aug(?:ust)?|ogos|sept?(?:ember)?|oct(?:ober)?|okt(?:ober)?|nov(?:ember)?|dec(?:ember)?|dis(?:ember)?)\b/g;
/** How a bank says that money moved, which tells no payment from another. */
const BANK_WORDS = new Set('payment payments pay paid transfer transfers tfr trf fund funds ibg giro fpx duitnow instant interbank bank banking online debit credit dr cr cash cheque chq deposit withdrawal withdraw atm card pos purchase misc other others sundry to from by of the a an no ref reference sent received receipt bayaran pindahan wang tunai'.split(' '));
type Named = Pick<SourceRow, 'counterparty' | 'description' | 'direction'>;
const directionOf = (r: Pick<SourceRow, 'direction'>): Direction => r.direction === 'Credit' ? 'IN' : 'OUT';

/** The payee, or without one the bank's own words for the payment. Null when neither tells it from any other. */
export function subjectOf(r: Named): string | null {
    const payee = payeeKeyOf(r.counterparty);
    if (payee) return `payee:${payee}`.slice(0, SUBJECT_MAX);
    const words = r.description.toLowerCase().replace(/^\s*\[(debit|credit)\]\s*/, '').replace(/\S*\d\S*/g, ' ').replace(/[^\p{L}]+/gu, ' ').replace(MONTH, ' ').trim().split(/\s+/);
    return words.some(w => w.length > 2 && !BANK_WORDS.has(w)) ? `words:${words.join(' ')}`.slice(0, SUBJECT_MAX) : null;
}

const longDate = (iso: string) => formatValue({ kind: 'DATE', iso });
function wordsOf(kind: AskKind, r: SourceRow): string {
    const cents = BigInt(r.amount.replace(/\D/g, '')), amount = formatValue(money(cents, r.currency)), payee = payeeKeyOf(r.counterparty), out = r.direction === 'Debit';
    const what = payee ? `the ${amount} ${out ? 'to' : 'from'} ${r.counterparty.trim().slice(0, 120)} on ${longDate(r.date)}` : `the ${amount} ${out ? 'paid' : 'received'} on ${longDate(r.date)}, “${r.description.replace(/^\s*\[(debit|credit)\]\s*/i, '').trim().slice(0, 80)}”,`;
    return kind === 'PURPOSE' ? `What was ${what} for?` : `Why was ${what} so much more than usual?`;
}

/** Everything worth asking about this period, one question for each subject: first what nothing explains, then the largest money. */
export function asksOf(c: ProcessingContext | null): Ask[] {
    if (!c?.scope) return [];
    const { outputs } = c, rows = new Map(outputs.bankRows.map(r => [r.rowId, r])), flags = new Map((outputs.anomalyResolution?.items ?? []).map(a => [a.row.rowId, a]));
    const months = new Map<string, Set<string>>(), seen = (r: Named) => { const subject = subjectOf(r); return subject && `${directionOf(r)}:${subject}`; };
    for (const r of [...(outputs.history.accepted ? outputs.history.rows : []), ...outputs.bankRows]) { const k = seen(r); if (k) months.set(k, (months.get(k) ?? new Set()).add(r.period)); }
    // Entries of the books that no rule tied to the bank: one of the same amount is something to compare, so the books may hold the payment after all.
    const untied = new Set((outputs.resolution?.periods ?? []).flatMap(p => p.items).flatMap(i => !i.bankRecordId && ['UNEXPLAINED', 'ENTRY_PREPARED', 'TIMING_OPEN'].includes(i.resolution) ? i.ledgerRecordIds : []));
    const loose = new Set((outputs.reconciliation?.rows.ledger ?? []).filter(r => untied.has(r.recordId)).map(r => BigInt(r.signedCents)));
    const found = needsYou(c).flatMap((n): { ask: Ask; cents: bigint }[] => {
        const r = n.bankRecordId ? rows.get(n.bankRecordId) : undefined, subject = r && subjectOf(r);
        if (!r || !subject) return [];
        const direction = directionOf(r), larger = patternsOf(flags.get(r.rowId) ?? { findings: [] }).find(p => p.ruleId === 'FAR_ABOVE_USUAL');
        const regular = [...months.get(`${direction}:${subject}`) ?? []].filter(m => m < r.period).length >= REGULAR_MONTHS;
        const kind: AskKind | null = n.reconciliation === 'UNIDENTIFIED' && !regular && !loose.has(toCents(r.signedAmount)) ? 'PURPOSE' : larger ? 'LARGER' : null;
        if (!kind) return [];
        const why = kind === 'LARGER' ? `${larger!.saw[0].toUpperCase()}${larger!.saw.slice(1)}.` : 'Your books do not hold it, and nothing in your records says what it was for.';
        return [{ ask: { key: `${kind}:${direction}:${subject}`, kind, direction, subject, bankRecordId: r.rowId, question: wordsOf(kind, r), why }, cents: n.cents }];
    }).sort((a, b) => ASK_KINDS.indexOf(a.ask.kind) - ASK_KINDS.indexOf(b.ask.kind) || (a.cents < b.cents ? 1 : a.cents > b.cents ? -1 : 0));
    const asked = new Set<string>();
    return found.flatMap(f => { if (asked.has(f.ask.key)) return []; asked.add(f.ask.key); return [f.ask]; });
}
export const askOf = (c: ProcessingContext, key: string): Ask | null => asksOf(c).find(a => a.key === key) ?? null;
/** What nobody has answered or skipped yet. */
export const stillToAsk = (asks: Ask[], answers: TeamAnswer[]): Ask[] => asks.filter(a => !answers.some(t => t.kind === a.kind && t.direction === a.direction && t.subject === a.subject));

/** What the team said about the payee of one bank record. `about`: the question it answered, when that was another payment. */
export type Remembered = TeamAnswer & { answer: string; about: string | null };
export function saidAbout(r: SourceRow, answers: TeamAnswer[]): Remembered[] {
    const subject = subjectOf(r);
    return subject ? answers.flatMap(t => t.answer !== null && t.direction === directionOf(r) && t.subject === subject ? [{ ...t, answer: t.answer, about: t.question === wordsOf(t.kind, r) ? null : t.question }] : []) : [];
}
export function answersAbout(c: ProcessingContext, bankRecordId: string | null, answers: TeamAnswer[]): Remembered[] {
    const r = bankRecordId && answers.length ? c.outputs.bankRows.find(x => x.rowId === bankRecordId) : undefined;
    return r ? saidAbout(r, answers) : [];
}
