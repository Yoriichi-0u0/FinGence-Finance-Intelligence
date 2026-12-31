/**
 * Names the account of money the books do not show, when the books themselves prove it.
 *
 * The reconciliation prepares an entry for every receipt or payment missing from the ledger, with the other side marked
 * "to be identified". This step replaces that mark with an account in two cases only:
 * - at least two entries matched to the bank record the same payee, for money in the same direction, and every entry the
 *   books hold for it is under one account (a record without a stated payee has no such history);
 * - the bank itself describes a receipt as interest (the classification's own bank rule), with or without a payee.
 *
 * A record flagged as unusual is never named. What stays "to be identified" needs a person. Only an account name and its explanation change: never an amount, a date, a record or a check.
 *
 * Pure and deterministic, with no model call.
 */
import { INTEREST_RECEIVED, payeeKey, type BooksEntry, type CashClassification } from '../cash-classification/classify';
import { comparableName as sameName, COUNTERPARTY_NOT_STATED, namesCounterparty } from '../poc-anomalies/source';
import { money } from '../poc-reconciliation/statement';
import { NOTHING_OPEN, TO_BE_IDENTIFIED, type CorrectingEntry, type ReconciliationOutcome, type ResolvedItem } from './reconcile';

/** How many matched entries a payee needs before the books' account for it counts: one could be a one-off. */
export const EARLIER_RECORDS = 2;
export const IDENTIFY_RULE = `A receipt or payment missing from the books takes the account the books already use for that payee, when at least ${EARLIER_RECORDS} entries matched to the bank record it in the same direction and no entry for it, matched or not, is under another account. A record without a stated payee has no such history. Interest is named by the bank's own description, with or without a payee. A record flagged as unusual is never named. Anything else stays "to be identified" and needs a person.`;

type Purpose = { account: string; summary: string; rule: string };
const MARKS: ReadonlySet<string> = new Set(Object.values(TO_BE_IDENTIFIED));
const cents = (value: string) => BigInt(value.replace('.', ''));
const abs = (v: bigint) => (v < 0n ? -v : v);
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** The payee the bank states, or null: a record without one shares a placeholder with every other, which is not a payee. */
const payeeOf = (row: CashClassification['rows'][number]) => namesCounterparty(row) ? row.counterparty.trim() : null;
const isOpen = (e: CorrectingEntry) => MARKS.has(e.debit.account) || MARKS.has(e.credit.account);

/**
 * Bank record → what it was for, for every record the books or the bank's own wording can name.
 *
 * The evidence is the payee's entries that the reconciliation settled against the bank, each entry once even when the bank
 * shows its payment twice. The objection can come from any entry in the books: one for the same payee under another
 * account, settled or not, means the books do not always use one. A payee's entries are found by the bank's name for it
 * and by the names its settled entries carry.
 */
function purposes(k: CashClassification, books: BooksEntry[]): (bankRecordId: string) => Purpose | null {
    const rows = new Map(k.rows.map(r => [r.rowId, r])), entries = new Map(books.map(e => [e.id, e])), settled = new Map<string, Map<string, string>>();
    for (const r of k.rows) if (r.basis === 'BOOKS' && r.ledgerRecordId) { const key = payeeKey(r.counterparty, BigInt(r.signedCents)); settled.set(key, (settled.get(key) ?? new Map<string, string>()).set(r.ledgerRecordId, r.category)); }
    return id => {
        const row = rows.get(id);
        if (!row) return null;
        const payee = payeeOf(row), out = row.signedCents.startsWith('-'), matched = (payee && settled.get(payeeKey(row.counterparty, BigInt(row.signedCents)))) || new Map<string, string>();
        const names = new Set([payee ?? '', ...[...matched.keys()].map(entry => entries.get(entry)?.payee ?? '')].filter(n => n && n !== COUNTERPARTY_NOT_STATED).map(sameName));
        const accounts = new Set([...matched.values(), ...books.filter(e => e.signedCents < 0n === out && names.has(sameName(e.payee))).map(e => e.account)]);
        const agreed = matched.size >= EARLIER_RECORDS && accounts.size === 1 ? [...accounts][0] : null, interest = row.category === INTEREST_RECEIVED;
        // What the bank wrote on this record says more than what else the same payee was paid for.
        if (interest && !(agreed && /\binterest\b/i.test(agreed))) return { account: INTEREST_RECEIVED, summary: `under ${INTEREST_RECEIVED}, because the bank describes it as interest.`, rule: 'Account named from the bank\'s own description: interest.' };
        if (agreed) {
            const all = `${matched.size === 2 ? 'both' : `all ${matched.size}`} ${out ? 'payments to' : 'receipts from'} ${payee}`;
            return { account: agreed, summary: `under ${agreed}, like ${all} that match your books.`, rule: `Account named from the books: ${all} that match the books are under ${agreed}, and no entry for that payee is under another account.` };
        }
        return null;
    };
}

