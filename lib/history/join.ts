import type { ProcessingContext } from '../demo/pipeline';
import { MAX_RUN_DOCUMENTS } from '../document-ingestion/limits';
import { monthsOf, teamWork, type BusinessWork, type Piece, type TeamRun } from './team';

/**
 * Which saved periods can be offered to be joined, and which are already part of a longer one. Pure, and only an offer: the
 * server rebuilds every run and the pipeline decides whether the files really belong together.
 */
const firstOf = (r: TeamRun) => monthsOf(r.period)[0], lastOf = (r: TeamRun) => monthsOf(r.period).at(-1)!;
const nextMonth = (ym: string) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
const longer = (a: TeamRun, b: TeamRun) => monthsOf(a.period).length > monthsOf(b.period).length;
const sameBooks = (a: TeamRun, b: TeamRun) => (a.businessId ?? a.businessName) === (b.businessId ?? b.businessName) && a.currency === b.currency;
/** When these documents were first processed, whichever copy is on screen. */
const firstMade = (r: TeamRun, runs: TeamRun[]) => runs.reduce((at, x) => x.processingId === r.processingId && x.at < at ? x.at : at, r.at);
/** The statement of one ends in the month where the next begins: cut in the middle of a month, not a second version. */
const meet = (a: TeamRun, b: TeamRun) => longer(a, { ...a, period: firstOf(a) }) && longer(b, { ...b, period: firstOf(b) }) && (lastOf(a) === firstOf(b) || lastOf(b) === firstOf(a));
const overlap = (a: TeamRun, b: TeamRun) => firstOf(a) <= lastOf(b) && firstOf(b) <= lastOf(a) && !meet(a, b);

/**
 * The files of `run` that `long` does not use, or null when `long` does not hold it. Joining keeps one bank history, so one
 * file may be left out, but only by a run made later: if `long` is older, that file is a newer version it never saw.
 */
function leftOut(run: TeamRun, long: TeamRun, runs: TeamRun[]): string[] | null {
    if (!longer(long, run) || !sameBooks(long, run) || long.status === 'QUARANTINED' || firstOf(run) < firstOf(long) || lastOf(run) > lastOf(long)) return null;
    const has = new Set(long.documents.map(d => d.sha256)), without = run.documents.filter(d => !has.has(d.sha256)).map(d => d.name);
    return !without.length || without.length === 1 && run.documents.length > 2 && firstMade(long, runs) > firstMade(run, runs) ? without : null;
}

/** The longest run that holds this one, and the files of it that are not used there; null when none does. */
export function alsoIn(run: TeamRun, runs: TeamRun[]): { run: TeamRun; without: string[] } | null {
    if (!run.period) return null;
    const holding = runs.flatMap(r => { const without = r.period ? leftOut(run, r, runs) : null; return without ? [{ run: r, without }] : []; });
    return holding.sort((a, b) => monthsOf(b.run.period).length - monthsOf(a.run.period).length || Number(b.run.filesKept) - Number(a.run.filesKept) || b.run.at.localeCompare(a.run.at))[0] ?? null;
}

