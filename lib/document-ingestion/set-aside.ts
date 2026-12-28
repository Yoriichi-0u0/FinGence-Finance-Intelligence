import type { GateCheck, GateId } from '../interpretation/gates';
import type { ProcessedDocument } from './ingest';

/**
 * Why a document was set aside, in words for a person who knows finance and not FinGence, and what to do next. The
 * first check that failed decides it; its exact detail stays under Technical details.
 */
export type SetAside = { why: string; next: string; asks: 'CURRENCY' | null };
const says = (why: string, next: string): SetAside => ({ why, next, asks: null });
const EXPORT = 'Download the statement from the bank again, as CSV or Excel if it offers one.';
const LAYOUT = says('FinGence could not work out which column is which.', 'Try a CSV or Excel export with one row for each transaction and clear column headings.');

const BY_CHECK: Record<GateId, SetAside> = {
    schema: LAYOUT, mapping: LAYOUT, structure: says('FinGence could not find a table of transactions in it.', 'Check that this is the full statement or ledger and not a summary page, or try a CSV or Excel export.'),
    header: says('The row of column headings could not be told apart from the transactions.', 'Try an export with one clear row of column headings above the transactions.'),
    role: says('It does not look like a bank statement or a cash ledger that FinGence can read.', 'Check that it lists one account\'s transactions with a date, a description and an amount. Other layouts and languages may not be supported yet.'),
    'role-evidence': says('It does not say whether it is a bank statement or a ledger, or it says both.', 'Use the original file, with its title and column headings.'),
    excluded: says('One line looks like a transaction but does not fit the table, so leaving it out could hide money.', EXPORT),
    lines: says('The transactions do not form one clean table.', EXPORT),
    dates: says('Some dates could not be read, or they are written in more than one way.', 'Use an export that prints full dates, including the year.'),
    period: says('It covers more than one month where only one is allowed.', 'Upload one month at a time.'),
    'date-order': says('Its dates can be read as day first or month first, and nothing in it settles which.', 'Use an export that prints the month as a word, or the year first.'),
    'date-sequence': says('Its transactions are not in date order, which can mean a page or a line was read wrongly.', EXPORT),
    amounts: says('Some amounts could not be read, or a line has money on both sides or on neither.', 'Check those lines in the original. If it is a scan, use the bank\'s own PDF or a clearer one.'),
    balance: says('The running balance does not follow from the transactions, so a figure was changed, is missing or was read wrongly.', 'Check the original with the bank before you use it. If it is a scan, use the bank\'s own PDF.'),
    'number-format': says('Its numbers can be read in two ways, such as 1.234 as one thousand or as one point two.', 'Use an export that prints two decimals or a running balance.'),
    anchor: says('Nothing printed on it confirms the amounts that were read, such as totals or an opening balance, or what is printed disagrees.', 'Include the page with the opening balance and the totals.'),
    direction: says('It does not make clear which amounts are money in and which are money out.', 'Use an export with separate columns for money in and money out, or with a running balance.'),
    ids: says('Some records have the same ID, or an ID that cannot be read.', 'Check for repeated rows in the original, then export it again.'),
    text: says('Some transactions have no description or reference.', 'Use an export that fills in those columns on every row.'),
    scope: says('It does not clearly say whose account it is, which currency it is in, or which period it covers.', 'Include the first page, with the account number, the currency and the statement period.'),
    account: says('It is not clear that this ledger covers one bank or cash account.', 'Export the ledger of one bank or cash account, with the account named at the top.'),
};
const oneOf = (what: 'business' | 'currency') => `Put the rows of each ${what} in a file of their own and process the files one at a time. If the ${what} of a row is wrong, correct it in the original file.`;
/** One row stops the file. A PDF's or a scan's rows were put together by FinGence, so there the number would mislead. */
function rowStops(check: { id: string; row: NonNullable<GateCheck['row']> }, rebuilt: boolean): SetAside {
    const { row } = check;
    const others = row.more ? ` ${row.more} more ${row.more === 1 ? 'row has' : 'rows have'} a problem like it.` : '';
    return says(`${rebuilt ? 'One line' : `Row ${row.line}`} stops it: ${row.problem}.${others}`, check.id === 'balance' && /does not follow/.test(row.problem) ? BY_CHECK.balance.next : check.id === 'scope' ? oneOf(/business ID/.test(row.problem) ? 'business' : 'currency') : rebuilt ? `Check it in the original. ${EXPORT}`
        : row.layout ? `Compare ${row.more ? 'those rows' : 'that row'} with the others in the original file. If ${row.more ? 'they differ from them, correct them' : 'it differs from them, correct it'} and process the file again. If ${row.more ? 'they are' : 'it is'} right, use another export of the file.`
        : `Correct ${row.more ? 'those rows' : 'that row'} in the original file and process it again. Do not delete ${row.more ? 'them' : 'it'}: a missing row can go unnoticed.`);
}
const HISTORY: [RegExp, SetAside][] = [
    [/^History does not agree with/, says('Its transactions do not match the bank statement for the same months.', 'Export the history again from the same account as the statement, covering all of its months, and process again.')],
    [/^History does not cover/, says('It is of another business, or in another currency, than the bank statement.', 'Choose the history of the same account, and process again.')],
    [/^(?:INVALID_ROWS|UNREADABLE)/, says('Some of its rows could not be read, and a bank history is used whole or not at all.', 'Correct those rows or export it again, then process again.')],
    [/^EMPTY/, says('It holds no transactions.', 'Export it again for the months you need, then process again.')],
    [/^TOO_MANY_ROWS/, says('It holds more transactions than FinGence reads in one history.', 'Export fewer months, then process again.')],
];
const CURRENCY: SetAside = { why: 'Everything in it could be read, but it never says which currency it is in.', next: 'Choose the currency, and FinGence checks it again.', asks: 'CURRENCY' };
const BUSY = new Set(['RATE_LIMITED', 'CLIENT_RATE_LIMITED', 'BUDGET_RATE_LIMITED']);

