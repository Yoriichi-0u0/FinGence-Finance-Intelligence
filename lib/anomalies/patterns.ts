/**
 * Payments the books cannot settle. The other rules ask whether a bank record looks odd, and the books answer: a record they
 * hold is known. That is no answer here. An invoice paid twice, or a payment to a look-alike supplier, is usually booked as
 * well, so it is compared with what the same payee was paid before, from the bank history and the statement.
 *
 * Each payment is judged by the ones before it, never by a later one, so a month and a whole year give the same answer. Only one thing from
 * later is told with it: that the whole amount came back (`returned`).
 * One thing looks ahead, within the statement only: several payments at once are said on the last of them. Money out to a named payee only. A finding is a reason to look, never a conclusion.
 * Pure and deterministic: integer cents, no I/O, no model.
 */
import type { SourceRow } from '../poc-anomalies/source';
import { fromCents, toCents } from '../poc-anomalies/source';
import { groupDigits } from '../poc-anomalies/format';
import { dayOf, documentNumbers, payeeKeyOf } from '../reconciliation/links';

export const PATTERNS = {
    SAME_INVOICE_AGAIN: { title: 'Same invoice paid again', basis: 'The same payee, amount and invoice number as an earlier payment that did not come back in full.' },
    REGULAR_PAYMENT_TWICE: { title: 'Regular payment made twice', basis: 'A payment that goes out about once a month went out again within 10 days, or 20 for rent, loans and salaries, for the same amount.' },
    SAME_AMOUNT_AGAIN: { title: 'Same amount again', basis: 'The same payee got the same uneven amount within a week, or an exact one within five weeks, though its amounts hardly ever repeat, and no number tells the two apart.' },
    NAME_CLOSE_TO_ANOTHER: { title: 'Name close to a known supplier', basis: 'The first payment to a name one letter away from a supplier paid at least three times before. Not for the names of people, which are often alike.' },
    FAR_ABOVE_USUAL: { title: 'Far above the usual amount', basis: 'At least five times the most this payee was paid before, or two and a half times where twelve payments or more were about the same, and not a small amount for this business.' },
    FIRST_PAYMENT_NO_INVOICE: { title: 'First payment, no invoice named', basis: 'A payee never seen in half a year of history, a round amount above the usual or one among the largest tenth, and nothing says what was bought, where texts mostly do. Not for salaries, taxes and the like.' },
    SEVERAL_AT_ONCE: { title: 'Several payments at once', basis: 'Three or more payments of about one size to one payee within four days, which never happened before: together at least double its largest payment, or three just under one round sum.' },
} as const;
export type PatternId = keyof typeof PATTERNS;
/** Set on made-up practice data, the public samples and a simulated business, 24 December 2026, and on three kinds of made-up companies, 30 December 2026. `times`: the owner's choice of that day, whether or not the books hold the payment. */
export const PATTERN_LIMITS = { regularSeen: 3, regularGap: 20, regularAgain: 10, regularMissed: 45, numberDays: 25, returnDays: 14, sameAmountDays: 7, fixedPrice: 4, knownPayments: 3, times: 5, baselineDays: 90, baselinePayments: 6, historyDays: 180, historyPayments: 20, largeShare: .9, together: 3, togetherDays: 4, togetherSpread: 10, steadyTimes: 2.5, steadyPayments: 12, steadySpread: 3, roundTimes: 1.2, underLimit: 5, numberedDays: 90, repeatPayments: 8, repeatDays: 14, exactDays: 36 } as const;

export type PatternFinding = {
    ruleId: PatternId; severity: 'HIGH' | 'MEDIUM';
    /** The records it rests on, for the technical view. */
    rationale: string;
    /** A clause: what stands out. No record ID. */
    saw: string;
    /** What a person does next, in full sentences. No record ID. */
    check: string;
};
/** The bank record that brought the whole amount back from the same payee. */
export type Returned = { rowId: string; date: string };
export type PatternCandidate = { row: SourceRow; severity: 'HIGH' | 'MEDIUM'; findings: PatternFinding[]; returned?: Returned };
/** What a payment made twice shows. Once one of the two is back in full, there is nothing left to do about it; a name or an amount that stands out is another matter. */
export const MADE_TWICE: ReadonlySet<PatternId> = new Set<PatternId>(['SAME_INVOICE_AGAIN', 'REGULAR_PAYMENT_TWICE', 'SAME_AMOUNT_AGAIN']);


