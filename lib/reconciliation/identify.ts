/**
 * Names the account of money the books do not show, when the books themselves prove it.
 *
 * The reconciliation prepares an entry for every receipt or payment missing from the ledger, with the other side marked
 * "to be identified". This step replaces that mark with an account in two cases only:
 * - the books record the same payee, for money in the same direction, at least twice and always under one account (a
 *   record without a stated payee has no such history);
 * - the bank itself describes a receipt as interest (the classification's own bank rule), with or without a payee.
 *
 * A record flagged as unusual is never named. What stays "to be identified" needs a person. Only an account name and its explanation change: never an amount, a date, a record or a check.
 *
 * Pure and deterministic, with no model call.
 */
import { INTEREST_RECEIVED, payeeKey, type CashClassification } from '../cash-classification/classify';
import { COUNTERPARTY_NOT_STATED } from '../interpretation/gates';
import { money } from '../poc-reconciliation/statement';
import { NOTHING_OPEN, TO_BE_IDENTIFIED, type CorrectingEntry, type ReconciliationOutcome, type ResolvedItem } from './reconcile';

/** How often the books must have recorded a payee before their account for it counts: once could be a one-off. */
export const EARLIER_RECORDS = 2;
export const IDENTIFY_RULE = `A receipt or payment missing from the books takes the account the books already use for that payee, when they record it at least ${EARLIER_RECORDS} times in the same direction and always under one account. A record without a stated payee has no such history. Interest is named by the bank's own description, with or without a payee. A record flagged as unusual is never named. Anything else stays "to be identified" and needs a person.`;

type Purpose = { account: string; summary: string; rule: string };
const MARKS: ReadonlySet<string> = new Set(Object.values(TO_BE_IDENTIFIED));
const cents = (value: string) => BigInt(value.replace('.', ''));
const abs = (v: bigint) => (v < 0n ? -v : v);
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** The payee the bank states, or null: a record without one shares a placeholder with every other, which is not a payee. */
const payeeOf = (row: CashClassification['rows'][number]) => { const name = row.counterparty.trim(); return name && name !== COUNTERPARTY_NOT_STATED ? name : null; };
const isOpen = (e: CorrectingEntry) => MARKS.has(e.debit.account) || MARKS.has(e.credit.account);

/** Bank record → what it was for, for every record the books or the bank's own wording can name. */
function purposes(k: CashClassification): (bankRecordId: string) => Purpose | null {
    // Payee → the books' own entries and their accounts. An entry counts once, even when the bank shows its payment twice.
    const rows = new Map(k.rows.map(r => [r.rowId, r])), booked = new Map<string, Map<string, string>>();
    for (const r of k.rows) if (r.basis === 'BOOKS' && r.ledgerRecordId) { const key = payeeKey(r.counterparty, BigInt(r.signedCents)); booked.set(key, (booked.get(key) ?? new Map<string, string>()).set(r.ledgerRecordId, r.category)); }
    return id => {
        const row = rows.get(id);
        if (!row) return null;
        const payee = payeeOf(row), accounts = payee ? [...(booked.get(payeeKey(row.counterparty, BigInt(row.signedCents)))?.values() ?? [])] : [];
        const agreed = accounts.length >= EARLIER_RECORDS && new Set(accounts).size === 1 ? accounts[0] : null, interest = row.category === INTEREST_RECEIVED;
        // What the bank wrote on this record says more than what else the same payee was paid for.
        if (interest && !(agreed && /\binterest\b/i.test(agreed))) return { account: INTEREST_RECEIVED, summary: `under ${INTEREST_RECEIVED}, because the bank describes it as interest.`, rule: 'Account named from the bank\'s own description: interest.' };
        if (agreed) {
            const times = `${accounts.length} of ${accounts.length} times`;
            return { account: agreed, summary: `under ${agreed}, where your books put ${payee} ${times}.`, rule: `Account named from the books: ${payee} is under ${agreed} ${times}.` };
        }
        return null;
    };
}

/** `flagged` holds the bank records the anomaly screening could not settle. */
export function identifyEntries(o: ReconciliationOutcome, k: CashClassification, flagged: ReadonlySet<string>): ReconciliationOutcome {
    const purposeOf = k.checks.every(c => c.passed) ? purposes(k) : () => null, found = new Map<string, Purpose>(), rows = new Map(k.rows.map(r => [r.rowId, r])), open = new Set(o.entries.filter(isOpen).map(e => e.id));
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
