/**
 * Deterministic acceptance gates for a model's layout proposal. Every check is recomputed from the
 * ORIGINAL bytes; the model's confidence or rationale is never an input. A proposal is accepted only
 * when all gates pass, and is then materialized into the Phase 1 canonical CSV layout so the rest of
 * the pipeline (normalizer, second parser, matcher, analytics) runs unchanged.
 */
import Papa from 'papaparse';
import { parseProposal, type LayoutProposal } from './contracts';
import { NUMBER_FORMAT_LIST, MALAY_MONTH_NAMES, MONTH_NAMES, SWAPPED, cents, parseAmount, parseDate, type DateFormat } from './formats';
import { cashAccountAgreement, headingAgreement, roleAgreement, signedAgreement, tokenAgreement, type Agreement, type Meaning } from './lexicon';
import type { Table } from './evidence';
import { accountFacts, accountName, printedBalances, type AccountFacts } from './account-facts';
import { COUNTERPARTY_NOT_STATED } from '../poc-anomalies/source';
import { tooManyHeld, type HeldRow } from '../held-back/rows';
import { badRows, followBalance, readRow, RECORD_ID as ID, type BadRow, type Followed, type PrintedBalances, type ReadRow, type RowLayout } from './bad-rows';
export { COUNTERPARTY_NOT_STATED };

/** Every check, in the order they run. Each has a plain explanation in lib/document-ingestion/set-aside.ts. */
export const GATES = ['schema', 'role', 'structure', 'mapping', 'header', 'excluded', 'lines', 'dates', 'period', 'date-order', 'amounts', 'balance', 'number-format', 'date-sequence', 'anchor', 'direction', 'ids', 'text', 'role-evidence', 'scope', 'account'] as const;
export type GateId = typeof GATES[number];
export type GateCheck = { id: string; label: string; passed: boolean; detail: string;
    /** The first row that fails this check and how many others do, when it is single rows and not the layout as a whole. */
    row?: { line: number; problem: string; more: number; /** The row can be right and the reading wrong. */ layout?: true } };
export type FieldMapping = { field: string; column: number; heading: string; agreement: Agreement | null };
export type VerifiedInterpretation = {
    decision: 'AUTO_ACCEPTED' | 'QUARANTINED';
    role: 'BANK_STATEMENT' | 'GENERAL_LEDGER' | null;
    summary: string;
    checks: GateCheck[];
    mapping: FieldMapping[];
    disclosures: string[];
    /** Canonical CSV in the Phase 1 layout, with each canonical row's source line (0-based). */
    canonical: { bytes: Uint8Array; rows: number; lineage: number[]; net: string; period: string; businessId: string;
        /** Rows left out because they cannot be read, each with the row of the file and what is known of it. */
        held: HeldRow[] } | null;
    /** Stable description of the accepted semantics (rationale excluded), hashed into the processing ID. */
    mappingKey: string | null;
    /** The one thing only a person can add: every check passed up to the scope, and the document prints no currency. */
    needs: 'CURRENCY' | null;
    /** What the document prints about its account, for joining separate files; it decides nothing here. Null unless accepted. */
    facts: AccountFacts | null;
};

