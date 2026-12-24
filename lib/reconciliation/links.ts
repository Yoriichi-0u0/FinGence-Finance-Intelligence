/**
 * Which records the matcher left open are one transaction. Three passes, each for what the one before left open:
 * 1. the same reference and amount;
 * 2. the same named payee and amount, because a bank often prints a reference of its own;
 * 3. one bank record for several entries of its payee that add up to it.
 * A wrong link is worse than a missed one: it hides a missing entry. So a link needs each record to be the other's only
 * candidate, and whatever speaks against it, stops it. Pure, exact cents, independent of record order.
 */
import type { HeldLine } from '../held-back/rows';
import { comparableName } from '../poc-anomalies/source';
import type { CashSourceRow } from '../poc-reconciliation/contracts';

type Side = 'BANK' | 'LEDGER';
/** A record the matcher left open. index −1: a record from a later month only one side covers, usable only as clearing evidence. */
export type Open = { period: string; index: number; row: CashSourceRow; side: Side };
/** The payee each side states for a record, by record ID. A record without one never links by payee. */
export type Payees = { bank: ReadonlyMap<string, string>; ledger: ReadonlyMap<string, string> };

/** Days after it is booked within which a transaction is expected on the other side; beyond them it is overdue. */
export const CLEARING_DAYS = { receipt: 7, payment: 45, ledgerLate: 7 } as const;
/**
 * Days after it is booked within which one reference and amount on both sides are one transaction. For money in, less than
 * the shortest month: some references return with every monthly receipt.
 */
export const SAME_REFERENCE_DAYS = { receipt: 27, payment: 45 } as const;
/** Days either way within which the same payee and amount are one transaction. Less than a week: this week's wages are not next week's. */
export const SAME_PAYEE_DAYS = 6;
/** How many entries one bank record may cover, and among how many of its payee's they are looked for. */
export const COMBINED = { most: 5, among: 12 } as const;

export const dayOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
const abs = (c: bigint) => (c < 0n ? -c : c);

/** The bank `gap` days after the ledger; negative when the ledger came later. */
const gapOf = (a: Open, b: Open) => { const [ledger, bank] = a.side === 'LEDGER' ? [a, b] : [b, a]; return dayOf(bank.row.date) - dayOf(ledger.row.date); };
const within = (gap: number, cents: string, days: { receipt: number; payment: number }) => gap >= 0 ? gap <= (cents.startsWith('-') ? days.payment : days.receipt) : -gap <= CLEARING_DAYS.ledgerLate;

/** The same non-empty reference and signed cents, one on each side, in time. */
export function sameReference(a: Open, b: Open) {
    return a.side !== b.side && !!a.row.reference.trim() && a.row.reference === b.row.reference && a.row.signedCents === b.row.signedCents && within(gapOf(a, b), a.row.signedCents, SAME_REFERENCE_DAYS);
}

/**
 * Whether a held-back line of the other document could be this record's partner (#191). Only fields that passed the
 * reader's own checks narrow it: a readable amount must be the record's, a readable date must fall within the clearing
 * windows, or within the longer time that this record's own reference gets. A different reference never narrows it, because
 * records are also paired without one.
 */
export function couldPartner(record: CashSourceRow, side: Side, held: HeldLine) {
    if (held.side === side || (held.signedCents !== null && held.signedCents !== record.signedCents)) return false;
    if (held.date === null) return true;
    const days = held.reference?.trim() && held.reference.trim() === record.reference.trim() ? SAME_REFERENCE_DAYS : CLEARING_DAYS;
    return within(side === 'BANK' ? dayOf(record.date) - dayOf(held.date) : dayOf(held.date) - dayOf(record.date), record.signedCents, days);
}

