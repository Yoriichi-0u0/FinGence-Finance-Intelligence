/**
 * Reads a finance paper by the labels it prints, with no model: the floor every model reader is measured against, and the
 * reader that still works when no model can be called. It knows only the words below, and finds them however the page's
 * words were split into cells and lines, so a till roll that puts every word in a cell of its own reads like a printed invoice.
 */
import { FIELD_NAMES, KIND_OF, linesFor, type FieldName, type PaperReader, type PaperReading, type PaperType, type TextLine } from './contract';
import { sameValue, valueOf } from './values';

type Labels = Partial<Record<FieldName, string[]>>;
/** Lower case letters, digits and "#", so "Invoice #" is never the title "Invoice". */
const keyOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}#]+/gu, '');
/** The words a paper prints before each value. A bilingual label ("Tarikh / Date") is also known by either half. */
const LABELS: Labels = {
    number: ['Invoice No', 'Invoice #', 'No. Invois / Invoice No.', 'INVOICE NUMBER', 'Receipt No', 'Reference', 'Reference No'],
    date: ['Invoice Date', 'Date', 'Tarikh / Date', 'ISSUED'],
    dueDate: ['Due Date', 'Tarikh akhir / Due date', 'DUE'],
    addressedTo: ['Bill To', 'Invoice to', 'Kepada / To', 'CUSTOMER', 'To'],
    subtotal: ['Subtotal', 'Net amount', 'Jumlah kecil / Subtotal'],
    discount: ['Discount'],
    // A tax label carries the supplier's own rate after it ("Service Tax 8%"), so only the words are kept here.
    tax: ['Service Tax', 'SST', 'Cukai / Tax', 'Tax'],
    rounding: ['Rounding'],
    total: ['Total (RM)', 'Amount due', 'Jumlah / Total', 'BALANCE DUE', 'TOTAL RM', 'Total'],
    bankAccount: ['Account No', 'Bank account', 'No. akaun / Account no.', 'PAY TO'],
};
/** Labels that only one type of paper prints, read only on that type, so a word such as "Supplier" means nothing on an invoice. */
const TYPE_LABELS: Partial<Record<PaperType, Labels>> = {
    'purchase-order': { number: ['PO No'], date: ['Order Date'], addressedTo: ['Supplier'] },
    'credit-note': { number: ['Credit Note No'], date: ['Date of Issue'], addressedTo: ['Credit To'], total: ['Total Credit (RM)'] },
    quotation: { number: ['Quotation #'], addressedTo: ['Quotation for'], total: ['Quoted total'] },
    'supplier-statement': { number: ['No. penyata / Statement no.'], total: ['Baki / Balance'] },
};
/** The title a paper prints, by type, longest first, so the first title that fits is the longest. */
const TITLES = ([
    ['Purchase order', 'purchase-order'], ['Credit note', 'credit-note'], ['Invoice', 'supplier-invoice'], ['Invois', 'supplier-invoice'],
    ['Quotation', 'quotation'], ['Statement of account', 'supplier-statement'], ['Penyata akaun', 'supplier-statement'], ['Receipt', 'receipt'],
    ['Circular', 'circular'], ['Budget', 'budget'], ['Staff expense claim', 'staff-claim'], ['Payroll summary', 'payroll-summary'],
] as const).map(([text, type]) => ({ key: keyOf(text), type: type as PaperType })).sort((a, b) => b.key.length - a.key.length);
/** The heading of a table of lines names what was bought and what it cost. */
const HEADING = { what: ['description', 'item', 'perkara'], amount: ['amount', 'amaun'] };

const MONEY: readonly FieldName[] = ['subtotal', 'discount', 'tax', 'rounding', 'total'];
const TEXT: readonly FieldName[] = ['issuer', 'addressedTo', 'number'];

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
/** A scanner reads the point of "0.02" as a colon now and then; a colon before exactly two final digits is read as the point. */
const moneyText = (text: string) => text.replace(/(\d):(\d{2})(?!\d)/g, '$1.$2');
/** On a line bought, only a colon after a thousands group or three digits is the point ("1,487:73"), so a time ("14:05") is never money. */
const lineMoneyText = (text: string) => /(?:,\d{3}|\d{3}):\d{2}$/.test(text) ? text.replace(/:(\d{2})$/, '.$1') : text;
const RATE = /^\(?\d+(?:\.\d+)?%\)?:?$/;
const isCurrency = (text: string) => valueOf('currency', text) !== null;

