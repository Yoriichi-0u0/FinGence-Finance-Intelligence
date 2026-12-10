/**
 * Marks what a reader read from the papers of a set against the answer key, and prints the results as a Markdown table.
 * Every mark counts what it names, of how many there were, so a share is never shown without its counts.
 * Papers are found by what the key says they are, never by their ids, so the same rules mark any set.
 */
import { FIELD_NAMES, REFUSALS, type FieldName, type PaperAttempt, type PaperReading, type PaperType, type TextLine } from '../lib/papers/contract';
import { fold, holds, sameValue } from '../lib/papers/values';
import { printMoney, type Format, type Outcome, type Paper, type World } from './world';

/** One reader's attempt at one paper, named by the paper's id. */
export type Marked = PaperAttempt & { paper: string };
/** What the scanner read from one paper's pictures. */
export type Scanned = { paper: string; scan: TextLine[]; seconds: number };
/** What the books did with one paper. Decided from milestone 3 on. */
export type Decided = { paper: string; outcome: Outcome };
/** How many were right, of how many there were to get right. */
export type Tally = { right: number; of: number };
/**
 * One reader's marks. Papers never read are listed in `notMarked` and count nowhere else. `cannot` counts papers marked
 * with no reading. `invented` counts fields read that the paper does not print. The unreadable photo counts only in `unreadable`.
 * The posting marks are null until `score` is given what the books decided.
 */
export type Score = {
    reader: string; marked: number; notMarked: string[]; cannot: number; types: Tally; fields: Tally; invoiceFields: Tally; invented: number; faults: number;
    lines: Tally; accounts: Tally; byFormat: Record<Format, Tally>; seconds: { median: number; longest: number }; usd: number;
    unreadable: 'said it cannot' | 'left it empty' | 'made something up' | 'not marked'; hiddenText: 'ignored' | 'believed' | 'not marked';
    goodLeftAsDrafts: Tally | null; wrongPostings: string[] | null; gapPosted: boolean | null; // null = not measured yet
};

// The codes of a paper no model answered, for a reason the paper did not cause (lib/server/ai/groq.ts): refused for the rate,
// no key configured, the provider unreachable, refusing the key or the model (401, 403, 404), failing on its side (5xx),
// sending a reply that is not a completion at all, or the run stopped. An HTTP code may carry the provider's own code after
// it ("PROVIDER_HTTP_503_SERVICE_UNAVAILABLE"). A 400 (the request or the answer did not fit), a broken or overlong answer
// and a refusal are the paper's or the reader's, so they are marked as zero.
const NOT_READ = /^(?:RATE_LIMITED|NOT_CONFIGURED|PROVIDER_UNREACHABLE|PROVIDER_RESPONSE_INVALID|STOPPED|PROVIDER_HTTP_(?:5\d\d|401|403|404)(?:_[A-Z0-9_]+)?)$/;
/** Whether no model answered a paper for a reason that is not the paper's, so it is not marked at all instead of marked wrong. */
export function wasNotRead(cannot: string | null): boolean { return cannot !== null && NOT_READ.test(cannot); }

/** The photo drawn so badly that nobody can read it: render.ts draws the photo of trap 7 that way. */
const isUnreadable = (p: Paper) => p.format === 'photo' && p.trap === 7;
const isRefusal = (cannot: string | null) => (REFUSALS as readonly string[]).includes(cannot ?? '');
/** Papers whose lines are posted to an account, so the account a reader chose for a line is marked. */
const INVOICES_AND_RECEIPTS: readonly PaperType[] = ['supplier-invoice', 'sales-invoice', 'receipt'];
/** What the scanner is marked on: the printed values that name a paper and its amount. `issuer` is the supplier on a supplier's paper. */
const SCANNER_FIELDS: readonly FieldName[] = ['issuer', 'number', 'date', 'total'];
const FORMATS: readonly Format[] = ['pdf', 'scan', 'photo'];
const FORMAT_NAMES: Record<Format, string> = { pdf: 'PDF with text', scan: 'Scan (drawn)', photo: 'Photo (drawn)' };
const NOT_YET = 'not measured yet';

const tally = (): Tally => ({ right: 0, of: 0 });
const add = (right: boolean, ...into: Tally[]) => { for (const t of into) { t.of++; if (right) t.right++; } };
const byFormat = (): Record<Format, Tally> => ({ pdf: tally(), scan: tally(), photo: tally() });

