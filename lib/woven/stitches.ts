/**
 * The cloth's records: one stitch for each thing that happened to the cash, with the bank in its top half and the books in
 * its bottom half. A whole stitch means both sides hold the same record.
 *
 * Nothing is decided here. A stitch's kind is read from what the reconciliation already concluded, it hangs loose only when
 * the shared "Needs you" rule leaves its record open (lib/demo/attention.ts), its thread is the category the books gave it
 * (lib/cash-classification), and amounts stay exact cents. Every bank record and every book
 * record is in exactly one stitch, so the two halves add up to the two cash movements.
 *
 * Pure: no I/O, no clock and no chance, so the same run always weaves the same cloth.
 */
import { NOT_IN_BOOKS } from '../cash-classification/classify';
import { needsYou } from '../demo/attention';
import type { ProcessingContext } from '../demo/pipeline';
import type { CashSourceRow } from '../poc-reconciliation/contracts';
import { isUnidentified, type ResolvedItem } from '../reconciliation/reconcile';
import { namesCounterparty } from '../poc-anomalies/source';

export const STITCH_KINDS = ['agrees', 'dates', 'drafted', 'loose', 'waiting', 'apart'] as const;
export type StitchKind = typeof STITCH_KINDS[number];
/** How each kind is named and explained, and how its two halves are drawn. */
export const KIND: Record<StitchKind, { title: string; detail: string; top: Half; bottom: Half; apart: boolean }> = {
    agrees: { title: 'Agrees', detail: 'The bank and your books hold the same record.', top: 'whole', bottom: 'whole', apart: false },
    dates: { title: 'Different dates', detail: 'Both hold it, on different dates.', top: 'whole', bottom: 'whole', apart: true },
    drafted: { title: 'Entry prepared', detail: 'Your books missed it or differ. The correcting entry is prepared, not posted.', top: 'whole', bottom: 'draft', apart: false },
    loose: { title: 'No explanation', detail: 'Nothing in your books says what it was for.', top: 'whole', bottom: 'none', apart: false },
    waiting: { title: 'Not at the bank yet', detail: 'In your books. The bank has not shown it yet.', top: 'none', bottom: 'whole', apart: false },
    apart: { title: 'Not compared', detail: 'Only one of the two documents covers this month.', top: 'faint', bottom: 'none', apart: false },
};
export type Half = 'whole' | 'draft' | 'faint' | 'none';

/** One side of a stitch: a record as its document states it. */
export type Side = { id: string; date: string; cents: bigint };
export type Stitch = {
    id: string; kind: StitchKind; bank: Side | null;
    /** Usually one entry; two when the books hold the same payment twice. */
    books: Side[];
    payee: string; what: string; thread: number;
};
export type Group = { name: string; thread: number; payees: string[] };
export type Woven = { stitches: Stitch[]; groups: Group[]; counts: Record<StitchKind, number>; /** Entries that are ready, which can be more than the payments they correct: one that is booked three times takes two. */ entries: number; months: string[]; currency: string };

/** The five largest categories get a thread each; everything smaller shares the sixth. */
const NAMED = 5;
/** Which threads money takes that came in, and money that went out, the largest first: blue begins what comes in and violet what goes out, as everywhere. */
const INTO = [0, 4, 1, 3, 2], OUT = [2, 3, 1, 4, 0];
export const THE_REST = 'Everything else';
const size = (v: bigint) => (v < 0n ? -v : v);
const bySize = (a: [string, bigint], b: [string, bigint]) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] > b[1] ? -1 : 1);

