/**
 * Monthly figures: a budget, or the figures of a management report, as one small table beside the bank statement and the books.
 *
 * One row is one category in one month: Month (YYYY-MM), Category, and a Budget, a Reported amount, or both. Optional: Direction
 * (Credit or Debit; otherwise it follows from the books), Currency and BusinessID, which must then be the run's own. FinGence sets
 * these figures against the cash it verified. They change no other figure, they are never used in a forecast, and a file with any row
 * that cannot be read is set aside whole, because a budget with holes misleads. Pure, exact cents, no model.
 */
import Papa from 'papaparse';
import { NOT_CLASSIFIED, NOT_IN_BOOKS, type CashClassification } from '../cash-classification/classify';
import { toCents } from '../poc-anomalies/source';

export type Direction = 'IN' | 'OUT';
export type FigureRow = { line: number; period: string; category: string; direction: Direction | null; budget: bigint | null; reported: bigint | null; currency: string | null; businessId: string | null };
const NAMES = {
    period: ['month', 'budgetmonth', 'period', 'reportmonth'], category: ['category', 'categorylabel', 'account'], direction: ['direction'], currency: ['currency'], businessId: ['businessid'],
    budget: ['budget', 'budgetmyr', 'budgetamount', 'plan'], reported: ['reported', 'reportedmyr', 'reportedamount', 'actualreported'],
} as const;
type Field = keyof typeof NAMES;
const plain = (h: string) => h.replace(/^﻿/, '').toLowerCase().replace(/[^a-z]/g, '');
function columnsOf(header: string[]): Map<Field, number> {
    const names = header.map(plain), at = new Map<Field, number>();
    for (const field of Object.keys(NAMES) as Field[]) { const i = names.findIndex(n => (NAMES[field] as readonly string[]).includes(n)); if (i >= 0) at.set(field, i); }
    return at;
}
/** Whether these column headings are a table of monthly figures, and nothing but one: every heading must be known. */
export function isMonthlyFigures(header: string[] | null): boolean {
    if (!header) return false;
    const at = columnsOf(header), known = new Set(at.values());
    return at.has('period') && at.has('category') && (at.has('budget') || at.has('reported')) && header.every((h, i) => known.has(i) || !h.trim());
}
export const FIGURES_LIMIT = 5000;
/** A row that adds others up, by its whole name: "Total Energies" is a supplier's category like any other. */
const TOTAL = /^(?:(?:grand|sub|overall)[ -]?)?totals?(?:\s+(?:money\s+)?(?:in|out|incomes?|receipts?|payments?|expenses?|expenditure|spending|costs?|budget|revenues?|sales))?$/i;
/** Reads the table, or says in a sentence why it cannot be used. */
export function readFigures(bytes: Uint8Array): { rows: FigureRow[] } | { problem: string } {
    let text: string; try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return { problem: 'It is not a UTF-8 CSV file.' }; }
    const [header, ...lines] = Papa.parse<string[]>(text, { skipEmptyLines: false }).data, at = columnsOf(header ?? []), rows: FigureRow[] = [], seen = new Map<string, number>();
    for (const [i, cells] of lines.entries()) {
        const line = i + 2, get = (f: Field) => at.has(f) ? (cells[at.get(f)!] ?? '').trim() : '';
        if (cells.every(c => !c.trim())) continue;
        if (rows.length >= FIGURES_LIMIT) return { problem: `It has more than ${FIGURES_LIMIT} rows.` };
        const stated = get('period'), period = stated.slice(0, 7), category = get('category').replace(/\s+/g, ' ').slice(0, 60), side = get('direction').toLowerCase();
        if (!/^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/.test(stated)) return { problem: `Line ${line}: the month must be written like 2026-03.` };
        if (!category) return { problem: `Line ${line}: no category.` };
        if (TOTAL.test(category)) return { problem: `Line ${line} is a total. Leave totals out: FinGence adds the categories up itself.` };
        const direction = !side ? null : /^(credit|in|receipts?|income)$/.test(side) ? 'IN' as const : /^(debit|out|payments?|expenses?)$/.test(side) ? 'OUT' as const : undefined;
        if (direction === undefined) return { problem: `Line ${line}: the direction must be Credit or Debit.` };
        const amount = (f: 'budget' | 'reported') => { const v = get(f).replace(/^\d{1,3}(?:,\d{3})+(?=\.|$)/, x => x.replaceAll(',', '')); return !v ? null : /^\d{1,13}(\.\d{1,2})?$/.test(v) ? toCents(v.includes('.') ? `${v.split('.')[0]}.${v.split('.')[1].padEnd(2, '0')}` : `${v}.00`) : undefined; };
        const budget = amount('budget'), reported = amount('reported');
        if (budget === undefined || reported === undefined) return { problem: `Line ${line}: an amount must be a plain number such as 1200.50, without a sign.` };
        if (budget === null && reported === null) return { problem: `Line ${line}: no amount.` };
        const key = `${period} ${category.toLowerCase()} ${direction ?? ''}`, first = seen.get(key);
        if (first) return { problem: `Lines ${first} and ${line} are both for ${category} in ${period}.` };
        seen.set(key, line); rows.push({ line, period, category, direction, budget, reported, currency: get('currency').toUpperCase() || null, businessId: get('businessId') || null });
    }
    return rows.length ? { rows } : { problem: 'It has no rows.' };
}

