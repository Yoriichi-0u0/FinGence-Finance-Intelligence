/**
 * The company behind the inbox: a made-up caterer whose bank and books go on by themselves, one working day after another. Everything follows
 * from the date alone, so the papers of a day are the same wherever and whenever they are asked for, and nothing has to be uploaded or kept.
 * Every name and figure is invented. Most days are ordinary; a few days a month hold something a careful person would look at, and a few hold
 * something FinGence settles by itself (`plantedIn`). A month that Fin has spoken about must never change, or the same record would come back
 * under another number and be said twice: so new kinds of cases begin with a month that has not come yet (`MORE_FROM`).
 */
export const COMPANY = { id: 'DEMO-004', name: 'Bayu Demo Catering (Synthetic)', industry: 'Catering', account: '****0004', currency: 'MYR' } as const;
const GENERATOR = 'fingence-inbox-company-v1';
export type Paper = { name: string; text: string };
export type Planted = {
    kind: /** Someone never paid before, and the books do not hold it. */ 'STRANGER' | /** The same, but the books catch up some days later. */ 'BOOKED_LATE' | /** Far more than this supplier was ever paid. */ 'FAR_ABOVE' | /** One invoice paid a second time. */ 'PAID_TWICE'
        | /** The same, and the supplier pays it back some days later. */ 'PAID_BACK' | /** A new name, one letter away from a supplier's. */ 'LOOKALIKE' | /** The rent went out twice in one month. */ 'RENT_TWICE'
        | /** The same odd amount sent again within days, with no invoice that tells the two apart. */ 'SENT_AGAIN' | /** One purchase from a new supplier, paid in three parts on three days. */ 'SPLIT' | /** The books say that a customer paid, and the bank never got it. */ 'NOT_RECEIVED' | /** Money from someone nobody knows. */ 'UNKNOWN_RECEIPT'
        | /** The rent is higher from this month on, and the books still have the old one. */ 'RENT_ROSE'
        | /** Two digits swapped in the books. */ 'WRONG_AMOUNT' | /** Entered twice in the books. */ 'BOOKED_TWICE' | /** One transfer for two invoices. */ 'ONE_FOR_TWO' | /** A customer's payment that the books missed. */ 'FORGOTTEN';
    /** The day it can first be seen, and the day the books hold it, null for never. `ends`: the day it is settled by what comes later. */
    day: string; booked: string | null; ends: string | null; payee: string; cents: number; /** Whether the money went out, what it was for, and the date the books give it. */ out: boolean; memo: string; posted: string; /** The name of the record it is about (lib/workspace/work.ts). */ item: string; bankId: string;
};
type Row = { day: string; payee: string; direction: 'Credit' | 'Debit'; cents: number; memo: string; category: string; reference: string; id: string; /** The day it is entered in the books, null for never; `posted` is the date written there. */ entered: string | null; posted: string; plant?: Planted['kind']; /** Only the books have it. */ unpaid?: true; /** What the books hold instead of the same amount once. */ books?: { cents: number; memo: string }[]; ends?: string };

function prng(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => iso(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8) + n);
export const addMonths = (ym: string, n: number) => iso(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1).slice(0, 7);
const weekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
/** The day itself, or the working day before it. The bank and the office are closed at the weekend; public holidays are left out. */
export function workingDay(day: string): string { let d = day; while (weekend(d)) d = addDays(d, -1); return d; }
const workingDays = (ym: string) => { const out: string[] = []; for (let d = `${ym}-01`; d.startsWith(ym); d = addDays(d, 1)) if (!weekend(d)) out.push(d); return out; };

