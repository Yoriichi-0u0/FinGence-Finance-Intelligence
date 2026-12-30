/**
 * Spending that runs high: a category of payments that cost clearly more in each of the last three months than it used to. It is about
 * a kind of spending, not about one payment, so it stands apart from the flagged payments, asks for a look and doubts no record.
 *
 * Careful on purpose. Earlier money that has no category could have belonged to any of them, so the rise must stand even if all of it
 * did. A season that came last year as well is no rise, and neither is a small amount. The middle month and not the average, because one very
 * large bill made three months look dear, or hid a real rise after it. And a category that swings from month to month has to rise further than
 * a steady one before it means anything. Pure, exact cents, no model.
 */
import { NOT_CLASSIFIED, type CashClassification } from '../cash-classification/classify';
import { categorySeries, addMonths } from '../cash-forecast/plan';
import type { SourceRow } from '../poc-anomalies/source';
import type { ProcessingContext } from '../demo/pipeline';

export const SPENDING_LIMITS = { recent: 3, before: 6, back: 12, percent: 135n, swing: 4n, season: 125n, share: 200n, alike: 4 } as const;
export const SPENDING_RULE = 'A category of payments is listed when each of the last three months cost at least 35% more than its usual month, and more than that where the category goes up and down anyway: four times its usual swing. The usual month is the middle one of up to twelve before them, so one very large bill changes nothing, and at most a quarter of them may have cost as much. It takes at least six earlier months, counts earlier payments without a category against the rise, and leaves out a season that last year had as well and anything under 0.5% of all payments.';
export type RisingSpending = { category: string; months: string[]; monthlyCents: string; usualCents: string; percent: number; beforeMonths: number; /** What this category cost in every month looked at, the last three at the end. Earlier money without a category is not in it. */ seen: { month: string; cents: string }[] };

/** The same for a whole run: over its bank history when that was accepted, else over its own months. */
type Judged = Pick<ProcessingContext['outputs'], 'classification' | 'history' | 'bankRows'>;
const monthsOf = (o: Judged) => o.history.accepted ? o.history.months : o.classification?.current.months ?? [];
export const spendingOf = (o: Judged) => risingSpending(o.classification, o.history.accepted ? o.history.rows : o.bankRows, monthsOf(o));
/** Whether there is enough to judge by: the books' own categories and nine months in a row. Without it an empty list does not mean that nothing runs high. */
export const judgesSpending = (o: Judged) => enough(o.classification, monthsOf(o));
const enough = (k: CashClassification | null, months: string[]): k is CashClassification => !!k?.booksHaveCategories && months.length >= SPENDING_LIMITS.recent + SPENDING_LIMITS.before && months.every((m, i) => i === 0 || addMonths(months[i - 1], 1) === m);
const abs = (v: bigint) => v < 0n ? -v : v, sum = (v: bigint[]) => v.reduce((t, x) => t + x, 0n);
/** The middle one of them, or between the two in the middle. One very large bill moves an average and not this. */
const middle = (v: bigint[]) => { const s = [...v].sort((a, b) => a < b ? -1 : a > b ? 1 : 0), n = s.length; return (s[(n - 1) >> 1] + s[n >> 1]) / 2n; };
export function risingSpending(k: CashClassification | null, historyRows: SourceRow[], months: string[]): RisingSpending[] {
    const L = SPENDING_LIMITS, n = months.length;
    if (!enough(k, months)) return [];
    const series = categorySeries(k, historyRows, months).filter(s => s.direction === 'OUT').map(s => ({ ...s, values: s.values.map(abs) }));
    const last = months.slice(-L.recent), start = Math.max(0, n - L.recent - L.back), before = (v: bigint[]) => v.slice(start, n - L.recent), count = n - L.recent - start;
    const none = series.find(s => s.category === NOT_CLASSIFIED)?.values ?? months.map(() => 0n), all = sum(series.flatMap(s => s.values.slice(start))) / BigInt(n - start);
    return series.flatMap(s => {
        const own = before(s.values), recent = s.values.slice(-L.recent), lowest = recent.reduce((a, b) => b < a ? b : a), much = middle(recent);
        if (!s.category || s.category === NOT_CLASSIFIED || !k.rows.some(r => r.category === s.category && r.basis === 'BOOKS') || own.filter(v => v !== 0n).length < L.before) return [];
        // The rise is judged with the unnamed money counted in: all of it could have belonged here.
        const withUnnamed = s.values.map((v, i) => v + none[i]), earlier = before(withUnnamed), usual = middle(earlier), year = n >= L.back + L.recent ? middle(withUnnamed.slice(n - L.back - L.recent, n - L.back)) : 0n;
        // How far its months usually lie from the middle one.
        const swing = middle(earlier.map(v => abs(v - usual)));
        if (lowest * 100n < usual * L.percent || lowest < usual + swing * L.swing || (much - usual) * L.share < all || earlier.filter(v => v >= lowest).length * L.alike > count || much * 100n < year * L.season) return [];
        // What is said is what this category itself used to cost.
        const was = middle(own);
        if (was === 0n) return [];
        return [{ category: s.category, months: last, monthlyCents: much.toString(), usualCents: was.toString(), percent: Number((much * 1000n / was - 1000n)) / 10, beforeMonths: count, seen: months.slice(start).map((month, i) => ({ month, cents: s.values[start + i].toString() })) }];
    }).sort((a, b) => Number(BigInt(b.monthlyCents) - BigInt(b.usualCents) - BigInt(a.monthlyCents) + BigInt(a.usualCents)));
}
