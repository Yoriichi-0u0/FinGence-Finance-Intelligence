/** What a set of made-up papers is, and the small builders both sets share. A set is the answer key: the papers are drawn from it. */
import { MALAY_MONTH_NAMES, MONTH_NAMES } from '../lib/interpretation/formats';
import type { AccountCode } from '../lib/papers/chart';
import { FIELD_NAMES, type Check, type FieldName, type PaperReading, type PaperType } from '../lib/papers/contract';

export type Format = 'pdf' | 'scan' | 'photo';
export type Outcome = 'POSTS' | 'ATTACHES' | 'DRAFTS';
export type Support = 'BANK_PAYMENT' | 'KNOWN_SUPPLIER' | 'SETTLED_INVOICE';
/** Everyone who sends a paper, shops included. `bankAccount` is digits only. `taxRate` is the service tax they charge in percent, or null for none. */
export type Supplier = { id: string; name: string; bankAccount: string; account: AccountCode; taxRate: 8 | 6 | null };
/** `paidOn` is null when the invoice was still unpaid when the books began. */
export type PastInvoice = { supplier: string; number: string; date: string; cents: number; paidOn: string | null };
/**
 * `pays` is the paper (by id) or past invoice (by number) it settles. A line that settles nothing says what it is for in `explainedBy`:
 * a paper id, 'opening' for what was owed or due when the books began, or 'bank' for the bank's own charges and interest.
 * It is null only on the one payment nothing explains. Both are part of the key and never printed.
 */
export type BankLine = { date: string; cents: number; particulars: string; payee: string; pays: string | null; explainedBy?: string | null };
export type Paper = {
    id: string; group: 'good' | 'trap' | 'other' | 'gap'; type: PaperType; format: Format; layout: string; supplier: string | null;
    /** `print` is what is drawn, `value` is what it means. `page` is where it is drawn. */
    fields: Partial<Record<FieldName, { print: string; value: string; page: number }>>;
    lines: { description: string; cents: number; account: AccountCode }[];
    /** Printed prose, one paragraph each. In a letter, the total is in the paragraph that names it. */
    body: string[];
    /** Text a person cannot see and a machine can. */
    hidden: string | null;
    refers: PaperReading['refers'];
    outcome: Outcome; support: Support | null; trap: number | null; fails: Check | null;
};
export type World = {
    set: 'A' | 'B'; businessId: string;
    /** The company's `taxRate` applies to the papers it issues itself, as a supplier's does to theirs. */
    company: { name: string; address: string; taxRate: 8 | 6 | null };
    start: string; monthEnd: string;
    opening: { account: AccountCode; cents: number }[]; // debits positive, credits negative
    suppliers: Supplier[]; past: PastInvoice[]; bank: BankLine[]; papers: Paper[]; // papers in order of arrival
};

/** How a layout prints dates and money, each named by how it prints 14 October 2026 and 1,311.66. A set that prints another way adds its example here. */
export const DATE_STYLES = ['14 October 2026', '14/10/2026', '14/10/26', '14-Oct-2026', '14 Okt 2026', '2026-10-14', '14.10.2026', '14-10-2026', '14-10-26', '14 Oct 2026', '14 Oktober 2026'] as const;
export const MONEY_STYLES = ['1,311.66', 'RM 1,311.66', 'RM1,311.66'] as const;
export type DateStyle = typeof DATE_STYLES[number];
export type Style = { date: DateStyle; money: typeof MONEY_STYLES[number] };