/** Who is paid or pays, how often in a month, and between which amounts. */
const USUAL = [
    { payee: 'Card Terminal Settlement', direction: 'Credit', every: 1, lo: 900, hi: 2400, memo: 'Card terminal settlement', category: 'Sales receipts' },
    { payee: 'Kenyalang Demo Events', direction: 'Credit', count: 3, lo: 3800, hi: 6200, memo: 'Event catering receipt', category: 'Trade receipts' },
    { payee: 'Santubong Demo College', direction: 'Credit', count: 2, lo: 5200, hi: 6900, memo: 'Canteen contract receipt', category: 'Trade receipts' },
    { payee: 'Laut Demo Seafood', direction: 'Debit', count: 5, lo: 620, hi: 1150, memo: 'Seafood', category: 'Ingredients' },
    { payee: 'Sayur Demo Greens', direction: 'Debit', count: 5, lo: 240, hi: 480, memo: 'Vegetables', category: 'Ingredients' },
    { payee: 'Beras Demo Trading', direction: 'Debit', count: 2, lo: 700, hi: 1200, memo: 'Rice and dry goods', category: 'Ingredients' },
    { payee: 'Kotak Demo Packaging', direction: 'Debit', count: 2, lo: 260, hi: 520, memo: 'Packaging', category: 'Packaging' },
    { payee: 'Pantas Demo Couriers', direction: 'Debit', count: 3, lo: 120, hi: 260, memo: 'Delivery', category: 'Delivery' },
    { payee: 'Padungan Demo Properties', direction: 'Debit', on: 2, lo: 3200, hi: 3200, memo: 'Kitchen rent', category: 'Rent' },
    { payee: 'Demo Power Utilities', direction: 'Debit', on: 9, lo: 780, hi: 1180, memo: 'Electricity and water', category: 'Utilities' },
    { payee: 'EPF SOCSO Contributions', direction: 'Debit', on: 11, lo: 2380, hi: 2460, memo: 'Statutory contributions', category: 'Payroll' },
    { payee: 'Staff Payroll', direction: 'Debit', on: -2, lo: 17200, hi: 17900, memo: 'Monthly payroll transfer', category: 'Payroll' },
] as const;
/** One every third month, so each comes round after fifteen: one that still stood in the bank history would make the next look usual. */
const FAR = ['Laut Demo Seafood', 'Sayur Demo Greens', 'Kotak Demo Packaging', 'Beras Demo Trading', 'Pantas Demo Couriers'], TWICE = ['Beras Demo Trading', 'Kotak Demo Packaging', 'Laut Demo Seafood'];
/** Each is paid once and then not again for years, so whoever is new is really new. */
const NEW = ['Angin', 'Papan', 'Serangga', 'Paip', 'Dapur', 'Cat', 'Api', 'Wayar', 'Awan', 'Lori', 'Bersih', 'Jahit', 'Pensel', 'Dewan', 'Gambar', 'Payung', 'Kira', 'Taman', 'Jubin', 'Besi', 'Kaca', 'Lampu', 'Kunci', 'Peti'], TRADES = ['Aircond Service', 'Signboards', 'Kitchen Works', 'Consulting', 'Equipment Hire', 'Renovation'];
const KINDS: Planted['kind'][] = ['STRANGER', 'FAR_ABOVE', 'BOOKED_LATE', 'PAID_TWICE'];
/** From this month on there are more kinds. Never move it back, nor change what a month before it holds. */
export const MORE_FROM = '2027-01';
/** Names one letter away from a supplier's, in the order of FAR. */
const LIKE = ['Laut Demo Saefood', 'Sayur Demo Gerens', 'Kotak Demo Pakcaging', 'Beras Demo Tarding', 'Pantas Demo Courires'];
/** People who pay once, for something nobody wrote down. */
const PAYERS = ['Kahwin Demo Planners', 'Rimba Demo School', 'Tepian Demo Resort', 'Bukit Demo Clinic', 'Seni Demo Gallery', 'Pasar Demo Association', 'Teluk Demo Marina', 'Bintang Demo Theatre'];
/** An order out of the ordinary, in ringgit: larger than the supplier's usual ones, and large enough to matter to this business. */
const orderOf = (hi: number) => Math.max(hi * 1.3, 900);
/** Sellers of something large. Each sells once, so nothing earlier says what is usual. */
const SELLERS = ['Ketuhar Demo Ovens', 'Meja Demo Furniture', 'Khemah Demo Tents', 'Pinggan Demo Tableware', 'Troli Demo Equipment', 'Dulang Demo Buffets', 'Kipas Demo Ventilation', 'Rak Demo Shelving'];
const RENT = 'Padungan Demo Properties', RENT_ROSE = '2027-02', rentOf = (ym: string) => (ym < RENT_ROSE ? 3200 : 3520);

