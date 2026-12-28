/**
 * What Fin did, in words for everyone in the team: one line for each piece of work, from the metadata of its AI calls (workspace v19). It holds
 * nothing that was sent, answered or found.
 */
import type { AiFeature } from '../ai-calls/features';

export type Work = {
    id: string; at: string; feature: string; /** Nobody clicked for it. */ byItself: boolean; by: string | null; mine: boolean; calls: number; seconds: number;
    /** The estimated cost, or null when no call has a known price. `unpriced`: how many calls have none. */
    usd: number | null; unpriced: number;
    /** How its last call ended. */
    status: 'OK' | 'REFUSED' | 'RATE_LIMITED' | 'FAILED'; verdict: 'ACCEPTED' | 'QUARANTINED' | 'ANSWERED' | 'WITHHELD' | null;
    /** From the saved run it was about, while there is one. */
    business: string | null; period: string | null;
};
export type Pause = { at: string; by: string | null; mine: boolean; mayResume: boolean };
/** `usd` is null when no price is known. `unpriced`: how many calls have none. */
export type Total = { works: number; usd: number | null; unpriced: number };
/** `everyone`: teammates' questions are in it too, which only an Admin sees. */
export type FinWork = { since: string; everyone: boolean; limit: number; paused: Pause | null; totals: { byItself: Total; asked: Total }; works: Work[] };
/** `works`: the latest `limit` of everything, newest first, and the latest that started by itself, also when they are older. */
export const listed = (data: FinWork, only: boolean) => only ? data.works.filter(w => w.byItself) : data.works.slice(0, data.limit);
export const WORK_DAYS = 30;

const DID: Record<AiFeature, string> = {
    'fin-review': 'Looked into the period', 'fin-month-end': 'Looked into the open items', 'fin-assistant': 'Answered a question', 'finance-qa': 'Answered a question', 'finance-chat': 'Answered a question',
    'fin-morning': 'Looked at the morning\'s papers', 'fin-watch': 'Read what to watch for', 'report-explain': 'Wrote for the AI report', 'report-commentary': 'Wrote a commentary', 'forecast-note': 'Wrote a note on the forecast',
    'recon-suggest': 'Suggested matches', 'layout-interpretation': 'Read how a new file is laid out', 'ai03-proposal': 'Read a document', 'ingestion-proposal': 'Read a document',
};
export const didWords = (feature: string) => (DID as Record<string, string | undefined>)[feature] ?? 'Used AI';

export function costWords(usd: number | null, unpriced: number): string {
    if (usd === null) return 'cost not known';
    const known = usd === 0 ? 'no cost' : usd < 0.01 ? 'under US$0.01' : `US$${usd.toFixed(2)}`;
    return unpriced ? usd < 0.01 ? 'cost not known' : `at least ${known}` : known;
}
export function timeWords(seconds: number): string {
    const s = Math.max(1, Math.round(seconds)), m = Math.floor(s / 60);
    return m ? s % 60 ? `${m} min ${s % 60} s` : `${m} min` : `${s} s`;
}
/** These end with an answer that is checked, so one whose last call only looked something up never came to its end. */
const ENDS_CHECKED = new Set<string>(['fin-review', 'fin-month-end', 'fin-morning'] satisfies AiFeature[]);
/** What to say when a piece of work did not end well, or null. */
export function endWords(w: Pick<Work, 'feature' | 'status' | 'verdict'>): string | null {
    if (w.status !== 'OK') return 'The AI could not be reached or declined, so it was not finished.';
    if (w.verdict === 'WITHHELD' || w.verdict === 'QUARANTINED') return 'Something it wrote did not pass FinGence\'s checks, so that was not shown.';
    return w.verdict === null && ENDS_CHECKED.has(w.feature) ? 'It stopped before the end.' : null;
}
