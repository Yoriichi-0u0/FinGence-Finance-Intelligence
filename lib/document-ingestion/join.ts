/**
 * Joining separate files of one side (monthly bank statements, or monthly ledgers) into one longer period.
 *
 * Each file has already been read and checked on its own, by the same readers as a single file. Here the files must prove
 * that they belong together: one business, one currency, one account, no days twice and no month missing. If code cannot
 * show that, nothing is joined and the person reads why. Only rows are joined, never bytes, so every record keeps its file
 * and its line there. Pure: no I/O, no model.
 */
import Papa from 'papaparse';
import type { CashSource } from '../poc-reconciliation/contracts';
import { periodRange, type LenientCashSource } from '../poc-reconciliation/engine';
import type { Check, ProcessedDocument } from './ingest';

export type JoinSide = 'BANK' | 'LEDGER';
/** The files of one side that were joined, in date order, with what was checked and what could not be. */
export type JoinedFiles = { side: JoinSide; files: { name: string; from: string; to: string; rows: number }[]; months: string[]; checks: Check[]; notes: string[] };
export type NotJoinedCode = 'NOT_READ' | 'NEEDS_AI' | 'OTHER_BUSINESS' | 'OTHER_CURRENCY' | 'OTHER_ACCOUNT' | 'ACCOUNT_NOT_PRINTED' | 'SAME_FILE' | 'OVERLAP' | 'GAP' | 'TOO_MANY_ROWS';
/** Why the files were not joined, and what to do, in words for a person who knows finance and not FinGence. */
export type NotJoined = { side: JoinSide | null; code: NotJoinedCode; why: string; next: string };
export type JoinPart = { doc: ProcessedDocument; read: LenientCashSource; bytes: Uint8Array };

/** The most rows one side may hold: what one file may hold, too. */
export const MAX_JOINED_ROWS = 5_000;
export const sideWords: Record<JoinSide, string> = { BANK: 'bank statements', LEDGER: 'ledgers' };
const monthWords = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayWords = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const listed = (items: string[]) => items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0];
export const periodWords = (months: string[]) => months.length > 1 ? `${monthWords(months[0])} to ${monthWords(months.at(-1)!)}` : monthWords(months[0]);