/** Null when the document was accepted. */
export function setAside(d: Pick<ProcessedDocument, 'decision' | 'reason' | 'interpretation'> & Partial<Pick<ProcessedDocument, 'bytes' | 'source'>>): SetAside | null {
    if (d.decision === 'AUTO_ACCEPTED') return null;
    const i = d.interpretation;
    if (i?.needs === 'CURRENCY') return CURRENCY;
    if (i?.error === 'READ_LIMIT') return says('Its layout is new to FinGence, and this run already asked AI about as many files as it can.', 'Process fewer files at once.');
    if (i?.error) return says('Its layout is new to FinGence, and the AI that reads new layouts could not be reached.', BUSY.has(i.error) ? 'Wait a minute, then process it again.' : 'Process it again later, or use a layout FinGence already knows.');
    const check = i?.checks.find(k => !k.passed);
    if (check?.row) return rowStops({ id: check.id, row: check.row }, d.source?.kind === 'PDF_TEXT' || d.source?.kind === 'OCR');
    if (check) return BY_CHECK[check.id as GateId] ?? LAYOUT;
    if (/^(?:Not read|Workbook not read)/.test(d.reason)) return says('FinGence could not read any text or table in this file.', 'Check that it opens and is not locked with a password. If it is a scan, try a clearer one.');
    if (d.bytes === 0) return says('It is empty.', 'Export it again, then process again.');
    if (/^Not a UTF-8 CSV/.test(d.reason)) return says('Its text could not be read, which often means that it was not saved as UTF-8.', 'Save it again as "CSV UTF-8" or as an Excel workbook, and process again.');
    if (/evaluation or ground-truth/.test(d.reason)) return says('It holds columns with the answers of a test set, which are never used as a source.', 'Upload the original document instead.');
    if (/^More than one bank history/.test(d.reason)) return says('There is more than one bank history, and FinGence does not choose between them.', 'Keep the one that covers the most months, and process again.');
    // A bank history is recognised first and compared with the statement after, so its layout is never what was wrong (lib/demo/pipeline.ts).
    const history = HISTORY.find(([reason]) => reason.test(d.reason));
    if (history) return history[1];
    if (/^These monthly figures were not used/.test(d.reason)) return says(d.reason, 'Correct the file, and process it again together with the bank statement and the books.');
    if (/^Larger than/.test(d.reason)) return says('It is too large for FinGence to read.', 'Split it into shorter periods.');
    return says('Its columns are not in a layout FinGence knows, and the AI that reads new layouts is not on here.', 'Use one of the sample layouts, or ask an Admin to turn the AI on.');
}
