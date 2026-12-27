/**
 * What an accepted statement or ledger prints about its account: the account number, the ledger's account name, and the
 * balances it opens and closes with. They are kept beside the verified records and used only to decide whether separate
 * files belong to one account (lib/document-ingestion/join.ts). They never change a record, a gate or a run's identity:
 * a file on its own is judged exactly as before.
 */
import { parseAmount, parseDate } from './formats';
import type { LayoutProposal } from './contracts';

export type AccountFacts = {
    /** The account numbers printed, without spaces and hyphens. None: not printed, or not clear which one it is. */
    accounts: string[];
    /** The name of the ledger's cash account, as printed; null when only its headings say that it is cash. */
    cashAccount: string | null;
    /** In cents, from the running balance, or from the one opening or closing balance the file states. */
    opening: bigint | null; closing: bigint | null;
    /** A stated balance that the file's own transactions do not reach. */
    conflict: { side: 'opening' | 'closing'; stated: bigint; reached: bigint } | null;
    /** The file has a running balance, but a bad row at this end hides what it opens or closes with. Absent when nothing is hidden. */
    hidden?: ('opening' | 'closing')[];
};

const WORD = String.raw`(?:account|acct\.?|a\/c|akaun|rekening)`, NUMBER = String.raw`(?:number|no\.?|#|num\.?|nombor|nomor)`;
/** "Account", "Account No:", "No. Akaun", with whatever follows it in the same cell. */
const LABEL = new RegExp(String.raw`^\s*(?:(${NUMBER})\s*)?${WORD}(?![\p{L}])\s*(?:(${NUMBER})(?![\p{L}]))?\s*[:：]?\s*(.*)$`, 'iu');
/** The number itself, then nothing, or words. A date or another figure behind it means the two cannot be told apart. */
const VALUE = /^([\dxX*•](?:[\dxX*•\s-]*[\dxX*•])?)(?:\s+[\p{L}(].*)?$/u;
const HIDDEN = /[*•]|[xX]{2,}/;
const dateLike = (v: string) => (['YYYYMMDD', 'DD-MM-YYYY', 'YYYY-MM-DD'] as const).some(f => parseDate(v, f));
/** The digits a bank prints, without the spaces and hyphens it writes differently from file to file; hidden ones are `*`. */
export const plain = (v: string) => v.replace(/[\s-]/g, '').replace(/[xX*•]{2,}/g, m => '*'.repeat(m.length));

/** An account number out of the text after a label, or null. Without a "number" word it must look like one: partly hidden, or long. */
function numberIn(text: string, named: boolean): string | null {
    const value = VALUE.exec(text.trim())?.[1];
    if (!value || dateLike(value)) return null;
    const digits = value.replace(/\D/g, '').length;
    return digits >= 3 && (HIDDEN.test(value) || digits >= (named ? 4 : 7)) ? plain(value) : null;
}
/**
 * The one account number printed above the table, by its label. Two different ones prove nothing, so neither is taken. With
 * none there, a column of account numbers is read instead: several values in it are several accounts.
 */
export function printedAccounts(above: string[][], header: string[], body: string[][]): string[] {
    const found = above.flatMap(row => row.flatMap((cell, i) => {
        const m = LABEL.exec(cell);
        if (!m) return [];
        const named = !!(m[1] || m[2]), value = numberIn(m[3] || (row.slice(i + 1).find(Boolean) ?? ''), named);
        return value ? [{ named, value }] : [];
    }));
    const best = found.some(f => f.named) ? found.filter(f => f.named) : found, values = [...new Set(best.map(f => f.value))];
    if (found.length) return values.length === 1 ? values : [];
    const column = header.findIndex(h => { const m = LABEL.exec(h); return m && !m[3]; });
    const cells = column < 0 ? [] : body.map(r => numberIn(r[column] ?? '', true));
    return cells.length && cells.every((v): v is string => v !== null) ? [...new Set(cells)] : [];
}

const OPENING = /\b(opening|brought forward|b\/f|baki awal|baki dibawa|saldo awal|anfangssaldo|alter saldo)\b/i;
const CLOSING = /\b(closing|carried forward|c\/f|baki akhir|saldo akhir|endsaldo|neuer saldo)\b/i;
/** A side printed next to the balance (an overdraft): its sign is not certain, so the balance is not used. */
const SIDED = /\b(dr|cr|od|overdrawn|overdraft|debit|credit)\b/i;
/** The balance the lines outside the transactions state under `label`: only when they state exactly one amount. */
function statedBalance(lines: string[][], label: RegExp, other: RegExp, format: NonNullable<LayoutProposal['numberFormat']>): bigint | null {
    const amounts = lines.filter(r => { const text = r.join(' '); return label.test(text) && !other.test(text) && !SIDED.test(text); }).flatMap(r => {
        const own = r.map(v => parseAmount(v, format)).filter((v): v is bigint => typeof v === 'bigint');
        if (own.length) return own;
        const after = r.map(v => parseAmount(v.split(/[:：]/).slice(1).join(':'), format)).filter((v): v is bigint => typeof v === 'bigint');
        return after;
    });
    return new Set(amounts).size === 1 ? amounts[0] : null;
}

/** The balances printed before and after the transactions, each only when exactly one is. */
export const printedBalances = (outside: string[][], format: NonNullable<LayoutProposal['numberFormat']>) => ({ opening: statedBalance(outside, OPENING, CLOSING, format), closing: statedBalance(outside, CLOSING, OPENING, format) });

export function accountFacts(x: {
    above: string[][]; header: string[]; body: string[][]; /** The lines that are not transactions, above and below them. */ outside: string[][];
    signed: bigint[]; /** The running balance, when it agrees with every amount. */ running: bigint[] | null; format: NonNullable<LayoutProposal['numberFormat']>; cashAccount: string | null;
    /** The balances before the first and after the last row, when rows were held back and the amounts do not add up from one to the other. */
    ends?: { opening: bigint | null; closing: bigint | null; running: boolean };
}): AccountFacts {
    const net = x.signed.reduce((a, b) => a + b, 0n);
    const { opening: statedOpening, closing: statedClosing } = printedBalances(x.outside, x.format);
    const opening = x.ends ? x.ends.opening ?? statedOpening : x.running ? x.running[0] - x.signed[0] : statedOpening ?? (statedClosing === null ? null : statedClosing - net);
    const closing = x.ends ? x.ends.closing ?? statedClosing : opening === null ? null : opening + net;
    const conflict = opening !== null && statedOpening !== null && statedOpening !== opening ? { side: 'opening' as const, stated: statedOpening, reached: opening }
        : closing !== null && statedClosing !== null && statedClosing !== closing ? { side: 'closing' as const, stated: statedClosing, reached: closing } : null;
    const hidden = x.ends?.running ? ([['opening', opening], ['closing', closing]] as const).filter(([, v]) => v === null).map(([side]) => side) : [];
    return { accounts: printedAccounts(x.above, x.header, x.body), cashAccount: x.cashAccount, opening, closing, conflict, ...(hidden.length ? { hidden } : {}) };
}

/** "Account 1000 Bank - Current Account" names the account "1000 Bank - Current Account". */
export function accountName(printed: string): string {
    const name = printed.replace(/^\s*(?:gl\s+account|account|acct|kod\s+akaun|akaun)(?![\p{L}])\s*(?:(?:code|name|number|no\.?)(?![\p{L}]))?\s*[:：-]?\s*/iu, '').trim();
    return name || printed.trim();
}
