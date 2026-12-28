import { unidentifiedItems } from '../reconciliation/identify';
import type { ProcessingContext } from '../demo/pipeline';

/**
 * Bank and books as two sides of a loom. Every record of both is in it once: with its thread to the record that agrees with it, or with
 * a loose end. What needs somebody is what Reconciliation says needs somebody, and nothing is decided here.
 */
export type Thread = { /** `late`: both have it, a month apart. `waits`: only one side has it, or both with another amount, and FinGence settled why. `unsaid`: nothing speaks of it. */ kind: 'agrees' | 'late' | 'waits' | 'need' | 'unsaid'; /** The day it is on, counted from the first; null where that side has nothing. */ bank: number | null; books: number | null; /** The day of the bank record that one more entry of the books belongs to. That record has its own thread, so it is not in `bank` again. */ tied?: number; /** How many are the same in all of this. */ n: number };
export type Sides = { from: string; to: string; days: number; threads: Thread[]; counts: Record<Thread['kind'], number> };
const DAY = 86_400_000, dayOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY;

export function sidesOf(c: ProcessingContext): Sides | null {
    const o = c.outputs, r = o.reconciliation, res = o.resolution;
    if (!r || !res) return null;
    const bank = new Map(r.rows.bank.map(x => [x.recordId, dayOf(x.date)])), books = new Map(r.rows.ledger.map(x => [x.recordId, dayOf(x.date)])), all = [...bank.values(), ...books.values()];
    if (!all.length) return null;
    const first = Math.min(...all), last = Math.max(...all), needs = new Set([...res.attention, ...unidentifiedItems(res)].map(i => i.id)), done = new Set<string>(), threads = new Map<string, Thread>(), counts: Sides['counts'] = { agrees: 0, late: 0, waits: 0, need: 0, unsaid: 0 };
    const put = (kind: Thread['kind'], b: string | null, l: string | null, tied?: number) => {
        // A record that an earlier line held already keeps the thread it has.
        const has = b !== null && bank.has(b) && !done.has(`B${b}`) ? b : null, holds = l !== null && books.has(l) && !done.has(`L${l}`) ? l : null;
        if (has === null && holds === null) return;
        if (has !== null) done.add(`B${has}`); if (holds !== null) done.add(`L${holds}`);
        const t = { kind, bank: has === null ? null : bank.get(has)! - first, books: holds === null ? null : books.get(holds)! - first, ...(tied === undefined ? {} : { tied }) }, key = `${kind} ${t.bank} ${t.books} ${tied}`, same = threads.get(key);
        if (same) same.n++; else threads.set(key, { ...t, n: 1 });
        if (tied === undefined) counts[kind]++;
    };
    /** One bank record and all the entries it goes with: one thing, however many entries. */
    const together = (kind: Thread['kind'], b: string | null, entries: string[]) => { put(kind, b, entries[0] ?? null); const day = b === null ? undefined : bank.get(b); for (const l of entries.slice(1)) put(kind, null, l, day === undefined ? undefined : day - first); };
    const items = res.periods.flatMap(p => p.items);
    // First what was linked across days or months: its two halves can stand in the lists of two months.
    for (const i of items) if (i.link) put(needs.has(i.id) ? 'need' : i.resolution === 'TIMING_CLEARED' ? 'late' : 'agrees', i.link.side === 'BANK' ? i.link.recordId : i.bankRecordId, i.link.side === 'LEDGER' ? i.link.recordId : i.ledgerRecordIds[0] ?? null);
    for (const i of items) if (!i.link) {
        const kind = needs.has(i.id) ? 'need' as const : i.resolution === 'MATCHED_LATE' || i.resolution === 'MATCHED_BY_AMOUNT' ? 'agrees' as const : 'waits' as const;
        together(kind, i.bankRecordId, i.ledgerRecordIds);
    }
    for (const x of r.results) if (x.status === 'MATCH_EXACT' || x.status === 'MATCH_DATE_SHIFT') together('agrees', x.bankRecordId, x.ledgerRecordIds);
    // Whatever neither list named still stands there, and nobody calls it settled.
    for (const id of bank.keys()) put('unsaid', id, null); for (const id of books.keys()) put('unsaid', null, id);
    const iso = (d: number) => new Date(d * DAY).toISOString().slice(0, 10);
    return { from: iso(first), to: iso(last), days: Math.max(1, last - first), threads: [...threads.values()], counts };
}