const months = new Map<string, Row[]>();
type New = Omit<Row, 'id'> & { n: number };
type Add = (r: Partial<Row> & Pick<Row, 'day' | 'payee' | 'direction' | 'cents' | 'memo' | 'category'>) => New;
/** One whole month, the same every time. What a day shows of it is cut out by the papers. */
function monthOf(ym: string): Row[] {
    const had = months.get(ym);
    if (had) return had;
    const [y, m] = ym.split('-').map(Number), nth = y * 12 + m, random = prng(nth * 7919), days = workingDays(ym), rows: New[] = [];
    const cents = (lo: number, hi: number) => Math.round((lo + random() * (hi - lo)) * 100), reference = () => Array.from({ length: 10 }, () => LETTERS[Math.floor(random() * LETTERS.length)]).join('');
    const add: Add = r => { rows.push({ reference: reference(), entered: r.day, posted: r.day, ...r, n: rows.length }); return rows.at(-1)!; };
    let invoice = nth * 20 % 90_000 + 10_000;
    for (const u of USUAL) {
        const on = 'every' in u ? days : 'on' in u ? [u.on < 0 ? days.at(u.on)! : days.find(d => +d.slice(8) >= u.on)!] : Array.from({ length: u.count }, (_, i) => days[Math.min(days.length - 1, Math.floor((i + .15 + random() * .7) / u.count * days.length))]);
        for (const day of on) add({ day, payee: u.payee, direction: u.direction, cents: u.payee === RENT ? rentOf(ym) * 100 : u.lo === u.hi ? u.lo * 100 : cents(u.lo, u.hi), memo: 'count' in u && u.direction === 'Debit' ? `${u.memo} INV${++invoice}` : u.memo, category: u.category });
    }
    // The bank's own fee is in no book until someone reads the statement. FinGence prepares the entry, so it is nothing to ask about.
    add({ day: days.at(-1)!, payee: 'Demo Bank Malaysia', direction: 'Debit', cents: 1000, memo: 'Monthly account fee', category: 'Bank charges', entered: null });
    // A cheque: the books have it the day it is written, the bank some days later.
    const late = days[Math.floor(days.length / 2)], written = workingDay(addDays(late, -5));
    if (written.startsWith(ym)) add({ day: late, payee: 'Beras Demo Trading', direction: 'Debit', cents: cents(700, 1200), memo: `Cheque ${String(nth % 900 + 100).padStart(6, '0')} Rice and dry goods`, category: 'Ingredients', entered: written, posted: written });
    if (ym >= MORE_FROM) moreCases({ ym, nth, days, rows, add, cents, random, invoice: () => ++invoice });
    // What a careful person would look at: three or four a month, never on the first or the last days, on days that nobody can foresee.
    else KINDS.forEach((_, i) => {
        const kind = KINDS[(i + nth) % KINDS.length], at = 2 + Math.floor((i + random() * .8) / KINDS.length * (days.length - 5)), day = days[at], who = nth * 2 + (kind === 'STRANGER' ? 0 : 1);
        if (kind === 'FAR_ABOVE') {
            if (nth % 3) return;
            const payee = FAR[nth / 3 % FAR.length], u = USUAL.find(x => x.payee === payee)!; add({ day, payee, direction: 'Debit', cents: cents(u.hi * 6, u.hi * 7.5), memo: `${u.memo} INV${++invoice}`, category: u.category, plant: kind });
            return;
        }
        if (kind === 'PAID_TWICE') {
            const first = rows.filter(r => r.payee === TWICE[nth % TWICE.length] && r.day < day && !r.plant && r.memo.includes('INV')).at(-1);
            if (first) add({ day, payee: first.payee, direction: 'Debit', cents: first.cents, memo: first.memo, category: first.category, entered: null, plant: kind });
            return;
        }
        const payee = `${NEW[who % NEW.length]} Demo ${TRADES[(who + Math.floor(who / NEW.length)) % TRADES.length]}`, booked = kind === 'BOOKED_LATE' ? days[Math.min(days.length - 1, at + 3)] : null;
        add({ day, payee, direction: 'Debit', cents: cents(1400, 6800), memo: 'Payment', category: 'Repairs and services', entered: booked, posted: day, plant: kind });
    });
    const out = rows.sort((a, b) => a.day.localeCompare(b.day) || a.n - b.n).map((r, i): Row => ({ day: r.day, payee: r.payee, direction: r.direction, cents: r.cents, memo: r.memo, category: r.category, reference: r.reference, entered: r.entered, posted: r.posted, plant: r.plant, unpaid: r.unpaid, books: r.books, ends: r.ends, id: `BAYU-${ym.replace('-', '')}-${String(i + 1).padStart(4, '0')}` }));
    months.set(ym, out);
    if (months.size > 60) months.delete(months.keys().next().value!);
    return out;
}

