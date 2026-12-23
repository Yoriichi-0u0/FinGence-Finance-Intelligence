import type { ProcessingContext } from '../demo/pipeline';
import { itemOf, type Work } from '../workspace/work';
import { filesOfSide } from './join';
import { monthsOf, type TeamRun } from './team';

/**
 * What the team noted on a record before its month was joined with others. A record is found by the file it stands in, never
 * by its ID alone: many exports number from one every month, and joining then puts the first day of the file before the ID
 * (`joinedIds` in lib/document-ingestion/join.ts). New work is kept on the run on screen; these notes stay where they are.
 */
export type EarlierWork = { work: Work; run: TeamRun };
const DAY = /^\d{8}\./;
/**
 * Every name each listed record may have been noted under: its own, and the entries matched with it, unless those have a line
 * of their own.
 */
export function namesOf(items: { id: string; bankRecordId: string | null; ledgerRecordIds: string[] }[]): Map<string, string[]> {
    const own = new Set(items.map(itemOf));
    return new Map(items.map(i => [i.id, [...new Set([itemOf(i), ...i.ledgerRecordIds.map(l => `books:${l}`).filter(n => !own.has(n))])]]));
}
/** The names these records had in a shorter run, by the file each stands in. */
function before(c: ProcessingContext, item: string): { sha256: string; names: string[] } | null {
    const at = item.indexOf(':'), side = item.slice(0, at), id = item.slice(at + 1);
    const file = filesOfSide(c, side === 'bank' ? 'BANK_STATEMENT' : 'GENERAL_LEDGER').find(f => f.doc.reading?.records.some(r => r.id === id));
    if (!file) return null;
    // The day was added by joining only when every record of the file has the same one.
    const day = DAY.exec(id)?.[0], added = !!day && file.doc.reading!.records.every(r => r.id.startsWith(day));
    return { sha256: file.sha256, names: [item, ...(added ? [`${side}:${id.slice(day.length)}`] : [])] };
}
export function earlierWork(c: ProcessingContext, items: string | string[], work: Work[], runs: TeamRun[]): EarlierWork[] {
    if (!work.some(w => w.processingId !== c.processingId)) return [];
    const months = c.scope?.months.length ?? 0, shorter = runs.filter(r => r.processingId !== c.processingId && r.period && r.currency === c.scope?.currency && monthsOf(r.period).length < months), found = new Map<string, EarlierWork>();
    for (const item of [items].flat()) {
        const was = shorter.length ? before(c, item) : null;
        if (was) for (const run of shorter) if (run.documents.some(d => d.sha256 === was.sha256))
            for (const w of work) { const key = `${w.processingId} ${w.item}`; if (w.processingId === run.processingId && was.names.includes(w.item) && !found.has(key)) found.set(key, { work: w, run }); }
    }
    return [...found.values()].sort((a, b) => b.work.at.localeCompare(a.work.at));
}
