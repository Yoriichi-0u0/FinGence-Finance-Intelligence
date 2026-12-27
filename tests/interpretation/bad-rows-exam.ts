import Papa from 'papaparse';
import { INGESTION_SCOPE } from '../../lib/document-ingestion/ingest';
import { DATE_FORMATS, NUMBER_FORMATS, parseProposal, type LayoutProposal } from '../../lib/interpretation/contracts';
import { readTable } from '../../lib/interpretation/evidence';
import { verifyProposal, type VerifiedInterpretation } from '../../lib/interpretation/gates';
import { wire } from './proposals';

/** An exam for rows held back: rows of a file with a known answer are spoiled at random, and the file is read under right and wrong layouts. */
type Rows = string[][];
export type Answer = { line: number; date: string; cents: string };
export type Paper = { name: string; rows: Rows; layout: LayoutProposal; answers: Answer[] };
const read = (rows: Rows, p: LayoutProposal) => verifyProposal(readTable(new TextEncoder().encode(Papa.unparse(rows)))!, wire(p), { scope: INGESTION_SCOPE });
const recordsOf = (v: VerifiedInterpretation): Answer[] => Papa.parse<Record<string, string>>(new TextDecoder().decode(v.canonical!.bytes), { header: true, skipEmptyLines: true }).data.map((r, i) => ({ line: v.canonical!.lineage[i], date: r.ValueDate ?? r.PostingDate, cents: r.SignedCashMovementMYR.replace('.', '') .replace(/^(-?)0+(?=\d)/, '$1') }));

/** The file, its layout and its answers, or null when the file is not accepted as it is. `truth` is held against what was read. */
export function paper(name: string, bytes: Uint8Array, proposal: unknown, truth?: { date: string; cents: string }[]): Paper | null {
    const parsed = parseProposal(proposal), table = readTable(bytes);
    if (!parsed.success || !table) return null;
    const v = read(table.rows, parsed.data);
    if (v.decision !== 'AUTO_ACCEPTED') return null;
    const answers = recordsOf(v);
    if (truth && JSON.stringify(answers.map(a => [a.date, a.cents])) !== JSON.stringify(truth.map(t => [t.date, String(Number(t.cents))]))) throw Error(`${name} does not agree with its own answers`);
    return { name, rows: table.rows, layout: parsed.data, answers };
}

