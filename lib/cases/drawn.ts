import type { ProcessingContext } from '../demo/pipeline';
import { toCents } from '../poc-anomalies/source';
import type { Story } from './index';

/**
 * A story as bank and books side by side: every record it is about, as long as its amount, and an empty place where one side has nothing. All of
 * it is read from the checked papers, so nothing is drawn that is not in them. A test holds that.
 */
export type Piece = {
    id: string; cents: number; in: boolean;
    /** `this`: what the story is about. `plain`: a record beside it. Prepared by FinGence and not posted: `made`, an entry the books do not hold yet, and `extra`, what a correction will take out and the books still hold. */
    as: 'this' | 'plain' | 'made' | 'extra';
    /** What the books hold in this record until the correction is posted, where only a part of it is too much. */ held?: number;
    /** How often the books hold it, where one more has to go. */ times?: number;
};
/** One payment on both sides. An empty side holds nothing, which is what many of the stories are about. */
export type Pair = { id: string; date: string; bank: Piece[]; books: Piece[] };
/** `first`: the papers bring it, and nobody has compared anything yet. `seen`: with all that FinGence sees. `end`: how it stands at the end. */
export type Stage = 'first' | 'seen' | 'end';

const size = (cents: bigint) => Number(cents < 0n ? -cents : cents);
/** The records at the bank that a finding compares this one with. It names them for the technical view. */
const compared = (c: ProcessingContext, bankId: string) => {
    const said = c.outputs.anomalyResolution?.items.find(a => a.row.rowId === bankId)?.findings.map(f => f.rationale).join(' ') ?? '';
    return c.outputs.bankRows.filter(r => r.rowId !== bankId && said.includes(`${r.rowId} (`));
};
const itemsOf = (c: ProcessingContext) => c.outputs.resolution?.periods.flatMap(p => p.items) ?? [];
/** What the books hold for a record at the bank. */
function booksFor(c: ProcessingContext, bankId: string): string[] {
    return itemsOf(c).find(i => i.bankRecordId === bankId)?.ledgerRecordIds ?? c.outputs.periods.flatMap(p => p.snapshot.results).find(r => r.bankRecordId === bankId)?.ledgerRecordIds ?? [];
}
function pairOf(c: ProcessingContext, bankId: string, as: 'this' | 'plain'): Pair {
    const row = c.outputs.bankRows.find(r => r.rowId === bankId)!, ledger = c.outputs.reconciliation?.rows.ledger ?? [], cents = toCents(row.signedAmount);
    return { id: bankId, date: row.date, bank: [{ id: bankId, cents: size(cents), in: cents > 0n, as }], books: booksFor(c, bankId).map(id => { const l = ledger.find(x => x.recordId === id)!; return { id, cents: size(BigInt(l.signedCents)), in: BigInt(l.signedCents) > 0n, as: 'plain' }; }) };
}

/** All steps of a story are in the page, and each press draws them again: worked out once for each story, and let go with it. */
const drawn = new WeakMap<Story, Partial<Record<Stage, Pair[]>>>();
export function pairsOf(s: Story, stage: Stage): Pair[] {
    let had = drawn.get(s); if (!had) drawn.set(s, had = {});
    return had[stage] ??= workOut(s, stage);
}
function workOut(s: Story, stage: Stage): Pair[] {
    // Only the books have it.
    if (s.item.startsWith('books:')) {
        const l = s.context.outputs.reconciliation!.rows.ledger.find(x => `books:${x.recordId}` === s.item)!, cents = BigInt(l.signedCents);
        return [{ id: l.recordId, date: l.date, bank: [], books: [{ id: l.recordId, cents: size(cents), in: cents > 0n, as: 'this' }] }];
    }
    const c = stage === 'end' && s.after ? s.after : s.context, it = pairOf(c, s.bankId, 'this');
    if (stage === 'first') return [{ ...it, books: [] }];
    if (s.ending.how === 'ALONE') return [stage === 'end' ? withPrepared(c, s.bankId, it) : it];
    // A look-alike is compared by its name, and what the supplier was paid says nothing about it.
    const beside = s.kind === 'LOOKALIKE' ? [] : compared(s.context, s.bankId).map(r => r.rowId), back = c.outputs.anomalyResolution?.items.find(a => a.row.rowId === s.bankId)?.returned;
    return [...beside.map(id => pairOf(c, id, 'plain')), it, ...(back ? [pairOf(c, back.rowId, 'plain')] : [])].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
/** Whether the books come out even only once Finance has posted what FinGence prepared. */
export const isPrepared = (p: Pick<Pair, 'books'>) => p.books.some(x => x.as === 'made' || x.as === 'extra');
/** What FinGence prepared, drawn beside what the books hold: an entry that was missing, or the part that is too much. */
function withPrepared(c: ProcessingContext, bankId: string, p: Pair): Pair {
    const item = itemsOf(c).find(i => i.bankRecordId === bankId), change = item?.entryIds.length ? toCents(item.adjustment) : 0n, bank = p.bank[0];
    if (!change) return p;
    if (!p.books.length) return { ...p, books: [{ id: `made:${bankId}`, cents: size(change), in: change > 0n, as: 'made' }] };
    const times = p.books.length > 1 && p.books.every(b => b.cents === bank.cents) ? p.books.length : 0;
    let left = bank.cents;
    return { ...p, books: p.books.flatMap((b): Piece[] => { const keeps = Math.min(b.cents, left); left -= keeps; return [...(keeps ? [{ ...b, cents: keeps, ...(keeps < b.cents ? { held: b.cents } : {}), ...(times ? { times } : {}) }] : []), ...(b.cents > keeps ? [{ ...b, id: `${b.id}:extra`, cents: b.cents - keeps, as: 'extra' as const }] : [])]; }) };
}
/** The longest side of a story at any time, so nothing changes its size while it is told. */
export const longestOf = (s: Story) => Math.max(1, ...(['first', 'seen', 'end'] as const).flatMap(stage => pairsOf(s, stage)).flatMap(p => [p.bank, p.books]).map(side => side.reduce((n, x) => n + x.cents, 0)));

/** Two texts of the same length, letter by letter, and which of them differ. */
export type Letters = { known: string; now: string; differs: boolean[] };
export function lettersOf(s: Story): Letters | null {
    const put = (known: string, now: string): Letters | null => known.length === now.length ? { known, now, differs: [...now].map((x, i) => x !== known[i]) } : null;
    if (s.kind === 'LOOKALIKE') return put(compared(s.context, s.bankId)[0]?.counterparty ?? '', s.payee);
    if (s.kind === 'WRONG_AMOUNT') { const p = pairsOf(s, 'seen')[0], write = (n: number) => `${Math.floor(n / 100)}.${String(n % 100).padStart(2, '0')}`; return put(write(p.bank[0].cents), write(p.books[0].cents)); }
    return null;
}