/** Weave a finished run, or null when there is nothing reconciled to draw. */
export function weave(c: ProcessingContext | null): Woven | null {
    const o = c?.outputs;
    if (!c?.scope || !o?.bank || !o.ledger || !o.reconciliation) return null;
    const bank = new Map(o.bank.rows.map(r => [r.recordId, r])), ledger = new Map(o.ledger.rows.map(r => [r.recordId, r]));
    const classified = new Map((o.classification?.rows ?? []).map(r => [r.rowId, r])), counterparty = new Map(o.bankRows.filter(namesCounterparty).map(r => [r.rowId, r.counterparty]));
    const used = new Set<string>(), drawn: { kind: StitchKind; bank: CashSourceRow | null; books: CashSourceRow[] }[] = [];
    const add = (kind: (b: CashSourceRow | null, l: CashSourceRow[]) => StitchKind, bankId: string | null, ledgerIds: string[]) => {
        const b = bankId ? bank.get(bankId) ?? null : null, l = ledgerIds.flatMap(id => ledger.get(id) ?? []);
        // Something that crosses a month end is listed in both months, once from each side; it is still one stitch.
        if ((!b && !l.length) || (b && used.has(`b${b.recordId}`)) || l.some(r => used.has(`l${r.recordId}`))) return;
        if (b) used.add(`b${b.recordId}`);
        for (const r of l) used.add(`l${r.recordId}`);
        drawn.push({ kind: kind(b, l), bank: b, books: l });
    };
    const open = new Set(needsYou(c).filter(r => r.reconciliation).flatMap(r => [...(r.bankRecordId ? [`b${r.bankRecordId}`] : []), ...r.ledgerRecordIds.map(id => `l${id}`)]));
    const isOpen = (b: CashSourceRow | null, l: CashSourceRow[]) => (b && open.has(`b${b.recordId}`)) || l.some(r => open.has(`l${r.recordId}`));
    const settled = (b: CashSourceRow | null, l: CashSourceRow[]): StitchKind => (b && l.length && l[0].date === b.date ? 'agrees' : 'dates');

    for (const r of o.reconciliation.results) if (r.status === 'MATCH_EXACT' || r.status === 'MATCH_DATE_SHIFT') add(settled, r.bankRecordId, r.ledgerRecordIds);
    const concluded = (i: ResolvedItem) => (b: CashSourceRow | null, l: CashSourceRow[]): StitchKind => {
        if (isOpen(b, l)) return 'loose';
        if (i.resolution === 'TIMING_OPEN') return 'waiting';
        if (i.resolution === 'ENTRY_PREPARED') return 'drafted';
        return settled(b, l);
    };
    for (const i of o.resolution?.periods.flatMap(p => p.items) ?? []) {
        const other = i.link;
        add(concluded(i), i.bankRecordId ?? (other?.side === 'BANK' ? other.recordId : null), i.ledgerRecordIds.length ? i.ledgerRecordIds : other?.side === 'LEDGER' ? [other.recordId] : []);
    }
    // What is left sits in a month only one document covers, so nothing was compared.
    for (const r of bank.values()) add(() => 'apart', r.recordId, []);
    for (const r of ledger.values()) add(() => 'apart', null, [r.recordId]);

    // A bank record that names no payee goes by the bank's own words, so payroll and charges stay apart (#191).
    // The books name no payee, so an entry the bank has not shown takes the payee the same wording belongs to elsewhere in the run.
    const wording = new Map<string, string>();
    for (const d of drawn) if (d.bank && d.books.length === 1) wording.set(d.books[0].description, counterparty.get(d.bank.recordId) ?? d.bank.description);
    const names = [...new Set(counterparty.values())];
    const payeeOf = (d: typeof drawn[number]) => d.bank ? counterparty.get(d.bank.recordId) ?? d.bank.description
        : wording.get(d.books[0].description) ?? names.find(n => d.books[0].description.toLowerCase().includes(n.toLowerCase())) ?? d.books[0].description;

    // A payee belongs to the category most of its money has in the books, and a category to a thread by its size in this run.
    const money = new Map<string, Map<string, bigint>>(), seen = new Map<string, bigint>(), categories = new Map<string, bigint>(), net = new Map<string, bigint>();
    const put = (m: Map<string, bigint>, key: string, v: bigint) => m.set(key, (m.get(key) ?? 0n) + v);
    for (const d of drawn) {
        const payee = payeeOf(d), v = size(BigInt((d.bank ?? d.books[0]).signedCents)), category = d.bank ? classified.get(d.bank.recordId)?.category : undefined;
        put(seen, payee, v);
        if (category) put(net, category, BigInt(d.bank!.signedCents));
        if (category) { if (!money.has(payee)) money.set(payee, new Map()); put(money.get(payee)!, category, v); }
    }
    const home = new Map([...seen.keys()].map(p => [p, [...(money.get(p) ?? new Map<string, bigint>())].sort(bySize)[0]?.[0] ?? THE_REST]));
    for (const [p, v] of seen) if (home.get(p) !== THE_REST && home.get(p) !== NOT_IN_BOOKS) put(categories, home.get(p)!, v);
    const own = [...categories].sort(bySize).slice(0, NAMED).map(([name]) => name);
    const color = new Map<string, number>();
    for (const name of own) { const taken = new Set(color.values()); color.set(name, ((net.get(name) ?? 0n) > 0n ? INTO : OUT).find(t => !taken.has(t))!); }
    const threadOf = (p: string) => { return color.get(home.get(p)!) ?? NAMED; };
    const groups = [...own, THE_REST].map((name): Group => {
        const thread = color.get(name) ?? NAMED;
        return { name, thread, payees: [...seen].filter(([p]) => threadOf(p) === thread).sort(bySize).map(([p]) => p) };
    }).filter(g => g.payees.length);

    const side = (r: CashSourceRow): Side => ({ id: r.recordId, date: r.date, cents: BigInt(r.signedCents) });
    const stitches = drawn.map((d): Stitch => {
        const payee = payeeOf(d), first = d.bank ?? d.books[0];
        return { id: d.bank ? `bank:${first.recordId}` : `books:${first.recordId}`, kind: d.kind, bank: d.bank && side(d.bank), books: d.books.map(side), payee, what: (d.books[0] ?? first).description, thread: threadOf(payee) };
    }).sort((a, b) => dateOf(a).localeCompare(dateOf(b)) || a.id.localeCompare(b.id));
    const counts = Object.fromEntries(STITCH_KINDS.map(k => [k, stitches.filter(s => s.kind === k).length])) as Record<StitchKind, number>;
    const months = [...new Set(stitches.flatMap(s => [...(s.bank ? [s.bank] : []), ...s.books].map(x => x.date.slice(0, 7))))].sort();
    return { stitches, groups, counts, entries: o.resolution?.entries.filter(e => !isUnidentified(e)).length ?? 0, months, currency: c.scope.currency };
}

/** The day a stitch sits on: the bank's when the bank holds it, otherwise the books'. */
export const dateOf = (s: Stitch) => (s.bank ?? s.books[0]).date;
export const centsOf = (s: Stitch) => (s.bank ?? s.books[0]).cents;

/** The first record of the next month that has one, or of the one before. Past either end it is the last or first record. */
export function monthAway(w: Woven, from: number, by: 1 | -1): number {
    const month = (i: number) => dateOf(w.stitches[i]).slice(0, 7), here = month(from);
    if (by > 0) { const next = w.stitches.findIndex((_, i) => month(i) > here); return next < 0 ? w.stitches.length - 1 : next; }
    const before = w.stitches.findLast(s => dateOf(s).slice(0, 7) < here);
    return before ? w.stitches.findIndex((_, i) => month(i) === dateOf(before).slice(0, 7)) : 0;
}
