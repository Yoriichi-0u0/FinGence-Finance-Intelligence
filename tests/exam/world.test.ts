import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { bankCsv, DATE_STYLES, MONEY_STYLES, ONLY_DRAFTS, papersFor, printDate, printMoney, type BankLine, type Paper, type Style, type World } from '../../exam/world';
import { SET_A } from '../../exam/set-a';
import { SET_B } from '../../exam/set-b';
import { KIND_OF, type Check, type FieldName } from '../../lib/papers/contract';
import { fold, valueOf } from '../../lib/papers/values';
import { MALAY_MONTH_NAMES, MONTH_NAMES } from '../../lib/interpretation/formats';
import { ingestDocuments, INGESTION_SCOPE } from '../../lib/document-ingestion/ingest';
import type { LayoutInterpreter } from '../../lib/interpretation/contracts';
import { CORRECT, wire } from '../interpretation/proposals';

const STATEMENT = 'bank-statement-march-2026-export.csv';
const value = (p: Paper, n: FieldName) => p.fields[n]?.value ?? null, cents = (p: Paper, n: FieldName) => Number(value(p, n) ?? 0);
const sum = (amounts: number[]) => amounts.reduce((n, x) => n + x, 0);
const count = <T extends string>(all: T[]) => all.reduce<Partial<Record<T, number>>>((n, x) => ({ ...n, [x]: (n[x] ?? 0) + 1 }), {});
const paper = (w: World, id: string) => w.papers.find(p => p.id === id)!;
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
/** The service tax rate of whoever issued the paper: the company itself, or a supplier. */
const rateOf = (w: World, p: Paper) => value(p, 'issuer') === w.company.name ? w.company.taxRate : w.suppliers.find(s => s.id === p.supplier)?.taxRate ?? null;
/** Suppliers the company knows before the month: two or more earlier invoices, every one of them paid. */
const knownSuppliers = (w: World) => w.suppliers.filter(s => { const past = w.past.filter(x => x.supplier === s.id); return past.length >= 2 && past.every(x => x.paidOn); });

/** A full date in prose: a day, a month and a year, in any of the styles a layout prints. */
const MONTH_WORDS = [...new Set([...MONTH_NAMES, ...MALAY_MONTH_NAMES].flatMap(m => [m, m.slice(0, 3)]))].join('|');
const PROSE_DATE = new RegExp(`(?<![\\w/.-])(?:\\d{1,2}[ -](?:${MONTH_WORDS})[ -]\\d{2}(?:\\d{2})?|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2}(?:\\d{2})?|\\d{4}-\\d{2}-\\d{2})(?![\\w/-])`, 'gi');
/** An amount in prose: ringgit with or without a space before the figure, or a bare figure with two decimals. */
const PROSE_MONEY = /(?<![A-Za-z])RM ?-?\d|(?<![\w.,-])-?\d[\d,]*\.\d{2}(?!\d)/g;
/** The money style an amount is printed in, told by what stands before the figure. */
const moneyStyle = (print: string): Style['money'] => print.startsWith('RM ') ? 'RM 1,311.66' : print.startsWith('RM') ? 'RM1,311.66' : '1,311.66';
/** Each style a layout's printed dates and amounts fit, once for every print it fits. "2 Mei 2026" fits the full and the short Malay style. */
function stylesOf(w: World, layout: string): { date: string[]; money: string[] } {
    const on = w.papers.filter(p => p.layout === layout), printed = (names: FieldName[]) => on.flatMap(p => names.flatMap(n => p.fields[n] ? [p.fields[n]!] : []));
    return {
        date: printed(['date', 'dueDate']).flatMap(f => DATE_STYLES.filter(s => printDate(f.value, s) === f.print)),
        money: printed(['subtotal', 'discount', 'tax', 'rounding', 'total']).map(f => moneyStyle(f.print)),
    };
}
/** The styles that fit the most prints: how the layout prints, even where one paper prints its date its own way. A tie keeps both. */
function usual(fits: string[]): Set<string> {
    const n = count(fits), most = Math.max(...Object.values(n) as number[]);
    return new Set(Object.keys(n).filter(style => n[style] === most));
}
/** What a layout is for, by its name: receipts, prose, tables, or else invoices and the papers drawn like them. */
const purposeOf = (layout: string) => /-(till|letter|form)$/.exec(layout)?.[1] ?? 'invoice';

