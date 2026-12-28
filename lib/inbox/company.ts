/**
 * The company behind the inbox: a made-up caterer whose bank and books go on by themselves, one working day after another. Everything follows
 * from the date alone, so the papers of a day are the same wherever and whenever they are asked for, and nothing has to be uploaded or kept.
 * Every name and figure is invented. Most days are ordinary; a few days a month hold something a careful person would look at (`plantedIn`).
 */
export const COMPANY = { id: 'DEMO-004', name: 'Bayu Demo Catering (Synthetic)', industry: 'Catering', account: '****0004', currency: 'MYR' } as const;
const GENERATOR = 'fingence-inbox-company-v1';
export type Paper = { name: string; text: string };
export type Planted = {
    kind: /** Someone never paid before, and the books do not hold it. */ 'STRANGER' | /** The same, but the books catch up some days later. */ 'BOOKED_LATE' | /** Far more than this supplier was ever paid. */ 'FAR_ABOVE' | /** One invoice paid a second time. */ 'PAID_TWICE';
    /** The bank's day, and for BOOKED_LATE the day the books hold it. */
    day: string; booked: string | null; payee: string; cents: number; bankId: string;
};
type Row = { day: string; payee: string; direction: 'Credit' | 'Debit'; cents: number; memo: string; category: string; reference: string; id: string; /** The day it is entered in the books, null for never; `posted` is the date written there. */ entered: string | null; posted: string; plant?: Planted['kind'] };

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

const months = new Map<string, Row[]>();
/** One whole month, the same every time. What a day shows of it is cut out by the papers. */
function monthOf(ym: string): Row[] {
    const had = months.get(ym);
    if (had) return had;
    const [y, m] = ym.split('-').map(Number), nth = y * 12 + m, random = prng(nth * 7919), days = workingDays(ym), rows: (Omit<Row, 'id'> & { n: number })[] = [];
    const cents = (lo: number, hi: number) => Math.round((lo + random() * (hi - lo)) * 100), reference = () => Array.from({ length: 10 }, () => LETTERS[Math.floor(random() * LETTERS.length)]).join('');
    const add = (r: Partial<Row> & Pick<Row, 'day' | 'payee' | 'direction' | 'cents' | 'memo' | 'category'>) => { rows.push({ reference: reference(), entered: r.day, posted: r.day, ...r, n: rows.length }); return rows.at(-1)!; };
    let invoice = nth * 20 % 90_000 + 10_000;
    for (const u of USUAL) {
        const on = 'every' in u ? days : 'on' in u ? [u.on < 0 ? days.at(u.on)! : days.find(d => +d.slice(8) >= u.on)!] : Array.from({ length: u.count }, (_, i) => days[Math.min(days.length - 1, Math.floor((i + .15 + random() * .7) / u.count * days.length))]);
        for (const day of on) add({ day, payee: u.payee, direction: u.direction, cents: u.lo === u.hi ? u.lo * 100 : cents(u.lo, u.hi), memo: 'count' in u && u.direction === 'Debit' ? `${u.memo} INV${++invoice}` : u.memo, category: u.category });
    }
    // The bank's own fee is in no book until someone reads the statement. FinGence prepares the entry, so it is nothing to ask about.
    add({ day: days.at(-1)!, payee: 'Demo Bank Malaysia', direction: 'Debit', cents: 1000, memo: 'Monthly account fee', category: 'Bank charges', entered: null });
    // A cheque: the books have it the day it is written, the bank some days later.
    const late = days[Math.floor(days.length / 2)], written = workingDay(addDays(late, -5));
    if (written.startsWith(ym)) add({ day: late, payee: 'Beras Demo Trading', direction: 'Debit', cents: cents(700, 1200), memo: `Cheque ${String(nth % 900 + 100).padStart(6, '0')} Rice and dry goods`, category: 'Ingredients', entered: written, posted: written });
    // What a careful person would look at: three or four a month, never on the first or the last days, on days that nobody can foresee.
    KINDS.forEach((_, i) => {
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
    const out = rows.sort((a, b) => a.day.localeCompare(b.day) || a.n - b.n).map((r, i): Row => ({ day: r.day, payee: r.payee, direction: r.direction, cents: r.cents, memo: r.memo, category: r.category, reference: r.reference, entered: r.entered, posted: r.posted, plant: r.plant, id: `BAYU-${ym.replace('-', '')}-${String(i + 1).padStart(4, '0')}` }));
    months.set(ym, out);
    if (months.size > 60) months.delete(months.keys().next().value!);
    return out;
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
    const span = windowOf(through), bank = span.flatMap(monthOf).filter(r => r.day <= through), books = span.flatMap(monthOf).filter(r => r.entered !== null && r.entered <= through).sort((a, b) => a.posted.localeCompare(b.posted) || a.id.localeCompare(b.id));
    const past = Array.from({ length: HISTORY_MONTHS }, (_, i) => addMonths(span[1], i - HISTORY_MONTHS + 1)).flatMap(monthOf).filter(r => r.day <= through);
    const who = [COMPANY.id, COMPANY.name] as const;
    let balance = 6_500_000;
    return [
        { name: `bayu-bank-statement-to-${through}.csv`, text: csv(['BankTransactionID', 'BusinessID', 'BusinessName', 'AccountNumber', 'Currency', 'ValueDate', 'StatementMonth', 'BankReference', 'BankDescription', 'BankDirection', 'BankAmountMYR', 'SignedCashMovementMYR', 'Counterparty', 'SourceTransactionID'],
            bank.map(r => [`B-${r.id}`, ...who, COMPANY.account, COMPANY.currency, r.day, r.day.slice(0, 7), r.reference, words(r), r.direction, money(r.cents), money(signed(r)), r.payee, r.id])) },
        { name: `bayu-general-ledger-to-${through}.csv`, text: csv(['LedgerEntryID', 'BusinessID', 'PostingDate', 'CashAccount', 'Currency', 'LedgerReference', 'LedgerMemo', 'Counterparty', 'CashAccountDebitMYR', 'CashAccountCreditMYR', 'SignedCashMovementMYR', 'CategoryLabel'],
            books.map(r => [`G-${r.id}`, COMPANY.id, r.posted, '1000-BANK', COMPANY.currency, r.reference, r.memo, r.payee, money(Math.max(signed(r), 0)), money(Math.max(-signed(r), 0)), money(signed(r)), r.category])) },
        { name: `bayu-bank-history-to-${through}.csv`, text: csv(['TransactionID', 'BusinessID', 'BusinessName', 'Industry', 'AccountNumber', 'Currency', 'TransactionDate', 'StatementMonth', 'RawBankDescription', 'BankDirection', 'AmountMYR', 'SignedCashMovementMYR', 'HFCategoryLabel', 'BusinessCategoryLabel', 'BankFormat', 'Counterparty', 'Reference', 'RunningBalanceMYR', 'OriginalGenerationMethod'],
            past.map(r => { balance += signed(r); return [r.id, ...who, COMPANY.industry, COMPANY.account, COMPANY.currency, r.day, r.day.slice(0, 7), words(r), r.direction, money(r.cents), money(signed(r)), r.category, r.category, 'Demo Bank CSV', r.payee, r.reference, money(balance), GENERATOR]; })) },
    ];
}
/** What was planted in a month, for the tests: the answers, which nothing in the app reads. */
export const plantedIn = (ym: string): Planted[] => monthOf(ym).flatMap(r => r.plant ? [{ kind: r.plant, day: r.day, booked: r.entered, payee: r.payee, cents: r.cents, bankId: `B-${r.id}` }] : []);