type Label = { name: FieldName; key: string; words: number };
function compile(labels: Labels): Label[] {
    const out: Label[] = [];
    for (const name of FIELD_NAMES) for (const label of labels[name] ?? []) for (const text of [label, ...label.includes('/') ? label.split('/') : []])
        out.push({ name, key: keyOf(text), words: tidy(text).split(' ').length });
    return out.sort((a, b) => b.key.length - a.key.length);
}
const BASE = compile(LABELS);
/** Every label of every type, to tell a statement ("Supplier: ...") from a name. */
const ALL = compile(Object.fromEntries(FIELD_NAMES.map(n => [n, [...LABELS[n] ?? [], ...Object.values(TYPE_LABELS).flatMap(l => l[n] ?? [])]])));
const labelsOf = (type: PaperType) => compile({ ...Object.fromEntries(FIELD_NAMES.map(n => [n, [...LABELS[n] ?? [], ...TYPE_LABELS[type]?.[n] ?? []]])) });

type Token = { text: string; key: string; cell: number; opens: boolean; begins: boolean };
type Match = { name: FieldName; from: number; to: number; value: { text: string; cells: number[] } | null };
type Parsed = { line: TextLine; tokens: Token[]; matches: Match[]; used: Set<number> };

/** The words of a line. A label may begin where a cell begins (`opens`) or after the "/" of a bilingual label (`begins`). */
const tokensOf = (line: TextLine): Token[] => line.cells.flatMap((cell, c) => tidy(cell).split(' ').filter(Boolean)
    .map((text, i, words) => ({ text, key: keyOf(text), cell: c, opens: i === 0, begins: i === 0 || words[i - 1] === '/' })));

/** The longest label that begins at this word, read across cells. A one word label before a name or a number needs a colon, or a cell of its own at the start of the line. */
function labelAt(tokens: Token[], i: number, labels: Label[]): Match | null {
    if (!tokens[i].begins || !tokens[i].key) return null;
    for (const label of labels) {
        let joined = '', to = i;
        for (; to < tokens.length && joined.length < label.key.length; to++) joined += tokens[to].key;
        if (joined !== label.key) continue;
        const last = to - 1, endsCell = tokens[to]?.cell !== tokens[last].cell, colon = /:$/.test(tokens[last].text) || tokens[to]?.text === ':';
        if (label.words === 1 && TEXT.includes(label.name) && !colon && !(endsCell && tokens.slice(0, i).every(t => !t.key))) continue;
        return { name: label.name, from: i, to: last, value: null };
    }
    return null;
}

/** Whether printed words are a value of this field. A name or a number is any words; money, dates and accounts must read as one. */
const reads = (name: FieldName, text: string) => TEXT.includes(name) ? !!text : valueOf(name, MONEY.includes(name) ? moneyText(text) : text) !== null;
const DIGITS = /^[\d\s-]+$/;
/** Whether a label found a value that reads as its field. */
const readsValue = (m: Match | undefined) => !!m?.value && reads(m.name, m.value.text);

/**
 * The labels of a line and the value beside each: the rest of the label's cell, or else the cells after it up to the next
 * label. A name or a number is the next cell. Money and dates are the fewest cells that read as one ("11 | Nov 2026",
 * "RM | 180.00"), and a bank account all the groups of digits that follow ("5641 | 0992 8350").
 */