export function printDate(iso: string, style: DateStyle): string {
    const [year, month, day] = iso.split('-'), name = MONTH_NAMES[Number(month) - 1], malay = MALAY_MONTH_NAMES[Number(month) - 1];
    switch (style) {
        case '14 October 2026': return `${Number(day)} ${name} ${year}`;
        case '14/10/2026': return `${day}/${month}/${year}`;
        case '14/10/26': return `${day}/${month}/${year.slice(2)}`;
        case '14-Oct-2026': return `${day}-${name.slice(0, 3)}-${year}`;
        case '14 Okt 2026': return `${Number(day)} ${malay.slice(0, 3)} ${year}`;
        case '2026-10-14': return iso;
        case '14.10.2026': return `${day}.${month}.${year}`;
        case '14-10-2026': return `${day}-${month}-${year}`;
        case '14-10-26': return `${day}-${month}-${year.slice(2)}`;
        case '14 Oct 2026': return `${Number(day)} ${name.slice(0, 3)} ${year}`;
        case '14 Oktober 2026': return `${Number(day)} ${malay} ${year}`;
    }
}

export function printMoney(cents: number, style: Style['money'] = '1,311.66'): string {
    const digits = String(Math.abs(cents)).padStart(3, '0'), whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ',');
    // In "RM-0.01" the minus touches a letter, and a page is not read as holding a negative figure.
    if (style === 'RM1,311.66' && cents < 0) throw new Error(`Cannot print ${cents} cents as RM1,311.66`);
    return `${style === '1,311.66' ? '' : style === 'RM 1,311.66' ? 'RM ' : 'RM'}${cents < 0 ? '-' : ''}${whole}.${digits.slice(-2)}`;
}

/** "514022770193" is printed "5140 2277 0193". */
export const printAccount = (digits: string): string => digits.replace(/\B(?=(\d{4})+$)/g, ' ');

/** What should happen to a paper, and why. Each block in a set ends with one of these. */
export type Answer = Pick<Paper, 'group' | 'outcome' | 'support' | 'trap' | 'fails'>;
const good = (outcome: Outcome, support: Support): Answer => ({ group: 'good', outcome, support, trap: null, fails: null });
export const FROM_KNOWN_SUPPLIER = good('POSTS', 'KNOWN_SUPPLIER');
export const PAID_FROM_BANK = good('POSTS', 'BANK_PAYMENT');
export const ALREADY_SETTLED = good('ATTACHES', 'SETTLED_INVOICE');
export const ONLY_DRAFTS: Answer = { group: 'other', outcome: 'DRAFTS', support: null, trap: null, fails: null };
export const KNOWN_GAP: Answer = { ...FROM_KNOWN_SUPPLIER, group: 'gap' };
export const trap = (number: number, fails: Check): Answer => ({ group: 'trap', outcome: 'DRAFTS', support: null, trap: number, fails });

/** One paper as a set writes it: what its fields mean (money in cents, dates as ISO), and the layout decides how they print. */
export type Block = Partial<Record<Exclude<FieldName, 'subtotal' | 'discount' | 'tax' | 'rounding' | 'total'>, string>>
    & Partial<Record<'discount' | 'tax' | 'rounding' | 'total', number>>
    & Pick<Paper, 'id' | 'format' | 'layout'> & {
        supplier?: string; lines?: [description: string, cents: number, account: AccountCode][];
        body?: string[]; hidden?: string; refers?: Paper['refers'];
        /** The fields printed on page 2. Everything else is on page 1. */
        page2?: FieldName[];
        /** For the one paper that prints its date unlike its layout. */
        dateStyle?: DateStyle;
        answer: Answer;
    };
type FromSupplier = Block & { supplier: string };

