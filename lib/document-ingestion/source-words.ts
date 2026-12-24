import type { DocumentRole } from './ingest';

const ROLE: Record<DocumentRole, [one: string, many: string]> = { BANK_STATEMENT: ['bank statement', 'bank statements'], GENERAL_LEDGER: ['general ledger', 'general ledgers'], BANK_HISTORY: ['bank history', 'bank histories'], MONTHLY_FIGURES: ['monthly figures', 'monthly figures'] };
/** A run's sources for a sentence or a short list. Three or more files of one kind (joined monthly files, already in date order) are named by their number, the first and the last. */
export function sourceWords(sources: { role: DocumentRole; name: string }[]): string[] {
    return (Object.keys(ROLE) as DocumentRole[]).flatMap(role => {
        const names = sources.filter(s => s.role === role).map(s => s.name), [one, many] = ROLE[role];
        return names.length > 2 ? [`${names.length} ${many}: ${names[0]} to ${names.at(-1)}`] : names.map(n => `${one}: ${n}`);
    });
}
