import type { ProcessingContext } from '../demo/pipeline';
import { payeeKeyOf } from '../reconciliation/links';
import { toCents } from '../poc-anomalies/source';

/**
 * What the drawings are made of. Every mark comes from the verified records, and nothing is drawn that is not in them. Cents become a plain
 * number only here, to choose a size on screen; an amount that is written is written from the record.
 */
type Row = { date: string; cents: bigint };
/** Money in and out of one file, by day, or by month when it covers more than two. Empty days stay, so a gap is a gap. */
export type Flow = { records: number; from: string; to: string; by: 'day' | 'month'; steps: { at: string; in: number; out: number }[]; most: number };
const DAY = 86_400_000, dayOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY, isoOf = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

export function flowOf(rows: Row[]): Flow | null {
    if (!rows.length) return null;
    const dates = rows.map(r => r.date).sort(), from = dates[0], to = dates.at(-1)!, by = dayOf(to) - dayOf(from) > 62 ? 'month' as const : 'day' as const, key = (iso: string) => by === 'month' ? iso.slice(0, 7) : iso;
    const steps = new Map<string, { in: bigint; out: bigint }>();
    for (let d = dayOf(from); d <= dayOf(to); d++) steps.set(key(isoOf(d)), { in: 0n, out: 0n });
    for (const r of rows) { const s = steps.get(key(r.date))!; if (r.cents >= 0n) s.in += r.cents; else s.out -= r.cents; }
    const list = [...steps].map(([at, s]) => ({ at, in: Number(s.in), out: Number(s.out) }));
    return { records: rows.length, from, to, by, steps: list, most: Math.max(1, ...list.flatMap(s => [s.in, s.out])) };
}

export type File = { role: 'BANK' | 'BOOKS' | 'HISTORY'; files: number; flow: Flow };
/** The files of a run by what they are: however many were handed in, there are three kinds. */
export function filesOf(c: ProcessingContext): File[] {
    const o = c.outputs, n = (role: string) => c.documents.filter(d => d.role === role && d.decision === 'AUTO_ACCEPTED').length;
    const kinds: [File['role'], number, Flow | null][] = [
        ['BANK', n('BANK_STATEMENT'), flowOf(o.bankRows.map(r => ({ date: r.date, cents: toCents(r.signedAmount) })))],
        ['BOOKS', n('GENERAL_LEDGER'), flowOf((o.reconciliation?.rows.ledger ?? []).map(r => ({ date: r.date, cents: BigInt(r.signedCents) })))],
        ['HISTORY', n('BANK_HISTORY'), o.history.accepted ? flowOf(o.history.rows.map(r => ({ date: r.date, cents: toCents(r.signedAmount) }))) : null],
    ];
    return kinds.flatMap(([role, files, flow]) => files && flow ? [{ role, files, flow }] : []);
}

export type Paid = { date: string; day: number; cents: bigint };
/** A payment and everything the same payee was paid before it, the oldest first. Payments of one day follow each other as in the rule that found it (lib/anomalies/patterns.ts): by their record ID. */
export type Past = { payee: string; before: Paid[]; most: Paid; now: Paid };
/** Fewer than this say nothing about what is usual. */
const ENOUGH = 3;
export function pastOf(c: ProcessingContext, bankRecordId: string): Past | null {
    const o = c.outputs, row = o.bankRows.find(r => r.rowId === bankRecordId), payee = row && payeeKeyOf(row.counterparty), paid = (r: { date: string; signedAmount: string }): Paid => ({ date: r.date, day: dayOf(r.date), cents: -toCents(r.signedAmount) });
    if (!row || !payee) return null;
    const now = paid(row), months = new Set(o.bankRows.map(r => r.period));
    if (now.cents <= 0n) return null;
    // The history has its own copy of the months of the statement, and a payment is counted once.
    const before = [...(o.history.accepted ? o.history.rows.filter(r => !months.has(r.period)) : []), ...o.bankRows.filter(r => r !== row)]
        .filter(r => payeeKeyOf(r.counterparty) === payee && (r.date < row.date || (r.date === row.date && r.rowId.localeCompare(row.rowId) < 0))).map(paid).filter(p => p.cents > 0n).sort((a, b) => a.day - b.day);
    return before.length < ENOUGH ? null : { payee: row.counterparty, before, now, most: before.reduce((a, b) => b.cents > a.cents ? b : a) };
}