export type FigureLine = {
    category: string; direction: Direction; actualCents: string;
    /** Whether the books use this category at all in the run: without it, nothing spent and a name spelled differently look alike. */
    named: boolean;
    /** Null when the file states none for the compared months. */
    budgetCents: string | null; reportedCents: string | null;
};
export type MonthlyFigures = {
    files: string[];
    /** The months compared: those of the statement that the figures cover. The rest are named, never filled in. */
    budgetMonths: string[]; reportedMonths: string[]; months: string[];
    lines: FigureLine[];
    /** Per side, the budgeted categories that the books know: `actualCents` is what those really came to, `unbudgetedCents` all the rest, and `unknownCents` what was budgeted under names the books do not use. */
    totals: { direction: Direction; actualCents: string; budgetCents: string | null; unbudgetedCents: string; unknownCents: string }[];
};
export type ComparedFigures = { figures: MonthlyFigures } | { problem: string; file: string };

const abs = (v: bigint) => v < 0n ? -v : v;
/** Difference against the figure it is held to: more in, or less out, is favorable. */
/** The compared months in words: a range only when none is missing in between. */
export function monthsWords(months: string[]): string {
    const say = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), at = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)), words = months.map(say);
    if (months.length > 2 && at(months.at(-1)!) - at(months[0]) === months.length - 1) return `${words[0]} to ${words.at(-1)}`;
    return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? '';
}
export function variance(line: Pick<FigureLine, 'direction' | 'actualCents'>, against: string | null) {
    if (against === null) return null;
    const actual = BigInt(line.actualCents), base = BigInt(against), change = actual - base;
    return { cents: change, percent: base === 0n ? null : Number((abs(change) * 2000n + base) / (2n * base)) / 10 * (change < 0n ? -1 : 1), favorable: change === 0n ? null : (change > 0n) === (line.direction === 'IN') };
}