/** The periods of one business that follow each other and could become one run, each stretch in date order, the newest stretch first. */
export function joinableRanges(business: BusinessWork): Piece[][] {
    const runs = business.pieces.flatMap(p => p.copies), kept = business.pieces.filter(p => p.run.filesKept && !p.run.byFin);
    // A longer run stops counting once one of its months was processed again with other files.
    const stale = (long: Piece) => kept.some(p => overlap(p.run, long.run) && firstMade(p.run, runs) > firstMade(long.run, runs) && !leftOut(p.run, long.run, runs) && !leftOut(long.run, p.run, runs));
    const current = kept.filter(p => !stale(p)), chosen: Piece[] = [];
    for (const p of current.filter(p => !current.some(x => leftOut(p.run, x.run, runs))).sort((a, b) => firstMade(b.run, runs).localeCompare(firstMade(a.run, runs)))) if (!chosen.some(x => overlap(x.run, p.run))) chosen.push(p);
    const stretches: Piece[][] = [];
    for (const p of chosen.sort((a, b) => firstOf(a.run).localeCompare(firstOf(b.run)) || lastOf(a.run).localeCompare(lastOf(b.run)))) {
        const before = stretches.at(-1)?.at(-1);
        if (before && firstOf(p.run) <= nextMonth(lastOf(before.run))) stretches.at(-1)!.push(p); else stretches.push([p]);
    }
    return stretches.map(fitting).filter(s => s.length > 1).reverse();
}
/** The newest periods that fit in one run. A third file is likely a bank history, and one run uses only one. */
function fitting(stretch: Piece[]): Piece[] {
    let files = 1, from = stretch.length;
    while (from > 0) {
        const n = stretch[from - 1].run.documents.length, more = n > 2 ? n - 1 : n;
        if (files + more > MAX_RUN_DOCUMENTS + (stretch.slice(from - 1).some(p => p.run.documents.length > 2) ? 0 : 1)) break;
        files += more; from--;
    }
    return stretch.slice(from);
}
/** Where a joined period starts unless the person says otherwise: January of the newest year, if a period starts there. */
export function defaultStart(offer: Piece[]): number {
    const january = `${lastOf(offer.at(-1)!.run).slice(0, 4)}-01`, at = offer.findIndex(p => firstOf(p.run) === january);
    return at > 0 && at < offer.length - 1 ? at : 0;
}
/** The stretch the run on screen belongs to; null when nothing adjoins it or a longer run already holds it. */
export const joinWith = (processingId: string, runs: TeamRun[]): Piece[] | null =>
    teamWork(runs).businesses.flatMap(joinableRanges).find(s => s.some(p => p.run.processingId === processingId)) ?? null;

/** The fingerprint of the uploaded file behind each statement and ledger of a run. */
export const filesOfSide = (c: ProcessingContext, role: 'BANK_STATEMENT' | 'GENERAL_LEDGER') =>
    c.documents.flatMap(d => d.role === role && d.decision === 'AUTO_ACCEPTED' ? [{ doc: d, sha256: !d.source ? d.sha256 : d.source.kind === 'WORKSHEET' ? d.source.workbookSha256 : d.source.fileSha256 }] : []);
const holds = (run: TeamRun, files: { sha256: string }[]) => { const has = new Set(run.documents.map(d => d.sha256)); return files.length > 0 && files.every(f => has.has(f.sha256)); };
const booksOf = (c: ProcessingContext) => ({ businessId: c.scope?.businessId ?? null, businessName: c.scope?.businessName ?? null, currency: c.scope?.currency ?? null });
const sameAs = (c: ProcessingContext, r: TeamRun) => { const s = booksOf(c); return (r.businessId ?? r.businessName) === (s.businessId ?? s.businessName) && r.currency === s.currency; };

/** Before the entries of this run are booked: the longest run with the very same statement and ledger, which prepares them too. */
export function bookedElsewhere(c: ProcessingContext, runs: TeamRun[]): TeamRun | null {
    const files = [...filesOfSide(c, 'BANK_STATEMENT'), ...filesOfSide(c, 'GENERAL_LEDGER')], months = c.scope?.months.length ?? 0;
    return runs.filter(r => r.status !== 'QUARANTINED' && r.period && sameAs(c, r) && monthsOf(r.period).length > months && holds(r, files))
        .sort((a, b) => monthsOf(b.period).length - monthsOf(a.period).length || Number(b.filesKept) - Number(a.filesKept) || b.at.localeCompare(a.at))[0] ?? null;
}
/**
 * The other way round: the shorter periods inside this run, whose entries may be in the books already: each shares
 * a statement and a ledger with it, since entries come from the two together. In date order, each once.
 */
export function bookedBefore(c: ProcessingContext, runs: TeamRun[]): TeamRun[] {
    const sides = (['BANK_STATEMENT', 'GENERAL_LEDGER'] as const).map(side => new Set(filesOfSide(c, side).map(f => f.sha256))), months = c.scope?.months.length ?? 0, seen = new Set<string>();
    return runs.filter(r => r.status !== 'QUARANTINED' && r.period && sameAs(c, r) && monthsOf(r.period).length < months && sides.every(side => r.documents.some(d => side.has(d.sha256))))
        .sort((a, b) => a.period!.localeCompare(b.period!)).filter(r => !seen.has(r.period!) && !!seen.add(r.period!));
}