/** `books` is every entry of the ledger that states a payee and an account; `flagged` the bank records the anomaly screening could not settle. */
export function identifyEntries(o: ReconciliationOutcome, k: CashClassification, books: BooksEntry[], flagged: ReadonlySet<string>): ReconciliationOutcome {
    const purposeOf = k.checks.every(c => c.passed) ? purposes(k, books) : () => null, found = new Map<string, Purpose>(), rows = new Map(k.rows.map(r => [r.rowId, r])), open = new Set(o.entries.filter(isOpen).map(e => e.id));
    for (const i of o.periods.flatMap(p => p.items)) {
        if (!i.bankRecordId || flagged.has(i.bankRecordId) || !i.entryIds.some(id => open.has(id))) continue;
        const purpose = purposeOf(i.bankRecordId);
        if (purpose) for (const id of i.entryIds) found.set(id, purpose);
    }
    const line = (l: CorrectingEntry['debit'], account: string) => (MARKS.has(l.account) ? { ...l, account } : l);
    const entry = (e: CorrectingEntry): CorrectingEntry => { const p = found.get(e.id); return p ? { ...e, debit: line(e.debit, p.account), credit: line(e.credit, p.account), rule: `${e.rule} ${p.rule}` } : e; };
    const item = (i: ResolvedItem): ResolvedItem => {
        const p = i.entryIds.map(id => found.get(id)).find(Boolean), row = rows.get(i.bankRecordId ?? '');
        if (p) return { ...i, summary: i.summary.replace(/, marked "to be identified"\.$/, ` ${p.summary}`), rule: `${i.rule} ${p.rule}` };
        if (!row || !i.entryIds.some(id => open.has(id))) return i;
        const payee = payeeOf(row), when = `on ${longDate(row.date)}`;
        return { ...i, summary: `${i.summary} The bank shows it ${payee ? `${row.signedCents.startsWith('-') ? 'to' : 'from'} ${payee} ${when}` : `${when} without a name`}.` };
    };
    const named = { ...o, entries: o.entries.map(entry), periods: o.periods.map(p => ({ ...p, items: p.items.map(item), entries: p.entries.map(entry) })), rules: [...o.rules, IDENTIFY_RULE] };
    return { ...named, summary: withOpen(named) };
}

/** The items whose entry is still "to be identified": nothing says what the money was for. */
export function unidentifiedItems(o: ReconciliationOutcome | null): ResolvedItem[] {
    if (!o) return [];
    const open = new Set(o.entries.filter(isOpen).map(e => e.id));
    return o.periods.flatMap(p => p.items).filter(i => i.entryIds.some(id => open.has(id)));
}
/** Prepared entries whose account nobody knows yet. Today counts them apart from the others, so Reconciliation has to say how many they are. */
export const waitingEntries = (o: ReconciliationOutcome) => o.entries.filter(isOpen).length;
/** An entry whose account nobody knows waits for one thing: that somebody finds out what the money was for. Today and Reconciliation say it in these words. */
export const untilKnown = (n: number) => n === 1 ? 'waits until you know what it was for' : 'wait until you know what they were for';
/** That bank and books agree once the prepared entries are posted, and how many of those wait until somebody knows what they were for. */
export const withEntries = (all: number, waiting: number) => `With the ${all === 1 ? 'entry' : `${all} entries`} FinGence prepared, they agree.${!waiting ? '' : all === 1 ? ` It ${untilKnown(1)}.` : ` ${waiting === all ? 'All' : waiting} of them ${untilKnown(waiting)}.`}`;
/** Differences settled without a person: timing items, and corrections whose account is known. */
export const settledDifferences = (o: ReconciliationOutcome) => o.totals.timing + o.totals.resolutions.ENTRY_PREPARED - unidentifiedItems(o).length;

/** The summary with what is still open, in place of "nothing needs your attention". */
function withOpen(o: ReconciliationOutcome): string {
    const open = unidentifiedItems(o);
    if (!open.length || o.status === 'CHECKS_FAILED') return o.summary;
    const total = money(open.reduce((t, i) => t + abs(cents(i.effect)), 0n), o.scope.currency), receipts = open.filter(i => i.category === 'RECEIPT_NOT_IN_LEDGER').length;
    const what = receipts === 0 ? 'payment' : receipts === open.length ? 'receipt' : null;
    const still = open.length === 1 ? `1 ${what} of ${total} still needs you: nothing in your books says what it was for.`
        : `${open.length} ${what ? `${what}s` : 'payments and receipts'} (${total} in total) still need you: nothing in your books says what they were for.`;
    return `${o.summary.endsWith(NOTHING_OPEN) ? o.summary.slice(0, -NOTHING_OPEN.length).trimEnd() : o.summary} ${still}`;
}