/** Holds the figures against the verified, classified cash of the statement months. */
export function compareFigures(read: { name: string; rows: FigureRow[] }[], k: CashClassification, scope: { businessId: string; currency: string; months: string[] }): ComparedFigures {
    // Without the books' categories every figure would seem unspent.
    if (!k.booksHaveCategories) return { file: read[0].name, problem: 'Your books name no categories, so there is nothing to hold these figures against.' };
    const outside = read.find(x => !x.rows.some(r => scope.months.includes(r.period))), wide = scope.months.length > 1 ? ` to ${scope.months.at(-1)}` : '';
    if (outside) return { file: outside.name, problem: `It covers none of the months of these documents (${scope.months[0]}${wide}).` };
    const lower = (s: string) => s.toLowerCase(), name = new Map<string, string>(), sides = new Map<string, Set<Direction>>();
    for (const r of k.rows) { name.set(lower(r.category), r.category); const d = BigInt(r.signedCents) < 0n ? 'OUT' : 'IN'; sides.set(lower(r.category), (sides.get(lower(r.category)) ?? new Set()).add(d)); }
    const budget = new Map<string, Map<string, bigint>>(), reported = new Map<string, Map<string, bigint>>(), label = new Map<string, { category: string; direction: Direction }>();
    for (const { name: file, rows } of read) for (const r of rows) {
        if (r.currency && r.currency !== scope.currency) return { file, problem: `It is in ${r.currency}, and these documents are in ${scope.currency}. FinGence converts nothing.` };
        if (r.businessId && r.businessId !== scope.businessId) return { file, problem: `It is for ${r.businessId}, and these documents are for ${scope.businessId}.` };
        // Without a direction it follows from the books, where the category goes one way only.
        const known = sides.get(lower(r.category)), direction = r.direction ?? (known?.size === 1 ? [...known][0] : null);
        if (!direction) return { file, problem: `Line ${r.line}: FinGence cannot tell whether ${r.category} is money in or out. Add a Direction column with Credit or Debit.` };
        if (known && !known.has(direction)) return { file, problem: `Line ${r.line}: ${r.category} is money ${direction === 'IN' ? 'out' : 'in'} in your books, and the file says money ${direction === 'IN' ? 'in' : 'out'}.` };
        const key = `${lower(r.category)} · ${direction}`; label.set(key, { category: name.get(lower(r.category)) ?? r.category, direction });
        for (const [to, v] of [[budget, r.budget], [reported, r.reported]] as const) if (v !== null) {
            const months = to.get(key) ?? new Map<string, bigint>();
            if (months.has(r.period)) return { file, problem: `Two files state ${r.category} for ${r.period}.` };
            to.set(key, months.set(r.period, v));
        }
    }
    const covered = (m: typeof budget) => scope.months.filter(x => [...m.values()].some(v => v.has(x))), budgetMonths = covered(budget), reportedMonths = covered(reported), months = scope.months.filter(m => budgetMonths.includes(m) || reportedMonths.includes(m));
    // Both columns are held to the same months, or a year's cash would stand beside half a year's budget.
    if (budgetMonths.length && reportedMonths.length && budgetMonths.join() !== reportedMonths.join()) return { file: read[0].name, problem: 'The budget and the reported figures cover different months. Give both for the same months, or process them one at a time.' };
    const actual = new Map<string, bigint>(), moved = new Map<string, Set<string>>();
    for (const r of k.rows) if (months.includes(r.period)) { const v = BigInt(r.signedCents), direction = v < 0n ? 'OUT' as const : 'IN' as const, key = `${lower(r.category)} · ${direction}`; label.set(key, { category: r.category, direction }); actual.set(key, (actual.get(key) ?? 0n) + abs(v)); moved.set(key, (moved.get(key) ?? new Set()).add(r.period)); }
    // A category stated for some months and not for others would stand beside money of months it says nothing about.
    for (const [m, what] of [[budget, 'budget'], [reported, 'reported figure']] as const) for (const [key, stated] of m) {
        const gap = months.find(x => !stated.has(x) && moved.get(key)?.has(x));
        if (gap && [...stated.keys()].some(x => months.includes(x))) return { file: read.find(x => x.rows.some(r => lower(r.category) === key.split(' · ')[0]))!.name, problem: `It states no ${what} for ${label.get(key)!.category} in ${monthsWords([gap])}, and there was money that month. Give every month a row, 0.00 where there is nothing.` };
    }
    const total = (m: typeof budget, key: string) => { const v = m.get(key); if (!v) return null; const inside = months.filter(x => v.has(x)); return inside.length ? inside.reduce((t, x) => t + v.get(x)!, 0n) : null; };
    const text = (v: bigint | null) => v === null ? null : v.toString();
    const lines = [...label].map(([key, l]) => ({ ...l, named: name.has(lower(l.category)), actualCents: (actual.get(key) ?? 0n).toString(), budgetCents: text(total(budget, key)), reportedCents: text(total(reported, key)) })).filter(l => l.actualCents !== '0' || l.budgetCents !== null || l.reportedCents !== null);
    const last = (l: FigureLine) => l.category === NOT_CLASSIFIED || l.category === NOT_IN_BOOKS ? 1 : 0, size = (l: FigureLine) => Number(BigInt(l.budgetCents ?? l.reportedCents ?? l.actualCents));
    lines.sort((a, b) => (a.direction === b.direction ? 0 : a.direction === 'IN' ? -1 : 1) || last(a) - last(b) || size(b) - size(a) || a.category.localeCompare(b.category));
    const sum = (of: FigureLine[], f: 'budgetCents' | 'actualCents') => of.reduce((t, l) => t + BigInt(l[f] ?? 0), 0n).toString();
    return { figures: {
        files: read.map(r => r.name), budgetMonths, reportedMonths, months, lines,
        totals: (['IN', 'OUT'] as const).map(direction => { const side = lines.filter(l => l.direction === direction), planned = side.filter(l => l.budgetCents !== null && l.named); return { direction, actualCents: sum(planned, 'actualCents'), budgetCents: planned.length ? sum(planned, 'budgetCents') : null, unbudgetedCents: sum(side.filter(l => l.budgetCents === null), 'actualCents'), unknownCents: sum(side.filter(l => !l.named), 'budgetCents') }; }),
    } };
}