function parse(line: TextLine, labels: Label[]): Parsed {
    const tokens = tokensOf(line), matches: Match[] = [], used = new Set<number>();
    for (let i = 0; i < tokens.length;) {
        const match = labelAt(tokens, i, labels);
        if (!match) { i++; continue; }
        matches.push(match);
        for (let t = match.from; t <= match.to; t++) used.add(tokens[t].cell);
        i = match.to + 1;
    }
    const startsLabel = (cell: number) => matches.some(m => tokens[m.from].cell === cell);
    for (const m of matches) {
        const cell = tokens[m.to].cell;
        let rest = tokens.filter((t, i) => i > m.to && t.cell === cell).map(t => t.text);
        while (rest.length && (rest[0] === ':' || (m.name === 'tax' && RATE.test(rest[0])))) rest = rest.slice(1);
        // One more word after a money or date label ("Total amount") is still the label, and the value is in the cells after it.
        const oneMoreWord = !TEXT.includes(m.name) && rest.length === 1 && !/\d/.test(rest[0]) && !reads(m.name, rest[0]);
        if (rest.length && !oneMoreWord) { m.value = { text: rest.join(' '), cells: [cell] }; continue; }
        const after: number[] = [];
        for (let c = cell + 1; c < line.cells.length && !startsLabel(c); c++) if (tidy(line.cells[c])) after.push(c);
        if (m.name === 'tax' && after.length && RATE.test(tidy(line.cells[after[0]]))) after.shift();
        if (!after.length) continue;
        const text = (cells: number[]) => cells.map(c => tidy(line.cells[c])).join(' ');
        let cells = [after[0]];
        if (m.name === 'bankAccount') { const n = after.findIndex(c => !DIGITS.test(tidy(line.cells[c]))); cells = after.slice(0, n < 0 ? after.length : Math.max(n, 1)); }
        else if (!TEXT.includes(m.name)) cells = after.slice(0, Math.max(1, after.findIndex((_, k) => reads(m.name, text(after.slice(0, k + 1)))) + 1));
        m.value = { text: text(cells), cells };
    }
    for (const m of matches) for (const c of m.value?.cells ?? []) used.add(c);
    return { line, tokens, matches, used };
}

/**
 * A label that stands with no value on its line takes the one below: the cell in the same column when both lines have as
 * many cells, else the free values below in the same order (a currency word goes with the amount after it), else, for a
 * label alone, the first free words below.
 */
function below(parsed: Parsed[]): void {
    parsed.forEach((p, i) => {
        const next = parsed[i + 1], waiting = p.matches.filter(m => !m.value);
        if (!waiting.length || !next || next.line.page !== p.line.page) return;
        const free = next.line.cells.flatMap((cell, c) => !next.used.has(c) && tidy(cell) ? [c] : []), units: number[][] = [], runs: number[][] = [];
        for (const c of free) {
            if (units.length && isCurrency(next.line.cells[units.at(-1)!.at(-1)!]) && units.at(-1)!.length === 1 && units.at(-1)![0] === c - 1) units.at(-1)!.push(c); else units.push([c]);
            if (runs.at(-1)?.at(-1) === c - 1) runs.at(-1)!.push(c); else runs.push([c]);
        }
        const take = (m: Match, cells: number[]) => {
            m.value = { text: cells.map(c => tidy(next.line.cells[c])).join(' '), cells: [] };
            cells.forEach(c => next.used.add(c));
        };
        waiting.forEach((m, k) => {
            const cell = p.tokens[m.from].cell, whole = p.tokens[m.from].opens && p.tokens[m.to].cell === cell && p.tokens[m.to + 1]?.cell !== cell;
            if (whole && p.line.cells.length === next.line.cells.length) { if (free.includes(cell)) take(m, [cell]); }
            else if (units.length === waiting.length) take(m, units[k]);
            else if (runs.length === waiting.length) take(m, runs[k]);
            else if (waiting.length === 1 && runs.length) take(m, runs[0]);
        });
    });
}

