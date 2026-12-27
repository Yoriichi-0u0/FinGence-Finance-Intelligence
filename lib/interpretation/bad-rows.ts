/**
 * Single rows of a table that do not follow the layout AI proposed for it, and why. The checks (gates.ts) decide what happens to the
 * file; this only says which row is meant, in words a person can act on.
 *
 * `layout`: another format FinGence knows does read the cell, or its word is not one the layout explains. Then the proposed layout may
 * be wrong and not the row: "1,250.00" under a format without commas looks bad in exactly the rows with the largest amounts.
 */
import { DATE_FORMATS, type LayoutProposal } from './contracts';
import { NUMBER_FORMAT_LIST, parseAmount, parseDate, type DateFormat, type NumberFormat } from './formats';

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
const readsElsewhere = (v: string, own: NumberFormat) => NUMBER_FORMAT_LIST.some(f => f !== own && typeof parseAmount(v, f) === 'bigint');

/** What is wrong with each row, one fault a row: the first one the checks would meet. `seen` rows come in the order of the file. */
export function badRows(lines: TableLine[], l: RowLayout): BadRow[] {
    const c = l.columns, ids = new Map<string, number>(), out: BadRow[] = [];
    for (const { row, line } of lines) {
        const cell = (f: keyof typeof c) => c[f] === null ? '' : (row[c[f]!] ?? '').trim(), bad = (check: FailedCheck, problem: string, layout = false) => ({ line: line + 1, check, problem, layout });
        const amount = (f: 'amount' | 'balance' | 'moneyIn' | 'moneyOut' | 'debit' | 'credit', what = 'amount') => {
            const v = cell(f), a = parseAmount(v, l.numberFormat);
            if (a === null) return readsElsewhere(v, l.numberFormat) ? bad('amounts', `the ${what} ${quoted(v)} is not written like the others`, true) : bad('amounts', `the ${what} ${quoted(v)} cannot be read`);
            return f !== 'amount' && f !== 'balance' && (a ?? 0n) < 0n ? bad('amounts', `the ${what} ${quoted(v)} is below zero in a column that has a side of its own`, true) : null;
        };
        const date = cell('date'), id = cell('recordId'), [a, b] = l.representation === 'SPLIT_IN_OUT' ? ['moneyIn', 'moneyOut'] as const : ['debit', 'credit'] as const;
        const filled = (f: 'amount' | 'moneyIn' | 'moneyOut' | 'debit' | 'credit') => { const v = parseAmount(cell(f), l.numberFormat); return v !== undefined && v !== 0n; };
        const money = (): BadRow | null => {
            if (l.representation === 'SPLIT_IN_OUT' || l.representation === 'DEBIT_CREDIT') {
                const wrong = amount(a) ?? amount(b);
                if (wrong) return wrong;
                // With a running balance, a row without money can be a failed payment printed for the record: the balance decides.
                return filled(a) && filled(b) ? bad('amounts', 'it has money on both sides') : !filled(a) && !filled(b) && c.balance === null ? bad('amounts', 'it has no amount') : null;
            }
            const wrong = amount('amount');
            if (wrong) return wrong;
            if (!cell('amount')) return bad('amounts', 'it has no amount');
            if (l.representation === 'SIGNED_AMOUNT') return null;
            const word = cell('direction').toUpperCase(), known = l.inflow.includes(word) || l.outflow.includes(word);
            return known ? null : !word ? bad('amounts', 'it does not say whether the money came in or went out') : bad('amounts', `${quoted(cell('direction'))} does not say whether the money came in or went out`, true);
        };
        const found = row.length !== l.width ? bad('lines', `it has ${row.length} cell${row.length === 1 ? '' : 's'}, and the table has ${l.width}`)
            : !date ? bad('lines', 'it has no date')
            : !parseDate(date, l.dateFormat) ? DATE_FORMATS.some(f => parseDate(date, f)) ? bad('dates', `the date ${quoted(date)} is not written like the others`, true) : bad('dates', `the date ${quoted(date)} cannot be read`)
            : money() ?? (c.balance !== null ? cell('balance') ? amount('balance', 'balance') : bad('amounts', 'it has no balance') : null)
            ?? (c.recordId !== null && !id ? bad('ids', 'it has no record ID') : c.recordId !== null && !RECORD_ID.test(id) ? bad('ids', `the record ID ${quoted(id)} cannot be used`)
                : c.recordId !== null && ids.has(id) ? bad('ids', `it has the same record ID as row ${ids.get(id)}`) : null)
            ?? (!l.ledger && !cell('description') ? bad('text', 'it has no description') : !l.ledger && c.reference !== null && !cell('reference') ? bad('text', 'it has no reference')
                : cell('description').length > 300 ? bad('text', 'its description is too long') : cell('reference').length > 64 ? bad('text', 'its reference is too long') : null);
        if (found) out.push(found);
        else if (id) ids.set(id, line + 1);
    }
    return out;
}
