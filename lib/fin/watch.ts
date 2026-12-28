import { z } from 'zod';
import type { ProcessingContext } from '../demo/pipeline';

/**
 * What a person asked Fin to watch. An AI model only turns their sentence into one of these rules (lib/server/agent/watch.ts); from then
 * on code applies it to every period, and no model decides what it finds. A sentence that no rule fits is kept as a note for Fin.
 */
const amount = z.string().regex(/^\d{1,12}\.\d{2}$/), name = z.string().trim().min(1).max(120);
const who = z.discriminatedUnion('by', [z.strictObject({ by: z.literal('ANYONE') }), z.strictObject({ by: z.literal('PAYEE'), name }), z.strictObject({ by: z.literal('CATEGORY'), name })]);
const direction = z.enum(['IN', 'OUT']), side = z.enum(['ABOVE', 'BELOW']);
export const ruleSchema = z.discriminatedUnion('kind', [
    /** One payment above or below an amount. */
    z.strictObject({ kind: z.literal('PAYMENT'), who, direction, side, amount }),
    /** The payments of one calendar month together. */
    z.strictObject({ kind: z.literal('MONTH_TOTAL'), who, direction, side, amount }),
    /** A month without the payment, or without it by a day. */
    z.strictObject({ kind: z.literal('MISSING'), who, direction, byDay: z.number().int().min(1).max(31).nullable() }),
    /** Someone who is in no earlier record. */
    z.strictObject({ kind: z.literal('NEW_PAYEE'), direction, over: amount.nullable() }),
]);
export type WatchRule = z.infer<typeof ruleSchema>;
type Who = z.infer<typeof who>;

export type Hit = { month: string; date: string | null; payee: string | null; amount: string | null; recordId: string | null };
export type Applied =
    | { status: 'CHECKED'; hits: Hit[]; /** What limits the answer. */ note: string | null }
    /** The rule could not be applied here, which is not the same as nothing found. */
    | { status: 'NOT_HERE'; reason: string };

const same = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
const cents = (v: string) => BigInt(v.replace('.', '')), size = (v: bigint) => v < 0n ? -v : v;
const plain = (v: bigint) => { const d = size(v).toString().padStart(3, '0'); return `${d.slice(0, -2)}.${d.slice(-2)}`; };

export function applyRule(rule: WatchRule, c: ProcessingContext): Applied {
    const { outputs, scope } = c;
    if (!scope || !outputs.bankRows.length) return { status: 'NOT_HERE', reason: 'This period has no verified bank records.' };
    const wanted = rule.direction === 'IN' ? 'Credit' : 'Debit', months = [...scope.months].sort();
    const inOrder = [...outputs.bankRows].sort((a, b) => a.date.localeCompare(b.date)), going = inOrder.filter(r => r.direction === wanted);
    const hit = (r: typeof inOrder[number]): Hit => ({ month: r.date.slice(0, 7), date: r.date, payee: r.counterparty, amount: plain(cents(r.amount)), recordId: r.rowId });
    const held = outputs.heldBack.filter(h => h.side === 'BANK').length, unread = held ? `${held} bank row${held === 1 ? ' was' : 's were'} held back and could change this.` : null;

    if (rule.kind === 'NEW_PAYEE') {
        // The first month has nothing before it, so there everyone would be new.
        const earlier = outputs.history.accepted ? outputs.history.rows.filter(r => r.date.slice(0, 7) < months[0]) : [];
        const known = new Set((earlier.length ? earlier : inOrder.filter(r => r.date.slice(0, 7) === months[0])).filter(r => r.direction === wanted).map(r => same(r.counterparty)));
        if (!earlier.length && months.length < 2) return { status: 'NOT_HERE', reason: 'One month alone does not show who is new. Add earlier months or a bank history.' };
        // A small payment first does not make a payee known: the first one above the amount is still told.
        const hits = going.filter(r => { const n = same(r.counterparty); if (known.has(n) || (rule.over !== null && size(cents(r.amount)) <= cents(rule.over))) return false; known.add(n); return true; }).map(hit);
        return { status: 'CHECKED', hits, note: unread };
    }

    const named = rule.who, category = new Map((outputs.classification?.rows ?? []).map(r => [r.rowId, same(r.category)]));
    const is = (r: typeof inOrder[number]) => named.by === 'ANYONE' || (named.by === 'PAYEE' ? same(r.counterparty) === same(named.name) : category.get(r.rowId) === same(named.name));
    // Nothing found and nobody by that name are different answers. For a missing payment, nobody by that name is the find.
    if (named.by === 'PAYEE' && rule.kind !== 'MISSING' && !inOrder.some(is)) return { status: 'NOT_HERE', reason: `No record in this period names ${named.name}.` };
    if (named.by === 'CATEGORY' && !inOrder.some(is) && (rule.kind !== 'MISSING' || !category.size)) return { status: 'NOT_HERE', reason: `Nothing in this period has the category ${named.name}.` };
    const rows = going.filter(is), past = (v: bigint, limit: string, s: 'ABOVE' | 'BELOW') => s === 'ABOVE' ? v > cents(limit) : v < cents(limit);

    if (rule.kind === 'PAYMENT') return { status: 'CHECKED', hits: rows.filter(r => past(size(cents(r.amount)), rule.amount, rule.side)).map(hit), note: unread };
    const of = (m: string) => rows.filter(r => r.date.startsWith(m)), alone = (month: string, sum: string | null): Hit => ({ month, date: null, payee: named.by === 'PAYEE' ? named.name : null, amount: sum, recordId: null });
    if (rule.kind === 'MONTH_TOTAL') return { status: 'CHECKED', hits: months.flatMap(m => { const sum = of(m).reduce((n, r) => n + size(cents(r.amount)), 0n); return past(sum, rule.amount, rule.side) ? [alone(m, plain(sum))] : []; }), note: unread };
    // A month whose records do not reach the day yet is not late. Without a day it is the month's end, give or take the days a bank is quiet.
    const last = inOrder.at(-1)!.date, end = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate(), on = (m: string, d: number) => `${m}-${String(d).padStart(2, '0')}`;
    const due = (m: string) => on(m, Math.min(rule.byDay ?? 31, end(m))), reached = (m: string) => last >= (rule.byDay === null ? on(m, end(m) - QUIET_DAYS) : due(m));
    const absent = months.filter(m => !of(m).some(r => r.date <= due(m))), open = absent.filter(m => !reached(m));
    const early = open.length ? `The records of ${monthName(open[0])} stop on day ${Number(last.slice(8))}, so that month is not judged yet.` : null;
    return { status: 'CHECKED', hits: absent.filter(reached).map(m => alone(m, null)), note: [early, unread].filter(Boolean).join(' ') || null };
}

