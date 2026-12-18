import Papa from 'papaparse';

/**
 * Rows held back (#191): a row a reader cannot accept is left out of every total and listed with its line and reason,
 * and the rest of the document is processed. Each reader decides on its own rules; the pipeline checks that the
 * readers of one document held back the same lines.
 *
 * `line` counts the document's rows with the header as 1 and blank lines left out, the numbering the accepted rows and
 * their evidence use. The pipeline turns it into the line of the file (`fileLines`) before anyone is shown it.
 * Every other field is null unless it passed that reader's own check, so nothing unverified narrows a later rule.
 */
export type HeldRow = { line: number; reason: string; recordId: string | null; date: string | null; reference: string | null; signedCents: string | null };
/** A held row as the reconciliation needs it: which document and side it came from. */
export type HeldLine = HeldRow & { side: 'BANK' | 'LEDGER'; document: string };

/**
 * Whether two readers of one document agree on what they held back: the same lines, and between them every data row
 * (the second reader's kept and held rows add up to the first reader's row count). Disagreement stops the run.
 */
export function heldLinesAgree(first: { heldBack: { line: number }[]; rows: number }, second: { heldBack: { line: number }[]; rows: number } | null): boolean {
    const lines = (h: { line: number }[]) => h.map(x => x.line).join(',');
    return !!second && lines(first.heldBack) === lines(second.heldBack) && first.rows === second.rows;
}

/**
 * The line of the file for each row a reader numbers: `fileLines(text)[line - 1]`. The readers leave blank lines out;
 * the file, a spreadsheet and the evidence view count them.
 */
export function fileLines(text: string): number[] {
    return Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: false }).data.flatMap((cells, i) => cells.join('').trim() ? [i + 1] : []);
}

type Recorded = { date: string; reference: string; signedCents: string };
/**
 * Whether a record of another document is this held-back row: it agrees on every field that was readable, and at least
 * the reference or the amount was. A date alone, or nothing readable, identifies no record.
 */
export const isHeldRow = (r: Recorded, h: HeldRow) => (h.reference !== null || h.signedCents !== null)
    && (h.date === null || h.date === r.date) && (h.reference === null || h.reference.trim() === r.reference.trim()) && (h.signedCents === null || h.signedCents === r.signedCents);
/** Whether every record can be given a held-back row of its own, each row used once, in whatever order they come. */
export function accountedByHeldRows(records: Recorded[], held: HeldRow[]): boolean {
    const usedBy = new Map<number, number>();
    const place = (record: number, tried: Set<number>): boolean => held.some((h, i) => {
        if (tried.has(i) || !isHeldRow(records[record], h)) return false;
        tried.add(i);
        const other = usedBy.get(i);
        if (other !== undefined && !place(other, tried)) return false;
        usedBy.set(i, record);
        return true;
    });
    return records.length <= held.length && records.every((_, i) => place(i, new Set()));
}

/** The share of a document's rows that may be held back before the whole document is stopped: 10%. */
export const MAX_HELD_PERCENT = 10;
/** More than 10% of the rows held back (or all of them) stops the document. Integer arithmetic, so the boundary is exact. */
export const tooManyHeld = (held: number, rows: number) => held * 100 > rows * MAX_HELD_PERCENT || (rows > 0 && held >= rows);