/**
 * The cases of a month from `MORE_FROM` on: four that need somebody and two that FinGence settles alone. Each group takes turns, so the two months
 * of any papers hold nearly all of them, and none comes back while the bank history still remembers it for the same payee.
 */
function moreCases({ ym, nth, days, rows, add, cents, random, invoice }: { ym: string; nth: number; days: string[]; rows: New[]; add: Add; cents: (lo: number, hi: number) => number; random: () => number; invoice: () => number }) {
    const usual = (payee: string) => USUAL.find(u => u.payee === payee)!, turn = Math.floor(nth / 3), last = days.length - 1, supplier = FAR[turn % FAR.length], third = nth % 3, odd = nth % 2 === 1, everyday = new Set(rows), /** Paid a second time: nothing else happens to them. */ twice = new Set<New>();
    const invoiced = (before: string, payees: string[]) => { for (const p of payees) { const r = rows.filter(x => everyday.has(x) && x.payee === p && x.day < before && x.memo.includes('INV')).at(-1); if (r) { twice.add(r); return r; } } return undefined; };
    const from = <T,>(list: readonly T[], n: number) => list.map((_, i) => list[(i + n) % list.length]);
    const make: Record<string, (at: number) => void> = {
        FAR_ABOVE: at => { const u = usual(supplier), most = orderOf(u.hi); add({ day: days[at], payee: supplier, direction: 'Debit', cents: cents(most * 6, most * 7.5), memo: `${u.memo} INV${invoice()}`, category: u.category, plant: 'FAR_ABOVE' }); },
        LOOKALIKE: at => { const u = usual(supplier); add({ day: days[at], payee: LIKE[turn % LIKE.length], direction: 'Debit', cents: cents(u.lo, u.hi), memo: `${u.memo} INV${invoice()}`, category: u.category, entered: null, plant: 'LOOKALIKE' }); },
        RENT_TWICE: at => { const u = usual(RENT); add({ day: days[Math.min(Math.max(at, 4), 11)], payee: RENT, direction: 'Debit', cents: rentOf(ym) * 100, memo: u.memo, category: u.category, entered: null, plant: 'RENT_TWICE' }); },
        SENT_AGAIN: at => { const payee = FAR[(turn + 1) % FAR.length], u = usual(payee), order = orderOf(u.hi), amount = Math.floor(cents(order * .97, order * 1.03) / 10) * 10 + 7, i = Math.min(at, last - 2), one = { payee, direction: 'Debit' as const, cents: amount, memo: 'Urgent order', category: u.category }; add({ day: days[i], ...one }); add({ day: days[i + 2], ...one, entered: null, plant: 'SENT_AGAIN' }); },
        // It is said once, on the last part.
        SPLIT: at => { const payee = SELLERS[turn % SELLERS.length], whole = cents(2600, 3300) / 100, start = Math.min(at, last - 3); for (const i of [0, 1, 2]) add({ day: days[start + i], payee, direction: 'Debit', cents: cents(whole * .97, whole * 1.03), memo: `Kitchen equipment INV${invoice()}`, category: 'Equipment', ...(i === 2 ? { plant: 'SPLIT' as const } : {}) }); },
        // The books write it down a week later, with the day the customer named. By then the bank should have had it.
        NOT_RECEIVED: at => { const u = usual('Kenyalang Demo Events'), i = Math.min(at, last - 7); add({ day: days[i], payee: u.payee, direction: 'Credit', cents: cents(u.lo, u.hi), memo: `${u.memo} from ${u.payee}`, category: u.category, entered: days[i + 6], posted: days[i], unpaid: true, plant: 'NOT_RECEIVED' }); },
        UNKNOWN_RECEIPT: at => { add({ day: days[at], payee: PAYERS[turn % PAYERS.length], direction: 'Credit', cents: cents(1800, 5200), memo: 'Transfer', category: 'Trade receipts', entered: null, plant: 'UNKNOWN_RECEIPT' }); },
        STRANGER: at => newcomer(at, 'STRANGER'), BOOKED_LATE: at => newcomer(at, 'BOOKED_LATE'),
        PAID_TWICE: at => { const day = days[Math.max(at, 5)], first = invoiced(day, from(TWICE, nth)); if (first) add({ day, payee: first.payee, direction: 'Debit', cents: first.cents, memo: first.memo, category: first.category, entered: null, plant: 'PAID_TWICE' }); },
        PAID_BACK: at => {
            const i = Math.min(Math.max(at, 5), last - 7), day = days[i], first = invoiced(day, from(TWICE, nth)), returned = days[i + 5];
            if (!first) return;
            add({ day, payee: first.payee, direction: 'Debit', cents: first.cents, memo: first.memo, category: first.category, entered: returned, posted: day, plant: 'PAID_BACK', ends: returned });
            add({ day: returned, payee: first.payee, direction: 'Credit', cents: first.cents, memo: `Refund ${first.memo.split(' ').at(-1)} paid twice`, category: first.category });
        },
    };
    function newcomer(at: number, plant: 'STRANGER' | 'BOOKED_LATE') {
        const who = nth * 2 + (plant === 'STRANGER' ? 0 : 1), payee = `${NEW[who % NEW.length]} Demo ${TRADES[(who + Math.floor(who / NEW.length)) % TRADES.length]}`;
        add({ day: days[at], payee, direction: 'Debit', cents: cents(1400, 6800), memo: 'Payment', category: 'Repairs and services', entered: plant === 'BOOKED_LATE' ? days[Math.min(last, at + 3)] : null, posted: days[at], plant });
    }
    const asks = [['FAR_ABOVE', turn % 2 ? 'SENT_AGAIN' : 'RENT_TWICE', 'LOOKALIKE'][third], ['NOT_RECEIVED', 'UNKNOWN_RECEIPT', 'SPLIT'][third], odd ? 'BOOKED_LATE' : 'STRANGER', odd ? 'PAID_BACK' : 'PAID_TWICE'];
    from(asks, nth).forEach((kind, i) => make[kind](2 + Math.floor((i + random() * .8) / asks.length * (days.length - 5))));
    // The books do not know of the higher rent until someone tells them.
    if (ym === RENT_ROSE) { const r = rows.find(x => x.payee === RENT && !x.plant)!; r.books = [{ cents: 3200 * 100, memo: r.memo }]; r.plant = 'RENT_ROSE'; }
    // What FinGence settles alone happens to ordinary records, somewhere in the middle of the month.
    const ordinary = (test: (r: New) => boolean) => { const list = rows.filter(r => everyday.has(r) && !twice.has(r) && !r.plant && r.entered === r.day && r.day > days[2] && r.day < days[last - 2] && test(r)); return list[Math.floor(random() * list.length)]; };
    const wrong = (c: number) => { const d = String(c).split(''); for (let i = 1; i < d.length - 1; i++) if (d[i] !== d[i + 1]) { [d[i], d[i + 1]] = [d[i + 1], d[i]]; return Number(d.join('')); } return c + 9; };
    const slip = ordinary(r => r.memo.includes('INV')); if (slip) { slip.books = odd ? [{ cents: wrong(slip.cents), memo: slip.memo }] : [{ cents: slip.cents, memo: slip.memo }, { cents: slip.cents, memo: slip.memo }]; slip.plant = odd ? 'WRONG_AMOUNT' : 'BOOKED_TWICE'; }
    if (odd) { const u = usual('Sayur Demo Greens'), parts = [0, 1].map(() => ({ cents: cents(u.lo, u.hi), memo: `${u.memo} INV${invoice()}` })); add({ day: days[4 + Math.floor(random() * (last - 8))], payee: u.payee, direction: 'Debit', cents: parts[0].cents + parts[1].cents, memo: `${u.memo} ${parts.map(p => p.memo.split(' ').at(-1)).join(' ')}`, category: u.category, books: parts, plant: 'ONE_FOR_TWO' }); }
    else { const r = ordinary(x => x.payee === 'Kenyalang Demo Events'); if (r) { r.cents = cents(2300, 2900); r.entered = null; r.plant = 'FORGOTTEN'; } }
}

