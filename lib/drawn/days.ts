import { WORK_DAYS, type Work } from '../workspace/fin-work';

/** One day of the calendar where the person is. `unknown`: the list does not reach back to it, so it says nothing. */
export type WorkDay = { day: string; unknown: boolean; works: Work[] };
/** Every day since `since`, today included, with what Fin did on it. Counted by the calendar and not by hours, so a day of 23 or 25 hours is one day. */
export function daysOf(works: Work[], since: string, cut: boolean, timeZone?: string): WorkDay[] {
    const dayOf = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone }), by = new Map<string, Work[]>(), first = Date.parse(dayOf(since));
    for (const w of works) by.set(dayOf(w.at), [...(by.get(dayOf(w.at)) ?? []), w]);
    const oldest = [...by.keys()].sort()[0] ?? '9999';
    return Array.from({ length: WORK_DAYS + 1 }, (_, i) => {
        const day = new Date(first + i * 86_400_000).toISOString().slice(0, 10);
        return { day, unknown: cut && day < oldest, works: [...(by.get(day) ?? [])].sort((a, b) => Number(b.byItself) - Number(a.byItself)) };
    });
}