/** Every date the file shows, held-back rows included where their date could be read. */
const datesOf = (p: JoinPart) => [...p.read.source.rows.map(r => r.date), ...p.read.heldBack.flatMap(h => h.date ?? [])].sort();
const spanOf = (p: JoinPart) => { const d = datesOf(p); return { from: d[0], to: d.at(-1)! }; };
/** In date order; the fingerprint settles a tie, so the order the files were chosen in never matters. */
export const inDateOrder = (parts: JoinPart[]) => [...parts].sort((a, b) => { const x = spanOf(a), y = spanOf(b); return x.from.localeCompare(y.from) || x.to.localeCompare(y.to) || a.doc.sha256.localeCompare(b.doc.sha256); });
/** The account numbers a bank statement prints, without the spaces and hyphens banks write differently. */
function accountsOf(p: JoinPart): string[] {
    const { data } = Papa.parse<Record<string, string>>(new TextDecoder().decode(p.bytes).replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy' });
    return [...new Set(data.map(r => (r.AccountNumber ?? '').replace(/[\s-]/g, '')))];
}
/** The first file whose value is not the one most files have, with that common value. */
function oddOne<T>(parts: T[], value: (p: T) => string): { part: T; is: string; others: string } | null {
    const tally = new Map<string, number>();
    for (const p of parts) tally.set(value(p), (tally.get(value(p)) ?? 0) + 1);
    const others = [...tally].reduce((a, b) => b[1] > a[1] ? b : a)[0], part = parts.find(p => value(p) !== others);
    return part ? { part, is: value(part), others } : null;
}
function monthsBetween(first: string, last: string) {
    const out: string[] = [];
    for (let [y, m] = first.split('-').map(Number); out.length < 1_200; m === 12 ? (y++, m = 1) : m++) { const ym = `${y}-${String(m).padStart(2, '0')}`; if (ym > last) break; out.push(ym); }
    return out;
}
const REMOVE = 'Remove one of them and process again.';

/** Why these files of one side (in date order) cannot be joined, or null when every check passes. */
export function whyNotJoined(side: JoinSide, parts: JoinPart[]): NotJoined | null {
    const no = (code: NotJoinedCode, why: string, next: string): NotJoined => ({ side, code, why, next }), words = sideWords[side];
    const business = oddOne(parts, p => p.read.source.businessId);
    if (business) return no('OTHER_BUSINESS', `${business.part.doc.name} is for ${business.is}, and the others are for ${business.others}.`, 'Choose the files of one business and process again.');
    const currency = oddOne(parts, p => p.read.source.currency);
    if (currency) return no('OTHER_CURRENCY', `${currency.part.doc.name} is in ${currency.is}, and the others are in ${currency.others}.`, 'Choose files in one currency and process again.');
    if (side === 'BANK') {
        const printed = parts.map(p => ({ name: p.doc.name, accounts: accountsOf(p) }));
        const mixed = printed.find(p => p.accounts.length > 1 && !p.accounts.includes(''));
        if (mixed) return no('OTHER_ACCOUNT', `${mixed.name} holds more than one account: ${listed(mixed.accounts)}.`, 'Choose the statements of one account and process again.');
        const blank = printed.find(p => p.accounts.includes(''));
        if (blank) return no('ACCOUNT_NOT_PRINTED', `${blank.name} does not print its account number, so nothing shows that it is the same account.`, 'Use an export that includes the account number, or one file for the whole period.');
        const account = oddOne(printed, p => p.accounts[0]);
        if (account) return no('OTHER_ACCOUNT', `${account.part.name} is from the account ${account.is}, and the others are from ${account.others}.`, 'Choose the statements of one account and process again.');
    }
    for (const [i, a] of parts.entries()) { const b = parts.slice(i + 1).find(x => x.doc.sha256 === a.doc.sha256); if (b) return no('SAME_FILE', `${listed([a.doc.name, b.doc.name].sort())} are the same file.`, REMOVE); }
    // The one that reaches furthest so far, not only the neighbour: a long file can cover several short ones.
    let furthest = parts[0];
    for (const p of parts.slice(1)) {
        const a = spanOf(furthest), b = spanOf(p), span = (s: typeof a) => `${dayWords(s.from)} to ${dayWords(s.to)}`;
        if (b.from <= a.to) return no('OVERLAP', `${furthest.doc.name} (${span(a)}) and ${p.doc.name} (${span(b)}) cover the same days.`, REMOVE);
        furthest = p;
    }
    const seen = new Set(parts.flatMap(p => datesOf(p).map(d => d.slice(0, 7)))), months = [...seen].sort(), gone = monthsBetween(months[0], months.at(-1)!).filter(m => !seen.has(m));
    if (gone.length) return no('GAP', `${listed(gone.map(monthWords))} ${gone.length === 1 ? 'is' : 'are'} missing from the ${words}.`, `Add ${gone.length === 1 ? 'it' : 'them'} and process again.`);
    const rows = parts.reduce((n, p) => n + p.read.rows, 0);
    if (rows > MAX_JOINED_ROWS) return no('TOO_MANY_ROWS', `Together the ${words} hold ${rows.toLocaleString('en-US')} transactions, and one run takes at most ${MAX_JOINED_ROWS.toLocaleString('en-US')}.`, 'Choose fewer months and process again.');
    return null;
}

/** What was joined, once `whyNotJoined` found nothing. */
export function describeJoin(side: JoinSide, parts: JoinPart[]): JoinedFiles {
    const files = parts.map(p => ({ name: p.doc.name, ...spanOf(p), rows: p.read.source.rows.length })), { businessId, currency } = parts[0].read.source;
    const months = [...new Set(parts.flatMap(p => p.read.source.rows.map(r => r.date.slice(0, 7))))].sort(), id = side.toLowerCase(), account = side === 'BANK' ? accountsOf(parts[0])[0] : '1000-BANK';
    const passed = (key: string, label: string, detail: string): Check => ({ id: `join-${id}-${key}`, label, passed: true, detail });
    return {
        side, files, months,
        checks: [
            passed('business', 'Same business and currency', `${businessId}, ${currency} in all ${parts.length} files`),
            passed('account', side === 'BANK' ? 'Same account' : 'Same cash account', `${account} in all ${parts.length} files`),
            passed('overlap', 'No overlap', 'No two files share a day'),
            passed('gap', 'No missing month', periodWords(months)),
        ],
        notes: [
            ...(/[*xX•]/.test(account) ? [`The account number is partly hidden (${account}), so only the digits it shows were compared.`] : []),
            ...(side === 'BANK' ? ['These files print no balances, so FinGence could not check that one closes where the next opens.'] : []),
        ],
    };
}

/**
 * The record IDs of the joined period. IDs that are unique across the files stay as they are. Many exports number their
 * records from one in every file; then each ID of that side gains the day its file starts (`20250301.T-1`), which no other
 * file shares. An ID too long for that becomes its line.
 */
export function joinedIds(parts: JoinPart[]): ((part: number, id: string, line: number) => string) | null {
    const all = parts.flatMap(p => p.read.source.rows.map(r => r.recordId));
    if (new Set(all).size === all.length) return null;
    const starts = parts.map(p => spanOf(p).from.replaceAll('-', ''));
    return (part, id, line) => { const long = `${starts[part]}.${id}`; return long.length <= 64 ? long : `${starts[part]}.line-${line}`; };
}

/** One cash source out of the files' own: rows in file order, evidence still naming each file and line. `sha256` identifies the set of files. */
export function joinSources(parts: JoinPart[], sha256: string, rename: ReturnType<typeof joinedIds>): CashSource {
    const first = parts[0].read.source, id = (part: number, x: { recordId: string; row: number }) => rename ? rename(part, x.recordId, x.row) : x.recordId;
    return {
        ...first, sha256, sourceId: sha256, filename: `${parts.length} files.csv`,
        period: periodRange(parts.flatMap(p => p.read.source.rows.map(r => r.date.slice(0, 7)))),
        rows: parts.flatMap((p, i) => p.read.source.rows.map(r => ({ ...r, sourceId: sha256, recordId: id(i, r) }))),
        evidence: Object.fromEntries(parts.flatMap((p, i) => Object.entries(p.read.source.evidence).map(([k, e]) => [k, { ...e, recordId: id(i, e) }]))),
    };
}
