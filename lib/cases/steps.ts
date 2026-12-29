import type { Colleague } from '../inbox/colleagues';
import type { Comment } from '../workspace/comments';
import type { Ending, Story } from './index';

/** Where one can stop while telling a story, in the order of its days. */
export type Step = { day: string } & (
    /** The papers bring it. */ | { who: 'PAPERS' }
    /** What the books hold beside it, where FinGence works it out alone. */ | { who: 'BOOKS' }
    /** Fin comes to a person with it. */ | { who: 'FIN' }
    /** A made-up colleague says something. */ | { who: 'COLLEAGUE'; name: Colleague; comment: Comment }
    /** How it ended, or that it waits. `later`: what a colleague still said once it was over. */ | { who: 'END'; ending: Ending; later: Comment[] });

/** A comment is kept with the moment it was said; the team's day is the one in Kuching. */
export const dayOfComment = (c: Comment) => new Date(c.at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kuching' });

export function stepsOf(s: Pick<Story, 'day' | 'morning' | 'asks' | 'said' | 'ending'>): Step[] {
    const over = s.ending.how === 'PERSON' ? null : s.ending.day, before = s.said.filter(c => !over || dayOfComment(c) < over), later = s.said.filter(c => !before.includes(c));
    const told: Step[] = [{ who: 'PAPERS', day: s.day }, s.asks ? { who: 'FIN', day: s.morning } : { who: 'BOOKS', day: s.morning }, ...before.map((comment): Step => ({ who: 'COLLEAGUE', name: comment.madeUp as Colleague, comment, day: dayOfComment(comment) }))];
    // What waits has no day of its own: it still stood there after the last word.
    return [...told, { who: 'END', day: over ?? told.at(-1)!.day, ending: s.ending, later }];
}
/** The last day that a story shows, also of what a colleague still said once it was over. */
export const lastDayOf = (s: Parameters<typeof stepsOf>[0]) => stepsOf(s).flatMap(x => [x.day, ...(x.who === 'END' ? x.later.map(dayOfComment) : [])]).sort().at(-1)!;
/** The days that pass between two steps. */
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