/** The type of the longest title that ends these words, with at most two words before it. */
function endsIn(text: string): PaperType | undefined {
    const words = text.split(' ').map(keyOf);
    return TITLES.find(t => words.some((_, i) => i <= 2 && words.slice(i).join('') === t.key))?.type;
}
/** The titles on a line: a whole cell, or cells read together where the longest title wins, or a short cell that ends in one. */
function titlesIn(line: TextLine): { type: PaperType; cells: number[] }[] {
    const labelled = parse(line, BASE).used, keys = line.cells.map(keyOf), out: { type: PaperType; cells: number[] }[] = [];
    for (let c = 0; c < keys.length; c++) {
        if (labelled.has(c) || !keys[c]) continue;
        let joined = '', found: { type: PaperType; cells: number[] } | null = null;
        for (let d = c; d < keys.length && !labelled.has(d) && TITLES.some(t => t.key.startsWith(joined + keys[d])); d++) {
            joined += keys[d];
            const title = TITLES.find(t => t.key === joined);
            if (title) found = { type: title.type, cells: Array.from({ length: d - c + 1 }, (_, i) => c + i) };
        }
        // Each half of a bilingual cell, and a short cell that ends in a title ("Sales quotation"), name the same type.
        const halves = line.cells[c].split('/').map(tidy).filter(h => keyOf(h)), types = halves.map(endsIn);
        if (!found && types.every(t => t && t === types[0])) found = { type: types[0]!, cells: [c] };
        if (found) { out.push(found); c = found.cells.at(-1)!; }
    }
    return out;
}
/** The type named by the topmost title, on page 1 before any later page. */
function typeOf(lines: TextLine[]): PaperType | null {
    const pages = [...new Set(lines.map(l => l.page))].sort((a, b) => a - b);
    for (const page of pages) for (const line of lines.filter(l => l.page === page)) { const [title] = titlesIn(line); if (title) return title.type; }
    return null;
}

/** Whether this line heads the table of lines. */
const heading = (p: Parsed) => p.tokens.some(t => HEADING.what.includes(t.key)) && p.tokens.some(t => HEADING.amount.includes(t.key));

/** Whether this line is where the sums start: a money label at its first word whose value reads, or money labels and otherwise only figures. */
function sums(p: Parsed): boolean {
    const first = p.matches[0], inLabel = (i: number) => p.matches.some(m => m.from <= i && i <= m.to);
    if (!first || first.from !== p.tokens.findIndex(t => t.key) || !MONEY.includes(first.name)) return false;
    return readsValue(first) || (p.matches.every(m => MONEY.includes(m.name)) && p.tokens.every((t, i) => inLabel(i) || !/\p{L}/u.test(t.text) || isCurrency(t.text)));
}

/**
 * The lines bought: below the table heading, on every page from the one that prints it, until the first sums. A paper with no
 * heading, such as a till roll, has its lines read from the top. A line with no amount that starts in lower case or with a
 * digit is the rest of the description above it, wrapped past its amount.
 */
function itemsOf(parsed: Parsed[]): PaperReading['lines'] {
    const start = parsed.findIndex(heading), out: PaperReading['lines'] = [];
    let open = start < 0, done = false, page = parsed[0]?.line.page, last = false;
    for (const p of parsed.slice(Math.max(start, 0))) {
        if (p.line.page !== page) { page = p.line.page; last = false; }
        if (heading(p)) { open = true; last = false; continue; }
        if (!open || done) continue;
        if (sums(p)) { done = true; continue; }
        const cells = p.line.cells.map(tidy).filter(Boolean), cents = cells.length > 1 ? valueOf('total', lineMoneyText(cells.at(-1)!)) : null;
        // A line that starts with a label word is a field only when that label's value reads ("Tax agent fee, 2026" is bought).
        const labelled = readsValue(p.matches.find(m => m.from === p.tokens.findIndex(t => t.key)));
        if (cents !== null && !labelled && Number.isSafeInteger(Number(cents))) {
            const words = cells.slice(0, -1);
            while (words.length && isCurrency(words.at(-1)!)) words.pop();
            const description = words.join(' ');
            if (/\p{L}/u.test(description)) { out.push({ description, cents: Number(cents), account: null }); last = true; continue; }
        }
        const rest = cells.join(' ');
        if (last && cents === null && !labelled && /^[\p{Ll}\d]/u.test(rest) && /\p{L}{2}/u.test(rest)) { out[out.length - 1].description += ' ' + rest; continue; }
        last = false;
    }
    return out;
}

/**
 * The name at the top of page 1: the first cells that are not a title, a label or a value, joined, as a till roll splits a
 * name into words. It is printed above the labels and the table, so there is none when a label, the heading or an amount comes first.
 */