/** The same choices on every run. */
export function dice(seed: number) { let s = seed; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
type Spoil = (row: string[], p: LayoutProposal) => string[] | null;
const put = (row: string[], column: number | null, value: string) => column === null || !row[column] ? null : row.map((v, i) => i === column ? value : v);
const MONEY = ['amount', 'moneyIn', 'moneyOut', 'debit', 'credit'] as const;
const moneyIn = (row: string[], p: LayoutProposal) => MONEY.map(f => p.columns[f]).find((c): c is number => c !== null && !!row[c]) ?? null;
/** The ways a row is spoiled. Null: this file has no such column, or the cell was empty anyway. */
export const SPOILS: Record<string, Spoil> = {
    'date unreadable': (r, p) => put(r, p.columns.date, '31 March?'), 'no date': (r, p) => put(r, p.columns.date, ''),
    'amount unreadable': (r, p) => put(r, moneyIn(r, p), '1,2OO.5O'), 'no amount': (r, p) => put(r, moneyIn(r, p), ''),
    'cells missing': r => r.slice(0, -1), 'cut before the amount': (r, p) => r.slice(0, Math.min(...MONEY.flatMap(f => p.columns[f] ?? []))),
    'no balance': (r, p) => put(r, p.columns.balance, ''), 'balance unreadable': (r, p) => put(r, p.columns.balance, '1,2OO.5O'),
};
export type Mark = 'RIGHT' | 'STOPPED' | 'CUT OFF' | string;
/** The file ends inside its last row, as when a download stops: nothing in it shows that no row is missing, so it has to stop. */
const endsInside = (x: Paper, spoiled: Map<number, string[]>) => { const { line } = x.answers.at(-1)!; return (spoiled.get(line) ?? x.rows[line]).length < x.rows[x.layout.headerLine].length && !x.rows.slice(line + 1).some(r => r.some(Boolean)); };
/** Reads a spoiled paper. RIGHT: the spoiled rows are held back, nothing else is, and every figure agrees with the answers. */
export function sit(x: Paper, spoiled: Map<number, string[]>, layout = x.layout): Mark {
    const v = read(x.rows.map((r, i) => spoiled.get(i) ?? r), layout), inside = endsInside(x, spoiled);
    if (v.decision !== 'AUTO_ACCEPTED') return inside ? 'CUT OFF' : 'STOPPED';
    if (inside) return 'WRONG: accepted, though it may be cut off';
    const got = recordsOf(v), expected = x.answers.filter(a => !spoiled.has(a.line)), held = v.canonical!.held;
    const wrongRow = got.find((g, i) => JSON.stringify(g) !== JSON.stringify(expected[i]));
    if (wrongRow || got.length !== expected.length) return `WRONG RECORD ${JSON.stringify(wrongRow ?? 'count')}`;
    if (JSON.stringify(held.map(h => h.line - 1)) !== JSON.stringify([...spoiled.keys()].sort((a, b) => a - b))) return `WRONG ROWS HELD ${held.map(h => h.line).join()}`;
    const lie = held.find(h => h.signedCents !== null && h.signedCents !== x.answers.find(a => a.line === h.line - 1)!.cents);
    return lie ? `WRONG WORTH of row ${lie.line}: ${lie.signedCents}` : 'RIGHT';
}
/** Up to one row in ten of a paper, spoiled in ways drawn at random (or in the one way asked for). */
export function spoil(x: Paper, roll: () => number, way?: string): Map<number, string[]> {
    const most = Math.max(1, Math.floor(x.answers.length / 10)), n = 1 + Math.floor(roll() * most), out = new Map<number, string[]>(), ways = way ? [way] : Object.keys(SPOILS);
    for (let tries = 0; out.size < n && tries < 60; tries++) {
        const { line } = x.answers[Math.floor(roll() * x.answers.length)], bad = SPOILS[ways[Math.floor(roll() * ways.length)]](x.rows[line], x.layout);
        if (bad && !out.has(line)) out.set(line, bad);
    }
    return out;
}
/** Layouts that are wrong in one way: another date or number format, two columns taken for each other, words read the wrong way round. */
export function wrongLayouts(p: LayoutProposal): [string, LayoutProposal][] {
    const c = p.columns, swap = (a: keyof typeof c, b: keyof typeof c): [string, LayoutProposal][] => c[a] !== null && c[b] !== null ? [[`${a} for ${b}`, { ...p, columns: { ...c, [a]: c[b], [b]: c[a] } }]] : [];
    return [
        ...DATE_FORMATS.filter(f => f !== p.dateFormat).map((f): [string, LayoutProposal] => [`dates as ${f}`, { ...p, dateFormat: f }]),
        ...NUMBER_FORMATS.filter(f => f !== p.numberFormat).map((f): [string, LayoutProposal] => [`numbers as ${f}`, { ...p, numberFormat: f }]),
        ...swap('moneyIn', 'moneyOut'), ...swap('debit', 'credit'), ...swap('moneyIn', 'balance'), ...swap('amount', 'balance'), ...swap('debit', 'reference'),
        ...(p.directionTokens.inflow.length ? [['words the wrong way round', { ...p, directionTokens: { inflow: p.directionTokens.outflow, outflow: p.directionTokens.inflow } }] as [string, LayoutProposal]] : []),
        ...(p.directionTokens.inflow.length ? [['one word not known', { ...p, directionTokens: { ...p.directionTokens, inflow: [] } }] as [string, LayoutProposal]] : []),
    ];
}

/** Harder: two things wrong with each bad row, one of them often money on the wrong side where a balance can show it. Then a file may stop, and must not be wrong. */
export function spoilTwice(x: Paper, roll: () => number): Map<number, string[]> {
    const ways = [...Object.values(SPOILS), ...(x.layout.columns.balance === null ? [] : [wrongSide, wrongSide])];
    return new Map([...spoil(x, roll)].map(([line, row]) => { const again = row.length === x.rows[line].length ? ways[Math.floor(roll() * ways.length)](row, x.layout) : null; return [line, again ?? row]; }));
}
const wrongSide: Spoil = (r, p) => { const c = p.columns, [a, b] = c.moneyIn !== null ? [c.moneyIn, c.moneyOut!] : c.debit !== null ? [c.debit, c.credit!] : [null, null]; return a === null ? null : r.map((v, i) => i === a ? r[b!] : i === b ? r[a] : v); };
/** The file as it is when a download stops halfway through a row, with whatever it prints under the table lost. */
export function cutOff(x: Paper, roll: () => number): Paper {
    const { line } = x.answers[Math.floor(x.answers.length * (0.4 + roll() * 0.5))], rows = x.rows.slice(0, line + 1), cells = Math.floor(roll() * x.rows[line].length) + 1;
    rows[line] = rows[line].slice(0, cells);
    return { ...x, rows, answers: x.answers.filter(a => a.line <= line) };
}
/** Like `sit`, for a paper whose rows may have any fault: every transaction is kept with the right figure or listed, or the file stops. */
export function sitHard(x: Paper, spoiled: Map<number, string[]>, layout = x.layout): Mark {
    const v = read(x.rows.map((r, i) => spoiled.get(i) ?? r), layout);
    if (v.decision !== 'AUTO_ACCEPTED') return 'STOPPED';
    const got = new Map(recordsOf(v).map(r => [r.line, r])), held = new Map(v.canonical!.held.map(h => [h.line - 1, h]));
    for (const a of x.answers) {
        const g = got.get(a.line), h = held.get(a.line);
        if (!g && !h) return `WRONG: row ${a.line + 1} is neither kept nor listed`;
        if (g && JSON.stringify(g) !== JSON.stringify(a)) return `WRONG RECORD ${JSON.stringify(g)}`;
        if (h && h.signedCents !== null && h.signedCents !== a.cents) return `WRONG WORTH of row ${h.line}: ${h.signedCents}, not ${a.cents}`;
    }
    return got.size + held.size === x.answers.length ? 'RIGHT' : 'WRONG: a row too many';
}