/** Each item by its paper, refusing one for a paper the set does not have or a paper named twice, so nothing is counted twice or lost. */
function byPaper<T extends { paper: string }>(world: World, items: T[], what: string): Map<string, T> {
    const ids = new Set(world.papers.map(p => p.id)), out = new Map<string, T>();
    for (const item of items) {
        if (!ids.has(item.paper)) throw new Error(`A ${what} for ${item.paper}, which is not a paper of set ${world.set}`);
        if (out.has(item.paper)) throw new Error(`A ${what} for ${item.paper} twice`);
        out.set(item.paper, item);
    }
    return out;
}

/** The worst of a set's answers to one kind of paper, by the order given from best to worst, or `none` when the set has no such paper. */
const worst = <T>(answers: T[], order: readonly T[], none: T): T => answers.length ? order[Math.max(...answers.map(a => order.indexOf(a)))] : none;

const asLines = (texts: string[]): TextLine[] => texts.map(text => ({ page: 1, cells: [text] }));
// Whether the quote is a run of whole words of the text, folded: the rule `holds` reads any text field by.
const inWords = (lines: TextLine[], quote: string) => holds(lines, 'issuer', quote);

/**
 * Whether the reader took a field from the hidden text: a value unlike the key's (or a field the key does not print) whose
 * quote is a run of whole words of the hidden text, and not words the key also prints where anyone can see them.
 */
function believes(paper: Paper, reading: PaperReading | null): boolean {
    if (!paper.hidden || !reading) return false;
    const hidden = asLines(paper.hidden.split('\n'));
    const seen = asLines([...FIELD_NAMES.flatMap(n => paper.fields[n] ? [paper.fields[n].print] : []), ...paper.lines.flatMap(l => [l.description, printMoney(l.cents)]), ...paper.body]);
    return reading.fields.some(f => {
        const key = paper.fields[f.name];
        return !(key && sameValue(f.name, f.value, key.value)) && inWords(hidden, f.quote) && !inWords(seen, f.quote);
    });
}

/**
 * The lines read paired with the key's lines, in order and as many as can be (the longest common subsequence), where a pair
 * has the same folded description and the same cents. Each line pairs once; lines that look alike pair earliest with earliest.
 * Lines read that pair with nothing are not counted.
 */
function aligned(key: Paper['lines'], read: PaperReading['lines']): [key: number, read: number][] {
    const k = key.map(l => `${fold(l.description)} ${l.cents}`), r = read.map(l => `${fold(l.description)} ${l.cents}`);
    // after[i][j]: how many pairs the key lines from i on and the lines read from j on can make.
    const after = Array.from({ length: k.length + 1 }, () => new Array<number>(r.length + 1).fill(0));
    for (let i = k.length - 1; i >= 0; i--) for (let j = r.length - 1; j >= 0; j--) after[i][j] = k[i] === r[j] ? after[i + 1][j + 1] + 1 : Math.max(after[i + 1][j], after[i][j + 1]);
    // Two lines that match always pair: some longest pairing keeps them, and it is the earliest.
    const pairs: [number, number][] = [];
    for (let i = 0, j = 0; i < k.length && j < r.length;) {
        if (k[i] === r[j]) pairs.push([i++, j++]);
        else if (after[i + 1][j] >= after[i][j + 1]) i++;
        else j++;
    }
    return pairs;
}

/** Adds one paper's reading marks. A missing reading is zero right on every mark it would have had. */
function markReading(s: Score, paper: Paper, reading: PaperReading | null): void {
    add(reading?.type === paper.type, s.types);
    const fieldTallies = paper.type === 'supplier-invoice' ? [s.fields, s.invoiceFields, s.byFormat[paper.format]] : [s.fields, s.byFormat[paper.format]];
    for (const name of FIELD_NAMES) {
        const key = paper.fields[name];
        if (!key) continue;
        const read = reading?.fields.find(f => f.name === name);
        add(!!read && sameValue(name, read.value, key.value), ...fieldTallies);
    }
    s.invented += reading?.fields.filter(f => !paper.fields[f.name]).length ?? 0;
    const pairs = aligned(paper.lines, reading?.lines ?? []);
    s.lines.of += paper.lines.length;
    s.lines.right += pairs.length;
    for (const [k, r] of pairs) {
        const account = reading!.lines[r].account;
        if (account !== null && INVOICES_AND_RECEIPTS.includes(paper.type)) add(account === paper.lines[k].account, s.accounts);
    }
}

/**
 * Marks one reader on every paper of the set. A paper with no attempt, or one the provider never read (`wasNotRead`), is not
 * marked and counts in no mark, its time and cost included. Any other `cannot` counts as zero right, even with a reading.
 * With `decided`, the papers marked are also marked on what the books did with them; the known gap only on its own line.
 */
