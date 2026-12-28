/**
 * The team's saved runs as work: for each business, which months were processed, by whom, and which month between them is
 * missing. Pure, and it concludes nothing about the figures. A run whose documents were set aside is never counted as done.
 */
export type TeamRun = {
    id: string; at: string; by: string | null; mine: boolean; processingId: string; status: string; businessId: string | null; businessName: string | null; period: string | null; currency: string | null;
    documents: { name: string; bytes: number; stored: boolean; sha256: string }[];
    confidence: { status: 'MEASURED' | 'INCOMPLETE'; percent?: number; band?: 'HIGH' | 'CHECK' | 'LOW'; reason?: string }; filesKept: boolean;
    /** Saved by the morning check of the company inbox (workspace v20), so it is nobody's. */ byFin?: boolean;
};
/** The same documents, however often they were processed. `run` is the one to open; `copies` are all of them, newest first. What Fin saved of one period, a few times a month with later papers, is one piece too. */
export type Piece = { run: TeamRun; copies: TeamRun[] };
export type MonthState = 'done' | 'missing' | 'outside';
export type BusinessWork = { key: string; name: string; currency: string | null; pieces: Piece[]; years: { year: string; months: MonthState[] }[]; missing: string[] };
export type TeamWork = { businesses: BusinessWork[]; setAside: Piece[] };

/** A person as their teammates know them: the name before the @, with a capital. The whole address stays available where it is needed. */
export function whoDid(r: Pick<TeamRun, 'by' | 'mine' | 'byFin'>) {
    if (r.byFin) return 'FinGence';
    const name = r.by?.split('@')[0];
    return r.mine ? 'You' : name ? name[0].toUpperCase() + name.slice(1) : 'A former member';
}

const after = (ym: string) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
function between(first: string, last: string): string[] {
    const out: string[] = [];
    // A period is two valid months in order (checked when it is saved); the bound only keeps a broken one from running on.
    for (let m = first; m <= last && out.length < 1_200; m = after(m)) out.push(m);
    return out;
}
export function monthsOf(period: string | null): string[] {
    if (!period) return [];
    const [first, last = first] = period.split('/');
    return between(first, last);
}
/** Only the work this person did, each piece shown by their own copy. */
export const onlyMine = (pieces: Piece[]) => pieces.flatMap((p): Piece[] => { const own = p.copies.filter(c => c.mine); return own.length ? [{ ...p, run: own.find(c => c.filesKept) ?? own[0] }] : []; });
const newest = (a: TeamRun, b: TeamRun) => b.at.localeCompare(a.at);
const finished = (r: TeamRun) => r.status !== 'QUARANTINED' && !!r.businessName && !!r.period;

function piecesOf(runs: TeamRun[]): Piece[] {
    const same = new Map<string, TeamRun[]>();
    for (const r of [...runs].sort(newest)) { const key = r.byFin && r.period ? `fin ${r.businessId} ${r.currency} ${r.period}` : r.processingId; same.set(key, [...(same.get(key) ?? []), r]); }
    return [...same.values()].map(copies => ({ run: copies.find(r => r.filesKept) ?? copies[0], copies }));
}

export function teamWork(runs: TeamRun[]): TeamWork {
    const groups = new Map<string, TeamRun[]>();
    for (const r of [...runs].sort(newest)) if (finished(r)) { const key = `${r.businessId ?? r.businessName}|${r.currency ?? ''}`; groups.set(key, [...(groups.get(key) ?? []), r]); }
    const businesses = [...groups].map(([key, list]): BusinessWork => {
        // Fin looks while a month is still going on, so the last month of its papers is not done yet.
        const whole = list.flatMap(r => monthsOf(r.period).slice(0, r.byFin ? -1 : undefined)), done = new Set(whole.length ? whole : list.flatMap(r => monthsOf(r.period))), sorted = [...done].sort(), span = between(sorted[0], sorted.at(-1)!), missing = span.filter(m => !done.has(m)), gaps = new Set(missing);
        const years = [...new Set(span.map(m => m.slice(0, 4)))].map(year => ({ year, months: Array.from({ length: 12 }, (_, i): MonthState => { const m = `${year}-${String(i + 1).padStart(2, '0')}`; return done.has(m) ? 'done' : gaps.has(m) ? 'missing' : 'outside'; }) }));
        const last = (p: Piece) => p.run.period!.split('/').at(-1)!;
        return { key, name: list[0].businessName!, currency: list[0].currency, missing, years, pieces: piecesOf(list).sort((a, b) => last(b).localeCompare(last(a)) || newest(a.run, b.run)) };
    });
    return { businesses, setAside: piecesOf(runs.filter(r => !finished(r))) };
}

/** A finished run of exactly these files, the newest one that can still be opened first; null when nobody has done them. */
export function alreadyProcessed(runs: TeamRun[], sha256s: string[]): TeamRun | null {
    if (!sha256s.length) return null;
    const key = (list: string[]) => [...list].sort().join(), wanted = key(sha256s);
    const same = runs.filter(r => finished(r) && key(r.documents.map(d => d.sha256)) === wanted).sort(newest);
    return same.find(r => r.filesKept) ?? same[0] ?? null;
}