const money = (c: number) => `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, '0')}`;
const csv = (header: string[], rows: (string | number)[][]) => [header, ...rows].map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\n') + '\n';
const words = (r: Row) => `[${r.direction.toLowerCase()}] ${r.payee.toUpperCase()} ${r.memo.toUpperCase()}`, signed = (r: Row) => r.direction === 'Credit' ? r.cents : -r.cents;
/** The statement and the books cover last month and this one, so what crosses a month's end is still seen. The history goes this many months back. */
const HISTORY_MONTHS = 13;
/** The months the papers of a day are about. */
export const windowOf = (through: string) => [addMonths(through.slice(0, 7), -1), through.slice(0, 7)];

/** The three papers that hold everything up to and including `through`, a working day: the bank statement, the books, and the bank's history. */
export function papersThrough(through: string): Paper[] {
    const span = windowOf(through), bank = span.flatMap(monthOf).filter(r => !r.unpaid && r.day <= through), books = span.flatMap(monthOf).filter(r => r.entered !== null && r.entered <= through).sort((a, b) => a.posted.localeCompare(b.posted) || a.id.localeCompare(b.id));
    const past = Array.from({ length: HISTORY_MONTHS }, (_, i) => addMonths(span[1], i - HISTORY_MONTHS + 1)).flatMap(monthOf).filter(r => !r.unpaid && r.day <= through);
    const who = [COMPANY.id, COMPANY.name] as const;
    let balance = 6_500_000;
    return [
        { name: `bayu-bank-statement-to-${through}.csv`, text: csv(['BankTransactionID', 'BusinessID', 'BusinessName', 'AccountNumber', 'Currency', 'ValueDate', 'StatementMonth', 'BankReference', 'BankDescription', 'BankDirection', 'BankAmountMYR', 'SignedCashMovementMYR', 'Counterparty', 'SourceTransactionID'],
            bank.map(r => [`B-${r.id}`, ...who, COMPANY.account, COMPANY.currency, r.day, r.day.slice(0, 7), r.reference, words(r), r.direction, money(r.cents), money(signed(r)), r.payee, r.id])) },
        { name: `bayu-general-ledger-to-${through}.csv`, text: csv(['LedgerEntryID', 'BusinessID', 'PostingDate', 'CashAccount', 'Currency', 'LedgerReference', 'LedgerMemo', 'Counterparty', 'CashAccountDebitMYR', 'CashAccountCreditMYR', 'SignedCashMovementMYR', 'CategoryLabel'],
            books.flatMap(r => (r.books ?? [{ cents: r.cents, memo: r.memo }]).map((b, i) => { const s = signed({ ...r, cents: b.cents }); return [`G-${r.id}${i ? `-${i + 1}` : ''}`, COMPANY.id, r.posted, '1000-BANK', COMPANY.currency, r.reference, b.memo, r.payee, money(Math.max(s, 0)), money(Math.max(-s, 0)), money(s), r.category]; }))) },
        { name: `bayu-bank-history-to-${through}.csv`, text: csv(['TransactionID', 'BusinessID', 'BusinessName', 'Industry', 'AccountNumber', 'Currency', 'TransactionDate', 'StatementMonth', 'RawBankDescription', 'BankDirection', 'AmountMYR', 'SignedCashMovementMYR', 'HFCategoryLabel', 'BusinessCategoryLabel', 'BankFormat', 'Counterparty', 'Reference', 'RunningBalanceMYR', 'OriginalGenerationMethod'],
            past.map(r => { balance += signed(r); return [r.id, ...who, COMPANY.industry, COMPANY.account, COMPANY.currency, r.day, r.day.slice(0, 7), words(r), r.direction, money(r.cents), money(signed(r)), r.category, r.category, 'Demo Bank CSV', r.payee, r.reference, money(balance), GENERATOR]; })) },
    ];
}
/** What was planted in a month: the answers. Fin and the pages never read them. Only the tests do, and the made-up colleagues, who live there (colleagues.ts). */
export const plantedIn = (ym: string): Planted[] => monthOf(ym).flatMap(r => r.plant ? [{ kind: r.plant, day: r.unpaid ? r.entered! : r.day, booked: r.entered, ends: r.ends ?? (r.plant === 'BOOKED_LATE' ? r.entered : null), payee: r.payee, cents: r.cents, out: r.direction === 'Debit', memo: r.memo, posted: r.posted, item: r.unpaid ? `books:G-${r.id}` : `bank:B-${r.id}`, bankId: `B-${r.id}` }] : []);
/** What FinGence settles by itself, without a word in the morning: these are no question for anybody. */
export const SETTLED_ALONE: ReadonlySet<Planted['kind']> = new Set<Planted['kind']>(['WRONG_AMOUNT', 'BOOKED_TWICE', 'ONE_FOR_TWO', 'FORGOTTEN']);