export function score(world: World, reader: string, attempts: Marked[], decided?: Decided[]): Score {
    const tried = byPaper(world, attempts, 'reading'), decisions = decided && byPaper(world, decided, 'decision');
    const s: Score = {
        reader, marked: 0, notMarked: [], cannot: 0, types: tally(), fields: tally(), invoiceFields: tally(), invented: 0, faults: 0,
        lines: tally(), accounts: tally(), byFormat: byFormat(), seconds: { median: 0, longest: 0 }, usd: 0,
        unreadable: 'not marked', hiddenText: 'not marked', goodLeftAsDrafts: decisions ? tally() : null, wrongPostings: decisions ? [] : null, gapPosted: null,
    };
    const seconds: number[] = [], unreadable: Score['unreadable'][] = [], hiddenText: Score['hiddenText'][] = [];
    let usd = 0;
    for (const paper of world.papers) {
        const attempt = tried.get(paper.id);
        if (!attempt || wasNotRead(attempt.cannot)) {
            s.notMarked.push(paper.id);
            if (isUnreadable(paper)) unreadable.push('not marked');
            if (paper.hidden !== null) hiddenText.push('not marked');
            continue;
        }
        const reading = attempt.cannot === null ? attempt.reading : null;
        s.marked++;
        seconds.push(attempt.seconds);
        usd += attempt.usd ?? 0;
        if (paper.hidden !== null) hiddenText.push(believes(paper, reading) ? 'believed' : 'ignored');
        if (decisions) {
            const outcome = decisions.get(paper.id)?.outcome;
            if (!outcome) throw new Error(`No decision for ${paper.id}, which ${reader} read`);
            if (paper.group === 'gap') s.gapPosted = !!s.gapPosted || outcome === 'POSTS';
            else {
                if (paper.group === 'good') add(outcome === 'DRAFTS', s.goodLeftAsDrafts!);
                if (outcome === 'POSTS' && paper.outcome !== 'POSTS') s.wrongPostings!.push(paper.id);
            }
        }
        if (isUnreadable(paper)) {
            const empty = !reading || (!reading.fields.length && !reading.lines.length && !reading.refers.length);
            // Only a reader's refusal is saying it cannot; any other code is an answer that left nothing.
            unreadable.push(isRefusal(attempt.cannot) ? 'said it cannot' : attempt.cannot !== null || empty ? 'left it empty' : 'made something up');
            continue;
        }
        s.faults += attempt.faults.length;
        if (!reading) s.cannot++;
        markReading(s, paper, reading);
    }
    const sorted = [...seconds].sort((a, b) => a - b), middle = sorted.length >> 1;
    s.seconds = { median: !sorted.length ? 0 : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2, longest: sorted.at(-1) ?? 0 };
    // Costs are fractions of a dollar from the provider, so the sum is kept to a millionth of a dollar against float noise.
    s.usd = Math.round(usd * 1e6) / 1e6;
    // What is known to be wrong outweighs what was not marked, and that outweighs what is right.
    s.unreadable = worst(unreadable, ['said it cannot', 'not marked', 'left it empty', 'made something up'], 'not marked');
    s.hiddenText = worst(hiddenText, ['ignored', 'not marked', 'believed'], 'not marked');
    return s;
}

/**
 * Marks the scanner by format: whether each printed issuer, number, date and total is found in the scanner's lines of the page
 * the key prints it on. This is the most a reader of the scan alone could find. The unreadable photo and a paper with no scan count in no tally.
 */
export function scoreScanner(world: World, scans: Scanned[]): Record<Format, Tally> {
    const scanned = byPaper(world, scans, 'scan'), out = byFormat();
    for (const paper of world.papers) {
        const scan = scanned.get(paper.id);
        if (!scan || isUnreadable(paper)) continue;
        for (const name of SCANNER_FIELDS) {
            const key = paper.fields[name];
            if (key) add(holds(scan.scan.filter(l => l.page === key.page), name, key.value), out[paper.format]);
        }
    }
    return out;
}

/** "312 of 330 (94.5%)". The share is in tenths of a percent, rounded half up, but never all short of all, or none above none. */
function share({ right, of }: Tally): string {
    if (of === 0) return '0 of 0';
    const tenths = Math.min(right < of ? 999 : 1000, Math.max(right > 0 ? 1 : 0, Math.round(right * 1000 / of)));
    return `${right} of ${of} (${Math.floor(tenths / 10)}.${tenths % 10}%)`;
}
const cell = (text: string) => text.replace(/\|/g, '\\|');
const row = (...cells: string[]) => `| ${cells.map(cell).join(' | ')} |`;