/** What documents write where they name nobody in particular. Two of these are not one payee. */
const NOBODY = /^(not stated( in source)?|n\.?\/?a\.?|nil|none|unknown|unspecified|cash|tb[ac]|various|misc(ellaneous)?|others?|sundry|sundries)( (payee|payer|supplier|customer|creditor|debtor|vendor)s?)?( \(.*\))?$/;
const payeeOf = (o: Open, payees: Payees) => payeeKeyOf((o.side === 'BANK' ? payees.bank : payees.ledger).get(o.row.recordId) ?? '');
/** The name to compare a payee by, or null when the text names nobody in particular. */
export function payeeKeyOf(text: string): string | null {
    const name = comparableName(text);
    return /[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(name) && !NOBODY.test(name) ? name : null;
}

const SERIES: Record<string, string> = { INVOICE: 'INV', INVOIS: 'INV', CHEQUE: 'CHQ', CHECK: 'CHQ', CEK: 'CHQ' };
/** "INV829", "PI-202602-00041", "INV#830"; and with a space only after a word for a document: "Invoice no. 830", "Cheque 000124". */
const NUMBERED = [/\b([A-Z]{2,})[-/#.:]?(\d[\d/-]*)([A-Z]?)\b/g, /\b(INVOICE|INVOIS|INV|BILL|CHEQUE|CHECK|CHQ|CEK|PV|PO|CN|DN)S?\s*(?:NO|NUM|NUMBER)?\s*[.:#]*\s*(\d[\d/-]*)([A-Z]?)\b/g];
/** The document numbers a record names, by series. A reference of digits only is a number in the series of its length, like a cheque. */
export function documentNumbers(row: Pick<CashSourceRow, 'reference' | 'description'>) {
    const found = new Map<string, Set<string>>(), add = (series: string, number: string) => found.set(series, (found.get(series) ?? new Set()).add(number));
    const text = `${row.reference} ${row.description}`.toUpperCase(), digits = row.reference.trim();
    for (const pattern of NUMBERED) for (const [, word, number, letter] of text.matchAll(pattern)) add(SERIES[word] ?? word, number.replace(/\D/g, '').replace(/^0+(?=\d)/, '') + letter);
    if (/^\d+$/.test(digits)) add(`${digits.length} digits`, digits);
    return found;
}

export type Links = { partner: Map<Open, Open>; covers: Map<Open, Open[]> };
export function linkRecords(open: Open[], evidence: Open[], payees: Payees | undefined, heldBack: HeldLine[]): Links {
    const partner = new Map<Open, Open>(), covers = new Map<Open, Open[]>(), pool = [...open, ...evidence];
    const numbers = new Map<Open, ReturnType<typeof documentNumbers>>(), numbersOf = (o: Open) => { let n = numbers.get(o); if (!n) numbers.set(o, n = documentNumbers(o.row)); return n; };
    /** Both name a document of one series, and never the same number: INV829 is not INV830, whatever the payee and the amount. */
    const contradict = (a: Open, b: Open) => {
        const other = numbersOf(b);
        series: for (const [series, mine] of numbersOf(a)) { const theirs = other.get(series); if (!theirs) continue; for (const n of mine) if (theirs.has(n)) continue series; return true; }
        return false;
    };
    const days = new Map(pool.map(o => [o, dayOf(o.row.date)]));
    const group = (records: Open[], key: (o: Open) => string | null) => { const map = new Map<string, Open[]>(); for (const o of records) { const k = key(o); if (k !== null) { const list = map.get(k); if (list) list.push(o); else map.set(k, [o]); } } return map; };

    /** Every candidate is found before any is used, so order cannot create a link. `null`: more than one. */
    const link = (key: (o: Open) => string | null, alike: (a: Open, b: Open) => boolean, may: (o: Open) => boolean = () => true) => {
        const free = pool.filter(o => !partner.has(o)), only = new Map<Open, Open | null>();
        const seen = (o: Open, other: Open) => { only.set(o, only.has(o) ? null : other); }, settled = (o: Open) => only.get(o) === null;
        for (const list of group(free, key).values()) {
            const banks = list.filter(o => o.side === 'BANK'), ledgers = list.filter(o => o.side === 'LEDGER');
            for (const b of banks) for (const l of ledgers) if ((b.index >= 0 || l.index >= 0) && !(settled(b) && settled(l)) && alike(b, l)) { seen(b, l); seen(l, b); }
        }
        for (const [o, other] of only) if (other && only.get(other) === o && may(o) && may(other)) partner.set(o, other);
    };
    link(o => o.row.reference.trim() ? `${o.row.signedCents} ${o.row.reference}` : null, sameReference);
    if (!payees) return { partner, covers };

    const near = (a: Open, b: Open) => Math.abs(days.get(a)! - days.get(b)!) <= SAME_PAYEE_DAYS && !contradict(a, b);
    // A line nobody could read may be the real partner. A shared reference outweighs that; a payee and an amount do not.
    link(o => { const name = o.row.signedCents === '0' ? null : payeeOf(o, payees); return name && `${o.row.signedCents} ${name}`; }, near, o => !heldBack.some(h => couldPartner(o.row, o.side, h)));

    const free = pool.filter(o => !partner.has(o) && o.row.signedCents !== '0'), way = (o: Open) => { const name = payeeOf(o, payees); return name && `${o.row.signedCents.startsWith('-') ? 'out' : 'in'} ${name}`; };
    const entries = group(free.filter(o => o.side === 'LEDGER'), way), sums: { bank: Open; set: Open[] }[] = [], used = new Map<Open, number>();
    for (const bank of free) {
        const key = bank.side === 'BANK' ? way(bank) : null, list = (key && entries.get(key)) || [];
        // An entry with the bank's own amount is the likelier one, even when it is too far away or not the only one.
        if (list.length < 2 || list.some(l => l.row.signedCents === bank.row.signedCents)) continue;
        const close = list.filter(l => near(bank, l)).sort((a, b) => a.row.recordId.localeCompare(b.row.recordId));
        const unread = heldBack.some(h => h.side === 'LEDGER' ? h.date === null || Math.abs(dayOf(h.date) - dayOf(bank.row.date)) <= SAME_PAYEE_DAYS : close.some(l => couldPartner(l.row, 'LEDGER', h)));
        const set = unread || close.length > COMBINED.among ? null : onlySum(BigInt(bank.row.signedCents), close);
        if (set) { sums.push({ bank, set }); for (const l of set) used.set(l, (used.get(l) ?? 0) + 1); }
    }
    // An entry that two bank records could cover settles neither. A set that reaches into another month is left open.
    for (const { bank, set } of sums) if (bank.index >= 0 && set.every(l => used.get(l) === 1 && l.index >= 0 && l.period === bank.period)) covers.set(bank, set);
    return { partner, covers };
}

/** The only set of two or more entries that adds up to the amount exactly, or null: none does, or more than one. */
function onlySum(target: bigint, entries: Open[]): Open[] | null {
    let found: Open[] | null = null, many = false;
    const look = (from: number, left: bigint, chosen: Open[]) => {
        if (many) return;
        if (left === 0n) { if (chosen.length > 1) { if (found) many = true; else found = chosen; } return; }
        if (chosen.length === COMBINED.most) return;
        for (let i = from; i < entries.length; i++) { const v = BigInt(entries[i].row.signedCents); if (abs(v) <= abs(left)) look(i + 1, left - v, [...chosen, entries[i]]); }
    };
    look(0, target, []);
    return many ? null : found;
}
