import { monthsOf, whoDid, type BusinessWork, type Piece } from './team';

/**
 * Ways to look at the team's work on Today: the order, the groups, the calendar, and the choice this browser remembers.
 * Pure. It only arranges what `teamWork` found and concludes nothing: what is not known (a confidence figure, a person who
 * has left) goes last whichever way round the order is, so it never reads as the lowest or the highest.
 */
export const LAYOUTS = ['tiles', 'list', 'calendar'] as const;
export const SORTS = ['worked', 'period', 'company', 'person', 'confidence'] as const;
export const GROUPS = ['none', 'company', 'person'] as const;
export type Layout = (typeof LAYOUTS)[number];
export type SortBy = (typeof SORTS)[number];
export type GroupBy = (typeof GROUPS)[number];
export type View = { layout: Layout; sort: SortBy; reversed: boolean; group: GroupBy };
export const DEFAULT_VIEW: View = { layout: 'tiles', sort: 'worked', reversed: false, group: 'none' };

/** What a browser had stored, each part on its own: one this version does not know falls back to the usual. */
export function viewOf(stored: unknown): View {
    const v = (stored && typeof stored === 'object' ? stored : {}) as Partial<Record<keyof View, unknown>>;
    const one = <T extends string>(allowed: readonly T[], given: unknown, usual: T) => allowed.find(a => a === given) ?? usual;
    return { layout: one(LAYOUTS, v.layout, DEFAULT_VIEW.layout), sort: one(SORTS, v.sort, DEFAULT_VIEW.sort), reversed: v.reversed === true, group: one(GROUPS, v.group, DEFAULT_VIEW.group) };
}

// One alphabet everywhere, so the order does not depend on the computer's language.
const { compare: byName } = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const byCode = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const ends = (p: Piece) => { const [first, last = first] = (p.run.period ?? '').split('/'); return { first, last }; };
const known = (p: Piece, sort: SortBy) => sort === 'confidence' ? p.run.confidence.status === 'MEASURED' && p.run.confidence.percent !== undefined : sort === 'person' ? p.run.mine || !!p.run.by : true;

/** Each the way round a person most likely wants it: the newest, A to Z, you, the figure that most needs a look. */
const USUAL: Record<SortBy, (a: Piece, b: Piece) => number> = {
    worked: (a, b) => byCode(b.run.at, a.run.at),
    period: (a, b) => byCode(ends(b).last, ends(a).last) || byCode(ends(b).first, ends(a).first),
    company: (a, b) => byName(a.run.businessName ?? '', b.run.businessName ?? '') || byCode(a.run.currency ?? '', b.run.currency ?? ''),
    person: (a, b) => Number(b.run.mine) - Number(a.run.mine) || byName(whoDid(a.run), whoDid(b.run)) || byCode(a.run.by ?? '', b.run.by ?? ''),
    confidence: (a, b) => (a.run.confidence.percent ?? 0) - (b.run.confidence.percent ?? 0),
};
export function arranged(pieces: Piece[], sort: SortBy, reversed: boolean): Piece[] {
    const way = reversed ? -1 : 1;
    return [...pieces].sort((a, b) => {
        const lack = Number(known(b, sort)) - Number(known(a, sort));
        return lack || (known(a, sort) ? way * USUAL[sort](a, b) : 0) || byCode(b.run.at, a.run.at) || byCode(a.run.processingId, b.run.processingId);
    });
}

const WAYS: Record<SortBy, [string, string]> = { worked: ['Newest first', 'Oldest first'], period: ['Latest first', 'Earliest first'], company: ['A to Z', 'Z to A'], person: ['You, then A to Z', 'Z to A, then you'], confidence: ['Lowest first', 'Highest first'] };
export const directionWords = (sort: SortBy, reversed: boolean) => WAYS[sort][reversed ? 1 : 0];

export const companyKey = ({ run }: Piece) => `${run.businessId ?? run.businessName}|${run.currency ?? ''}`;
export const companyLabel = ({ run }: Piece) => [run.businessName, run.currency].filter(Boolean).join(', ');
export type Group = { key: string; label: string | null; pieces: Piece[] };
/** The same pieces under headings, in the order they already have: the group whose work comes first stands first. */
export function grouped(pieces: Piece[], by: GroupBy): Group[] {
    if (by === 'none') return [{ key: 'all', label: null, pieces }];
    const groups = new Map<string, Group>();
    for (const p of pieces) {
        // A person is their address, not their first name: two people can share one.
        const key = by === 'company' ? companyKey(p) : p.run.mine ? 'you' : `by ${p.run.by ?? ''}`, label = by === 'company' ? companyLabel(p) : whoDid(p.run);
        const group = groups.get(key) ?? { key, label, pieces: [] };
        group.pieces.push(p); groups.set(key, group);
    }
    return [...groups.values()];
}

/** One period on the calendar: from and to are places in `months`, both included. */
export type Strip = { piece: Piece; from: number; to: number; lane: number };
export type CalendarRow = { business: BusinessWork; strips: Strip[]; gaps: { from: number; to: number }[]; lanes: number };
/** Every company over the same whole years. Periods that share a month lie in lanes under each other, so none hides another. */
export function calendar(businesses: BusinessWork[]): { months: string[]; rows: CalendarRow[] } {
    const years = businesses.flatMap(b => b.years.map(y => y.year)).sort();
    if (!years.length) return { months: [], rows: [] };
    const months = monthsOf(`${years[0]}-01/${years.at(-1)}-12`), place = new Map(months.map((m, i) => [m, i]));
    return { months, rows: businesses.map(business => {
        const free: number[] = [];
        // A period is checked when it is saved; one whose months do not exist has no place here, and the tiles and the list still show it.
        const strips = business.pieces.flatMap(piece => { const { first, last } = ends(piece), from = place.get(first), to = place.get(last); return from === undefined || to === undefined ? [] : [{ piece, from, to }]; })
            .sort((a, b) => a.from - b.from || b.to - a.to || byCode(a.piece.run.processingId, b.piece.run.processingId))
            .map((s): Strip => { const found = free.findIndex(until => until < s.from), lane = found < 0 ? free.length : found; free[lane] = s.to; return { ...s, lane }; });
        const gaps: { from: number; to: number }[] = [];
        for (const m of business.missing) { const i = place.get(m), run = gaps.at(-1); if (i === undefined) continue; if (run && run.to === i - 1) run.to = i; else gaps.push({ from: i, to: i }); }
        return { business, strips, gaps, lanes: free.length };
    }) };
}

/** The name a piece keeps while it moves between layouts: one for each id, in letters CSS accepts. Two alike would stop every move. */
export const moveName = (processingId: string) => `work-${processingId.replace(/[^A-Za-z0-9]/g, c => `_${c.charCodeAt(0).toString(16)}_`)}`;

export const PLAIN_THREAD = 6;
/**
 * A thread colour for each company, first worked on first, so a new company never repaints another. Five can be told apart;
 * any after them share the plain thread. The name always stands beside it.
 */
export function companyThreads(businesses: BusinessWork[]): Map<string, number> {
    const began = (b: BusinessWork) => b.pieces.flatMap(p => p.copies.map(c => c.at)).sort()[0] ?? '';
    return new Map([...businesses].sort((a, b) => byCode(began(a), began(b)) || byCode(a.key, b.key)).map((b, i) => [b.key, Math.min(i + 1, PLAIN_THREAD)]));
}