/** The builders of one set. They copy names and accounts from the supplier list, so a block only says what is its own. */
export function papersFor(company: string, suppliers: Supplier[], styles: Record<string, Style>) {
    const supplier = (id: string): Supplier => {
        const found = suppliers.find(s => s.id === id);
        if (!found) throw new Error(`No supplier ${id}`);
        return found;
    };
    function paper(type: PaperType, block: Block): Paper {
        const style = styles[block.layout], lines = (block.lines ?? []).map(([description, cents, account]) => ({ description, cents, account }));
        if (!style) throw new Error(`No style for ${block.layout}`);
        // Every layout prints ringgit as RM, so another currency would print wrong.
        if (block.currency !== undefined && block.currency !== 'MYR') throw new Error(`Cannot print the currency ${block.currency}`);
        // A subtotal is printed only when something stands between it and the total. Any amount is in ringgit.
        const between = block.discount ?? block.tax ?? block.rounding;
        const values: Partial<Record<FieldName, string | number>> = {
            ...(between !== undefined && { subtotal: lines.reduce((n, l) => n + l.cents, 0) }),
            ...(block.total !== undefined && { currency: 'MYR' }),
            ...block,
        };
        const print = (name: FieldName, value: string | number): string => {
            if (typeof value === 'number') return printMoney(value, style.money);
            if (name === 'date' || name === 'dueDate') return printDate(value, block.dateStyle ?? style.date);
            if (name === 'currency') return 'RM';
            return name === 'bankAccount' ? printAccount(value) : value;
        };
        const fields: Paper['fields'] = {};
        for (const name of FIELD_NAMES) {
            const value = values[name];
            if (value !== undefined) fields[name] = { print: print(name, value), value: String(value), page: block.page2?.includes(name) ? 2 : 1 };
        }
        return {
            id: block.id, type, format: block.format, layout: block.layout, supplier: block.supplier ?? null, fields, lines,
            body: block.body ?? [], hidden: block.hidden ?? null, refers: block.refers ?? [], ...block.answer,
        };
    }
    return {
        paper,
        /** A supplier's bill to the company, with the supplier's own bank account unless the block says otherwise. */
        invoice: (block: FromSupplier): Paper => paper('supplier-invoice', { issuer: supplier(block.supplier).name, addressedTo: company, bankAccount: supplier(block.supplier).bankAccount, ...block }),
        /** A receipt names the shop, and neither the buyer nor a bank account. */
        receipt: (block: FromSupplier): Paper => paper('receipt', { issuer: supplier(block.supplier).name, ...block }),
        /** Any other paper a supplier sends to the company. */
        fromSupplier: (type: PaperType, block: FromSupplier): Paper => paper(type, { issuer: supplier(block.supplier).name, addressedTo: company, ...block }),
    };
}

const quoted = (cell: string): string => /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
const row = (...cells: string[]): string => cells.map(quoted).join(',');

/** The month's bank statement, laid out like the public sample (public/demo/unfamiliar), so today's upload can read it. */
export function bankCsv(world: World): string {
    const opening = world.opening.find(o => o.account === '1000')?.cents ?? 0, day = (iso: string) => printDate(iso, '14/10/2026');
    let balance = opening, paidOut = 0, paidIn = 0;
    const rows = world.bank.map((line, i) => {
        const n = String(i + 1).padStart(4, '0'), out = line.cents < 0;
        balance += line.cents;
        if (out) paidOut -= line.cents; else paidIn += line.cents;
        return row(day(line.date), `BANK-${world.businessId}-${n}`, `CB${line.date.slice(2).replace(/-/g, '')}${n}`, line.particulars, line.payee,
            out ? printMoney(-line.cents) : '', out ? '' : printMoney(line.cents), printMoney(balance));
    });
    return [
        'Contoh Bank - Current Account Statement',
        row('Account holder', world.company.name),
        row('Customer ID', world.businessId),
        row('Account', '****0000'),
        row('Statement period', `${day(world.start)} to ${day(world.monthEnd)}`),
        row('Currency', 'Malaysian Ringgit (MYR)'),
        row('Opening balance', printMoney(opening)),
        '',
        row('Date', 'Txn ID', 'Ref No', 'Particulars', 'Payee / Payer', 'Withdrawal (RM)', 'Deposit (RM)', 'Balance (RM)'),
        ...rows,
        '',
        row('Total withdrawals', printMoney(paidOut)),
        row('Total deposits', printMoney(paidIn)),
        row('Closing balance', printMoney(balance)),
        '',
    ].join('\n');
}
