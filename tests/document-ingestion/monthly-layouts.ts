import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { DocumentInput } from '../../lib/demo/pipeline';
import type { LayoutEvidence, LayoutInterpreter, LayoutProposal } from '../../lib/interpretation/contracts';
import { wire } from '../interpretation/proposals';
import { doc, part, type Side } from './monthly';

/**
 * The public full-year sample printed the way a bank and a bookkeeping program print it: a letterhead, their own column
 * headings, a running balance and totals. FinGence does not know these layouts, so AI has to read them. Made in memory;
 * nothing here is published.
 */
export const OPENING = 5_000_000n;
const cents = (v: string) => { const m = /^(-?)(\d+)\.(\d{2})$/.exec(v)!; return BigInt(m[2] + m[3]) * (m[1] ? -1n : 1n); };
export const shown = (c: bigint) => { const a = c < 0n ? -c : c; return `${c < 0n ? '-' : ''}${(a / 100n).toString().replace(/\B(?=(\d{3})+$)/g, ',')}.${(a % 100n).toString().padStart(2, '0')}`; };
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dmy = (iso: string) => iso.split('-').reverse().join('/');
const dMonY = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}-${MONTH[+m - 1]}-${y}`; };
type Row = Record<string, string>;
/** Rows of the sample; it holds no quoted cells. */
function rowsOf(text: string): Row[] {
    const [head, ...rows] = text.split('\n'), names = head.split(',');
    if (text.includes('"')) throw Error('quoted cells are not expected in this sample');
    return rows.map(r => Object.fromEntries(r.split(',').map((v, i) => [names[i], v])));
}
const signed = (r: Row) => cents(r.SignedCashMovementMYR), DATE = { bank: 'ValueDate', ledger: 'PostingDate' } as const;
/** The balance a side starts a month with, when the year starts with OPENING. */
export const openingOf = (side: Side, from: string) => rowsOf(part(side, '2025-01', '2025-12')).filter(r => r[DATE[side]] < from).reduce((n, r) => n + signed(r), OPENING);

export type Print = {
    /** `null` leaves the line out. */
    account?: string | null; accountLabel?: string; holder?: string; customer?: string | null; currency?: string;
    /** Prints a running balance (default for a bank statement) and the opening and closing lines. */
    balances?: boolean; running?: boolean; opening?: bigint; closing?: bigint; totals?: boolean;
    change?: (rows: Row[]) => Row[]; heading?: (h: string[]) => string[];
};
type Sheet = { preamble: string[][]; columns: [string, 'left' | 'right'][]; rows: string[][]; footer: string[][] };
const lastDay = (ym: string) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${new Date(Date.UTC(y, m, 0)).getUTCDate()}`; };
function sheet(side: Side, from: string, to: string, p: Print): Sheet {
    const rows = (p.change ?? (r => r))(rowsOf(part(side, from, to))), bank = side === 'bank', balances = p.balances ?? bank, running = balances && (p.running ?? true);
    const opening = p.opening ?? openingOf(side, from), account = p.account === undefined ? bank ? '****0003' : '1000 Bank - Current Account' : p.account;
    let balance = opening, inn = 0n, out = 0n;
    const lines = rows.map(r => {
        const c = signed(r); balance += c; if (c > 0n) inn += c; else out -= c;
        const text = bank ? [dmy(r.ValueDate), r.BankTransactionID, r.BankReference, r.BankDescription, r.Counterparty, c < 0n ? shown(-c) : '', c > 0n ? shown(c) : '']
            : [dMonY(r.PostingDate), r.LedgerEntryID, r.LedgerReference, r.LedgerMemo, r.Counterparty, c > 0n ? shown(c) : '', c < 0n ? shown(-c) : ''];
        return running ? [...text, shown(balance)] : text;
    });
    const holder = p.holder ?? rowsOf(part('bank', '2025-01'))[0].BusinessName, period = `${dmy(`${from.slice(0, 7)}-01`)} to ${dmy(lastDay(to.slice(0, 7)))}`;
    const heads = bank ? ['Date', 'Txn ID', 'Ref No', 'Particulars', 'Payee / Payer', 'Withdrawal (RM)', 'Deposit (RM)'] : ['Journal Date', 'Voucher No', 'Ref', 'Narration', 'Party', 'Dr (RM)', 'Cr (RM)'];
    const columns = (p.heading ?? (h => h))([...heads, ...(running ? ['Balance (RM)'] : [])]).map((h, i): [string, 'left' | 'right'] => [h, i > 4 ? 'right' : 'left']);
    return {
        preamble: [
            [bank ? 'Demo Bank Berhad - Current Account Statement' : 'General Ledger Detail'], ['Account holder', holder].map((x, i) => !bank && !i ? 'Company' : x), ...(p.customer === null ? [] : [['Customer ID', p.customer ?? 'DEMO-003']]),
            ...(account === null ? [] : [[p.accountLabel ?? 'Account', account]]), ['Period', period], ['Currency', p.currency ?? 'Malaysian Ringgit (MYR)'], ...(balances ? [[bank ? 'Opening balance' : 'Balance b/f', shown(opening)]] : []),
        ],
        columns, rows: lines,
        footer: [...(p.totals ?? true ? bank ? [['Total withdrawals', shown(out)], ['Total deposits', shown(inn)]] : [['Total debits', shown(inn)], ['Total credits', shown(out)]] : []), ...(balances ? [[bank ? 'Closing balance' : 'Balance c/f', shown(p.closing ?? balance)]] : [])],
    };
}
const cell = (v: string) => /[",]/.test(v) ? `"${v}"` : v, line = (r: string[]) => r.map(cell).join(',');
/** The months `from` to `to` of one side as a CSV in a layout only AI can read. */
export function layoutCsv(side: Side, from: string, to = from, p: Print = {}): DocumentInput {
    const s = sheet(side, from, to, p);
    return doc(`${side}-${from}${to === from ? '' : `-to-${to}`}.csv`, [...s.preamble.map(line), '', line(s.columns.map(c => c[0])), ...s.rows.map(line), ...s.footer.map(line)].join('\n'));
}
/** The same as a PDF with a text layer: the table split over pages, its headings repeated. The same input always gives the same bytes. */
export async function layoutPdf(side: Side, from: string, to = from, p: Print = {}, perPage = 34): Promise<DocumentInput> {
    const s = sheet(side, from, to, p), pdf = await PDFDocument.create({ updateMetadata: false }), day = new Date('2026-01-01T00:00:00Z');
    pdf.setCreationDate(day); pdf.setModificationDate(day);
    const font = await pdf.embedFont(StandardFonts.Helvetica), width = (t: string, size = 7) => font.widthOfTextAtSize(t, size), color = rgb(0.1, 0.1, 0.1);
    let x = 24;
    const cols = s.columns.map(([h, align], k) => { const w = Math.max(width(h), ...s.rows.map(r => width(r[k]))), c = { h, align, x, w }; x += w + 12; return c; });
    for (let i = 0; i < s.rows.length; i += perPage) {
        const page = pdf.addPage([Math.max(842, x + 24), 595]), put = (text: string, at: number, y: number, size = 7) => { if (text) page.drawText(text, { x: at, y: 595 - y, size, font, color }); };
        let y = 36;
        if (!i) for (const l of s.preamble) { l.forEach((t, k) => put(t, 24 + k * 140, y, 9)); y += 13; }
        const row = (r: string[]) => { r.forEach((t, k) => put(t, cols[k].align === 'right' ? cols[k].x + cols[k].w - width(t) : cols[k].x, y)); y += 11.5; };
        y += 10; row(cols.map(c => c.h)); y += 3;
        for (const r of s.rows.slice(i, i + perPage)) row(r);
        if (i + perPage >= s.rows.length) { y += 12; for (const l of s.footer) { l.forEach((t, k) => put(t, 24 + k * 140, y, 9)); y += 12; } }
        put(`Page ${i / perPage + 1} of ${Math.ceil(s.rows.length / perPage)}`, 400, 580, 8);
    }
    return { name: `${side}-${from}${to === from ? '' : `-to-${to}`}.pdf`, bytes: await pdf.save({ useObjectStreams: false }), provenance: 'USER_SUPPLIED' };
}

/**
 * Stands in for the model in tests: reads the bounded evidence the model would see and proposes the layout. Every call is
 * recorded, because each would be one paid call.
 */
export function readerOf(evidence: LayoutEvidence): LayoutProposal {
    const lines = evidence.head, at = (label: string) => lines.find(l => l.cells[0] === label), said = (label: string, pick = (v: string) => v) => { const l = at(label), v = l?.cells.slice(1).find(Boolean); return l && v ? { line: l.line, literal: pick(v) } : null; };
    const head = lines.find(l => l.cells.filter(Boolean).length > 5 && /date/i.test(l.cells[0]))!, k = (...names: string[]) => { const i = head.cells.findIndex(c => names.includes(c)); return i < 0 ? null : i; };
    const bank = k('Withdrawal (RM)') !== null;
    return {
        role: bank ? 'BANK_STATEMENT' : 'GENERAL_LEDGER', headerLine: head.line,
        columns: { recordId: k('Txn ID', 'Voucher No'), date: 0, reference: k('Ref No', 'Ref'), description: k('Particulars', 'Narration'), counterparty: k('Payee / Payer', 'Party'), amount: null, direction: null,
            moneyIn: k('Deposit (RM)'), moneyOut: k('Withdrawal (RM)'), debit: k('Dr (RM)'), credit: k('Cr (RM)'), balance: k('Balance (RM)'), account: null, currency: null, businessId: null, businessName: null },
        representation: bank ? 'SPLIT_IN_OUT' : 'DEBIT_CREDIT', directionTokens: { inflow: [], outflow: [] }, dateFormat: bank ? 'DD/MM/YYYY' : 'DD-Mon-YYYY', numberFormat: 'COMMA_THOUSANDS_DOT_DECIMAL',
        scope: { businessId: said('Customer ID'), businessName: said('Account holder') ?? said('Company'), currency: said('Currency', v => /\b[A-Z]{3}\b/.exec(v)?.[0] ?? v), statementPeriod: said('Period') },
        rationale: 'Recorded test proposal.', unresolved: [],
    };
}
export function reader(propose: (e: LayoutEvidence) => unknown = e => wire(readerOf(e))): LayoutInterpreter & { asked: string[] } {
    const asked: string[] = [];
    return { asked, async propose(e) { asked.push(e.fileName); return { proposal: propose(e), receipt: { provider: 'GROQ', model: 'recorded-test', requestId: null, latencyMs: 0, inputTokens: null, outputTokens: null, estimatedUsd: null, mode: 'LIVE' } }; } };
}