type Paid = {
    row: SourceRow; cents: bigint; day: number; payee: string; text: string; months: ReadonlySet<string>;
    /** Numbers of invoices, and other numbers that may be anything: an account, a contract, a supplier's own numbering. */
    invoices: ReadonlySet<string>; others: ReadonlySet<string>; naming: boolean;
    /** Numbers of the papers behind a payment, in whatever way the supplier writes them; and whether any text says what was paid for. */
    papers: ReadonlySet<string>; says: boolean;
    /** Goes out together or for the same sum as a matter of course; and: nobody sends an invoice for it. */
    routine: boolean; noInvoice: boolean;
    /** One of several agreed parts; and: owed on a fixed day. */
    part: boolean; due: boolean;
    back: boolean; next: Paid | null;
    /** The earlier payment that this one repeats, by any rule. */
    over: Paid | null;
    /** Found by its amount alone, within a week. */
    byAmount: boolean;
};
type Payee = { paid: Paid[]; most: Paid | null; byText: Map<string, Paid[]>; byCents: Map<bigint, Paid[]>; byNumber: Map<string, Paid[]>; runs: Paid[][]; ranBefore: boolean; pairs: Set<bigint>; repeats: number; supplier: boolean; says: boolean; /** Its papers' numbers so far: where they change from payment to payment, one that comes back is the same paper. */ numbered: Set<string> };

export const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Where a value belongs in an ascending list. */
function placeOf(list: bigint[], value: bigint) { let lo = 0, hi = list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] < value) lo = mid + 1; else hi = mid; } return lo; }

/** One of several agreed parts of one invoice: equal amounts under one number are then expected. */
const PART = /\b(part|partial|instal?lment|deposit|progress|ansuran)\b/i;
/** Pay: no invoice is ever sent, and it goes out together. `STAFF` holds what a stranger can write as well, so it never silences the checks on who is paid. */
const PAY = /\b(salar(?:y|ies)|payroll|wages?|gaji)\b/i;
const STAFF = /\b(salar(?:y|ies)|payroll|wages?|gaji|upah|elaun|allowances?|bonus|claims?|tuntutan|commissions?|komisen|reload|top ?-?up)\b/i;
/** Owed on a fixed day by contract, so two within weeks are never this month's and an early next one. */
const DUE = /\b(rent(?:al)?s?|sewa|leas(?:e|ing)|loan|mortgage|hire purchase|instal?lments?|ansuran|pinjaman)\b/i;
/** Authorities and insurers by their name, and payments by their own official names. Never a bare word such as "tax": every tax invoice says it. */
const AUTHORITY = /\b(lhdn|hasil dalam negeri|kwsp|epf|perkeso|socso|(?:tax|sst) authority|kastam|customs|ssm|suruhanjaya syarikat|jabatan|jpj|puspakom|hrd ?corp|majlis (?:bandaraya|perbandaran|daerah)|dewan bandaraya|zakat|takaful|insurance|insurans|assurance)\b/i;
const OFFICIAL = /\b(pcb|cp ?(?:204|500)|sst ?-?02|epf|kwsp|socso|perkeso|eis|cukai (?:pintu|tanah|taksiran)|road ?tax|hire purchase|hp agreement|own account|transfer to savings|fixed deposit|simpanan tetap)\b/i;
/** Words for money that comes back. Without them, and without the number of what was paid, a receipt may be anything. No word that also stands in other receipts: a return trip, a duplicate receipt, a non-refundable deposit. */
const REFUND = /\b(refund(?:s|ed)?|reversal|reversed|paid (?:back|twice)|double payment|returned payment|payment returned|bayaran balik|dikembalikan)\b/i;
const CREDIT_NOTE = /\b(rebate|credit note|cn|discount|diskaun)\b/i;
const COMPANY = /\b(sdn|bhd|berhad|plt|llp|ltd|enterprises?|trading|traders?|supplies|supply|suppliers?|services?|perkhidmatan|industr(?:y|ies)|holdings?|syarikat|perniagaan|stores?|kedai|works|solutions?|systems?|marketing|\w*mart|hardware|logisti\w+|transport|propert(?:y|ies)|realty|hartanah|resources|group|global|dealers?|seafood|foods?|poultry|farms?|motors?|electrical|printing|packaging|engineering|construction|consult\w+|agenc(?:y|ies)|clinic|klinik|pharmacy|farmasi|& (?:co|sons))\b/i;
/** A person: named as one, or two to five plain words without anything a firm calls itself. Two people often have names alike. */
const PERSON = /\b(bin|binti|bt|bte|anak|ak|a\/[lp])\b/i;
const isPerson = (name: string) => PERSON.test(name) || (!COMPANY.test(name) && /^\p{L}+(?: \p{L}+){1,4}$/u.test(name.trim()));
/** Series that number invoices. Any other number may be an account or a contract that every payment carries. */
const INVOICE_SERIES = new Set(['INV', 'IV', 'PI', 'SI', 'TI', 'PINV', 'SINV', 'TAXINV']);
/** These number invoices too when they are short; a long number after them is a customer's account. */
const SHORT_SERIES = new Set(['BILL', 'CS', 'DO']);
/** Numbers of the payment itself, which name nothing that was bought. */
const PAYMENT_SERIES = new Set(['CHQ', 'PV', 'JV', 'TRF', 'IBG', 'FPX', 'REF', 'ACC', 'AC']);
const MONTHS: Record<string, string> = Object.fromEntries([['jan', 'january januari'], ['feb', 'february februari'], ['mar', 'march mac'], ['apr', 'april'], ['may', 'mei'], ['jun', 'june'], ['jul', 'july julai'], ['aug', 'august ogo ogos'], ['sep', 'sept september'], ['oct', 'october okt oktober'], ['nov', 'november'], ['dec', 'december dis disember']].flatMap(([key, words]) => [key, ...words.split(' ')].map(w => [w, key])));
const MONTH = new RegExp(`\\b(${Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|')})[-/ ]?(?:20)?\\d{0,2}\\b`, 'gi');

