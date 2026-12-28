import type { ProcessingContext } from '../demo/pipeline';
import type { Note } from '../today';
import type { Told } from '../workspace/told';
import { applyRule, ruleWords, type Applied, type Hit } from './watch';

/** Each rule with what code finds in the period on screen. */
export type Watched = { told: Told; words: string; result: Applied };
export const watched = (told: Told[], c: ProcessingContext): Watched[] => told.flatMap(t => t.rule ? [{ told: t, words: ruleWords(t.rule, c.scope?.currency ?? ''), result: applyRule(t.rule, c) }] : []);
const found = (w: Watched) => w.result.status === 'CHECKED' ? w.result.hits.length : 0;
/** For "Check first" on Today: one line for all rules that found something, so many rules never crowd the page. */
export function watchNote(list: Watched[], name = 'Fin'): Note | null {
    const hit = list.filter(w => found(w) > 0), n = hit.length;
    return n ? { level: 'caution', count: String(n), title: `${name} found ${n === 1 ? 'something' : 'things'} you asked about`, detail: n === 1 ? `${hit[0].words}.` : 'From what the team asked to be told.', href: '#watched', verb: 'See which' } : null;
}
export const newestFirst = (hits: Hit[]) => [...hits].sort((a, b) => (b.date ?? b.month).localeCompare(a.date ?? a.month));
/** What one rule found, in a few words. */
export const resultWords = (r: Applied) => r.status === 'NOT_HERE' ? r.reason : r.hits.length ? `${r.hits.length} found in this period` : 'Nothing found in this period';
