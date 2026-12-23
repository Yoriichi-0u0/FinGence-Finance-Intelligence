import type { ProcessingContext } from '../demo/pipeline';
import type { Work } from '../workspace/work';
import { filesOfSide } from './join';
import { monthsOf, type TeamRun } from './team';

/**
 * What the team noted on a record before its month was joined with others. A record is found by the file it stands in, never
 * by its ID alone: many exports number from one every month, and joining then puts the first day of the file before the ID
 * (`joinedIds` in lib/document-ingestion/join.ts). New work is kept on the run on screen; these notes stay where they are.
 */
export type EarlierWork = { work: Work; run: TeamRun };
const DAY = /^\d{8}\./;
export function earlierWork(c: ProcessingContext, item: string, work: Work[], runs: TeamRun[]): EarlierWork[] {
    const at = item.indexOf(':'), side = item.slice(0, at), id = item.slice(at + 1), months = c.scope?.months.length ?? 0;
    const file = filesOfSide(c, side === 'bank' ? 'BANK_STATEMENT' : 'GENERAL_LEDGER').find(f => f.doc.reading?.records.some(r => r.id === id));
    if (!file) return [];
    // The day was added by joining only when every record of the file has the same one.
    const day = DAY.exec(id)?.[0], added = !!day && file.doc.reading!.records.every(r => r.id.startsWith(day));
    const names = new Set([item, ...(added ? [`${side}:${id.slice(day.length)}`] : [])]), found = new Map<string, EarlierWork>();
    for (const run of runs) {
        if (run.processingId === c.processingId || !run.period || run.currency !== c.scope?.currency || monthsOf(run.period).length >= months || !run.documents.some(d => d.sha256 === file.sha256)) continue;
        for (const w of work) if (w.processingId === run.processingId && names.has(w.item) && !found.has(w.processingId)) found.set(w.processingId, { work: w, run });
    }
    return [...found.values()].sort((a, b) => b.work.at.localeCompare(a.work.at));
}