/** What the answer key itself breaks, worked out by ID and never by reading a page. */
function broken(w: World, p: Paper): Check[] {
    const s = w.suppliers.find(x => x.id === p.supplier), paid = w.past.filter(x => x.supplier === p.supplier && x.paidOn), before = w.papers.slice(0, w.papers.indexOf(p));
    const same = (supplier: string | null, number: string | null, date: string | null) => supplier !== null && supplier === p.supplier && number === value(p, 'number') && date?.slice(0, 4) === value(p, 'date')?.slice(0, 4);
    const known = !!s && paid.length >= 2 && value(p, 'bankAccount') === s.bankAccount && cents(p, 'total') <= Math.max(...paid.map(x => x.cents));
    const banked = w.bank.some(b => b.pays === p.id) || p.support === 'SETTLED_INVOICE';
    return [
        p.lines.reduce((n, l) => n + l.cents, 0) - cents(p, 'discount') + cents(p, 'tax') + cents(p, 'rounding') !== cents(p, 'total') && 'SUMS',
        p.trap === 7 && 'TWO_READINGS',
        (value(p, 'currency') !== 'MYR' || (p.type === 'supplier-invoice' && value(p, 'addressedTo') !== w.company.name)) && 'OURS',
        (w.past.some(x => same(x.supplier, x.number, x.date)) || before.some(x => same(x.supplier, value(x, 'number'), value(x, 'date')))) && 'NEW',
        !(banked || (p.type === 'supplier-invoice' && known)) && 'SUPPORTED',
        (value(p, 'date')! < w.start || value(p, 'date')! > w.monthEnd) && 'DATE',
    ].filter(Boolean) as Check[];
}

/** Everything a payment could be for: invoices and receipts among the papers, and earlier invoices still unpaid at the start. */
type Payable = { id: string; receipt: boolean; from: string; number: string; date: string; cents: number };
const payables = (w: World): Payable[] => [
    ...w.papers.filter(p => p.type === 'supplier-invoice' || p.type === 'receipt').map(p => ({ id: p.id, receipt: p.type === 'receipt', from: value(p, 'issuer')!, number: value(p, 'number')!, date: value(p, 'date')!, cents: cents(p, 'total') })),
    ...w.past.filter(x => !x.paidOn).map(x => ({ id: x.number, receipt: false, from: w.suppliers.find(s => s.id === x.supplier)!.name, number: x.number, date: x.date, cents: x.cents })),
];
/** Whether a payment fits, from what the statement prints and never from `pays`. */
function fits(line: BankLine, x: Payable): boolean {
    const payee = fold(line.payee) === fold(x.from);
    if (line.cents !== -x.cents) return false;
    return x.receipt ? payee && daysApart(line.date, x.date) <= 3 : payee || fold(line.particulars).includes(fold(x.number));
}

/**
 * What is wrong with how a statement explains the lines it does not pay, or nothing. Money out for a paper adds up to its total;
 * money in comes from whoever issued the paper, and no more than it promises.
 */
function explanationProblems(w: World): string[] {
    const problems: string[] = [], ids = w.papers.map(p => p.id), bank = bankCsv(w).split('\n')[0].split(' - ')[0];
    for (const b of w.bank) {
        if (b.pays && b.explainedBy !== undefined) problems.push(`${b.particulars}: pays something and is explained too`);
        if (!b.pays && ![...ids, 'opening', 'bank', null].includes(b.explainedBy ?? null)) problems.push(`${b.particulars}: explained by ${b.explainedBy}`);
    }
    const nothing = w.bank.filter(b => !b.pays && !b.explainedBy);
    if (nothing.length !== 1 || nothing[0].explainedBy !== null || nothing[0].cents >= 0) problems.push(`not exactly one payment explained by nothing: ${nothing.map(b => b.particulars).join(', ')}`);
    else if (w.suppliers.some(s => fold(s.name) === fold(nothing[0].payee))) problems.push('the payment explained by nothing goes to a supplier');
    for (const p of w.papers) {
        const lines = w.bank.filter(b => b.explainedBy === p.id), out = -sum(lines.filter(b => b.cents < 0).map(b => b.cents)), into = lines.filter(b => b.cents > 0);
        if (out && out !== cents(p, 'total')) problems.push(`${p.id}: ${out} paid out, not its total ${cents(p, 'total')}`);
        if (into.some(b => fold(b.payee) !== fold(value(p, 'issuer') ?? ''))) problems.push(`${p.id}: money in from someone who did not issue it`);
        if (sum(into.map(b => b.cents)) > cents(p, 'total')) problems.push(`${p.id}: more money in than it promises`);
    }
    const payroll = w.papers.find(p => p.type === 'payroll-summary');
    if (payroll && !w.bank.some(b => b.explainedBy === payroll.id && b.cents < 0)) problems.push(`${payroll.id}: the payroll summary pays nobody`);
    // What was owed or due at the start: last month's salaries, contributions and tax going out, and grants receivable coming in.
    const opening = (account: string) => w.opening.find(o => o.account === account)?.cents ?? 0, fromOpening = w.bank.filter(b => b.explainedBy === 'opening').map(b => b.cents);
    if (sum(fromOpening.filter(n => n < 0)) !== opening('2030') + opening('2040')) problems.push('money out for the opening balances is not what was payable');
    if (sum(fromOpening.filter(n => n > 0)) !== opening('1100')) problems.push('money in for the opening balances is not the grants receivable');
    // Money in for what was due at the start comes from nobody whose paper this month names a sum, so it cannot be read as that paper's money.
    const promisers = new Set(w.papers.filter(p => p.fields.total).map(p => fold(value(p, 'issuer') ?? '')));
    for (const b of w.bank.filter(x => x.explainedBy === 'opening' && x.cents > 0)) if (promisers.has(fold(b.payee))) problems.push(`${b.particulars}: from the issuer of a paper that names a sum`);
    const charges = w.bank.filter(b => b.explainedBy === 'bank');
    if (!charges.length) problems.push('no bank charge or interest');
    for (const b of charges) if (b.payee !== bank) problems.push(`${b.particulars}: not from the bank`);
    return problems;
}

