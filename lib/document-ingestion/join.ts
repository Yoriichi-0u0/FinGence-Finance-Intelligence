/**
 * Joining separate files of one side (monthly bank statements, or monthly ledgers) into one longer period.
 *
 * Each file has already been read and checked on its own, by the same readers as a single file. Here the files must prove
 * that they belong together: one business, one currency, one account, no days twice, no month missing and, where they print
 * balances, each closing where the next opens. If code cannot show that, nothing is joined and the person reads why. Only
 * rows are joined, never bytes, so every record keeps its file and its line there. Pure: no I/O, no model.
 */
import Papa from 'papaparse';
import type { CashSource } from '../poc-reconciliation/contracts';
import { periodRange, type LenientCashSource } from '../poc-reconciliation/engine';
import { plain, type AccountFacts } from '../interpretation/account-facts';
import type { Check, ProcessedDocument } from './ingest';

export type JoinSide = 'BANK' | 'LEDGER';
/** The files of one side that were joined, in date order, with what was checked and what could not be. */
export type JoinedFiles = { side: JoinSide; files: { name: string; from: string; to: string; rows: number }[]; months: string[]; checks: Check[]; notes: string[] };
export type NotJoinedCode = 'NOT_READ' | 'OTHER_BUSINESS' | 'OTHER_CURRENCY' | 'OTHER_ACCOUNT' | 'ACCOUNT_NOT_PRINTED' | 'SAME_FILE' | 'OVERLAP' | 'GAP' | 'BALANCE' | 'TOO_MANY_ROWS';
/** Why the files were not joined, and what to do, in words for a person who knows finance and not FinGence. */
export type NotJoined = { side: JoinSide | null; code: NotJoinedCode; why: string; next: string };
/** `facts`: what an AI-read file prints about its account. A file in the standard layout has none: it prints the account on every row, and no balance. */
export type JoinPart = { doc: ProcessedDocument; read: LenientCashSource; bytes: Uint8Array; facts?: AccountFacts | null };

/** The most rows one side may hold: what one file may hold, too. */
export const MAX_JOINED_ROWS = 5_000;
export const sideWords: Record<JoinSide, string> = { BANK: 'bank statements', LEDGER: 'ledgers' };
const monthWords = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayWords = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const listed = (items: string[]) => items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0];
export const periodWords = (months: string[]) => months.length > 1 ? `${monthWords(months[0])} to ${monthWords(months.at(-1)!)}` : monthWords(months[0]);

/** Every date the file shows, held-back rows included where their date could be read. */
const datesOf = (p: JoinPart) => [...p.read.source.rows.map(r => r.date), ...[...p.read.heldBack, ...p.doc.interpretation?.heldBack ?? []].flatMap(h => h.date ?? [])].sort();
const spanOf = (p: JoinPart) => { const d = datesOf(p); return { from: d[0], to: d.at(-1)! }; };
/** In date order; the fingerprint settles a tie, so the order the files were chosen in never matters. */
export const inDateOrder = (parts: JoinPart[]) => [...parts].sort((a, b) => { const x = spanOf(a), y = spanOf(b); return x.from.localeCompare(y.from) || x.to.localeCompare(y.to) || a.doc.sha256.localeCompare(b.doc.sha256); });
const amountWords = (cents: bigint) => { const a = (cents < 0n ? -cents : cents).toString().padStart(3, '0'); return `${cents < 0n ? '-' : ''}${a.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ',')}.${a.slice(-2)}`; };
/**
 * The account numbers of a bank statement, in one spelling (no spaces or hyphens, hidden digits as `*`): what an AI-read file
 * prints, or those on the accepted rows of a file in the standard layout ('' where a row has none; a held-back row says
 * nothing about the account).
 */
