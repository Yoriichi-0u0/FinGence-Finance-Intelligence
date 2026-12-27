/**
 * Single rows of a table that do not follow the layout AI proposed for it, and why. The checks (gates.ts) decide what happens to the
 * file; this only says which row is meant, in words a person can act on.
 *
 * `layout`: another format FinGence knows does read the cell, its word is not one the layout explains, or it can be read and not used. Then the proposed layout may
 * be wrong and not the row: "1,250.00" under a format without commas looks bad in exactly the rows with the largest amounts.
 */
import { DATE_FORMATS, type LayoutProposal } from './contracts';
import { parseAmount, parseDate, type DateFormat, type NumberFormat } from './formats';

/** The check that such a row fails. */
type FailedCheck = 'lines' | 'dates' | 'amounts' | 'ids' | 'text';
export type BadRow = { /** The row of the file, the first being 1. */ line: number; check: FailedCheck; /** For the person: "the date “31 March?” cannot be read". */ problem: string; layout: boolean };
export type TableLine = { row: string[]; line: number };

export const RECORD_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const MAX_SHOWN = 40;
const quoted = (v: string) => `“${v.length > MAX_SHOWN ? `${v.slice(0, MAX_SHOWN)}…` : v}”`;

export type RowLayout = {
    columns: LayoutProposal['columns']; width: number; ledger: boolean; dateFormat: DateFormat; numberFormat: NumberFormat;
    representation: NonNullable<LayoutProposal['representation']>; inflow: string[]; outflow: string[];
};
/**
 * Holds something written like a number, whatever the format: a word of the cell that is digits and separators once a sign, a
 * currency or letters around it are gone, with two digits in a row or three in all. "AUD500.00*" does, "1,2OO.5O" and "see slip" do not.
 */