/** The months a text names, and the text without them and without any word that holds a digit, so one month's text reads like the next one's. */
const monthsIn = (text: string) => new Set([...text.matchAll(MONTH)].map(m => MONTHS[m[1].toLowerCase()]));
const plainText = (description: string) => description.toLowerCase().replace(/^\[(debit|credit)\]\s*/, '').replace(MONTH, ' ').replace(/\S*\d\S*/g, ' ').replace(/[^\p{L}]+/gu, ' ').trim();
/** What stands before a number of the payment itself, and forms that are dates. */
const PAYMENT_WORD = /^(?:chq|cheque|check|cek|pv|jv|ref|trf|ibg|fpx|a\/?c|acc|account|akaun|tel|phone|card)s?$/i;
const DATE = /^(?:(?:19|20)\d\d|(?:19|20)\d\d[-/.]\d{1,2}(?:[-/.]\d{1,2})?|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[-/.](?:19|20)\d\d)$/;
/** The numbers of papers in a text, however a supplier writes them: "T-80134", "2025/7972", "080180", "KPS26-103". Not a date, a cheque, a voucher, an account or a telephone. */
function papersIn(text: string) {
    const found = new Set<string>(), words = text.toUpperCase().replace(MONTH, ' ').split(/[\s;,:()]+/).map(w => w.replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, ''));
    words.forEach((w, i) => {
        const parts = /^([A-Z]{0,6})[-/#.]?(\d[\d/-]*)[A-Z]?$/.exec(w), digits = w.replace(/\D/g, '').length;
        if (!parts || DATE.test(w) || digits < 3 || digits > (/\d[-/]\d/.test(w) ? 12 : 8) || PAYMENT_SERIES.has(parts[1]) || (!parts[1] && PAYMENT_WORD.test(words.slice(0, i).findLast(x => x && !/^(NO|NUM|NUMBER)$/.test(x)) ?? ''))) return;
        found.add(`${parts[1]}${parts[2].replace(/\D/g, '').replace(/^0+(?=\d)/, '')}`);
    });
    return found;
}
/** Words that say how money moved, or nothing about what was bought. With them those that anyone can write to get money: a claim, a loan, a refund. */
const EMPTY = new Set('loan loans pinjaman director directors staff claim claims tuntutan allowance allowances elaun bonus commissions refund refunds reimbursement reimburse personal salary wages follow a an and as at by for from in is no of on per the to via being be our your their untuk kepada bagi dan account acc advance advances advice agreed amount bank bayaran bill commission consultancy consultant consulting credit debit deposit duitnow facilitation fee fees fpx fund funds giro ibg instant instructed instruction interbank inv invoice invoices item items jompay komisen kos misc miscellaneous monies money mbb cimb online other others paid part partial pay payment payments pendahuluan pindahan professional project projects purchase purchases pymt pymts pmt received ref reference requested request rentas rm myr service services settlement special sum sundry supplier suppliers supply tax telegraphic transaction transfer transfers trf trx txn tt upfront urgent vendor vendors wang chq cheque dr cr ln net work works job goods various general balance final pembayaran perkhidmatan'.split(' '));
/** Whether a text says what was paid for, beyond the payee's own name and words such as "payment on account" or "as instructed". */
const saysWhat = (text: string, payee: string) => { const name = payee.toLowerCase().split(/[^\p{L}]+/u); return text.toLowerCase().replace(MONTH, ' ').split(/[^\p{L}]+/u).some(w => w.length > 2 && !EMPTY.has(w) && !name.some(n => n.length > 2 && (n.startsWith(w) || w.startsWith(n)))); };
function numbersIn(description: string, reference: string) {
    const invoices = new Set<string>(), others = new Set<string>(); let naming = false;
    for (const [series, numbers] of documentNumbers({ reference: '', description: description.replace(MONTH, ' ') })) for (const n of numbers) {
        const long = n.replace(/\D/g, '').length;
        if (INVOICE_SERIES.has(series) || (SHORT_SERIES.has(series) && long <= 6)) invoices.add(n);
        // Nine digits and more are a telephone, a card or an account.
        else if (long < 9) { others.add(`${series} ${n}`); if (!PAYMENT_SERIES.has(series)) naming = true; }
    }
    // A bank's reference column is mostly its own numbering. Only an invoice number in it says something.
    for (const [series, numbers] of documentNumbers({ reference, description: '' })) if (INVOICE_SERIES.has(series)) for (const n of numbers) invoices.add(n);
    const papers = papersIn(description); for (const n of papers) others.add(n);
    return { invoices, others, papers, naming: naming || invoices.size > 0 || papers.size > 0 };
}
const shares = (a: ReadonlySet<string>, b: ReadonlySet<string>) => { for (const x of a) if (b.has(x)) return true; return false; };
/** The last few payments of a list that did not come back, in order. Looks no further than it must. */
function lastLive(list: Paid[], most: number) { const out: Paid[] = []; for (let i = list.length - 1; i >= 0 && out.length < most; i--) if (!list[i].back) out.push(list[i]); return out.reverse(); }
/** The payments of a list from a day on. Looks no further back than that. */
function since(list: Paid[], day: number) { let i = list.length; while (i > 0 && list[i - 1].day >= day) i--; return list.slice(i); }
/** What a payment says it was for, at the bank and in the books, without the payee's own name: that may hold a month ("Mac Hardware") and says nothing about it. */
function wordsOf(row: SourceRow, memo: string) {
    const name = row.counterparty.trim().toLowerCase(), without = (text: string) => { const at = name ? text.toLowerCase().indexOf(name) : -1; return at < 0 ? text : `${text.slice(0, at)} ${text.slice(at + name.length)}`; }, what = without(row.description);
    return { what, said: `${what} ; ${without(memo)}` };
}
type Papers = Pick<Paid, 'invoices' | 'papers' | 'months'>;
/** The two name different invoices, or different months: then they are two payments. */
const apart = (a: Papers, b: Papers) => (a.invoices.size > 0 && b.invoices.size > 0 && !shares(a.invoices, b.invoices)) || (a.papers.size > 0 && b.papers.size > 0 && !shares(a.papers, b.papers)) || (a.months.size > 0 && b.months.size > 0 && !shares(a.months, b.months));
/** The same question for two bank records of one payee; `books` is what the books say about each. A month counts from either of them. */
export function namesOtherPaper(a: SourceRow, b: SourceRow, books: ReadonlyMap<string, string>): boolean {
    const papers = (row: SourceRow): Papers => { const { said } = wordsOf(row, books.get(row.rowId) ?? ''); return { months: monthsIn(said), ...numbersIn(said, row.reference) }; };
    return apart(papers(a), papers(b));
}
/** No more than two figures that are not zero: 6,400.00 or 130,000.00. A bill is rarely so round. */
const isRound = (cents: bigint) => cents % 10000n === 0n && cents.toString().replace(/0+$/, '').length <= 2;
const times = (cents: bigint, factor: number) => (cents * BigInt(Math.round(factor * 100))) / 100n;
const middle = (list: bigint[]) => [...list].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))[(list.length - 1) >> 1] ?? 0n;
/** Sums that people set as a limit: 10,000, 20,000, 25,000, 30,000, 50,000 and so on. */
const STEPS = [100n, 200n, 250n, 300n, 500n];
/** All of them just under one and the same such sum. */
function justUnder(list: Paid[]) { for (let unit = 100n; unit <= 10n ** 13n; unit *= 10n) for (const step of STEPS) { const limit = step * unit; if (list.every(p => p.cents < limit && p.cents * 100n >= limit * BigInt(100 - PATTERN_LIMITS.underLimit))) return true; } return false; }
const near = (a: Paid, b: Paid) => { const [low, high] = a.cents < b.cents ? [a.cents, b.cents] : [b.cents, a.cents]; return low * 100n >= high * BigInt(100 - PATTERN_LIMITS.togetherSpread); };