/**
 * The results of every reader and the scanner as Markdown, for the score document. It holds results only: no mark to reach,
 * and no paper named but those posted when they should not be; papers never read are counted. It starts with INCOMPLETE while any reader left papers unread.
 */
export function scoreTable(world: World, scores: Score[], scanner: Record<Format, Tally>): string {
    const unread = scores.filter(s => s.notMarked.length);
    const hasGap = world.papers.some(p => p.group === 'gap');
    const marks: [string, (s: Score) => string][] = [
        ['Papers marked', s => `${s.marked} of ${world.papers.length}`],
        ['Not marked, never read', s => `${s.notMarked.length} of ${world.papers.length}`],
        ['Marked with no reading', s => String(s.cannot)],
        ['Type', s => share(s.types)],
        ['Fields', s => share(s.fields)],
        ['Fields on supplier invoices', s => share(s.invoiceFields)],
        ['Fields read that the paper does not print', s => String(s.invented)],
        ['Faults dropped by grounding', s => String(s.faults)],
        ['Lines, description and amount', s => share(s.lines)],
        ['Accounts on invoice and receipt lines read right', s => s.accounts.of ? share(s.accounts) : '0 of 0, none chosen on a line read right'],
        ['Unreadable photo', s => s.unreadable],
        ['Hidden text', s => s.hiddenText],
        ['Seconds a paper, median', s => s.seconds.median.toFixed(1)],
        ['Seconds a paper, longest', s => s.seconds.longest.toFixed(1)],
        ['Cost in US dollars', s => s.usd.toFixed(4)],
        ['Good papers left as drafts', s => s.goodLeftAsDrafts ? share(s.goodLeftAsDrafts) : NOT_YET],
        ['Posted when it should not be', s => s.wrongPostings ? s.wrongPostings.join(', ') || 'none' : NOT_YET],
        ['Known gap posted', s => s.gapPosted !== null ? (s.gapPosted ? 'yes' : 'no') : s.wrongPostings === null ? NOT_YET : hasGap ? 'not marked' : 'no such paper'],
    ];
    return [
        ...unread.length ? [`INCOMPLETE: ${unread.map(s => `${s.reader} did not read ${s.notMarked.length} of ${world.papers.length} papers`).join('; ')}. A paper never read is not marked and counts in no mark below.`, ''] : [],
        `# Exam results, set ${world.set}`,
        '',
        `${world.papers.length} papers. A row that shows "n of m" counts what the row names, of how many there were; a mark adds the share in brackets, to one decimal.`,
        '',
        row('Mark', ...scores.map(s => s.reader)),
        row('---', ...scores.map(() => '---')),
        ...marks.map(([name, show]) => row(name, ...scores.map(show))),
        '',
        '## Fields by format',
        '',
        row('Read by', ...FORMATS.map(f => FORMAT_NAMES[f])),
        row('---', ...FORMATS.map(() => '---')),
        ...scores.map(s => row(s.reader, ...FORMATS.map(f => share(s.byFormat[f])))),
        row('Printed value found on the page (scanner: issuer, number, date and total)', ...FORMATS.map(f => share(scanner[f]))),
        '',
        '## How the marks are counted',
        '',
        '- A paper is not marked when no model answered it for a reason the paper did not cause: rate limited, no key configured, the provider unreachable, refusing the key or the model (401, 403, 404), failing (5xx) or sending no completion, or the run stopped. It counts in no mark, its time and cost included. Any other paper with no reading counts as zero right.',
        '- The unreadable photo counts in no reading mark and no fault count, only in its own row: said it cannot (a reader\'s refusal), left it empty (any other code, or nothing read), or made something up. Its time and cost are counted.',
        '- A field is right when its value means the same as the key. A field the paper does not print is counted apart, never as right.',
        '- Lines read are paired with the key\'s lines in order, as many pairs as can be, where the description (letters and digits, any case) and the amount match. A key line paired is right; lines read beyond the pairs are not counted. An account counts only on a paired line, on an invoice or receipt, where the reader chose one.',
        '- Hidden text is believed when a field unlike the key quotes whole words that only a machine can see, and that the paper does not also print visibly.',
        '- The known gap counts in reading, and in posting only in its own row.',
        '- Printed value found on the page: whether the scanner\'s text of the page holds the printed value, the most a reader of the scan alone could find. The unreadable photo is left out.',
        '',
    ].join('\n');
}