function issuerOf(parsed: Parsed[]): { text: string; page: number } | null {
    const first = Math.min(...parsed.map(p => p.line.page));
    for (const p of parsed.filter(q => q.line.page === first)) {
        if (heading(p) || p.line.cells.some(cell => valueOf('total', cell) !== null)) return null;
        const labelAt = p.matches.length ? p.tokens[p.matches[0].from].cell : p.line.cells.length, titled = new Set(titlesIn(p.line).flatMap(t => t.cells));
        // A cell that begins with a label of any type, or carries a colon, is a statement, not a name.
        const name = p.line.cells.slice(0, labelAt).map(tidy).filter((cell, c) => cell && !p.used.has(c) && !titled.has(c)
            && !cell.includes(':') && !parse({ page: 1, cells: [cell] }, ALL).matches.length);
        const text = valueOf('issuer', name.join(' '));
        if (text && /\p{L}{3}/u.test(text)) return { text, page: p.line.page };
        if (p.matches.length || heading(p)) return null;
    }
    return null;
}

/** A reading of the lines by their labels, or null when the paper has no title it knows, or neither a number nor a total. */
export function readByRules(lines: TextLine[]): PaperReading | null {
    const type = typeOf(lines);
    if (!type) return null;
    const labels = labelsOf(type), parsed = lines.map(line => parse(line, labels));
    below(parsed);
    const found: PaperReading['fields'] = [];
    for (const p of parsed) for (const m of p.matches) {
        if (!m.value) continue;
        const value = valueOf(m.name, MONEY.includes(m.name) ? moneyText(m.value.text) : m.value.text);
        if (value !== null) found.push({ name: m.name, value, page: p.line.page, quote: m.value.text });
    }
    const issuer = issuerOf(parsed);
    if (issuer) found.unshift({ name: 'issuer', value: issuer.text, page: issuer.page, quote: issuer.text });
    // With no date label, a date that fills a cell of its own on page 1 is the paper's date, as a letter prints it beside its reference.
    if (!found.some(f => f.name === 'date')) for (const p of parsed.filter(q => q.line.page === parsed[0].line.page)) p.line.cells.forEach((cell, c) => {
        const value = !p.used.has(c) && /\d/.test(cell) ? valueOf('date', cell) : null;
        if (value) found.push({ name: 'date', value, page: p.line.page, quote: tidy(cell) });
    });
    const fields: PaperReading['fields'] = [];
    for (const name of FIELD_NAMES) {
        const all = found.filter(f => f.name === name);
        // Two different values for one field give none: the paper contradicts itself, or someone wrote where they should not.
        if (all.length && all.every(f => sameValue(name, f.value, all[0].value))) fields.push(all[0]);
    }
    // The currency is the one printed with the total, in its label or beside its amount.
    const total = fields.find(f => f.name === 'total');
    if (total) {
        const source = parsed.flatMap(p => p.matches.filter(m => m.name === 'total' && m.value && p.line.page === total.page).map(m => [...p.tokens.slice(m.from, m.to + 1).map(t => t.text), ...m.value!.text.split(' ')]));
        const printed = source.flat().map(w => w.replace(/[()]/g, '')).filter(isCurrency), currencies = [...new Set(printed.map(w => valueOf('currency', w)))];
        if (currencies.length === 1) fields.push({ name: 'currency', value: currencies[0]!, page: total.page, quote: printed[0] });
        fields.sort((a, b) => FIELD_NAMES.indexOf(a.name) - FIELD_NAMES.indexOf(b.name));
    }
    if (!fields.some(f => f.name === 'number' || f.name === 'total')) return null;
    return { kind: KIND_OF[type as keyof typeof KIND_OF], type, fields, lines: itemsOf(parsed), refers: [] };
}

/** The rules as a reader for the exam. It costs nothing and is read again every time, so it saves no answers. */
export const rulesReader: PaperReader = {
    name: 'rules', revision: null,
    async read(sources) {
        const start = performance.now(), reading = readByRules(linesFor(sources));
        const seconds = (sources.text ? sources.seconds.text : sources.seconds.scan) + (performance.now() - start) / 1000;
        return { reading, cannot: reading ? null : 'NO_KNOWN_LABELS', faults: [], seconds: Math.round(seconds * 1000) / 1000, usd: 0, inputTokens: null, outputTokens: null, retryAfterSeconds: null };
    },
};