/** Headings that name a record identifier (not a reference or cheque number, which are separate fields). */
const ID_HEADING = /^\s*(?:(?:txn|transaction|trans|entry|voucher|journal|jv|record|line|posting)(?:\s*(?:id|no\.?|number|#))?|id|id transaksi|no\.?\s*(?:baucar|rekod|transaksi|kemasukan))\s*$/i;
const ACCOUNT_HEADING = /^\s*(account|acct|akaun|gl account|account code|account no\.?|kod akaun)\b/i;
/**
 * Headings of a column with the currency of the amounts, or with the business they belong to, for when the layout does not name that
 * column. "Original Currency" and "Foreign Currency" are about a purchase abroad and not about the amount, so they are not among them.
 */
const CURRENCY_HEADING = /^\s*(?:(transaction|trans\.?|trx|txn|document|doc\.?)\s+|(?:account|acct\.?|a\/c|ledger|posting|statement)\s+)?(?:(?:currency|curr?\.?|ccy)(?:\s+code)?|(?:kod\s+)?mata\s?(?:wang|uang)|währung|devise)\s*$/i;
const BUSINESS_HEADING = /^\s*(?:(?:business|entity)\s+(?:id|code|no\.?)|(?:id|kod)\s+entiti)\s*$/i;
/** The columns with the currency of the amounts. A transaction currency beside a transaction amount belongs to that amount, not to the one that was read. */
const currencyColumns = (header: string[], named: number[]) => {
    const others = header.flatMap((h, i) => named.includes(i) ? [] : [{ i, h }]), itsOwnAmount = others.some(({ h }) => /\b(amount|amt)\b/i.test(h) && /\b(transaction|trans|trx|txn|document|doc|original|orig|foreign|fcy|fx)\b/i.test(h));
    return others.filter(({ h }) => { const m = CURRENCY_HEADING.exec(h); return m && !(m[1] && itsOwnAmount); }).map(({ i }) => i);
};
const TOTAL_LINE = /\b(totals?|jumlah|summe)\b/i;
const OPENING_LINE = /\b(opening|brought forward|b\/f|baki awal|baki dibawa|saldo awal|anfangssaldo|alter saldo)\b/i;
const BALANCE_LINE = /\b(opening|closing|brought forward|carried forward|b\/f|c\/f|baki awal|baki akhir|baki dibawa|saldo awal|saldo akhir|anfangssaldo|endsaldo|alter saldo|neuer saldo)\b/i;
/** Words of a line that sums up, beside TOTAL_LINE and BALANCE_LINE. Only for a line without a date, an ID and a reference. */
const SUM_LINE = /\b(sub-?totals?|sum|net|nett|balance|movement|bersih|baki)\b/i;
/** Words of a dated line that is a note about the document. */
const NOTE_LINE = /\b(end|page|printed|generated|report|statement|penyata|muka|tamat)\b/i;
const csvCell = (v: string) => /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
const csv = (header: string[], rows: Record<string, string>[]) => [header.join(','), ...rows.map(r => header.map(h => csvCell(r[h] ?? '')).join(','))].join('\n') + '\n';
export const CANONICAL_BANK_HEADER = ['BankTransactionID', 'BusinessID', 'BusinessName', 'AccountNumber', 'Currency', 'ValueDate', 'StatementMonth', 'BankReference', 'BankDescription', 'BankDirection', 'BankAmountMYR', 'SignedCashMovementMYR', 'Counterparty', 'SourceTransactionID'];
export const CANONICAL_LEDGER_HEADER = ['LedgerEntryID', 'BusinessID', 'PostingDate', 'CashAccount', 'Currency', 'LedgerReference', 'LedgerMemo', 'Counterparty', 'CashAccountDebitMYR', 'CashAccountCreditMYR', 'SignedCashMovementMYR', 'CategoryLabel'];

const REPRESENTATION_FIELDS = {
    SIGNED_AMOUNT: ['amount'], AMOUNT_AND_DIRECTION: ['amount', 'direction'], SPLIT_IN_OUT: ['moneyIn', 'moneyOut'], DEBIT_CREDIT: ['debit', 'credit'],
} as const;
const MONEY_FIELDS = ['amount', 'direction', 'moneyIn', 'moneyOut', 'debit', 'credit'] as const;

/** Day/month-swapped reading of a numeric date, or null when the format has no such reading. */
function swappedReading(literal: string, format: DateFormat): string | null {
    if (SWAPPED[format]) return parseDate(literal, SWAPPED[format]!);
    const m = format === 'DD-MM-YYYY' ? /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(literal.trim()) : format === 'DD.MM.YYYY' ? /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(literal.trim()) : null;
    return m ? parseDate(`${m[2]}/${m[1]}/${m[3]}`, 'DD/MM/YYYY') : null;
}
/** The side a stated total names, read for whose books these are: a bank's debit is money out, a cash ledger's money in. */
function totalSide(label: string, ledger: boolean): 'IN' | 'OUT' | null {
    const t = label.toLowerCase();
    const inWord = /\b(deposits?|receipts?|money in|inflows?|masuk|terimaan|setoran|gutschriften)\b/.test(t), outWord = /\b(withdrawals?|payments?|money out|outflows?|keluar|pengeluaran|penarikan|lastschriften)\b/.test(t);
    const debit = /\b(debits?|debet|dr|soll)\b/.test(t), credit = /\b(credits?|kredit|cr|haben)\b/.test(t);
    const isIn = inWord || (ledger ? debit : credit), isOut = outWord || (ledger ? credit : debit);
    return isIn === isOut ? null : isIn ? 'IN' : 'OUT';
}
function lineText(table: Table, line: number) { return (table.rows[line] ?? []).join(' '); }
const ISO_CURRENCIES = new Set(Intl.supportedValuesOf('currency'));
export const isCurrency = (code: string) => ISO_CURRENCIES.has(code);
/** Codes that are also words, names or short forms a statement may print in capitals, so they prove nothing. */
const ALSO_WORDS = new Set(['ALL', 'AMD', 'BAM', 'BOB', 'COP', 'CUP', 'GEL', 'MAD', 'MOP', 'PEN', 'RON', 'SOS', 'TOP', 'TRY', 'XXX']);
const CODES = [...ISO_CURRENCIES].filter(c => !ALSO_WORDS.has(c));
/** A bare dollar sign names some dollar, not which one. */
const BARE_DOLLAR = /(?<![\p{L}$])\$/u, DOLLARS = new Set(['USD', 'SGD', 'AUD', 'NZD', 'CAD', 'HKD', 'BND', 'TWD', 'MXN', 'FJD', 'JMD', 'BSD', 'BBD', 'BZD', 'BMD', 'KYD', 'XCD', 'GYD', 'LRD', 'NAD', 'SBD', 'SRD', 'TTD', 'ARS', 'CLP', 'COP', 'UYU', 'DOP', 'CUP']);
/** Markers that name a currency wherever they are printed. */
const CURRENCY_MARKS: [string, RegExp][] = [
    ...CODES.map((c): [string, RegExp] => [c, new RegExp(`(?<![\\p{L}\\p{N}])${c}(?![\\p{L}\\p{N}])`, 'u')]),
    ['MYR', /(?<![\p{L}\p{N}])RM(?!\p{L})/u], ['MYR', /\bringgit\b/i], ['IDR', /(?<![\p{L}\p{N}])Rp(?!\p{L})/u], ['SGD', /(?<!\p{L})S\$/u], ['USD', /(?<!\p{L})US\$/u], ['HKD', /(?<!\p{L})HK\$/u], ['EUR', /€/], ['GBP', /£/], ['INR', /₹/],
];
/** A currency printed by its full name. A fixed list, so every computer reads it alike; "dollar" on its own names none. */
const CURRENCY_NAMES: [string, RegExp][] = [
    ['MYR', /\b(?:malaysian ringgit|ringgit malaysia)\b/i], ['SGD', /\bsingapore dollars?\b/i], ['IDR', /\b(?:indonesian rupiah|rupiah)\b/i], ['BND', /\bbrunei dollars?\b/i], ['USD', /\b(?:us|u\.s\.|united states) dollars?\b/i],
    ['EUR', /\beuros?\b/i], ['GBP', /\b(?:british pounds?|pounds? sterling)\b/i], ['AUD', /\baustralian dollars?\b/i], ['NZD', /\bnew zealand dollars?\b/i], ['CAD', /\bcanadian dollars?\b/i], ['HKD', /\bhong kong dollars?\b/i],
    ['INR', /\bindian rupees?\b/i], ['JPY', /\bjapanese yen\b/i], ['THB', /\bthai baht\b/i], ['PHP', /\bphilippine pesos?\b/i], ['CHF', /\bswiss francs?\b/i],
];
function currencyNamed(literal: string) { const found = CURRENCY_NAMES.filter(([, name]) => name.test(literal)); return found.length === 1 ? found[0][0] : undefined; }
const currenciesIn = (text: string) => [...new Set([...CURRENCY_MARKS, ...CURRENCY_NAMES].filter(([, mark]) => mark.test(text)).map(([code]) => code))];
/** The account number the lines above the table print under an "Account number" label, or null unless there is exactly one. */
const ACCOUNT_NUMBER = /\b(?:account|acct|a\/c|akaun|rekening)\s*(?:number|no\.?|#|nombor|nomor)\s*:?\s*([0-9][0-9-]{4,30}[0-9])(?![\p{L}\p{N}])/giu;
function printedAccountNumber(table: Table, headerLine: number) {
    const found = table.rows.slice(0, headerLine).flatMap((row, line) => [...row.filter(Boolean).join(' ').matchAll(ACCOUNT_NUMBER)].map(m => ({ value: m[1], line })));
    return new Set(found.map(f => f.value)).size === 1 ? found[0] : null;
}
/**
 * An OCR'd currency code with one letter in the wrong case ("UsD"). Tokens are whole words of the complete cited
 * line, never of the model's literal: the line must hold exactly one such code, and the literal must name it.
 */
function ocrCurrencyCode(table: Table, e: { line: number; literal: string } | null | undefined) {
    const literal = e?.literal.trim();
    if (!e || !literal) return null;
    const text = lineText(table, e.line);
    if (!text.toLowerCase().includes(literal.toLowerCase())) return null;
    const codes = [...text.matchAll(/(?<![\p{L}\p{N}])[A-Za-z]{3}(?![\p{L}\p{N}])/gu)].map(m => m[0])
        .filter(t => (t.match(/[a-z]/g)?.length ?? 0) <= 1 && ISO_CURRENCIES.has(t.toUpperCase()));
    if (codes.length !== 1) return null;
    const named = new RegExp(`(?<![\\p{L}\\p{N}])${codes[0]}(?![\\p{L}\\p{N}])`, 'iu').test(literal);
    return named ? { code: codes[0].toUpperCase(), read: codes[0], line: e.line } : null;
}
function periodMentioned(literal: string, period: string) {
    const [y, m] = period.split('-'), text = literal.toLowerCase();
    const names = [MONTH_NAMES[+m - 1], MONTH_NAMES[+m - 1].slice(0, 3), MALAY_MONTH_NAMES[+m - 1]];
    return [period, ...names.flatMap(n => [`${n} ${y}`, `${n}-${y}`]), `/${m}/${y}`, `-${m}-${y}`, `.${m}.${y}`, `${m}/${y}`, `/${+m}/${y}`]
        .some(s => text.includes(s.toLowerCase()));
}

/**
 * Judges a proposal from the document's bytes alone. The file name is deliberately NOT an input: it is metadata
 * anyone can change, so it may guide a model's proposal (it is in the evidence) but never establishes a role.
 */
/**
 * `extracted`: the table was assembled from positioned words (PDF text layer or OCR) and needs its own arithmetic.
 * `scope`: what one document may cover. The Phase 1 pipeline reconciles one month in MYR (the default); the
 * ingestion layer accepts consecutive or gapped months and any currency the document states verbatim (or, when it
 * prints none, the one a person gives: `statedCurrency`).
 */
export type GateOptions = { extracted?: 'PDF_TEXT' | 'OCR'; scope?: { months: 'ONE' | 'MANY'; currencies: readonly string[] | 'ANY' };
    /** The currency a person gave for a document that prints none. Never used when the document states or mentions another. */
    statedCurrency?: string };
const PHASE1_SCOPE: NonNullable<GateOptions['scope']> = { months: 'ONE', currencies: ['MYR'] };
/**
 * The balances a file with bad rows opens and closes with: by its running balance, or by its amounts when every one is known. The
 * amounts at the ends lead there, proven or not: when months are joined, the other month shows whether they were right.
 */
function balanceEnds(rows: ReadRow[], printed: PrintedBalances, running: boolean) {
    const total = (list: ReadRow[]) => list.every(r => r.amount !== null) ? list.reduce((n, r) => n + r.amount!, 0n) : null;
    const plus = (a: bigint | null, b: bigint | null) => a === null || b === null ? null : a + b;
    if (!running) return { opening: printed.opening, closing: plus(printed.opening, total(rows)), running };
    const first = rows.findIndex(r => r.balance !== null), last = rows.findLastIndex(r => r.balance !== null), before = total(rows.slice(0, first + 1));
    return { opening: plus(rows[first]?.balance ?? null, before === null ? null : -before), closing: plus(rows[last]?.balance ?? null, total(rows.slice(last + 1))), running };
}

export function verifyProposal(table: Table, raw: unknown, options: GateOptions = {}): VerifiedInterpretation {
    const scopeRule = options.scope ?? PHASE1_SCOPE;
    const checks: GateCheck[] = [], disclosures: string[] = [], mapping: FieldMapping[] = [];
    /** Rows that do not follow the layout, while they are few enough to be the rows' fault. */
    let few: BadRow[] = [];
    const named = (rows: BadRow[]): NonNullable<GateCheck['row']> => ({ line: rows[0].line, problem: rows[0].problem, more: rows.length - 1, ...(rows.some(r => r.layout) ? { layout: true as const } : {}) });
    const result = (summary: string): VerifiedInterpretation => {
        const failed = checks.find(k => !k.passed), rows = few.filter(r => r.check === failed?.id);
        if (failed && rows.length) failed.row ??= named(rows);
        return { decision: 'QUARANTINED', role: null, summary, checks, mapping, disclosures, canonical: null, mappingKey: null, needs: null, facts: null };
    };
    const gate = (id: string, label: string, passed: boolean, detail: string) => { checks.push({ id, label, passed, detail }); return passed; };

    const parsed = parseProposal(raw);
    gate('schema', 'Proposal matches the strict interpretation schema', parsed.success, parsed.success ? (parsed.version === 'v2' ? 'Valid' : 'Valid (legacy v1 layout)') : parsed.issues.join('; '));
    if (!parsed.success) return result('The model response was not a valid interpretation proposal.');
    const p: LayoutProposal = parsed.data, c = p.columns, ledger = p.role === 'GENERAL_LEDGER';
    if (!gate('role', 'Document is a supported bank statement or cash-account ledger', p.role !== 'UNSUPPORTED', p.role === 'UNSUPPORTED' ? `The model abstained: ${p.unresolved.join('; ') || p.rationale || 'unsupported document'}` : p.role)) return result('The model reported that this is not a supported financial document.');

    // 1. Table structure.
    const header = table.rows[p.headerLine] ?? [], width = header.length;
    if (!gate('structure', 'Header row exists with at least three named columns', width >= 3 && header.filter(Boolean).length >= 3, `Line ${p.headerLine + 1}: ${header.slice(0, 8).join(' | ') || 'missing'}`)) return result('The proposed header row is not a table header.');
    for (const [field, column] of Object.entries(c)) if (column !== null) mapping.push({ field, column, heading: header[column] ?? '(out of range)', agreement: null });

    // 2. Mapping integrity for the declared role and representation.
    const allowed = ledger ? ['SIGNED_AMOUNT', 'AMOUNT_AND_DIRECTION', 'DEBIT_CREDIT'] : ['SIGNED_AMOUNT', 'AMOUNT_AND_DIRECTION', 'SPLIT_IN_OUT'];
    const rep = p.representation, repFields: readonly string[] = rep ? REPRESENTATION_FIELDS[rep] : [];
    const required = ['date', 'description', ...repFields] as (keyof typeof c)[];
    const missing = required.filter(f => c[f] === null);
    const stray = MONEY_FIELDS.filter(f => c[f] !== null && !repFields.includes(f));
    const indices = mapping.map(m => m.column), outOfRange = indices.filter(i => i >= width), duplicate = indices.filter((v, i) => indices.indexOf(v) !== i);
    const integrity = !!rep && allowed.includes(rep) && !missing.length && !stray.length && !outOfRange.length && !duplicate.length && !!p.dateFormat && !!p.numberFormat;
    if (!gate('mapping', 'Required fields mapped to distinct existing columns', integrity, integrity ? `${mapping.length} fields mapped; ${rep}`
        : [!rep || !allowed.includes(rep) ? `representation ${rep ?? 'missing'} not valid for ${p.role}` : '', missing.length ? `missing ${missing.join(', ')}` : '', stray.length ? `conflicting ${stray.join(', ')}` : '', outOfRange.length ? 'column out of range' : '', duplicate.length ? 'one column used twice' : '', !p.dateFormat || !p.numberFormat ? 'date or number format unresolved' : ''].filter(Boolean).join('; '))) return result('The proposed mapping is incomplete or inconsistent.');
    const dateFormat = p.dateFormat!, numberFormat = p.numberFormat!;
    // The header must be headings, not a transaction, and no transaction may sit above it (it would be silently dropped).
    const looksLikeTransaction = (row: string[]) => row.length === width && !!parseDate((row[c.date!] ?? '').trim(), dateFormat);
    const headerIsData = looksLikeTransaction(header) || repFields.some(f => f !== 'direction' && typeof parseAmount((header[c[f as keyof typeof c]!] ?? ''), numberFormat) === 'bigint');
    const dataAbove = table.rows.slice(0, p.headerLine).findIndex(looksLikeTransaction);
    if (!gate('header', 'Header row holds headings and no transaction lies above it', !headerIsData && dataAbove < 0, headerIsData ? `Line ${p.headerLine + 1} is a transaction row, not headings` : dataAbove >= 0 ? `Line ${dataAbove + 1} above the header is a transaction` : `Line ${p.headerLine + 1}`)) return result('The proposed header row is not the table header.');

    // 3. Transaction lines: equal-width rows with a date; balance-only lines at the edges are excluded and disclosed.
    const cell = (row: string[], f: keyof typeof c) => c[f] === null ? '' : (row[c[f]!] ?? '').trim();
    const candidates = table.rows.map((row, line) => ({ row, line })).slice(p.headerLine + 1).filter(({ row }) => row.some(Boolean));
    // A totals or balance-forward line ("Total withdrawals", "Jumlah", "Balance carried forward") whose date cell holds no
    // date is not a transaction, wherever it sits; it is excluded and disclosed. A line WITH a valid date never is.
    const footerLike = (row: string[]) => !parseDate(cell(row, 'date'), dateFormat) && (TOTAL_LINE.test(row.join(' ')) || BALANCE_LINE.test(row.join(' ')));
    const isTxn = ({ row }: { row: string[] }) => row.length === width && !!cell(row, 'date') && !footerLike(row) && !(repFields.every(f => !cell(row, f as keyof typeof c)) && BALANCE_LINE.test(cell(row, 'description')));
    const first = candidates.findIndex(isTxn), last = candidates.findLastIndex(isTxn);
    const inside = first < 0 ? [] : candidates.slice(first, last + 1);
    const forwarded = inside.filter(r => !isTxn(r) && footerLike(r.row));
    const layout: RowLayout = { columns: c, width, ledger, dateFormat, numberFormat, representation: rep!, inflow: p.directionTokens.inflow.map(t => t.trim().toUpperCase()), outflow: p.directionTokens.outflow.map(t => t.trim().toUpperCase()) };
    // A bad row is left out only when no format FinGence knows reads it: otherwise the layout may be wrong. With a running balance the
    // file itself proves the rest and what is missing; without one, what is missing stays unknown. A PDF's or a scan's rows were put
    // together here, so there it never is.
    const mayHold = !options.extracted;
    const txns = inside.filter(isTxn).map(r => readRow(r, layout).amount ?? 0n), sums = [txns.filter(a => a > 0n), txns.filter(a => a < 0n), txns].map(s => s.reduce((a, b) => a + b, 0n)).map(s => s < 0n ? -s : s);
    /**
     * The first or last transaction that lost its date or some cells is no title or footer. One that shows an ID or reference as
     * long as the others is known by it; where the others show one, a word and a number alone are no transaction. Another one without a date is a transaction when it shows money, unless its words or its
     * amount say it is a sum. One cut down to its date is one too, unless it reads as a note, stands apart, or the balances already meet
     * (`settled`).
     */
    const damaged = ({ row, line }: { row: string[]; line: number }) => {
        const keys = (['recordId', 'reference'] as const).filter(f => cell(row, f)), own = keys.some(f => ofKind(f, cell(row, f)));
        if (footerLike(row)) return false;
        const full = row.filter(Boolean).length;
        const sides = repFields.filter(f => f !== 'direction').map(f => cell(row, f as keyof typeof c));
        if (row.length === width) return !cell(row, 'date') && (own || sides.some(v => /\d/.test(v)) && (!keyed || full > 2 && !settled(line)) && (full > 3 || !SUM_LINE.test(row.join(' '))) && !sides.some(v => { const a = parseAmount(v, numberFormat); return typeof a === 'bigint' && sums.includes(a < 0n ? -a : a); }));
        if (BALANCE_LINE.test(row.join(' '))) return false;
        const money = row.some((v, i) => i !== c.date && /\d/.test(v) && typeof parseAmount(v, numberFormat) === 'bigint');
        return parseDate(cell(row, 'date'), dateFormat) ? money || own || !keys.length && !NOTE_LINE.test(row.join(' ')) && !settled(line) && !apart(line) : own;
    };
    /** Set apart from the table by more empty lines than its rows are: a print date, or a note. */
    const gaps = Math.max(1, ...inside.slice(1).map((r, i) => r.line - inside[i].line)), apart = (line: number) => (line < candidates[from].line ? candidates[from].line - line : line - candidates[to].line) > gaps;
    const keysOf = (f: 'recordId' | 'reference') => inside.filter(isTxn).map(r => cell(r.row, f)).filter(Boolean), seen = { recordId: keysOf('recordId'), reference: keysOf('reference') }, keyed = seen.recordId.length + seen.reference.length > 0;
    /** Written like the IDs or references of the other rows: about as long, without small letters or spaces, and a number only where they are. */
    const isNumber = (v: string) => typeof parseAmount(v, numberFormat) === 'bigint';
    const ofKind = (f: 'recordId' | 'reference', v: string) => /^[^\sa-z]+$/.test(v) && seen[f].some(k => Math.abs(k.length - v.length) <= 1 && isNumber(k) === isNumber(v));
    /** At each end by its own printed balance: nothing can have moved between it and the first or last whole row. */
    const met = { opening: false, closing: false }, settled = (line: number) => line < inside[0].line ? met.opening : met.closing;
    let from = first, to = last;
    if (mayHold && first >= 0) {
        const edges = printedBalances([...table.rows.slice(0, p.headerLine), ...[...candidates.slice(0, first), ...candidates.slice(last + 1)].map(r => r.row)], numberFormat), [one, end] = [readRow(candidates[first], layout), readRow(candidates[last], layout)];
        met.opening = edges.opening !== null && one.balance !== null && one.amount !== null && one.balance - one.amount === edges.opening;
        met.closing = edges.closing !== null && end.balance === edges.closing;
        while (from > 0 && damaged(candidates[from - 1])) from--;
        while (to < candidates.length - 1 && damaged(candidates[to + 1])) to++;
    }
    const region = first < 0 ? [] : candidates.slice(from, to + 1).filter(r => !forwarded.includes(r));
    const below = first < 0 ? [] : candidates.slice(to + 1).map(r => r.row), stated = printedBalances([...table.rows.slice(0, p.headerLine), ...(first < 0 ? [] : candidates.slice(0, from).map(r => r.row)), ...below], numberFormat);
    const ends = { ...stated, closingBelow: printedBalances(below, numberFormat).closing !== null };
    few = badRows(region, layout, ends.opening);
    // A bad row must belong to the same account, business and currency as the others, as far as it says so.
    const inCurrency = currencyColumns(header, indices), byBusiness = header.flatMap((h, i) => !indices.includes(i) && BUSINESS_HEADING.test(h) ? [i] : []);
    const scopeColumns = [...[c.currency, c.businessId, c.businessName, c.account].filter((i): i is number => i !== null), ...inCurrency, ...byBusiness, ...header.flatMap((h, i) => !indices.includes(i) && ledger && ACCOUNT_HEADING.test(h) ? [i] : [])];
    const scopes = scopeColumns.map(i => new Set(region.filter(r => r.row.length === width).map(r => r.row[i].trim()).filter(Boolean))), currencies = scopes.flatMap(s => [...s]).filter(isCurrency);
    // In a row whose cells have shifted, a currency code can still be recognised.
    const oneScope = scopes.every(s => s.size <= 1) && (!currencies.length || region.every(r => r.row.length === width || r.row.every(v => !isCurrency(v.trim()) || currencies.includes(v.trim()))));
    // A file that ends inside its last row can have been cut off there, unless the closing balance is printed and followBalance reaches it.
    const cutOff = !!region.length && region.at(-1)!.row.length < width && !below.length && (c.balance === null || ends.closing === null);
    const hold = mayHold && few.length > 0 && !tooManyHeld(few.length, region.length) && !few.some(r => r.layout) && oneScope && !cutOff, heldLines = new Set(hold ? few.map(r => r.line - 1) : []);
    if (tooManyHeld(few.length, region.length)) few = [];
    const body = hold ? region.filter(r => !heldLines.has(r.line)) : inside.filter(r => !forwarded.includes(r));
    if (forwarded.length) disclosures.push(`${forwarded.length} balance or total line${forwarded.length === 1 ? '' : 's'} between transactions excluded: ${forwarded.slice(0, 2).map(r => `line ${r.line + 1} "${r.row.filter(Boolean).join(' ').slice(0, 50)}"`).join('; ')}`);
    const interleaved = body.filter(r => !isTxn(r));
    const excluded = hold ? [...candidates.slice(0, from), ...candidates.slice(to + 1)] : [...candidates.slice(0, Math.max(first, 0)), ...(first < 0 ? [] : candidates.slice(last + 1))];
    if (excluded.length) disclosures.push(`${excluded.length} non-transaction line${excluded.length === 1 ? '' : 's'} excluded: ${excluded.slice(0, 3).map(r => `line ${r.line + 1} "${r.row.filter(Boolean).join(' ').slice(0, 50)}"`).join('; ')}`);
    // An excluded line carrying both a date and an amount may be a malformed transaction: never drop it silently.
    // So may the line right before the first row or after the last one, when all it lost is its date.
    const lost = options.extracted || hold || first < 0 ? undefined : [candidates[first - 1], candidates[last + 1]].find(r => r && damaged(r));
    const suspicious = lost ?? excluded.find(({ row }) => row.some(v => parseDate(v, dateFormat)) && row.some(v => /\d/.test(v) && typeof parseAmount(v, numberFormat) === 'bigint' && !parseDate(v, dateFormat)) && !BALANCE_LINE.test(row.join(' ')));
    if (!gate('excluded', 'No transaction-like line is excluded', !suspicious, suspicious ? `line ${suspicious.line + 1} has ${lost ? 'an amount but no whole transaction around it' : 'a date and an amount but does not fit the table'}` : `${excluded.length} non-transaction lines`)) {
        const [fault] = lost ? badRows([lost], layout) : [];
        if (fault) checks.at(-1)!.row = named([fault]);
        return result('A line that looks like a transaction does not fit the table.');
    }
    if (!gate('lines', 'Transaction lines form one contiguous table', body.length > 0 && !interleaved.length && body.length <= 5000, body.length ? `${body.length} transaction lines${interleaved.length ? `; ${interleaved.length} interleaved non-transaction lines (first: line ${interleaved[0].line + 1})` : ''}${excluded.length ? `; ${excluded.length} header/footer lines excluded` : ''}` : 'No dated rows under the header')) return result('Transaction lines could not be isolated.');

    // 4. Dates: every value parses, one month, and the alternative day/month reading is refuted.
    const dates = body.map(r => parseDate(cell(r.row, 'date'), dateFormat));
    const badDate = dates.findIndex(d => d === null);
    if (!gate('dates', `Every date parses as ${dateFormat}`, badDate < 0, badDate < 0 ? `${dates.length} dates` : `line ${body[badDate].line + 1}: "${cell(body[badDate].row, 'date')}"`)) return result('Dates do not follow the proposed format.');
    const months = [...new Set(dates.map(d => d!.slice(0, 7)))].sort();
    const many = scopeRule.months === 'MANY';
    if (!gate('period', many ? 'Transactions fall within the stated months' : 'All transactions fall within one month', many || months.length === 1, months.length > 3 ? `${months.length} months, ${months[0]} to ${months.at(-1)}` : months.join(', '))) return result('The document spans more than one month.');
    // One month keeps its YYYY-MM identity (and the Phase 1 processing IDs); several months are named by their range.
    const period = months.length === 1 ? months[0] : `${months[0]}/${months.at(-1)}`;
    const alternative = body.map(r => swappedReading(cell(r.row, 'date'), dateFormat));
    const alternativeViable = alternative.every(Boolean) && alternative.some((d, i) => d !== dates[i]);
    const alternativeMonths = new Set(alternative.map(d => d?.slice(0, 7)));
    const ordered = (ds: (string | null)[]) => ds.every((d, i) => i === 0 || d! >= ds[i - 1]!);
    // Several months: the swapped reading is refuted when it breaks the statement's date order and the declared one keeps it.
    const refuted = !alternativeViable || (many ? ordered(dates) && !ordered(alternative) : alternativeMonths.size > 1);
    if (!gate('date-order', 'Day/month order is unambiguous', refuted, !alternativeViable ? 'The swapped day/month reading is invalid for at least one date' : refuted ? (many ? 'The swapped reading would put the transactions out of date order' : `The swapped reading would span ${alternativeMonths.size} months, which a one-month statement cannot`) : many ? 'Both readings keep the transactions in date order' : 'Both readings are valid one-month statements')) return result('The date order is ambiguous.');

    // 5. Amounts and direction under the declared representation.
    const tokens = { inflow: p.directionTokens.inflow.map(t => t.trim().toUpperCase()), outflow: p.directionTokens.outflow.map(t => t.trim().toUpperCase()) };
    const signed: bigint[] = [], problems: string[] = [], zeroLines: number[] = [];
    for (const { row, line } of body) {
        const value = (f: keyof typeof c) => parseAmount(cell(row, f), numberFormat);
        if (rep === 'SIGNED_AMOUNT') {
            const a = value('amount');
            if (a === null || a === undefined) problems.push(`line ${line + 1}: amount "${cell(row, 'amount')}"`); else signed.push(a);
        } else if (rep === 'AMOUNT_AND_DIRECTION') {
            const a = value('amount'), t = cell(row, 'direction').toUpperCase();
            if (a === null || a === undefined || a < 0n) problems.push(`line ${line + 1}: amount "${cell(row, 'amount')}"`);
            else if (tokens.inflow.includes(t)) signed.push(a); else if (tokens.outflow.includes(t)) signed.push(-a);
            else problems.push(`line ${line + 1}: direction "${cell(row, 'direction')}" not covered by the proposed tokens`);
        } else {
            const [inField, outField] = rep === 'SPLIT_IN_OUT' ? ['moneyIn', 'moneyOut'] as const : ['debit', 'credit'] as const;
            const a = value(inField), b = value(outField);
            const one = (a !== undefined && a !== 0n) !== (b !== undefined && b !== 0n);
            // A line with neither side (a failed or reversed instruction printed for the record) moves no cash; it is
            // admitted only when a running balance exists, whose unchanged value the balance gate then has to confirm.
            // Before the first row, only the printed opening balance can say so: where it differs, the amount is missing.
            const moved = line === region[0].line && ends.opening !== null && value('balance') !== ends.opening;
            const none = a === undefined && b === undefined && c.balance !== null && !!cell(row, 'balance') && !moved;
            if (a === null || b === null || (a ?? 0n) < 0n || (b ?? 0n) < 0n || (!one && !none)) problems.push(`line ${line + 1}: "${cell(row, inField)}" / "${cell(row, outField)}" ${one ? 'not valid amounts' : 'must have exactly one non-zero side'}`);
            else { signed.push((a ?? 0n) - (b ?? 0n)); if (none) zeroLines.push(line + 1); }
        }
    }
    if (zeroLines.length) disclosures.push(`${zeroLines.length} line${zeroLines.length === 1 ? '' : 's'} with no amount on either side read as no cash movement, confirmed by the running balance (line ${zeroLines.slice(0, 3).join(', ')}).`);
    const overlap = tokens.inflow.filter(t => tokens.outflow.includes(t));
    if (!gate('amounts', `Every amount parses as ${numberFormat} under ${rep}`, !problems.length && !overlap.length, problems.length ? `${problems.length} problem${problems.length === 1 ? '' : 's'}; ${problems.slice(0, 2).join('; ')}` : overlap.length ? `token ${overlap[0]} is both inflow and outflow` : `${signed.length} amounts, exact cents`)) return result('Amounts do not follow the proposed representation.');
    const moneyLiterals = body.flatMap(({ row }) => [...repFields.filter(f => f !== 'direction'), ...(c.balance !== null ? ['balance'] : [])].map(f => cell(row, f as keyof typeof c)).filter(Boolean));
    const ambiguousFormats = NUMBER_FORMAT_LIST.filter(f => f !== numberFormat && moneyLiterals.every(v => typeof parseAmount(v, f) === 'bigint') && moneyLiterals.some(v => parseAmount(v, f) !== parseAmount(v, numberFormat)));

    // 6. Running balance: an independent arithmetic witness for amounts and direction.
    let balanceStatus: 'ABSENT' | 'PASSED' | 'FAILED' = 'ABSENT', balanceDetail = 'No balance column';
    let balances: (bigint | null | undefined)[] = [], followed: Followed | null = null;
    const amounts = new Map(body.map((r, i) => [r.line, signed[i]]));
    /** Every row in the order of the file, the bad ones with what can still be read of them. */
    const sequence = hold ? region.map(r => { const read: ReadRow = readRow(r, layout), own = amounts.get(r.line); return { ...read, amount: own ?? read.amount, held: own === undefined }; }) : [];
    if (c.balance !== null) {
        balances = body.map(r => parseAmount(cell(r.row, 'balance'), numberFormat));
        const steps = balances.slice(1).map((b, i) => typeof b === 'bigint' && typeof balances[i] === 'bigint' ? b - balances[i]! === signed[i + 1] : false);
        const failedStep = steps.indexOf(false);
        if (hold) followed = followBalance(sequence, ends);
        balanceStatus = balances.length >= 3 && (followed ? followed.broken === null : failedStep < 0) ? 'PASSED' : 'FAILED';
        balanceDetail = failedStep < 0 ? `${steps.length} of ${steps.length} consecutive balance changes equal the signed amounts` : `line ${body[failedStep + 1].line + 1}: balance change ≠ signed amount (${steps.filter(Boolean).length} of ${steps.length} agree)`;
        if (followed) balanceDetail = followed.broken === null ? `${followed.steps} balance changes agree with the signed amounts, over the ${few.length === 1 ? 'row' : 'rows'} held back too` : `line ${followed.broken}: balance change ≠ signed amounts (${followed.steps - followed.wrong} of ${followed.steps} agree)`;
        gate('balance', 'Running balance agrees with every signed amount', balanceStatus === 'PASSED', balanceDetail);
        if (balanceStatus === 'FAILED') {
            // One wrong balance fails the step into it and the step out of it: steps that fail in a row are one place.
            const places = followed ? followed.places : steps.filter((s, i) => !s && steps[i - 1] !== false).length;
            const wrong = followed ? followed.wrong : steps.filter(s => !s).length, line = followed ? followed.broken : failedStep >= 0 ? body[failedStep + 1].line + 1 : null;
            // A balance that cannot be read breaks the step after it too, so its own row is named.
            const unread = few.filter(r => body.some((b, i) => b.line + 1 === r.line && typeof balances[i] !== 'bigint'));
            if (unread.length) checks.at(-1)!.row = named(unread);
            else if (line !== null && !tooManyHeld(wrong, followed ? followed.steps : steps.length)) checks.at(-1)!.row = { line, problem: 'the running balance does not follow from the row above', more: places - 1 };
            return result('The running balance contradicts the proposed amounts or directions.');
        }
        const m = mapping.find(x => x.field === 'balance'); if (m) m.agreement = headingAgreement(m.heading, 'BALANCE');
    }
    if (!gate('number-format', 'Number format is unambiguous', !ambiguousFormats.length || balanceStatus === 'PASSED', ambiguousFormats.length ? `${ambiguousFormats.join(', ')} would also read every amount${balanceStatus === 'PASSED' ? '; resolved by the running balance' : ''}` : 'No other format reads these amounts')) return result('The number format is ambiguous.');

    // 6b. A table read from a PDF's text layer or by OCR was assembled from positioned words, and OCR can misread a
    // digit: it needs its own arithmetic witness (the running balance, or the totals the document states), and its
    // transactions must be in date order. A stated total that disagrees always fails.
    if (options.extracted) {
        const back = dates.findIndex((d, i) => i > 0 && d! < dates[i - 1]!);
        if (!gate('date-sequence', 'Transactions are in date order', back < 0, back < 0 ? `${dates.length} dates in order` : `line ${body[back].line + 1} is dated before the line above it`)) return result('The extracted transactions are not in date order.');
        const inflow = signed.filter(v => v > 0n).reduce((a, b) => a + b, 0n), outflow = signed.filter(v => v < 0n).reduce((a, b) => a - b, 0n);
        const totalLines = excluded.filter(({ row }) => TOTAL_LINE.test(row.join(' ')) && !BALANCE_LINE.test(row.join(' ')));
        // Each stated total is bound to the side it states: by its label read for this document's role (a bank's
        // debit is money out, a cash ledger's debit is money in), or, when the label names no side ("Total"), by the
        // mapped money column it sits under. The label decides when both are present: a printed footer's figure can
        // land under any column ("Total withdrawals" under Credit when credit is printed first). A total compared only
        // with the side it names cannot be satisfied by swapped debits and credits.
        const [inColumn, outColumn] = rep === 'SPLIT_IN_OUT' ? [c.moneyIn, c.moneyOut] : rep === 'DEBIT_CREDIT' ? [c.debit, c.credit] : [null, null];
        const stated = totalLines.flatMap(({ row }) => {
            const label = totalSide(row.filter(v => typeof parseAmount(v.trim(), numberFormat) !== 'bigint').join(' '), ledger);
            return row.flatMap((v, i) => {
                const a = parseAmount(v.trim(), numberFormat);
                if (typeof a !== 'bigint') return [];
                const side = label ?? (row.length === width && i === inColumn ? 'IN' as const : row.length === width && i === outColumn ? 'OUT' as const : null);
                return [{ side, value: a < 0n ? -a : a }];
            });
        });
        const expected = (side: 'IN' | 'OUT') => side === 'IN' ? inflow : outflow;
        const contradicts = stated.filter(t => t.side && t.value !== expected(t.side));
        const confirms = (side: 'IN' | 'OUT') => stated.some(t => t.side === side && t.value === expected(side));
        const pool = stated.map(t => t.value);
        const totals = !totalLines.length ? 'ABSENT'
            : contradicts.length || !pool.includes(inflow) || !pool.includes(outflow) ? 'FAILED'
                : confirms('IN') && confirms('OUT') ? 'PASSED' : 'UNBOUND';
        // The running balance confirms every amount but the first (it compares consecutive balances); the first is
        // confirmed by an opening balance the document states, or by its stated totals.
        const openings = [...table.rows.slice(0, p.headerLine), ...candidates.slice(0, Math.max(first, 0)).map(r => r.row)]
            .filter(row => OPENING_LINE.test(row.join(' '))).flatMap(row => row.map(v => parseAmount(v.trim(), numberFormat)).filter((v): v is bigint => typeof v === 'bigint'));
        const firstConfirmed = balanceStatus === 'PASSED' && typeof balances[0] === 'bigint' && openings.some(o => o + signed[0] === balances[0]);
        const show = (v: bigint) => cents(v);
        const anchored = totals !== 'FAILED' && (totals === 'PASSED' || firstConfirmed);
        const sideName = (t: { side: 'IN' | 'OUT' | null }) => t.side === 'IN' ? 'money in' : 'money out';
        if (!gate('anchor', `Amounts read by ${options.extracted === 'OCR' ? 'OCR' : 'PDF text extraction'} are confirmed arithmetically`, anchored,
            totals === 'FAILED' ? (contradicts.length ? `stated ${contradicts.map(t => `${sideName(t)} ${show(t.value)}`).join(', ')} contradicts computed money in ${show(inflow)} and money out ${show(outflow)}` : `stated totals (${pool.map(show).join(', ') || 'none readable'}) do not equal money in ${show(inflow)} and money out ${show(outflow)}`)
                : totals === 'PASSED' ? `stated totals equal money in ${show(inflow)} and money out ${show(outflow)}${balanceStatus === 'PASSED' ? '; running balance also agrees' : ''}`
                    : firstConfirmed ? `running balance agrees with every amount, from the stated opening balance${totals === 'UNBOUND' ? '; stated totals do not name their sides' : ''}`
                        : balanceStatus === 'PASSED' ? 'running balance agrees from the second transaction, but no opening balance or stated totals confirm the first amount'
                            : totals === 'UNBOUND' ? 'stated totals do not name which side they total, and there is no running balance' : 'no running balance and no stated totals: amounts cannot be confirmed')) return result('Extracted amounts could not be confirmed by the document\'s own arithmetic.');
    }

    // 7. Sign confirmation: heading/token vocabulary or the running balance must confirm direction; contradictions always fail.
    const meanings: [keyof typeof c, Meaning][] = rep === 'SPLIT_IN_OUT' ? [['moneyIn', 'IN'], ['moneyOut', 'OUT']] : rep === 'DEBIT_CREDIT' ? [['debit', 'DEBIT'], ['credit', 'CREDIT']] : [];
    const agreements: Agreement[] = [];
    for (const [field, meaning] of meanings) { const m = mapping.find(x => x.field === field)!; m.agreement = headingAgreement(m.heading, meaning); agreements.push(m.agreement); }
    if (rep === 'AMOUNT_AND_DIRECTION') {
        const t = [tokenAgreement(tokens.inflow, 'IN', ledger), tokenAgreement(tokens.outflow, 'OUT', ledger)];
        agreements.push(...t);
        const m = mapping.find(x => x.field === 'direction')!; m.agreement = t.every(a => a === 'AGREES') ? 'AGREES' : t.includes('CONTRADICTS') ? 'CONTRADICTS' : 'OPAQUE';
    }
    // A signed column's convention (+ = cash in) is not assumed: card-style exports print withdrawals as positive.
    if (rep === 'SIGNED_AMOUNT') { const m = mapping.find(x => x.field === 'amount')!; m.agreement = signedAgreement(m.heading); agreements.push(m.agreement); }
    const contradiction = agreements.includes('CONTRADICTS'), vocabulary = agreements.length > 0 && agreements.every(a => a === 'AGREES');
    const signed_ok = !contradiction && (vocabulary || balanceStatus === 'PASSED');
    if (!gate('direction', 'Cash direction independently confirmed', signed_ok,
        contradiction ? `A heading or token names the opposite side${balanceStatus === 'PASSED' ? ' although the running balance agrees: the document is internally inconsistent' : ''}`
            : vocabulary ? `Headings/tokens agree${balanceStatus === 'PASSED' ? ' and the running balance agrees' : ''}` : balanceStatus === 'PASSED' ? 'Opaque headings; confirmed by the running balance'
                : rep === 'SIGNED_AMOUNT' ? 'The heading does not state which sign is cash in, and there is no running balance' : 'Opaque headings and no running balance: direction cannot be confirmed')) return result('Cash direction could not be confirmed independently.');

    // 8. Identity and text fields. Record identity must not depend on whether the model noticed the ID column: an
    // unmapped column whose heading names an identifier and whose every value is a unique identifier is adopted, so
    // reprocessing the same document gives the same canonical rows (and processing ID) whichever proposal was made.
    const columnValues = (i: number) => body.map(r => (r.row[i] ?? '').trim());
    const evidentIds = c.recordId !== null ? [] : header.map((h, i) => i).filter(i => !indices.includes(i) && ID_HEADING.test(header[i] ?? ''))
        .filter(i => { const v = columnValues(i); return v.every(x => ID.test(x)) && new Set(v).size === v.length; });
    const recordId = c.recordId ?? (evidentIds.length === 1 ? evidentIds[0] : null);
    if (c.recordId === null && recordId !== null) {
        mapping.push({ field: 'recordId', column: recordId, heading: header[recordId], agreement: null });
        disclosures.push(`Record ID column "${header[recordId]}" was not in the proposal; adopted because its heading names an identifier and all ${body.length} values are unique.`);
    }
    const ids = recordId !== null ? columnValues(recordId) : body.map(r => `L${r.line + 1}`);
    if (recordId === null) disclosures.push(evidentIds.length > 1 ? `${evidentIds.length} columns could be the record ID (${evidentIds.map(i => `"${header[i]}"`).join(', ')}); IDs are derived from source line numbers (L<line>).` : 'No record ID column; IDs are derived from source line numbers (L<line>).');
    if (!gate('ids', 'Record identifiers are present and unique', ids.every(i => ID.test(i)) && new Set(ids).size === ids.length, recordId === null ? `${ids.length} line-derived IDs` : `${new Set(ids).size} unique of ${ids.length}${c.recordId === null ? ` in adopted column "${header[recordId]}"` : ''}`)) return result('Record identifiers are missing or duplicated.');
    const references = body.map(r => cell(r.row, 'reference')), descriptions = body.map(r => cell(r.row, 'description'));
    // A mapped bank reference column must be filled on every line; a statement without one keeps empty references.
    const textOk = ledger ? references.every(v => v.length <= 64) && descriptions.every(v => v.length <= 300) : references.every(v => (c.reference === null || v) && v.length <= 64) && descriptions.every(v => v && v.length <= 300);
    if (!gate('text', 'References and descriptions are usable', textOk, `${references.filter(Boolean).length} references, ${descriptions.filter(Boolean).length} descriptions`)) return result('References or descriptions are missing.');
    const counterparties = body.map(r => cell(r.row, 'counterparty').slice(0, 120));
    const notStated = counterparties.filter(v => !v).length;
    if (notStated) disclosures.push(`${notStated} rows have no counterparty; recorded as "${COUNTERPARTY_NOT_STATED}".`);

    // 9. Role: whose books these are decides what Debit/Credit and DR/CR mean, so the document's own content
    // (preamble and headings, never transaction cells or the file name) must say so.
    const preamble = table.rows.slice(0, p.headerLine).map(r => r.join(' ')).join(' \n ');
    const roleText = [preamble, header.join(' ')].join(' \n ');
    const roleSeen = roleAgreement(roleText, p.role as 'BANK_STATEMENT' | 'GENERAL_LEDGER');
    if (!gate('role-evidence', `The document itself reads as a ${ledger ? 'ledger' : 'bank statement'}`, roleSeen === 'AGREES',
        roleSeen === 'AGREES' ? 'Title or headings agree' : roleSeen === 'CONTRADICTS' ? `The document reads as a ${ledger ? 'bank statement' : 'ledger'}` : 'Title and headings do not say, or say both')) return result('The document does not confirm the proposed role.');

    // 10. Scope: every value comes from a column with one value, or a literal found verbatim on the cited line.
    const fromColumn = (f: keyof typeof c) => { if (c[f] === null) return null; const values = [...new Set(body.map(r => cell(r.row, f)))]; return values.length === 1 && values[0] ? values[0] : undefined; };
    const fromEvidence = (e: LayoutProposal['scope']['businessId']) => e && lineText(table, e.line).includes(e.literal) ? e.literal.trim() : e ? undefined : null;
    const scopeValue = (f: 'businessId' | 'businessName' | 'currency') => { const col = fromColumn(f); return col !== null ? col : fromEvidence(p.scope[f]); };
    const statedId = scopeValue('businessId'), currencyLiteral = scopeValue('currency'), businessName = scopeValue('businessName');
    // An ID the model left out does not depend on it noticing: the one account number printed above the table stands in.
    const accountNumber = statedId === null ? printedAccountNumber(table, p.headerLine) : null, businessId = statedId === null ? accountNumber?.value ?? null : statedId;
    if (accountNumber) disclosures.push(`No business ID is stated; the account number printed on line ${accountNumber.line + 1} is used as the ID.`);
    const strictCurrency = currencyLiteral ? /\b(MYR|RM)\b/i.test(currencyLiteral) ? 'MYR' : /\b([A-Z]{3})\b/.exec(currencyLiteral)?.[1] ?? (/^(Rs\.?|₹)$/i.test(currencyLiteral) ? 'INR' : currencyNamed(currencyLiteral)) : currencyLiteral;
    // OCR misreads a letter's case ("UsD"). For an OCR table only, a cited currency the strict reading rejects is
    // read from the document's own text on the cited line: exactly one three-letter ISO 4217 code with at most one
    // letter in the wrong case. Disclosed; any other doubt stays quarantined.
    const ocrCurrency = strictCurrency === undefined && options.extracted === 'OCR' && c.currency === null ? ocrCurrencyCode(table, p.scope.currency) : null;
    if (ocrCurrency) disclosures.push(`Currency "${ocrCurrency.read}" on line ${ocrCurrency.line + 1} was read by OCR with a letter in the wrong case; taken as ${ocrCurrency.code}.`);
    // A currency the document does not print can only come from a person, and only when nothing printed contradicts it.
    const given = strictCurrency === null ? options.statedCurrency : undefined, inBody = new Set([...body.map(r => r.line), ...heldLines]);
    // Every cell of the document counts, a column nobody mapped included, except the words of a transaction: those may name another account's currency.
    const words = new Set([c.description, c.counterparty, c.reference]), figures = body.flatMap(({ row }) => row.filter((_, i) => !words.has(i)));
    const printed = given ? [...table.rows.filter((_, line) => !inBody.has(line)).map(r => r.join(' ')), ...figures].join(' \n ') : '';
    const mentioned = given ? [...currenciesIn(printed).filter(code => code !== given), ...(BARE_DOLLAR.test(printed) && !DOLLARS.has(given) ? ['a dollar sign'] : [])] : [];
    const answered = given && isCurrency(given) && !mentioned.length ? given : null;
    if (answered) disclosures.push(`The document does not print its currency; ${answered} was given by the person who processed it.`);
    const currency = ocrCurrency?.code ?? answered ?? strictCurrency;
    // What the figures say about their currency must be the currency of the document, whether or not the layout mentions the column.
    const others = (text: string) => currency ? [...currenciesIn(text).filter(code => code !== currency), ...(BARE_DOLLAR.test(text) && !DOLLARS.has(currency) ? ['$'] : [])] : [];
    const money = [...repFields.filter(f => f !== 'direction'), 'balance'].map(f => c[f as keyof typeof c]).filter((i): i is number => i !== null);
    const every = hold ? region : body, whole = every.filter(r => r.row.length === width), strays: { line: number; problem: string }[] = [];
    for (const { row, line } of every) {
        const cells = row.length === width ? money.map(i => row[i]) : row.filter(v => typeof parseAmount(v, numberFormat) === 'bigint'), code = row.length === width ? inCurrency.map(i => row[i].trim().toUpperCase()) : [];
        const other = [...code.flatMap(v => isCurrency(v) && v !== currency ? [v] : others(v)), ...cells.flatMap(others)][0];
        if (currency && other) strays.push({ line: line + 1, problem: `${other === '$' ? 'its amount has a dollar sign' : `it is in ${other}`}, and the file says ${currency}` });
    }
    const headed = money.flatMap(i => others(header[i]).map(code => `the heading "${header[i].trim()}" names ${code === '$' ? 'a dollar sign' : code}, and the document says ${currency}`))[0];
    /** The rows whose value in a column is not the usual one: the most frequent, and of several equally frequent ones the first. */
    const unusual = (column: number, say: (value: string, usual: string) => string) => {
        const values = whole.map(r => r.row[column].trim()), counts = new Map<string, number>();
        for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
        const usual = [...counts].reduce((a, b) => b[1] > a[1] ? b : a, ['', 0])[0];
        whole.forEach((r, k) => { if (values[k] && values[k] !== usual) strays.push({ line: r.line + 1, problem: say(values[k], usual) }); });
    };
    if (c.currency !== null && currency === undefined) unusual(c.currency, (v, usual) => `it is in “${v}”, and the others in “${usual}”`);
    if (!strays.length) for (const i of c.businessId !== null ? [c.businessId] : byBusiness) unusual(i, (v, usual) => `its business ID is “${v}”, and that of the others “${usual}”`);
    const periodEvidence = p.scope.statementPeriod, periodLiteral = fromEvidence(periodEvidence);
    const scopeProblems = [
        businessId === null ? 'business ID not stated' : businessId === undefined || !/^[A-Za-z0-9][A-Za-z0-9._-]{1,31}$/.test(businessId) ? 'business ID evidence not found verbatim or not an identifier' : '',
        currency === null ? (mentioned.length ? `${given} was given, but the document mentions ${mentioned.join(' and ')}` : 'currency not stated') : currency === undefined ? 'currency evidence not found verbatim' : scopeRule.currencies !== 'ANY' && !scopeRule.currencies.includes(currency) ? `currency ${currency} is not supported (${scopeRule.currencies.join(', ')} only)` : '',
        businessName === undefined ? 'business name evidence not found verbatim' : '',
        periodLiteral === undefined ? 'statement period evidence not found verbatim' : periodLiteral && !(periodMentioned(periodLiteral, months[0]) && periodMentioned(periodLiteral, months.at(-1)!)) ? `stated period "${periodLiteral}" does not match ${period}` : '',
        strays.length ? `line ${strays[0].line}: ${strays[0].problem}${strays.length > 1 ? `, and ${strays.length - 1} more` : ''}` : headed ?? '',
    ].filter(Boolean);
    if (!gate('scope', 'Business, currency and period come from the document', !scopeProblems.length, scopeProblems.length ? scopeProblems.join('; ') : `${businessId} · ${period} · ${currency}${periodLiteral ? ` · stated "${periodLiteral}"` : ''}`)) {
        if (strays.length) checks.at(-1)!.row = { ...strays[0], more: strays.length - 1 };
        return { ...result(scopeProblems.length === 1 && currency === null ? 'The document does not say which currency it is in.' : 'Business, currency or period could not be established from the document.'), needs: scopeProblems.length === 1 && currency === null ? 'CURRENCY' : null };
    }
    // 11. Ledger account identity: one account, and the document names it as cash or bank. An account column the
    // model left unmapped still counts, and without one an "Account" line or the headings must name a cash account.
    let cashAccount: string | null = null;
    if (ledger) {
        const unmapped = header.findIndex((h, i) => !indices.includes(i) && ACCOUNT_HEADING.test(h));
        const column = c.account ?? (unmapped >= 0 ? unmapped : null);
        const accountLines = table.rows.slice(0, p.headerLine).filter(r => ACCOUNT_HEADING.test(r[0] ?? '')).map(r => r.filter(Boolean).join(' '));
        const named = column !== null ? [...new Set(body.map(r => (r.row[column] ?? '').trim()))] : accountLines.length ? accountLines : [];
        const fallback = column === null && !named.length ? cashAccountAgreement([preamble, ...repFields.map(f => header[c[f as keyof typeof c]!] ?? '')].join(' \n ')) : null;
        const verdict = named.length === 1 ? cashAccountAgreement(named[0]) : named.length > 1 ? 'MIXED' : fallback === 'AGREES' ? 'AGREES' : 'OPAQUE';
        if (!gate('account', 'Ledger covers one cash or bank account', verdict === 'AGREES',
            verdict === 'MIXED' ? `${named.length} accounts${column !== null && c.account === null ? ` in unmapped column "${header[column]}"` : ''}: ${named.slice(0, 3).join(', ')}`
                : verdict === 'CONTRADICTS' ? `"${named[0]}" is not a cash or bank account` : verdict === 'AGREES' ? (named[0] ?? 'Headings name a cash movement') : named.length ? `"${named[0]}" is not named as a cash or bank account` : 'The document does not name the account')) return result('The ledger is not evidenced as a single cash-account ledger.');
        if (named.length) cashAccount = accountName(named[0]);
        disclosures.push(`Cash account ${named.length ? `"${named[0]}"` : 'named by the headings'} recorded as 1000-BANK.`);
    }

    // 12. Materialize the Phase 1 canonical layout.
    const net = signed.reduce((n, v) => n + v, 0n);
    const rows = body.map((r, i): Record<string, string> => {
        const s = signed[i], abs = s < 0n ? -s : s;
        return ledger
            ? { LedgerEntryID: ids[i], BusinessID: businessId!, PostingDate: dates[i]!, CashAccount: '1000-BANK', Currency: currency!, LedgerReference: references[i], LedgerMemo: descriptions[i], Counterparty: counterparties[i] || COUNTERPARTY_NOT_STATED, CashAccountDebitMYR: cents(s > 0n ? s : 0n), CashAccountCreditMYR: cents(s < 0n ? -s : 0n), SignedCashMovementMYR: cents(s), CategoryLabel: '' }
            : { BankTransactionID: ids[i], BusinessID: businessId!, BusinessName: (businessName ?? businessId!).slice(0, 120), AccountNumber: '', Currency: currency!, ValueDate: dates[i]!, StatementMonth: dates[i]!.slice(0, 7), BankReference: references[i], BankDescription: descriptions[i], BankDirection: s < 0n ? 'Debit' : 'Credit', BankAmountMYR: cents(abs), SignedCashMovementMYR: cents(s), Counterparty: counterparties[i] || COUNTERPARTY_NOT_STATED, SourceTransactionID: '' };
    });
    const bytes = new TextEncoder().encode(csv(ledger ? CANONICAL_LEDGER_HEADER : CANONICAL_BANK_HEADER, rows));
    const held = hold ? few.map((f): HeldRow => {
        const r = sequence.find(x => x.line === f.line)!, worked = followed?.workedOut.get(f.line), several = followed?.together.find(t => t.lines.includes(f.line));
        const unproven = r.amount !== null && !!followed?.unproven.has(f.line), amount = several || unproven ? null : r.amount ?? worked?.cents ?? null;
        const known = worked ? `; its amount is worked out from ${worked.from}` : several ? `; rows ${several.lines.slice(0, -1).join(', ')} and ${several.lines.at(-1)} come to ${cents(several.sum)} together, from ${several.from}` : unproven ? '; no balance confirms its amount' : '';
        return { line: f.line, reason: `${f.problem}${known}`, recordId: r.recordId, date: r.date, reference: r.reference, signedCents: amount === null ? null : amount.toString() };
    }) : [];
    if (held.length) disclosures.push(`${held.length} row${held.length === 1 ? '' : 's'} could not be read and ${held.length === 1 ? 'was' : 'were'} held back, left out of every total: row${held.length === 1 ? '' : 's'} ${held.slice(0, 10).map(h => h.line).join(', ')}${held.length > 10 ? ` and ${held.length - 10} more` : ''}.`);
    const mappingKey = JSON.stringify({ role: p.role, headerLine: p.headerLine, columns: { ...c, recordId }, representation: rep, tokens: { inflow: [...tokens.inflow].sort(), outflow: [...tokens.outflow].sort() }, dateFormat, numberFormat, businessId, currency, period });
    return {
        decision: 'AUTO_ACCEPTED', role: p.role as 'BANK_STATEMENT' | 'GENERAL_LEDGER', checks, mapping, disclosures, mappingKey, needs: null,
        summary: `${ledger ? 'Cash-account ledger' : 'Bank statement'}: ${body.length} transactions, ${businessId} · ${period} · ${currency}, net ${cents(net)}; ${checks.length} independent checks passed.`,
        facts: accountFacts({ above: table.rows.slice(0, p.headerLine), header, body: body.map(r => r.row), outside: [...table.rows.slice(0, p.headerLine), ...excluded.map(r => r.row)], signed, running: balanceStatus === 'PASSED' ? balances as bigint[] : null, format: numberFormat, cashAccount,
            // With a row held back, the net of the others no longer leads from one end to the other: only what stands at each end counts.
            ends: hold ? balanceEnds(sequence, ends, c.balance !== null) : undefined }),
        canonical: { bytes, rows: body.length, lineage: body.map(r => r.line), net: cents(net), period, businessId: businessId!, held },
    };
}

/** The date and signed amount of every canonical transaction, in order: what two OCR choices must agree on. */
function financialReading(v: VerifiedInterpretation) {
    const rows = Papa.parse<Record<string, string>>(new TextDecoder().decode(v.canonical!.bytes), { header: true, skipEmptyLines: true }).data;
    return rows.map(r => `${r.ValueDate ?? r.PostingDate}:${r.SignedCashMovementMYR}`).join('|');
}
/** Gate failures that a misread figure can cause; any other failure is never retried with alternative readings. */
const READING_GATES = new Set(['amounts', 'dates', 'period', 'balance', 'anchor', 'date-sequence', 'number-format']);
/**
 * For a table read by OCR: when the proposal fails only on figures, the second OCR pass's readings of disputed cells
 * are tried, one cell and two cells at a time (both sizes, always). The result is accepted only when every choice that
 * makes every gate pass gives the same financial reading (the date and signed amount of every transaction), and
 * the smallest such choice is disclosed. A cell both passes read alike is never changed.
 */
export function verifyWithDisputes(table: Table, raw: unknown, disputes: { line: number; column: number; readings: string[] }[], options: GateOptions = {}): VerifiedInterpretation {
    const first = verifyProposal(table, raw, options);
    const failed = first.checks.filter(k => !k.passed).map(k => k.id);
    if (first.decision === 'AUTO_ACCEPTED' || !disputes.length || !failed.length || !failed.every(id => READING_GATES.has(id))) return first;
    const options1 = disputes.slice(0, 60).flatMap(d => d.readings.map(reading => ({ ...d, reading, was: table.rows[d.line]?.[d.column] ?? '' })));
    const attempt = (choice: typeof options1) => {
        if (new Set(choice.map(c => `${c.line}:${c.column}`)).size !== choice.length) return null;
        const rows = table.rows.map(r => [...r]);
        for (const c of choice) if (rows[c.line]) rows[c.line][c.column] = c.reading;
        const v = verifyProposal({ ...table, rows }, raw, options);
        return v.decision === 'AUTO_ACCEPTED' ? { v, choice } : null;
    };
    // Both sizes are searched: a one-cell correction passing does not make it the only valid reading.
    const found = [...options1.map(c => attempt([c])), ...options1.flatMap((a, i) => options1.slice(i + 1).map(b => attempt([a, b])))]
        .filter((x): x is NonNullable<typeof x> => x !== null);
    const readings = new Set(found.map(x => financialReading(x.v)));
    const tried = `${disputes.length} cell${disputes.length === 1 ? '' : 's'} read differently by the two OCR passes`;
    if (readings.size !== 1) {
        first.disclosures.push(`${tried}: ${found.length ? `${readings.size} different financial readings satisfy the checks, so none is taken` : 'no alternative reading satisfies the checks'}.`);
        return first;
    }
    const { v, choice } = found[0]!;
    v.checks.push({ id: 'ocr-readings', label: 'Disputed OCR readings resolved by the document\'s arithmetic', passed: true, detail: choice.map(c => `line ${c.line + 1}: "${c.reading}" not "${c.was}"`).join('; ') });
    v.disclosures.push(`${tried}; exactly one choice satisfies every check: ${choice.map(c => `line ${c.line + 1} read as "${c.reading}" (the other pass read "${c.was}")`).join('; ')}.`);
    return v;
}