const likeNumber = (v: string) => v.split(/[\s()]+/).some(w => { const n = w.replace(/^[^\d]+|[^\d]+$/g, ''); return /\d\d|\d\D\d\D\d/.test(n) && /^[\d.,'’`\/+\-−–]+$/.test(n); });
/** Holds something written like a date, whatever the format, with or without the year. "31 March?" does not. */
const likeDate = (v: string) => /^\d+$/.test(v) || /^\d{1,2}[\s,.\/-]+(?:\d{1,2}|\p{L}{3,9})$/u.test(v) || /^\p{L}{3,9}\.?\s+\d{1,2}$/u.test(v)
    || /\d{1,4}[\s,.\/-]+(?:\d{1,2}|\p{L}{3,9})[\s,.\/-]+\d{2,4}/u.test(v) || /\p{L}{3,9}\.?\s+\d{1,2},?\s+\d{2,4}/u.test(v);
/** The amounts a row shows, without their sign, wherever they stand: only those with cents, so that a number or a code is not one. */
const amountsIn = (row: string[], f: NumberFormat) => row.flatMap(v => { const a = /[.,]\d{2}\)?$/.test(v.trim()) ? parseAmount(v, f) : null; return typeof a === 'bigint' ? [a < 0n ? -a : a] : []; });

/**
 * What is wrong with each row: the first fault the checks would meet. `layout` counts every fault of the row, so an unreadable date
 * does not hide an amount in another format. `opening` is the balance printed before the first row.
 */
export function badRows(lines: TableLine[], l: RowLayout, opening: bigint | null = null): BadRow[] {
    const c = l.columns, ids = new Map<string, number>(), out: BadRow[] = [], alone = c.balance === null;
    /** The columns whose cells are no money, whatever they look like. */
    const words = new Set([c.date, c.recordId, c.reference, c.description, c.account, c.businessId, c.businessName, c.currency]);
    let above = opening;
    for (const { row, line } of lines) {
        const faults: BadRow[] = [], bad = (check: FailedCheck, problem: string, layout = false) => { faults.push({ line: line + 1, check, problem, layout }); };
        const cell = (f: keyof typeof c) => c[f] === null ? '' : (row[c[f]!] ?? '').trim(), id = cell('recordId'), date = cell('date');
        /** Judges the cell, and says whether it holds money. */
        const amount = (f: 'amount' | 'balance' | 'moneyIn' | 'moneyOut' | 'debit' | 'credit') => {
            const v = cell(f), a = parseAmount(v, l.numberFormat), what = f === 'balance' ? 'balance' : 'amount';
            if (a === null) { const other = likeNumber(v); bad('amounts', `the ${what} ${quoted(v)} ${other ? 'is not written like the others' : 'cannot be read'}`, other); }
            else if (f !== 'amount' && f !== 'balance' && (a ?? 0n) < 0n) bad('amounts', `the ${what} ${quoted(v)} is below zero in a column that has a side of its own`, true);
            return a !== undefined && a !== 0n;
        };
        /** Without a running balance nothing in the file proves what is missing, so an amount in another column is a question about the layout. */
        const empty = () => bad('amounts', 'it has no amount', alone && row.some((v, i) => !words.has(i) && likeNumber(v)));
        if (row.length !== l.width) {
            // More cells than the table can be an amount split at its comma. A balance shows what was split; without one nothing does.
            bad('lines', `it has ${row.length} cell${row.length === 1 ? '' : 's'}, and the table has ${l.width}`, alone && row.length > l.width);
        } else {
            // A date in another column can be the one that was meant.
            if (!date) bad('lines', 'it has no date', row.some(v => DATE_FORMATS.some(f => parseDate(v, f))));
            else if (!parseDate(date, l.dateFormat)) { const other = likeDate(date) || DATE_FORMATS.some(f => parseDate(date, f)); bad('dates', `the date ${quoted(date)} ${other ? 'is not written like the others' : 'cannot be read'}`, other); }
            if (l.representation === 'SPLIT_IN_OUT' || l.representation === 'DEBIT_CREDIT') {
                const [a, b] = l.representation === 'SPLIT_IN_OUT' ? ['moneyIn', 'moneyOut'] as const : ['debit', 'credit'] as const, one = amount(a), two = amount(b);
                // A failed payment can be printed for the record, without money: then the running balance stands still. Without a
                // balance above it, nobody can say so.
                if (one && two) bad('amounts', 'it has money on both sides', alone);
                else if (!one && !two && (alone || above === null || parseAmount(cell('balance'), l.numberFormat) !== above)) empty();
            } else {
                if (!cell('amount')) empty(); else amount('amount');
                const word = cell('direction').toUpperCase();
                if (l.representation === 'AMOUNT_AND_DIRECTION' && !l.inflow.includes(word) && !l.outflow.includes(word)) bad('amounts', `${word ? `${quoted(cell('direction'))} does` : 'it does'} not say whether the money came in or went out`, !!word || alone);
            }
            if (!alone) { if (cell('balance')) amount('balance'); else bad('amounts', 'it has no balance'); }
            // Below, the money can be read. It is never set aside for its ID or its words: those columns may be the wrong ones.
            if (c.recordId !== null) {
                if (!id) bad('ids', 'it has no record ID', true); else if (!RECORD_ID.test(id)) bad('ids', `the record ID ${quoted(id)} cannot be used`, true);
                else if (ids.has(id)) bad('ids', `it has the same record ID as row ${ids.get(id)}`, true); else ids.set(id, line + 1);
            }
            if (!l.ledger && !cell('description')) bad('text', 'it has no description', true);
            if (!l.ledger && c.reference !== null && !cell('reference')) bad('text', 'it has no reference', true);
            if (cell('description').length > 300) bad('text', 'its description is too long', true);
            if (cell('reference').length > 64) bad('text', 'its reference is too long', true);
        }
        if (faults.length) out.push({ ...faults[0], layout: faults.some(f => f.layout) });
        const balance = alone || row.length !== l.width ? null : parseAmount(cell('balance'), l.numberFormat);
        above = typeof balance === 'bigint' ? balance : null;
    }
    return out;
}

/** What a row says as far as it can be read: a cell that cannot be, or one in a row whose cells have shifted, is null. */
export type ReadRow = { line: number; date: string | null; reference: string | null; recordId: string | null; amount: bigint | null; balance: bigint | null;
    /** The amounts a row shows whose cells have shifted, so that nobody knows which is which. */ shown: bigint[] };
export function readRow({ row, line }: TableLine, l: RowLayout): ReadRow {
    const c = l.columns, whole = row.length === l.width, cell = (f: keyof typeof c) => !whole || c[f] === null ? '' : (row[c[f]!] ?? '').trim();
    const money = (f: keyof typeof c) => { const v = parseAmount(cell(f), l.numberFormat); return typeof v === 'bigint' ? v : v === undefined && whole ? 0n : null; };
    const amount = (): bigint | null => {
        if (!whole) return null;
        if (l.representation === 'SIGNED_AMOUNT') return cell('amount') ? money('amount') : null;
        if (l.representation === 'AMOUNT_AND_DIRECTION') {
            const a = cell('amount') ? money('amount') : null, word = cell('direction').toUpperCase();
            return a === null || a < 0n ? null : l.inflow.includes(word) ? a : l.outflow.includes(word) ? -a : null;
        }
        const [i, o] = l.representation === 'SPLIT_IN_OUT' ? [money('moneyIn'), money('moneyOut')] : [money('debit'), money('credit')];
        return i === null || o === null || i < 0n || o < 0n || (i !== 0n) === (o !== 0n) ? null : i - o;
    };
    const id = cell('recordId'), reference = cell('reference'), balance = cell('balance') ? money('balance') : null;
    return { line: line + 1, date: parseDate(cell('date'), l.dateFormat), reference: reference && reference.length <= 64 ? reference : null, recordId: RECORD_ID.test(id) ? id : null, amount: amount(), balance, shown: whole ? [] : amountsIn(row, l.numberFormat) };
}

/** What the balances say about the amounts nobody can read: one alone is worked out, several together have only a sum. */
export type Followed = { broken: number | null; wrong: number; steps: number;
    /** Steps that fail in a row are one place: a wrong balance fails the step into it and the step out of it. */ places: number; workedOut: Map<number, { cents: bigint; from: string }>; together: { lines: number[]; sum: bigint; from: string }[];
    /** Bad rows before the first balance or past the last one: a readable amount there is confirmed by nothing. */ unproven: Set<number> };
/** The balances printed outside the table. `closingBelow`: under the last row, so the file was not cut off before it. */
export type PrintedBalances = { opening: bigint | null; closing: bigint | null; closingBelow: boolean };
/**
 * Follows the running balance over every row, the bad ones included, from the printed opening balance to the printed closing one.
 * Where all is known, each balance must be reached exactly, or the file is refused (`broken`: the row at which it is not).
 * Over a gap, one missing amount is worked out. A readable amount in a bad row next to it proves nothing there, so then only the sum
 * is known. A row whose cells have shifted must show the amount that is worked out for it, if it shows any. Past the last balance,
 * only a closing balance under the table, or the amount the row itself shows, proves that the file goes no further.
 */
export function followBalance(rows: (ReadRow & { held: boolean })[], printed: PrintedBalances): Followed {
    const out: Followed = { broken: null, wrong: 0, steps: 0, places: 0, workedOut: new Map(), together: [], unproven: new Set() };
    let failedAt = -1;
    const fail = (line: number) => { out.wrong++; out.broken ??= line; if (failedAt !== out.steps - 1) out.places++; failedAt = out.steps; };
    let last = printed.opening, from = 'the printed opening balance', pending: typeof rows = [];
    const settle = (balance: bigint, source: string, line: number, complete = true) => {
        const gap = pending.some(r => r.amount === null), unknown = gap ? pending.filter(r => r.held) : [];
        const sum = balance - last! - pending.reduce((n, r) => n + (unknown.includes(r) ? 0n : r.amount ?? 0n), 0n), size = sum < 0n ? -sum : sum;
        out.steps++;
        if (!gap) { if (sum !== 0n) fail(line); return; }
        const shown = unknown.length === 1 ? unknown[0].shown : [];
        if (shown.length ? !shown.includes(size) : !complete) fail(line);
        else if (unknown.length === 1) out.workedOut.set(unknown[0].line, { cents: sum, from: source });
        else out.together.push({ lines: unknown.map(r => r.line), sum, from: source });
    };
    for (const r of rows) {
        pending.push(r);
        if (r.balance === null) continue;
        if (last !== null) settle(r.balance, from, r.line); else for (const x of pending) if (x.held) out.unproven.add(x.line);
        last = r.balance; from = 'the running balance'; pending = [];
    }
    if (last !== null && printed.closing !== null && rows.length) settle(printed.closing, 'the printed closing balance', rows.at(-1)!.line, printed.closingBelow);
    else for (const x of pending) if (x.held) out.unproven.add(x.line);
    return out;
}