/** A month counts as complete when its last record is at most this many days before its end. */
const QUIET_DAYS = 3;
const monthName = (ym: string) => `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const thousands = (v: string) => v.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** The rule in words that a person can compare with what they meant. */
export function ruleWords(rule: WatchRule, currency: string): string {
    const money = (v: string) => { const [whole, part] = v.split('.'); return `${currency} ${thousands(whole)}.${part}`; }, out = rule.direction === 'OUT';
    if (rule.kind === 'NEW_PAYEE') return rule.over === null ? `Someone ${out ? 'is paid' : 'pays'} for the first time` : `Someone new ${out ? 'is paid' : 'pays'} more than ${money(rule.over)} for the first time`;
    const w = rule.who, among = w.by === 'ANYONE' ? '' : w.by === 'CATEGORY' ? ` in ${w.name}` : out ? ` to ${w.name}` : ` from ${w.name}`;
    if (rule.kind === 'MISSING') return `A month has no ${out ? 'payment' : 'money received'}${among}${rule.byDay === null ? '' : ` by day ${rule.byDay}`}`;
    if (rule.kind === 'PAYMENT') return `${out ? `${w.by === 'ANYONE' ? 'Any' : 'A'} payment` : `${w.by === 'ANYONE' ? 'Any money' : 'Money'} received`}${among} is ${rule.side === 'ABOVE' ? 'above' : 'below'} ${money(rule.amount)}`;
    return `${out ? w.by === 'ANYONE' ? 'All payments' : 'Payments' : w.by === 'ANYONE' ? 'All money received' : 'Money received'}${among} ${out ? 'add' : 'adds'} up to ${rule.side === 'ABOVE' ? 'more' : 'less'} than ${money(rule.amount)} in a month`;
}

/** What may stand before a bare "2025" that is an amount. After anything else, such as "in" or "since", it is a year. */
const BEFORE_AMOUNT = /(?:above|over|below|under|than|exceeds?|exceeding|reach(?:es)?|least|most|melebihi|lebih|kurang|bawah|atas|dari|daripada|rm|myr|sgd|usd|idr|[$<>=])\s*$/i;
/**
 * The numbers a person wrote, in cents: "3,500", "RM3500.00", "3 500" and "3.5k" are the same. A day ("the 5th"), a percentage and a year are
 * no amounts, and only a whole number can be a day.
 */
function written(sentence: string): { amounts: Set<bigint>; days: Set<number> } {
    const amounts = new Set<bigint>(), days = new Set<number>();
    for (const m of sentence.matchAll(/(\d{1,3}(?:[, ]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(\s*k\b|(?:st|nd|rd|th)\b|\s*(?:%|percent|peratus))?/gi)) {
        const [, digits, after = ''] = m, kind = after.trim().toLowerCase(), [whole, part = ''] = digits.replace(/[, ]/g, '').split('.');
        if (!part && (!kind || /^(st|nd|rd|th)$/.test(kind))) days.add(Number(whole));
        if (kind && kind !== 'k') continue;
        if (/^(19|20)\d\d$/.test(digits) && !BEFORE_AMOUNT.test(sentence.slice(0, m.index))) continue;
        amounts.add((BigInt(whole) * 100n + BigInt(part.padEnd(2, '0'))) * (kind === 'k' ? 1000n : 1n));
    }
    return { amounts, days };
}
/** Null when every amount, day and name of the rule comes from the person or the period. Otherwise what does not. */
export function ruleFits(rule: WatchRule, sentence: string, known: { payees: string[]; categories: string[] }): string | null {
    const { amounts, days } = written(sentence), limit = rule.kind === 'NEW_PAYEE' ? rule.over : 'amount' in rule ? rule.amount : null;
    if (limit !== null && !amounts.has(cents(limit))) return `the amount ${limit} is not in the sentence`;
    if (rule.kind === 'MISSING' && rule.byDay !== null && !days.has(rule.byDay)) return `the day ${rule.byDay} is not in the sentence`;
    const w: Who | null = rule.kind === 'NEW_PAYEE' ? null : rule.who;
    if (w?.by === 'CATEGORY' && !known.categories.some(n => same(n) === same(w.name))) return `${w.name} is not a category of this period`;
    if (w?.by === 'PAYEE' && !known.payees.some(n => same(n) === same(w.name)) && !same(sentence).includes(same(w.name))) return `${w.name} is neither in the period nor in the sentence`;
    return null;
}