/**
 * One letter changed, added, left out, or swapped with its neighbor. A digit in place of a letter counts, a digit in place of a
 * digit does not ("Branch 1", "Branch 2"), nor does a name that a bank cut short.
 */
export function oneLetterApart(a: string, b: string): boolean {
    if (a === b || Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5 || a.startsWith(b) || b.startsWith(a)) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    const sign = (c: string) => /[\p{L}\p{N}]/u.test(c), digits = (x: string, y: string) => /\d/.test(x) && /\d/.test(y);
    if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) ? sign(a[i]) && sign(b[i]) && !digits(a[i], b[i]) : a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2) && !digits(a[i], b[i]);
    const [long, short] = a.length > b.length ? [a, b] : [b, a];
    return long.slice(i + 1) === short.slice(i) && /\p{L}/u.test(long[i]);
}
/** Of two names one letter apart: whether two neighbours changed places. */
const swapped = (a: string, b: string) => { const at = [...a].findIndex((c, i) => c !== b[i]); return a.length === b.length && at >= 0 && a[at] === b[at + 1] && a[at + 1] === b[at]; };
/** The name and every form of it with one sign left out: two names one letter apart share one of these. */
const forms = (name: string) => [name, ...Array.from(name, (_, i) => name.slice(0, i) + name.slice(i + 1))];

