import { standing, type InboxView, type MorningView } from '../workspace/inbox';

/** `need`: something said that morning still needs somebody. `found`: something was said, and nothing of it is open. `none`: nobody looked. */
export type DayState = 'need' | 'found' | 'quiet' | 'failed' | 'running' | 'none';
export type Day = { date: string; state: DayState; mornings: MorningView[] };
export const DAY_WORDS: Record<DayState, string> = { need: 'Needs you', found: 'Found, nothing left open', quiet: 'Nothing new', failed: 'Not checked', running: 'Being looked at', none: 'No check' };
const DAY = 86_400_000, at = (iso: string) => Date.parse(`${iso}T00:00:00Z`), iso = (t: number) => new Date(t).toISOString().slice(0, 10), RANK: DayState[] = ['need', 'running', 'failed', 'found', 'quiet', 'none'];
export function stateOf(m: MorningView): DayState {
    if (m.status !== 'FOUND') return m.status === 'QUIET' ? 'quiet' : m.status === 'FAILED' ? 'failed' : 'running';
    // What the team asked to be told is news and no task.
    return standing(m).some(t => t.kind === 'OPEN') ? 'need' : 'found';
}
/** The mornings as weeks, the newest first, Monday to Friday, or to Sunday when somebody looked on a weekend. Days still to come are left out.
 * Further back than `most` weeks, only those with a morning in them: each can still be opened, however long the inbox was off in between. */
export function weeksOf(v: InboxView, most = 7): { days: 5 | 7; weeks: (Day | null)[][] } {
    if (!v.mornings.length) return { days: 5, weeks: [] };
    const byDay = new Map<string, MorningView[]>();
    for (const m of v.mornings) byDay.set(m.day, [...(byDay.get(m.day) ?? []), m]);
    const weekday = (t: number) => (new Date(t).getUTCDay() + 6) % 7, days = [...byDay.keys()].some(d => weekday(at(d)) > 4) ? 7 : 5, monday = (t: number) => t - weekday(t) * DAY;
    const known = [...byDay.keys()].sort(), today = at(v.today), last = Math.max(today, at(known.at(-1)!)), weeks: (Day | null)[][] = [];
    for (let w = monday(last); w >= monday(at(known[0])); w -= 7 * DAY) if (weeks.length < most || known.some(d => monday(at(d)) === w)) weeks.push(Array.from({ length: days }, (_, i) => {
        const t = w + i * DAY, date = iso(t), mornings = byDay.get(date) ?? [];
        return t > today && !mornings.length ? null : { date, mornings, state: mornings.map(stateOf).sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b))[0] ?? 'none' };
    }));
    return { days, weeks };
}
