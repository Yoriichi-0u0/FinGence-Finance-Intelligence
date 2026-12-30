import { fromCents, toCents } from '../poc-anomalies/source';
import { signedDigits } from '../poc-anomalies/format';
import { CATEGORY_LABEL, type ItemCategory } from '../poc-reconciliation/statement';
import { CASH_ACCOUNT, type CorrectingEntry } from './reconcile';

/** The prepared entries by what they are, in the same words on Today and on Reconciliation. Adds nothing: a count and an exact total. */
export type EntryGroup = { key: string; what: string; how: string; entries: CorrectingEntry[]; /** What they add to the cash account together. */ cents: bigint; amount: string; /** What to look at before posting, when one of them has it. */ check?: string };

const many = (n: number, one: string, more = `${one}s`) => (n === 1 ? one : more);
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

/** `payee` names whom a bank record was for, by its id. */
export function entryGroups(entries: CorrectingEntry[], payee: Map<string, string>): EntryGroup[] {
    const groups = new Map<string, CorrectingEntry[]>();
    for (const e of entries) { const key = CORRECTION[e.category] ? e.category : `${e.category}|${e.debit.account}|${e.credit.account}`; groups.set(key, [...(groups.get(key) ?? []), e]); }
    return [...groups].map(([key, g]) => {
        const e = g[0], checks = g.flatMap(x => x.check ?? []), whom = new Set(g.map(x => x.sourceRecordIds.map(id => payee.get(id)).find(Boolean) ?? null)), cents = g.reduce((t, x) => t + toCents(x.cashEffect), 0n);
        return {
            key, entries: g, cents, amount: signedDigits(fromCents(cents)),
            what: `${g.length} ${WHAT[e.category]?.(g.length, whom.size === 1 ? [...whom][0] : null) ?? CATEGORY_LABEL[e.category].toLowerCase()}`,
            how: CORRECTION[e.category] ?? `Debit ${account(e.debit.account)}, credit ${account(e.credit.account)}`,
            ...(!checks.length ? {} : { check: checks.length === 1 ? checks[0] : `Check ${checks.length} of these before you post: the same amount went to the same payee days before or after.` }),
        };
    });
}