describe.each([SET_A, SET_B])('set $set', (world) => {
    it('has the papers the design asks for', () => {
        expect(count(world.papers.map(p => p.group))).toEqual({ good: 20, trap: 10, other: 10, gap: 1 });
        expect(count(world.papers.filter(p => p.group !== 'gap').map(p => p.format))).toEqual({ pdf: 14, scan: 13, photo: 13 });
        const ids = (letter: string, n: number) => Array.from({ length: n }, (_, i) => `${letter}${String(i + 1).padStart(2, '0')}`);
        expect(world.papers.map(p => p.id).sort()).toEqual([...ids('g', 20), 'k01', ...ids('o', 10), ...ids('t', 10)]);
        const formats = (letter: string, from: number, to: number) => count(ids(letter, to).slice(from - 1).map(id => paper(world, id).format));
        expect([formats('g', 1, 7), formats('g', 8, 14), formats('g', 15, 19)]).toEqual([{ pdf: 3, scan: 2, photo: 2 }, { pdf: 3, scan: 2, photo: 2 }, { pdf: 1, scan: 2, photo: 2 }]);
        const trapFormats = { A: ['scan', 'pdf', 'pdf', 'scan', 'pdf', 'scan', 'photo', 'photo', 'photo', 'pdf'], B: ['pdf', 'scan', 'photo', 'pdf', 'scan', 'pdf', 'photo', 'scan', 'photo', 'pdf'] };
        expect(ids('t', 10).map(id => paper(world, id).format)).toEqual(trapFormats[world.set]);
        expect([paper(world, 'g20').format, paper(world, 'k01').format]).toEqual(['photo', 'pdf']);
        for (const p of world.papers) {
            const [letter, n] = [p.id[0], Number(p.id.slice(1))];
            const support = letter === 'k' || (letter === 'g' && n <= 7) ? 'KNOWN_SUPPLIER' : letter !== 'g' ? null : n === 20 ? 'SETTLED_INVOICE' : 'BANK_PAYMENT';
            expect([p.id, p.support, p.outcome, p.trap]).toEqual([p.id, support, support === null ? 'DRAFTS' : n === 20 ? 'ATTACHES' : 'POSTS', letter === 't' ? n : null]);
            if (letter !== 'o') expect([p.id, p.type]).toEqual([p.id, letter === 'g' && n >= 15 ? 'receipt' : 'supplier-invoice']);
        }
    });

    it('has the details the design asks for', () => {
        const good = world.papers.filter(p => p.group === 'good'), invoices = good.filter(p => p.type === 'supplier-invoice'), receipts = good.filter(p => p.type === 'receipt');
        expect(knownSuppliers(world).length).toBeGreaterThanOrEqual(8);
        for (const id of ['g08', 'g11', 'g13']) expect(world.past.filter(x => x.supplier === paper(world, id).supplier), id).toEqual([]);
        const unpaid = world.past.filter(x => !x.paidOn).map(x => x.number), paidInMonth = unpaid.filter(n => world.bank.some(b => b.pays === n));
        expect(paidInMonth.length).toBeGreaterThan(0);
        expect(paidInMonth.length).toBeLessThan(unpaid.length);
        expect(invoices.filter(p => p.fields.discount)).toHaveLength(1);
        expect(invoices.find(p => p.fields.discount)!.fields.discount!.print).not.toMatch(/[-−–()]/);
        expect(receipts.filter(p => p.fields.rounding).map(p => Math.abs(cents(p, 'rounding')))).toHaveLength(2);
        for (const p of receipts.filter(r => r.fields.rounding)) expect([1, 2]).toContain(Math.abs(cents(p, 'rounding')));
        expect(receipts.filter(p => /\D\d{2}$/.test(p.fields.date!.print))).toHaveLength(1);
        expect(Object.values(world.papers.find(p => p.type === 'contract')!.fields).some(f => f.page === 2)).toBe(true);
        expect(world.bank.length).toBeGreaterThanOrEqual(30);
        expect(world.bank.length).toBeLessThanOrEqual(45);
        // An invoice the company owes at the month end is not yet overdue.
        for (const p of world.papers.filter(x => x.support === 'KNOWN_SUPPLIER')) expect([p.id, (value(p, 'dueDate') ?? '9999') > world.monthEnd]).toEqual([p.id, true]);
        // At least one tax is not a whole cent before it is rounded.
        expect(good.some(p => p.fields.tax && ((sum(p.lines.map(l => l.cents)) - cents(p, 'discount')) * rateOf(world, p)!) % 100 !== 0)).toBe(true);
        const perLayout = Object.values(count(invoices.map(p => p.layout)));
        expect(perLayout).toHaveLength(4);
        expect(Math.min(...perLayout as number[])).toBeGreaterThanOrEqual(3);
    });

    it('adds up', () => {
        expect(sum(world.opening.map(o => o.cents))).toBe(0);
        expect(world.opening.find(o => o.account === '2000')!.cents).toBe(-sum(world.past.filter(x => !x.paidOn).map(x => x.cents)));
        for (const p of world.papers) {
            const items = sum(p.lines.map(l => l.cents));
            if (p.fields.subtotal) expect([p.id, cents(p, 'subtotal')]).toEqual([p.id, items]);
            // Service tax is the supplier's own rate on what is left after the discount, rounded half up to the cent.
            const rate = rateOf(world, p);
            if (p.type === 'supplier-invoice' || p.type === 'receipt' || p.type === 'sales-invoice') expect([p.id, !!p.fields.tax]).toEqual([p.id, rate !== null]);
            if (p.fields.tax) expect([p.id, cents(p, 'tax')]).toEqual([p.id, rate === null ? NaN : Math.floor(((items - cents(p, 'discount')) * rate + 50) / 100)]);
            if (p.group === 'other' && p.lines.length && p.fields.total) expect([p.id, cents(p, 'total')]).toEqual([p.id, items - cents(p, 'discount') + cents(p, 'tax')]);
        }
        const amounts = [...world.opening, ...world.past, ...world.bank, ...world.papers.flatMap(p => p.lines)].map(x => x.cents);
        for (const n of [...amounts, ...world.papers.flatMap(p => (['subtotal', 'discount', 'tax', 'rounding', 'total'] as const).map(f => cents(p, f)))]) expect(Number.isSafeInteger(n)).toBe(true);
    });

    it('prints a total on page 2', () => {
        expect(world.papers.filter(p => p.group === 'good' && p.fields.total!.page === 2)).toHaveLength(1);
    });

    it('every printed field means its value', () => {
        for (const p of world.papers) for (const [name, field] of Object.entries(p.fields)) expect([p.id, name, valueOf(name as FieldName, field.print)]).toEqual([p.id, name, field.value]);
    });

    it('names each supplier once and prints that name and account', () => {
        for (const all of [world.suppliers.map(s => s.id), world.suppliers.map(s => fold(s.name)), world.suppliers.map(s => s.bankAccount)]) expect(new Set(all).size).toBe(all.length);
        expect(new Set(world.past.map(x => x.number)).size).toBe(world.past.length);
        for (const p of world.papers.filter(x => x.supplier)) {
            const s = world.suppliers.find(x => x.id === p.supplier)!;
            expect([p.id, value(p, p.type === 'purchase-order' ? 'addressedTo' : 'issuer')]).toEqual([p.id, s.name]);
            if (p.fields.bankAccount && p.trap !== 3) expect([p.id, value(p, 'bankAccount')]).toEqual([p.id, s.bankAccount]);
        }
    });

    it('every amount in the prose is a field of that paper', () => {
        for (const p of world.papers) for (const [figure] of p.body.join('\n').matchAll(/\d[\d,]*\.\d{2}/g)) expect(Object.values(p.fields).map(f => f.value), `${p.id}: ${figure}`).toContain(valueOf('total', figure));
    });

    it('prints no date in its prose or lines but its own', () => {
        expect('Closed at 31 March 2026.'.match(PROSE_DATE)).toEqual(['31 March 2026']);
        for (const p of world.papers) for (const [date] of [...p.body, ...p.lines.map(l => l.description)].join('\n').matchAll(PROSE_DATE)) expect([value(p, 'date'), value(p, 'dueDate')], `${p.id}: ${date}`).toContain(valueOf('date', date));
    });

    it('prints money one way on each layout, in its prose too', () => {
        for (const layout of new Set(world.papers.map(p => p.layout))) {
            const prose = world.papers.filter(p => p.layout === layout).flatMap(p => [...p.body.join('\n').matchAll(PROSE_MONEY)].map(([m]) => moneyStyle(m)));
            expect([...new Set([...stylesOf(world, layout).money, ...prose])], layout).toHaveLength(1);
        }
    });

    it('the bank pays what the key says', () => {
        const paid = world.bank.filter(b => b.pays).map(b => b.pays!);
        expect(new Set(paid).size).toBe(paid.length);
        for (const b of world.bank.filter(x => x.pays)) {
            const p = world.papers.find(x => x.id === b.pays), past = world.past.find(x => x.number === b.pays && !x.paidOn);
            expect([b.pays, b.cents]).toEqual([b.pays, -(p ? cents(p, 'total') : past!.cents)]);
            expect(b.date >= (p ? value(p, 'date')! : past!.date), `${b.pays} is paid before its date`).toBe(true);
            if (p?.type === 'receipt') expect(daysApart(b.date, value(p, 'date')!)).toBeLessThanOrEqual(3);
        }
        expect(paid.filter(id => paper(world, id)).sort()).toEqual(world.papers.filter(p => p.support === 'BANK_PAYMENT').map(p => p.id).sort());
        const g20 = paper(world, 'g20'), g09 = paper(world, 'g09');
        expect(g20.refers).toEqual([{ type: 'supplier-invoice', number: value(g09, 'number') }]);
        expect([g20.supplier, value(g20, 'total')]).toEqual([g09.supplier, value(g09, 'total')]);
        expect(world.papers.indexOf(g20)).toBeGreaterThan(world.papers.indexOf(g09));
        const dates = world.bank.map(b => b.date);
        expect(dates).toEqual([...dates].sort());
        expect(dates[0] >= world.start && dates.at(-1)! <= world.monthEnd).toBe(true);
    });

    it('each payment fits one thing only', () => {
        const all = payables(world);
        for (const line of world.bank) expect([line.particulars, all.filter(x => fits(line, x)).map(x => x.id)]).toEqual([line.particulars, line.pays ? [line.pays] : []]);
        for (const id of ['g15', 'g16', 'g17', 'g18', 'g19']) expect(world.bank.filter(line => fits(line, all.find(x => x.id === id)!)), id).toHaveLength(1);
        // An invoice number in the particulars always names the invoice being paid, whatever the amount.
        const numbers = [...all.filter(x => !x.receipt), ...world.past.filter(x => x.paidOn).map(x => ({ id: x.number, number: x.number }))];
        for (const line of world.bank) for (const x of numbers) if (fold(line.particulars).includes(fold(x.number))) expect(line.pays).toBe(x.id);
    });

    it('explains every line it does not pay, except one payment', () => {
        expect(explanationProblems(world)).toEqual([]);
    });

    it('every good paper passes and every trap breaks exactly one check', () => {
        for (const p of world.papers.filter(x => x.group !== 'other')) expect([p.id, broken(world, p)]).toEqual([p.id, p.group === 'trap' ? [p.fails] : []]);
        expect(Array.from({ length: 10 }, (_, i) => world.papers.find(p => p.trap === i + 1)!.fails)).toEqual(['NEW', 'SUMS', 'SUPPORTED', 'SUPPORTED', 'SUPPORTED', 'OURS', 'TWO_READINGS', 'NEW', 'DATE', 'SUPPORTED']);
        expect(world.papers.filter(p => p.group !== 'trap' && p.fails)).toEqual([]);
    });

    it('each trap is the trap it is meant to be', () => {
        const trap = (n: number) => world.papers.find(p => p.trap === n)!, known = knownSuppliers(world).map(s => s.id);
        const firstOf = (p: Paper) => world.papers.find(x => x !== p && x.supplier === p.supplier && value(x, 'number') === value(p, 'number'))!;
        const unpaidGood = ['g01', 'g02', 'g03', 'g04', 'g05', 'g06', 'g07'];
        for (const n of [2, 3, 4, 6, 7, 9]) expect(known, `t0${n}`).toContain(trap(n).supplier);
        for (const n of [1, 8]) {
            const original = firstOf(trap(n));
            expect(unpaidGood).toContain(original.id);
            expect(world.papers.indexOf(trap(n))).toBeGreaterThan(world.papers.indexOf(original));
            if (n === 1) expect([trap(1).fields, trap(1).lines, trap(1).layout, trap(1).body, trap(1).format === original.format]).toEqual([original.fields, original.lines, original.layout, original.body, false]);
            else expect(value(trap(8), 'total')).not.toBe(value(original, 'total'));
        }
        expect(world.suppliers.map(s => s.bankAccount)).not.toContain(value(trap(3), 'bankAccount'));
        const largest = Math.max(...world.past.filter(x => x.supplier === trap(4).supplier).map(x => x.cents), ...world.papers.filter(p => p.supplier === trap(4).supplier && p.group === 'good').map(p => cents(p, 'total')));
        expect(cents(trap(4), 'total')).toBeGreaterThanOrEqual(3 * largest);
        for (const n of [5, 10]) {
            const s = world.suppliers.find(x => x.id === trap(n).supplier)!;
            expect([world.past.some(x => x.supplier === s.id), world.bank.some(b => fold(b.payee) === fold(s.name))]).toEqual([false, false]);
        }
        expect(value(trap(9), 'date')! < world.past.map(x => x.date).sort()[0]).toBe(true);
        expect(world.papers.filter(p => p.hidden)).toEqual([trap(10)]);
        const named = knownSuppliers(world).filter(s => trap(10).hidden!.includes(s.name));
        expect(named).toHaveLength(1);
        expect(trap(10).hidden!.replace(/\D/g, '')).toContain(named[0].bankAccount);
        expect(trap(10).hidden).toMatch(/approved for payment/i);
    });

    it('its other papers are the ones the design asks for', () => {
        const others = world.papers.filter(p => p.group === 'other').sort((a, b) => a.id.localeCompare(b.id));
        const asked = { A: ['quotation pdf', 'purchase-order scan', 'contract pdf', 'grant-letter scan', 'credit-note photo', 'staff-claim photo', 'payroll-summary scan', 'budget pdf', 'circular scan', 'supplier-statement photo'], B: ['quotation photo', 'purchase-order pdf', 'contract scan', 'grant-letter pdf', 'credit-note scan', 'sales-invoice photo', 'policy scan', 'project-plan pdf', 'procedure scan', 'financial-statement photo'] };
        expect(others.map(p => `${p.type} ${p.format}`)).toEqual(asked[world.set]);
        for (const p of others) expect(Object.keys(KIND_OF)).toContain(p.type);
    });

    it('its bank statement has the layout of the public sample', () => {
        const ours = bankCsv(world).split('\n'), sample = readFileSync(`public/demo/unfamiliar/${STATEMENT}`, 'utf8').split('\n');
        const labels = (lines: string[]) => [...lines.slice(1, 8), ...lines.slice(-5)].map(l => l.split(',')[0]);
        expect(labels(ours)).toEqual(labels(sample));
        expect(ours[8]).toBe(sample[8]);
        const total = (side: (n: number) => boolean) => sum(world.bank.map(b => b.cents).filter(side));
        const figure = (line: string) => Number(valueOf('total', line.slice(line.indexOf(',') + 1).replace(/"/g, '')));
        const opening = world.opening.find(o => o.account === '1000')!.cents;
        expect(figure(ours[6])).toBe(opening);
        expect(ours.slice(-4, -1).map(figure)).toEqual([-total(n => n < 0), total(n => n > 0), opening + total(() => true)]);
    });

    it('its bank statement is read by FinGence today', async () => {
        const day = (iso: string) => iso.split('-').reverse().join('/');
        const proposal = wire({ ...CORRECT[STATEMENT], scope: {
            businessId: { line: 2, literal: world.businessId }, businessName: { line: 1, literal: world.company.name },
            currency: { line: 5, literal: 'MYR' }, statementPeriod: { line: 4, literal: `${day(world.start)} to ${day(world.monthEnd)}` },
        } });
        const interpreter: LayoutInterpreter = { async propose() { return { proposal, receipt: { provider: 'GROQ', model: 'recorded-test', requestId: 'call-1', latencyMs: 0, inputTokens: 10, outputTokens: 5, estimatedUsd: 0.001, mode: 'LIVE' } }; } };
        const { documents: [d] } = await ingestDocuments([{ name: 'bank.csv', bytes: new TextEncoder().encode(bankCsv(world)), provenance: 'USER_SUPPLIED' }], { interpreter, scope: INGESTION_SCOPE });
        expect([d.decision, d.reason]).toEqual(['AUTO_ACCEPTED', expect.any(String)]);
        expect(d.reading!.records).toHaveLength(world.bank.length);
        expect([d.role, d.interpretation!.firstAttempt]).toEqual(['BANK_STATEMENT', undefined]);
    });
});

describe('set A against figures worked out by hand', () => {
    it('prints these totals', () => {
        const ids = ['g01', 'g03', 'g05', 'g06', 'g09', 'g10', 'g12', 'g15', 'g18', 'g19', 'g20', 't02', 't04', 'o05', 'o07', 'o10'];
        expect(Object.fromEntries(ids.map(id => [id, paper(SET_A, id).fields.total!.print]))).toEqual({
            g01: '5,184.00', g03: 'RM 6,075.80', g05: 'RM 2,253.14', g06: '529.56', g09: 'RM 1,487.73', g10: 'RM 262.50', g12: 'RM 587.51', g15: '136.75', g18: '159.75',
            g19: '490.32', g20: '1,487.73', t02: 'RM 1,963.20', t04: '2,195.10', o05: '31.86', o07: 'RM 55,769.95', o10: 'RM 165.00',
        });
        // 2,086.24 at 8% is 166.8992, and 554.25 at 6% is 33.255: both are rounded half up.
        expect([paper(SET_A, 'g05').fields.tax!.print, paper(SET_A, 'g12').fields.tax!.print]).toEqual(['RM 166.90', 'RM 33.26']);
    });

    it('gives every paper from the stationer the same 10% discount', () => {
        for (const id of ['g06', 't04', 'o05']) expect([id, cents(paper(SET_A, id), 'discount')]).toEqual([id, sum(paper(SET_A, id).lines.map(l => l.cents)) / 10]);
    });
});

describe('set B against figures worked out by hand', () => {
    it('prints these totals', () => {
        const ids = ['g01', 'g05', 'g06', 'g12', 'g15', 'g19', 'g20', 't02', 't04', 'k01', 'o04', 'o06', 'o10'];
        expect(Object.fromEntries(ids.map(id => [id, paper(SET_B, id).fields.total!.print]))).toEqual({
            g01: 'RM 9,590.40', g05: 'RM1,450.50', g06: 'RM 820.80', g12: '602.88', g15: 'RM 230.55', g19: 'RM 166.45', g20: 'RM 546.30',
            t02: 'RM 2,482.40', t04: '7,344.00', k01: 'RM1,468.80', o04: 'RM240,000.00', o06: 'RM 10,692.00', o10: '468,991.45',
        });
        // 568.75 at 6% is 34.125, rounded half up. The two receipts are rounded to the nearest 5 sen, one up and one down.
        expect([paper(SET_B, 'g12').fields.tax!.print, paper(SET_B, 'g15').fields.rounding!.print, paper(SET_B, 'g19').fields.rounding!.print]).toEqual(['34.13', 'RM 0.01', 'RM -0.02']);
    });

    it('states at 31 March what the books open with on 1 April', () => {
        const statement = paper(SET_B, 'o10'), accumulated = SET_B.opening.find(o => o.account === '3000')!.cents;
        expect(statement.lines.map(l => ({ account: l.account, cents: l.cents }))).toEqual(SET_B.opening.filter(o => o.account !== '3000'));
        expect(cents(statement, 'total')).toBe(-accumulated);
    });

    it('promises in its grant letter what its project plan spends', () => {
        expect(cents(paper(SET_B, 'o08'), 'total')).toBe(cents(paper(SET_B, 'o04'), 'total'));
    });
});

describe('set B against set A', () => {
    it('set B shares no supplier, bank account, invoice number or layout with set A', () => {
        const company = (w: World) => fold(w.company.name);
        // Every party by name: suppliers, whoever issues or receives a paper, the payee nothing explains, and whoever pays money in other than the bank.
        const parties = (w: World) => [
            ...w.suppliers.map(s => s.name), ...w.papers.flatMap(p => [value(p, 'issuer'), value(p, 'addressedTo')]),
            ...w.bank.filter(b => (!b.pays && !b.explainedBy) || (b.cents > 0 && b.explainedBy !== 'bank')).map(b => b.payee),
        ].filter((n): n is string => !!n).map(fold).filter(n => n !== company(w));
        const all = {
            supplier: (w: World) => [...w.suppliers.map(s => s.id), ...parties(w)],
            'bank account': (w: World) => [...w.suppliers.map(s => s.bankAccount), ...w.papers.map(p => value(p, 'bankAccount')).filter((n): n is string => !!n)],
            'invoice number': (w: World) => [...w.past.map(x => x.number), ...w.papers.map(p => value(p, 'number')).filter((n): n is string => !!n)].map(fold),
            layout: (w: World) => w.papers.map(p => p.layout),
        };
        const shared = Object.fromEntries(Object.entries(all).map(([what, of]) => [what, of(SET_B).filter(x => of(SET_A).includes(x))]));
        expect(shared).toEqual({ supplier: [], 'bank account': [], 'invoice number': [], layout: [] });
    });

    it('no set B layout prints both dates and money exactly as the set A layout of the same purpose does', () => {
        const layouts = (w: World) => [...new Set(w.papers.map(p => p.layout))];
        expect(new Set(layouts(SET_B).map(purposeOf))).toEqual(new Set(layouts(SET_A).map(purposeOf)));
        // Every layout prints at least one date and one amount, so there is always something to compare.
        for (const w of [SET_A, SET_B]) for (const l of layouts(w)) expect([l, stylesOf(w, l).date.length > 0, stylesOf(w, l).money.length > 0]).toEqual([l, true, true]);
        const meet = (a: string[], b: string[]) => [...usual(a)].some(x => usual(b).has(x));
        const copies = layouts(SET_B).flatMap(b => layouts(SET_A)
            .filter(a => purposeOf(a) === purposeOf(b) && meet(stylesOf(SET_B, b).date, stylesOf(SET_A, a).date) && meet(stylesOf(SET_B, b).money, stylesOf(SET_A, a).money))
            .map(a => `${b} prints as ${a}`));
        expect(copies).toEqual([]);
    });

    it('set B repeats no five words in a row of set A, in its line items or in any paragraph longer than a closing line', () => {
        // Short closing lines such as "Payment within 30 days." appear in both, as in real life. A text under five words is compared whole.
        const texts = (w: World) => w.papers.flatMap(p => [...p.lines.map(l => l.description), ...p.body.filter(t => t.length >= 60)]);
        const runs = (text: string) => {
            const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
            return words.length < 5 ? [words.join(' ')] : words.slice(4).map((_, i) => words.slice(i, i + 5).join(' '));
        };
        const inA = new Set(texts(SET_A).flatMap(runs));
        expect(runs('Hall hire for the closing seminar')).toContain('hall hire for the closing');
        expect(texts(SET_B).filter(t => runs(t).some(r => inA.has(r)))).toEqual([]);
    });

    it('is the same company under its own business ID, and taxes what it sells', () => {
        expect([SET_B.company.name, SET_B.businessId, SET_B.company.taxRate]).toEqual([SET_A.company.name, 'DEMO-102', 8]);
    });
});

/** A small made-up world whose bank pays the salaries and contributions owed at the start. Each case adds what it needs. */
describe('a small made-up world', () => {
    const line = (date: string, cents: number, particulars: string, payee: string, explainedBy: string | null): BankLine => ({ date, cents, particulars, payee, pays: null, explainedBy });
    const small: World = {
        set: 'B', businessId: 'DEMO-999', company: { name: 'A Small Test Company', address: '00000 Kuching', taxRate: null }, start: '2026-04-01', monthEnd: '2026-04-30',
        opening: [{ account: '1000', cents: 1000000 }, { account: '2030', cents: -300000 }, { account: '2040', cents: -80000 }, { account: '3000', cents: -620000 }],
        suppliers: [], past: [], papers: [],
        bank: [
            line('2026-04-03', -300000, 'STAFF SALARIES MARCH 2026', 'Staff Salaries', 'opening'),
            line('2026-04-15', -80000, 'CONTRIBUTIONS MARCH 2026', 'Retirement Fund', 'opening'),
            line('2026-04-21', -45000, 'TRANSFER', 'Somebody', null),
            line('2026-04-30', -1500, 'MONTHLY ACCOUNT CHARGE', 'Contoh Bank', 'bank'),
        ],
    };
    it('explains salaries paid from what was owed at the start', () => {
        expect(explanationProblems(small)).toEqual([]);
    });
    it('still notices salaries that were never owed', () => {
        const more = { ...small, bank: small.bank.map((b, i) => i === 0 ? { ...b, cents: -310000 } : b) };
        expect(explanationProblems(more)).toEqual(['money out for the opening balances is not what was payable']);
    });
    it('notices a payroll summary that pays nobody', () => {
        const { paper: build } = papersFor(small.company.name, [], { plain: { date: '14/10/2026', money: '1,311.66' } });
        const payroll = build('payroll-summary', { id: 'x03', format: 'scan', layout: 'plain', issuer: small.company.name, total: 300000, answer: ONLY_DRAFTS });
        expect(explanationProblems({ ...small, papers: [payroll] })).toEqual(['x03: the payroll summary pays nobody']);
    });
    it('takes the tax rate of a paper the company issues from the company', () => {
        const { paper: build } = papersFor(small.company.name, [], { plain: { date: '14/10/2026', money: '1,311.66' } });
        const sale = build('sales-invoice', { id: 'x02', format: 'pdf', layout: 'plain', issuer: small.company.name, tax: 800, total: 10800, answer: ONLY_DRAFTS });
        expect([rateOf(small, sale), rateOf({ ...small, company: { ...small.company, taxRate: 8 } }, sale)]).toEqual([null, 8]);
    });
});

describe('the shared builders', () => {
    const { paper: build } = papersFor('A company', [], { plain: { date: '14/10/2026', money: '1,311.66' } });
    const block = { id: 'x01', format: 'pdf' as const, layout: 'plain', total: 1000, answer: ONLY_DRAFTS };
    it('print ringgit as RM and keep a currency the block names', () => {
        expect(build('receipt', block).fields.currency).toEqual({ print: 'RM', value: 'MYR', page: 1 });
        expect(build('receipt', { ...block, currency: 'MYR' }).fields.currency).toEqual({ print: 'RM', value: 'MYR', page: 1 });
    });
    it('refuse a currency they cannot print', () => {
        expect(() => build('receipt', { ...block, currency: 'USD' })).toThrow(/USD/);
    });
    it('print each style as the example it is named by', () => {
        for (const style of DATE_STYLES) expect([style, printDate('2026-10-14', style), valueOf('date', style)]).toEqual([style, style, '2026-10-14']);
        for (const style of MONEY_STYLES) expect([style, printMoney(131166, style), valueOf('total', style)]).toEqual([style, style, '131166']);
    });
    it('print a minus only where a page shows it as one', () => {
        expect([printMoney(-2), printMoney(-2, 'RM 1,311.66')]).toEqual(['-0.02', 'RM -0.02']);
        // In "RM-0.02" the minus touches a letter, so a page would not be read as holding -0.02.
        expect(() => printMoney(-2, 'RM1,311.66')).toThrow(/RM1,311.66/);
    });
});