/**
 * `rows` are the verified bank records to judge; `history` the verified bank history, whose own copy of the same months is left
 * out; `books` what the ledger entries of a record say, by record ID: many banks never print an invoice number, and the books do.
 */
export function paymentPatterns(rows: SourceRow[], history: SourceRow[], books: ReadonlyMap<string, string> = new Map()): PatternCandidate[] {
    if (!rows.length) return [];
    const L = PATTERN_LIMITS, statement = new Set(rows.map(r => r.period)), judged = new Set(rows), end = [...statement].sort().at(-1)!;
    const all = [...history.filter(r => r.period < end && !statement.has(r.period)), ...rows].map(row => ({ row, day: dayOf(row.date), cents: -toCents(row.signedAmount), payee: payeeKeyOf(row.counterparty) })).sort((a, b) => a.day - b.day || Number(a.cents > 0n) - Number(b.cents > 0n) || a.row.rowId.localeCompare(b.row.rowId));
    const payees = new Map<string, Payee>(), knownIn = new Set<string>(), known = new Map<string, string[]>(), latest = new Map<string, Paid>(), events: (Paid | { back: true; row: SourceRow; payee: string; cents: bigint; day: number; note: boolean; says: boolean; named: ReturnType<typeof numbersIn> })[] = [], returned = new Map<SourceRow, Returned>();
    for (const { row, day, cents, payee } of all) {
        if (!payee || cents === 0n) continue;
        const memo = books.get(row.rowId) ?? '', { what, said } = wordsOf(row, memo), about = row.description;
        if (cents < 0n) { events.push({ back: true, row, payee, cents: -cents, day, note: CREDIT_NOTE.test(about), says: REFUND.test(said), named: numbersIn(said, row.reference) }); continue; }
        const paid: Paid = { row, cents, day, payee, text: plainText(what), months: monthsIn(what), ...numbersIn(said, row.reference), says: saysWhat(said, row.counterparty), part: PART.test(said), due: DUE.test(said) || PAY.test(said), routine: STAFF.test(about) || STAFF.test(memo) || OFFICIAL.test(memo) || STAFF.test(row.counterparty) || OFFICIAL.test(about) || AUTHORITY.test(row.counterparty), noInvoice: PAY.test(about) || PAY.test(row.counterparty) || OFFICIAL.test(about) || AUTHORITY.test(row.counterparty), back: false, next: null, over: null, byAmount: false };
        const last = latest.get(payee); if (last) last.next = paid;
        latest.set(payee, paid); events.push(paid);
    }
    const first = events.find((e): e is Paid => 'invoices' in e)?.day ?? 0, sizes: bigint[] = [] /* smallest first */, bills: bigint[] = [] /* the same, only to payees who could send an invoice */, out: PatternCandidate[] = [];
    // Of the payees paid more than once that could send an invoice, for how many a text says what was paid for: only where most do, silence says something.
    let could = 0, had = 0, count = 0;
    const money = (p: Paid, cents = p.cents) => `${p.row.currency} ${groupDigits(fromCents(cents))}`;

    // The latest payment of this amount came back in full: it was not a payment after all. One return, one payment. Of one day the
    // returns come first, so that a payment sent again that day is not a second one; what finds nothing waits for that day's payments.
    type Return = Exclude<(typeof events)[number], Paid>;
    let waiting: Return[] = [];
    const cancel = (r: Return) => {
        const x = payees.get(r.payee), open = since(x?.byCents.get(r.cents) ?? [], r.day - L.returnDays).filter(p => !p.back), { invoices, others, naming } = r.named;
        const paid = open.findLast(p => shares(p.invoices, invoices)) ?? open.at(-1);
        if (!x || !paid) return false;
        paid.back = true;
        // It settles a payment made twice only when it says so: it names what was paid, or it is a refund and no other payment of this amount could be meant.
        const chain = new Set<Paid>(); for (let p: Paid | null = paid; p; p = p.over) chain.add(p);
        if (naming ? (invoices.size ? [...invoices].every(n => paid.invoices.has(n)) : shares(others, paid.others)) : r.says && open.every(p => chain.has(p))) returned.set(paid.row, { rowId: r.row.rowId, date: r.row.date });
        // What came back is no measure of what this payee is usually paid.
        if (x.most === paid) x.most = x.paid.reduce<Paid | null>((m, p) => (!p.back && (!m || p.cents > m.cents) ? p : m), null);
        return true;
    };
    for (const e of events) {
        if (waiting.length && e.day > waiting[0].day) { waiting.forEach(cancel); waiting = []; }
        if (!('invoices' in e)) { knownIn.add(e.payee); if (!e.note && !cancel(e)) waiting.push(e); continue; }
        const p = e, who = p.row.counterparty.trim(), typical = sizes[(sizes.length - 1) >> 1] ?? 0n, usual = bills[(bills.length - 1) >> 1] ?? typical;
        const x: Payee = payees.get(p.payee) ?? { paid: [], most: null, byText: new Map(), byCents: new Map(), byNumber: new Map(), runs: [], ranBefore: false, pairs: new Set(), repeats: 0, supplier: false, says: false, numbered: new Set() };
        const same = x.byCents.get(p.cents) ?? [], alike = p.text ? x.byText.get(p.text) ?? [] : [];

        const listed = (n: string) => x.byNumber.get(n) ?? [], pays = (b: Paid) => b.cents === p.cents && !b.part;
        let again: Paid | undefined, sure = false;
        if (!p.part) {
            for (const n of p.invoices) { const b = listed(n).findLast(q => !q.back && pays(q)); if (b && (!again || b.day > again.day)) { again = b; sure = true; } }
            if (!again) for (const n of p.others) { const before = lastLive(listed(n), 2); if (before.length === 1 && pays(before[0]) && !apart(before[0], p) && p.day - before[0].day < (p.papers.has(n) && x.numbered.size > 2 ? L.numberedDays : L.numberDays)) again = before[0]; }
        }
        // Once a month: by its amount, or by its words when the amount moved, as a rent that went up. More than ten days later it is mostly the next
        // one, paid early, unless it is owed on a fixed day or one of them was sent back in between.
        const monthly = (list: Paid[], sure: (seen: Paid[]) => boolean) => { const live = lastLive(list, 1 + L.regularSeen), last = live.at(-1), gaps = live.slice(1).map((b, i) => b.day - live[i].day); return last && last.cents === p.cents && p.day - last.day < (p.due || same.at(-1)?.back ? L.regularGap : L.regularAgain + 1) && !apart(last, p) && gaps.length === L.regularSeen && gaps.every(g => g >= L.regularGap) && gaps.at(-1)! <= L.regularMissed && sure(live) ? last : undefined; };
        const twice = again ? undefined : monthly(same, seen => { const all = since(x.paid, seen[0].day).filter(b => !b.back); return all.length <= seen.length + 1; }) ?? monthly(alike, seen => p.noInvoice || (p.says && seen.every(b => b.cents * 5n >= p.cents * 4n && b.cents * 4n <= p.cents * 5n)));
        // An amount that comes again says something only where this payee's amounts do not: standard prices repeat all the time. The more exact the amount, the longer it says it.
        const before = same.at(-1), unlike = x.paid.length >= L.repeatPayments && x.repeats * 20 <= x.paid.length, exact = p.cents % 100n !== 0n, days = unlike ? (exact ? L.exactDays : p.cents % 1000n !== 0n ? L.repeatDays : L.sameAmountDays) : L.sameAmountDays;
        const pair = !again && !twice && !p.routine && !p.part && before && !before.back && same.length < L.fixedPrice && !x.pairs.has(p.cents) && p.day - before.day <= days && !apart(before, p) && p.cents >= typical && (unlike ? !isRound(p.cents) : x.repeats * 10 <= x.paid.length && p.cents % 1000n !== 0n) ? before : undefined;

        p.over = again ?? twice ?? pair ?? null; p.byAmount = !!pair;
        // Sent once more after the money came back. An invoice or a regular payment tells it by itself, and then this one asks. Found by its amount alone
        // it does not, because the one before it came back: so that one goes on asking.
        if (!p.over && returned.size) for (const b of since(same, p.day - L.returnDays - L.sameAmountDays)) { const back = returned.get(b.row); if (back && b.byAmount && p.day - dayOf(back.date) <= L.sameAmountDays && !apart(b, p)) returned.delete(b.row); }

        // A run: payments of about one size, each within four days of the one before. Several can go on side by side.
        for (const run of x.runs) if (run.length >= L.together && p.day - run.at(-1)!.day > L.togetherDays) x.ranBefore = true;
        x.runs = x.runs.filter(run => p.day - run.at(-1)!.day <= L.togetherDays);
        let run = x.runs.find(r => near(r.at(-1)!, p)); if (run) run.push(p); else x.runs.push(run = [p]);

        if (judged.has(p.row)) {
            const findings: PatternFinding[] = [];
            const add = (ruleId: PatternId, severity: 'HIGH' | 'MEDIUM', rest: Paid[], saw: string, check: string) => findings.push({ ruleId, severity, saw, check, rationale: `${PATTERNS[ruleId].basis} Compared with ${rest.length ? rest.slice(-5).map(b => `${b.row.rowId} (${b.row.date}, ${money(b)})`).join(', ') : `${count} earlier payments, none to this payee`}.` });
            const compare = (b: Paid, or: string) => `Compare it with the payment of ${longDate(b.row.date)}. ${or}, ask ${who} to pay it back.`;
            if (again) add('SAME_INVOICE_AGAIN', sure ? 'HIGH' : 'MEDIUM', [again], `the same ${sure ? 'invoice' : 'number'} and amount were already paid on ${longDate(again.row.date)}`, compare(again, 'If one invoice was paid twice'));
            if (twice) add('REGULAR_PAYMENT_TWICE', 'HIGH', [twice], `this payment goes out about once a month, and the same amount already went out on ${longDate(twice.row.date)}`, compare(twice, 'If it went out twice'));
            if (pair) add('SAME_AMOUNT_AGAIN', 'MEDIUM', [pair], `exactly the same amount already went to ${who} on ${longDate(pair.row.date)}`, compare(pair, 'If it is one purchase'));

            const close = !x.paid.length && !PAY.test(p.row.description) ? [...new Set(forms(p.payee).flatMap(f => known.get(f) ?? []))].filter(n => oneLetterApart(n, p.payee)).sort()[0] : undefined;
            if (close) { const list = payees.get(close)!.paid, name = list.at(-1)!.row.counterparty.trim(); add('NAME_CLOSE_TO_ANOTHER', 'MEDIUM', list, `${swapped(close, p.payee) ? 'two letters are swapped in the name of' : 'the name is one letter away from'} ${name}, paid ${list.length} times before`, `Check that this is ${name}, and that the money went to its usual bank account, before you pay again.`); }

            const base = x.paid.length >= L.baselinePayments || (x.paid.length >= L.knownPayments && p.day - x.paid[0].day >= L.baselineDays);
            // A payee known for a few ringgit of charges says nothing about a loan from the same bank.
            const telling = x.most && p.cents >= typical && x.most.cents * 20n >= typical, far = x.most && base && p.cents >= x.most.cents * BigInt(L.times);
            // Less is enough where this payee always gets about the same, and not where one payment is for several invoices.
            const steady = () => p.papers.size < 2 && p.invoices.size < 2 && x.paid.length >= L.steadyPayments && p.day - x.paid[0].day >= L.baselineDays && !p.routine && p.cents >= times(x.most!.cents, L.steadyTimes) && p.cents >= usual && x.most!.cents <= times(middle(x.paid.filter(b => !b.back).map(b => b.cents)), L.steadySpread);
            if (x.most && telling && (far || steady())) add('FAR_ABOVE_USUAL', 'MEDIUM', [x.most], `it is ${(Number(p.cents * 10n / x.most.cents) / 10).toFixed(1)} times the most FinGence has seen paid to ${who} before (${money(x.most)})`, `Check the amount against the invoice from ${who}.`);

            if (!close && !x.paid.length && !knownIn.has(p.payee) && !p.naming && !p.says && !p.noInvoice && count >= L.historyPayments && p.day - first >= L.historyDays && p.cents >= (isRound(p.cents) ? times(usual, L.roundTimes) : sizes[Math.floor((sizes.length - 1) * L.largeShare)] ?? 0n) && could > 0 && had * 2 >= could) add('FIRST_PAYMENT_NO_INVOICE', 'MEDIUM', [], `it is the first payment FinGence has seen to ${who}, and nothing names an invoice for it`, `Find the invoice or the order, and who asked for the payment. Check the bank account before you pay ${who} again.`);

            if (run.length >= L.together && p.day - run.at(-L.together)!.day <= L.togetherDays && !x.ranBefore && !p.routine && p.cents >= typical) {
                let next = p.next; while (next && next.day - p.day <= L.togetherDays && !near(p, next)) next = next.next;
                // Said once, on the last of them, so that one purchase is one thing to look at.
                const more = next !== null && next.day - p.day <= L.togetherDays, days = p.day - run[0].day + 1;
                const total = run.reduce((t, b) => t + b.cents, 0n), large = () => { const old = x.paid.filter(b => b.day < run[0].day).map(b => b.cents).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); return !old.length || (p.cents * 10n >= old[(old.length - 1) >> 1] * 8n && total >= old.at(-1)! * 2n) || justUnder(run.slice(-L.together)); };
                if (!more && large()) add('SEVERAL_AT_ONCE', 'MEDIUM', run.slice(0, -1), `it is payment number ${run.length} of about the same amount to ${who} ${days === 1 ? 'on one day' : `within ${days} days`}, ${money(p, total)} together`, `Look at the ${run.length} payments together. If they are for one purchase, check that the whole amount was approved.`);
            }
            if (findings.length) out.push({ row: p.row, severity: findings.some(f => f.severity === 'HIGH') ? 'HIGH' : 'MEDIUM', findings });
        }

        if (before && p.day - before.day <= L.sameAmountDays) x.pairs.add(p.cents);
        if (before && !p.over) x.repeats++;
        const wasCounted = x.paid.length > 1, hadOne = x.says && wasCounted, push = <K>(map: Map<K, Paid[]>, key: K) => { const list = map.get(key); if (list) list.push(p); else map.set(key, [p]); };
        x.paid.push(p); push(x.byText, p.text); push(x.byCents, p.cents); for (const n of p.invoices) push(x.byNumber, n); for (const n of p.others) push(x.byNumber, n);
        if (!x.most || p.cents > x.most.cents) x.most = p;
        if (p.invoices.size || (p.papers.size && !p.routine)) x.supplier = true;
        if (p.naming || p.says) x.says = true;
        for (const n of p.papers) x.numbered.add(n);
        if (!p.routine && x.paid.length > 1) { if (!wasCounted) could++; if (x.says && !hadOne) had++; }
        if (!p.routine) bills.splice(placeOf(bills, p.cents), 0, p.cents);
        if (x.paid.length >= L.knownPayments && (x.supplier || !isPerson(p.row.counterparty)) && !known.get(p.payee)?.includes(p.payee)) for (const f of forms(p.payee)) known.set(f, [...known.get(f) ?? [], p.payee]);
        payees.set(p.payee, x); sizes.splice(placeOf(sizes, p.cents), 0, p.cents); count++;
    }
    waiting.forEach(cancel);
    return out.map(c => { const back = returned.get(c.row); return back ? { ...c, returned: back } : c; });
}
