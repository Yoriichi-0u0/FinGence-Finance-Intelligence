/**
 * One sentence on a prepared entry, for a payment that may have been made twice: the books miss it, and hold a payment of the same
 * amount to the same payee from less than a week before or after. Posting the entry would book a mistake as if it were right.
 *
 * It is no warning and opens nothing: two orders can cost the same. The rules for unusual payments (lib/anomalies/patterns.ts) stay silent
 * about a small amount, and a payment they do flag asks for more than this. Only words change: never an amount, an account, a date or a check.
 */
import { longDate, namesOtherPaper } from '../anomalies/patterns';
import type { SourceRow } from '../poc-anomalies/source';
import { dayOf, payeeKeyOf } from './links';
import { NOTHING_OPEN, type ReconciliationOutcome } from './reconcile';

/** Less than a week, so a payment that goes out every week is no repeat. */
export const SAME_PAYMENT_DAYS = 6;
export const SAME_PAYMENT_RULE = `A payment missing from the books asks to be checked before its entry is posted, when the books hold a payment of the same amount to the same payee within ${SAME_PAYMENT_DAYS} days and the two do not name different invoices or months. It changes no figure and opens nothing.`;

/** `inBooks`: every bank record the books hold, with what they say about it. `flagged`: the bank records that already ask for a check. */
export function noteSamePayments(o: ReconciliationOutcome, bankRows: SourceRow[], inBooks: ReadonlyMap<string, string>, flagged: ReadonlySet<string>): ReconciliationOutcome {
    const missing = o.periods.flatMap(p => p.items).filter(i => i.category === 'PAYMENT_NOT_IN_LEDGER' && i.resolution === 'ENTRY_PREPARED' && i.bankRecordId && i.entryIds.length && !flagged.has(i.bankRecordId));
    if (!missing.length) return o;
    const byId = new Map(bankRows.map(r => [r.rowId, r])), booked = new Map<string, SourceRow[]>(), /* Null for a name that stands for many payees, such as "Various". */ key = (r: SourceRow) => { const payee = payeeKeyOf(r.counterparty); return payee && `${r.signedAmount} ${payee}`; };
    for (const r of bankRows) { const k = inBooks.has(r.rowId) ? key(r) : null; if (k) booked.set(k, [...(booked.get(k) ?? []), r]); }
    const checks = new Map<string, string>(), said = new Map<string, string>();
    for (const i of missing) {
        const row = byId.get(i.bankRecordId!), k = row && key(row);
        if (!row || !k) continue;
        const days = (r: SourceRow) => Math.abs(dayOf(r.date) - dayOf(row.date));
        const other = (booked.get(k) ?? []).filter(r => r !== row && days(r) <= SAME_PAYMENT_DAYS && !namesOtherPaper(r, row, inBooks)).sort((a, b) => days(a) - days(b))[0];
        if (!other) continue;
        const check = `Check before you post: the same amount also went to ${row.counterparty.trim()} on ${longDate(other.date)}, and your books hold that payment.`;
        said.set(i.id, check); for (const id of i.entryIds) checks.set(id, check);
    }
    if (!said.size) return o;
    const entry = <T extends { id: string }>(e: T): T => { const check = checks.get(e.id); return check ? { ...e, check } : e; };
    return {
        ...o, rules: [...o.rules, SAME_PAYMENT_RULE], entries: o.entries.map(entry),
        periods: o.periods.map(p => ({ ...p, entries: p.entries.map(entry), items: p.items.map(i => said.has(i.id) ? { ...i, summary: `${i.summary} ${said.get(i.id)}` } : i) })),
        // "Nothing needs your attention" would contradict it. What is open still comes first, in its own words.
        summary: o.summary.endsWith(NOTHING_OPEN) ? `${o.summary.slice(0, -NOTHING_OPEN.length)}Check ${checks.size === 1 ? '1 prepared entry' : `${checks.size} prepared entries`} before you post ${checks.size === 1 ? 'it' : 'them'}.` : o.summary,
    };
}