function accountsOf(p: JoinPart): string[] {
    if (p.facts) return p.facts.accounts;
    const { data } = Papa.parse<Record<string, string>>(new TextDecoder().decode(p.bytes).replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy' });
    const accepted = new Set(p.read.source.rows.map(r => r.row));
    // The readers number rows with the header as 1 and blank lines left out, as here.
    return [...new Set(data.filter((_, i) => accepted.has(i + 2)).map(r => plain(r.AccountNumber ?? '')))];
}
/** The cash account a ledger names. Files in the standard layout all call it 1000-BANK; null when an AI-read one names none. */
const ledgerAccount = (p: JoinPart) => p.facts ? p.facts.cashAccount : '1000-BANK';
/** One spelling for "1000 Bank", "1000-BANK" and "1000  bank". */
const spelling = (name: string) => name.toLowerCase().replace(/[\s-]+/g, ' ').trim();
/** The standard layout calls every cash account 1000-BANK. That fits a printed name with the same code and first word, such as "1000 Bank - Current Account". */
const fitsStandard = (name: string) => /^1000 bank(?: |$)/.test(spelling(name));
/** What the printed account of each file is, or null where it prints none. */
function printedAccount(side: JoinSide, p: JoinPart) { const a = side === 'BANK' ? accountsOf(p) : [ledgerAccount(p) ?? '']; return a.length === 1 && a[0] ? a[0] : null; }
/** Whether one file closes where the next one opens. `EMPTY`: both at zero, which any two accounts can be. */
function carriedOver(a: JoinPart, b: JoinPart): 'NOT_PRINTED' | 'BROKEN' | 'EMPTY' | 'YES' {
    const closing = a.facts?.closing ?? null, opening = b.facts?.opening ?? null;
    return closing === null || opening === null ? 'NOT_PRINTED' : closing !== opening ? 'BROKEN' : closing === 0n ? 'EMPTY' : 'YES';
}
const changesOf = (parts: JoinPart[]) => parts.slice(1).map((p, i) => carriedOver(parts[i], p));
/** The first file whose account nothing shows: it prints none, and no balance ties it to a file that does (or, where none does, to the first). */
function unprovenAccount(side: JoinSide, parts: JoinPart[], changes: ReturnType<typeof changesOf>): number | null {
    const shown = parts.map(p => printedAccount(side, p) !== null);
    const from = shown.some(Boolean) ? shown : parts.map((_, i) => i === 0), reached = [...from];
    for (let i = 1; i < parts.length; i++) if (reached[i - 1] && changes[i - 1] === 'YES') reached[i] = true;
    for (let i = parts.length - 2; i >= 0; i--) if (reached[i + 1] && changes[i] === 'YES') reached[i] = true;
    const at = reached.indexOf(false);
    return at < 0 ? null : at;
}
/** How a difference between the files is worded: one file, several files, and all of them together. */
type Wording = { is: string; are: string; all: string };
/**
 * Why the files do not agree on a value, or null when they do. "The others" is said only when all the others really share
 * one value; otherwise two files are named one by one, and more are counted by value. `every`: false when some files say
 * nothing about it, so that nothing is claimed about them.
 */
function disagreement(words: string, files: { name: string; value: string }[], w: Wording, every = true): string | null {
    const groups = new Map<string, string[]>();
    for (const f of files) groups.set(f.value, [...(groups.get(f.value) ?? []), f.name]);
    if (groups.size < 2) return null;
    if (files.length === 2 && every) return `${files[0].name} ${w.is} ${files[0].value}, and ${files[1].name} ${w.is} ${files[1].value}.`;
    const sorted = [...groups].sort((a, b) => b[1].length - a[1].length), [[common], [odd, names]] = sorted;
    if (every && sorted.length === 2 && names.length === 1) return `${names[0]} ${w.is} ${odd}, and the others ${w.are} ${common}.`;
    return `The ${words} ${w.all}: ${listed(sorted.map(([value, n]) => `${value} (${n.length} ${n.length === 1 ? 'file' : 'files'})`))}.`;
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
    const valueOf = (value: (p: JoinPart) => string) => parts.map(p => ({ name: p.doc.name, value: value(p) }));
    const business = disagreement(words, valueOf(p => p.read.source.businessId), { is: 'is for', are: 'are for', all: 'are for more than one business' });
    // A file that prints no business ID goes by its account number, so a difference there is a second account.
    const goesByNumber = side === 'BANK' && parts.every(p => p.facts && printedAccount(side, p) === plain(p.read.source.businessId));
    if (business && !goesByNumber) return no('OTHER_BUSINESS', business, 'Choose the files of one business and process again.');
    const currency = disagreement(words, valueOf(p => p.read.source.currency), { is: 'is in', are: 'are in', all: 'are in more than one currency' });
    if (currency) return no('OTHER_CURRENCY', currency, 'Choose files in one currency and process again.');
    if (side === 'BANK') {
        const printed = parts.map(p => ({ name: p.doc.name, accounts: accountsOf(p) }));
        const mixed = printed.find(p => p.accounts.length > 1 && !p.accounts.includes(''));
        if (mixed) return no('OTHER_ACCOUNT', `${mixed.name} holds more than one account: ${listed(mixed.accounts)}.`, 'Choose the statements of one account and process again.');
        const blank = printed.find(p => p.accounts.includes(''));
        if (blank) return no('ACCOUNT_NOT_PRINTED', `${blank.name} does not print its account number, so nothing shows that it is the same account.`, 'Use an export that includes the account number, or one file for the whole period.');
        const known = printed.filter(p => p.accounts.length), account = disagreement(words, known.map(p => ({ name: p.name, value: p.accounts[0] })), { is: 'is from the account', are: 'are from', all: 'are from more than one account' }, known.length === parts.length);
        if (account) return no('OTHER_ACCOUNT', account, 'Choose the statements of one account and process again.');
    } else {
        // Beside names that all fit it, a file in the standard layout has nothing more to say. The printed names must still agree with each other.
        const printed = parts.flatMap(p => p.facts?.cashAccount ?? []), fits = printed.length > 0 && printed.every(fitsStandard);
        const named = parts.flatMap(p => { const name = ledgerAccount(p); return name && !(fits && !p.facts) ? [{ name: p.doc.name, value: name }] : []; }), as = new Map<string, string>();
        for (const n of named) if (!as.has(spelling(n.value))) as.set(spelling(n.value), n.value);
        const account = disagreement(words, named.map(n => ({ ...n, value: as.get(spelling(n.value))! })), { is: 'is for the account', are: 'are for', all: 'are for more than one account' }, named.length === parts.length);
        if (account) return no('OTHER_ACCOUNT', account, 'Choose the ledgers of one cash account and process again.');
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
    // A file read by AI may print its balances. Then each must close where the next one opens.
    const CHECK = 'A transaction may be missing or read wrongly, or a file may belong to another account. Compare them with the originals and process again.';
    for (const p of parts) { const c = p.facts?.conflict; if (c) return no('BALANCE', c.side === 'opening' ? `${p.doc.name} prints an opening balance of ${amountWords(c.stated)}, but its transactions start from ${amountWords(c.reached)}.` : `${p.doc.name} prints a closing balance of ${amountWords(c.stated)}, but its transactions end at ${amountWords(c.reached)}.`, CHECK); }
    const changes = changesOf(parts), broken = changes.indexOf('BROKEN');
    // Payments can be missing next to a bad row, and only the balance carried over would show it. So the check is never skipped for one.
    const hides = (p: JoinPart, end: 'opening' | 'closing') => !!p.facts?.hidden?.includes(end), has = (p: JoinPart, end: 'opening' | 'closing') => hides(p, end) || (p.facts?.[end] ?? null) !== null;
    for (const [i, b] of parts.slice(1).entries()) {
        const a = parts[i], end = hides(a, 'closing') && has(b, 'opening');
        if (end || hides(b, 'opening') && has(a, 'closing')) return no('BALANCE', `${(end ? a : b).doc.name} has a row at its ${end ? 'end' : 'start'} that cannot be read, so the balance it ${end ? 'closes' : 'opens'} with is not known.`, 'Correct that row in the original file and process again. Without the balance, nobody can see whether payments are missing between the files.');
    }
    if (broken >= 0) return no('BALANCE', `${parts[broken].doc.name} closes at ${amountWords(parts[broken].facts!.closing!)}, but ${parts[broken + 1].doc.name} opens at ${amountWords(parts[broken + 1].facts!.opening!)}.`, CHECK);
    const alone = unprovenAccount(side, parts, changes);
    if (alone !== null) return no('ACCOUNT_NOT_PRINTED', `${parts[alone].doc.name} does not ${side === 'BANK' ? 'print its account number' : 'name its cash account'}, and ${changes[alone - 1] === 'EMPTY' || changes[alone] === 'EMPTY' ? 'a balance of zero does not show that it is the same account' : 'no balance carried over from another file shows that it is the same account'}.`,
        `Use an export that ${side === 'BANK' ? 'includes the account number' : 'names the account'}, or one file for the whole period.`);
    const rows = parts.reduce((n, p) => n + p.read.rows, 0);
    if (rows > MAX_JOINED_ROWS) return no('TOO_MANY_ROWS', `Together the ${words} hold ${rows.toLocaleString('en-US')} transactions, and one run takes at most ${MAX_JOINED_ROWS.toLocaleString('en-US')}.`, 'Choose fewer months and process again.');
    return null;
}

/** What was joined, once `whyNotJoined` found nothing. */
export function describeJoin(side: JoinSide, parts: JoinPart[]): JoinedFiles {
    const files = parts.map(p => ({ name: p.doc.name, ...spanOf(p), rows: p.read.source.rows.length })), { businessId, currency } = parts[0].read.source;
    const months = [...new Set(parts.flatMap(p => p.read.source.rows.map(r => r.date.slice(0, 7))))].sort(), id = side.toLowerCase();
    // Ledgers in the standard layout beside ones that AI read: they fit the printed name (`whyNotJoined`) and are counted apart from it.
    const n = parts.length, standard = side === 'LEDGER' && parts.some(p => p.facts) ? parts.filter(p => !p.facts).length : 0;
    const shown = parts.flatMap(p => standard && !p.facts ? [] : printedAccount(side, p) ?? []), account = shown[0] ?? '', others = n - shown.length - standard;
    const rest = (k: number) => standard && others ? k === 1 ? 'One' : `${k}` : k === 1 ? 'The other' : 'The others';
    const changes = changesOf(parts), compared = changes.filter(c => c !== 'NOT_PRINTED').length;
    const passed = (key: string, label: string, detail: string): Check => ({ id: `join-${id}-${key}`, label, passed: true, detail });
    const [number, print] = side === 'BANK' ? ['number', 'print'] : ['cash account', 'name'];
    const accountDetail = side === 'LEDGER' && parts.every(p => !p.facts) ? `${account} on every row, checked as each file was read` : !others && !standard ? `${account} in all ${n} files`
        : shown.length ? [`${account} in ${shown.length} of ${n} files.`, standard ? `${rest(standard)} ${standard === 1 ? 'is' : 'are'} in the standard layout, which calls it 1000-BANK.` : '',
            others ? `${rest(others)} ${others === 1 ? `${print}s no ${number} and is` : `${print} no ${number} and are`} tied to ${shown.length === 1 ? 'it' : 'them'} by the balance carried over.` : ''].filter(Boolean).join(' ')
            : `No file ${print}s its ${number}. Each one opens with the balance the one before it closed with.`;
    const silent = parts.filter((p, i) => (i < n - 1 && (p.facts?.closing ?? null) === null) || (i > 0 && (p.facts?.opening ?? null) === null)).map(p => p.doc.name);
    return {
        side, files, months,
        checks: [
            passed('business', 'Same business and currency', `${businessId}, ${currency} in all ${n} files`),
            passed('account', side === 'BANK' ? 'Same account' : 'Same cash account', accountDetail),
            passed('overlap', 'No overlap', 'No two files share a day'),
            passed('gap', 'No missing month', periodWords(months)),
            ...(!compared ? [] : [passed('balance', 'Balances carry over', compared < n - 1 ? `${compared} of ${n - 1} changes from one file to the next could be compared, and ${compared === 1 ? 'it agrees' : 'they agree'} to the cent`
                : `${n === 2 ? 'The change from one file to the next agrees' : `All ${compared} changes from one file to the next agree`} to the cent: ${amountWords(parts[0].facts!.opening!)} at the start, ${amountWords(parts[n - 1].facts!.closing!)} at the end`)]),
        ],
        notes: [
            ...(/[*xX•]/.test(account) && side === 'BANK' ? [`The account number is partly hidden (${account}), so only the digits it shows were compared.`] : []),
            ...(standard ? ['The standard layout calls every cash account 1000-BANK, so only the start of the name, "1000 Bank", was compared.'] : []),
            ...(!shown.length ? [`These files ${print} no ${side === 'BANK' ? 'account number' : 'cash account'}, so the balance carried over from file to file stands in for it.`] : []),
            ...(!compared ? side === 'BANK' ? ['These files print no balances, so FinGence could not check that one closes where the next opens.'] : []
                : compared < n - 1 ? [silent.length === 1 ? `${silent[0]} prints no balance, so FinGence could not check that it closes where the next opens.` : `${listed(silent)} print no balances, so FinGence could not check that they close where the next open.`] : []),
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
