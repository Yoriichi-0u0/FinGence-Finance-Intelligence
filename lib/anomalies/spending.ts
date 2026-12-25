/**
 * Spending that runs high: a category of payments that cost clearly more in each of the last three months than it used to. It is about
 * a kind of spending, not about one payment, so it stands apart from the flagged payments, asks for a look and doubts no record.
 *
 * Careful on purpose. Earlier money that has no category could have belonged to any of them, so the rise must stand even if all of it
 * did. A season that came last year as well is no rise, and neither is a small amount. Pure, exact cents, no model.
 */
import { NOT_CLASSIFIED, type CashClassification } from '../cash-classification/classify';
import { categorySeries, addMonths } from '../cash-forecast/plan';
import type { SourceRow } from '../poc-anomalies/source';
import type { ProcessingContext } from '../demo/pipeline';

export const SPENDING_LIMITS = { recent: 3, before: 6, percent: 150n, season: 125n, share: 50n } as const;
export const SPENDING_RULE = 'A category of payments is listed when each of the last three months cost more than its usual month, and together they come to at least one and a half times as much. It takes at least six earlier months, counts earlier payments without a category against the rise, and leaves out a season that last year had as well and anything under 2% of all payments.';
export type RisingSpending = { category: string; months: string[]; monthlyCents: string; usualCents: string; percent: number; beforeMonths: number };

/** The same for a whole run: over its bank history when that was accepted, else over its own months. */
export const spendingOf = (o: Pick<ProcessingContext['outputs'], 'classification' | 'history' | 'bankRows'>) => risingSpending(o.classification, o.history.accepted ? o.history.rows : o.bankRows, o.history.accepted ? o.history.months : o.classification?.current.months ?? []);
const abs = (v: bigint) => v < 0n ? -v : v, sum = (v: bigint[]) => v.reduce((t, x) => t + x, 0n);
export function risingSpending(k: CashClassification | null, historyRows: SourceRow[], months: string[]): RisingSpending[] {
    const L = SPENDING_LIMITS, n = months.length;
    if (!k?.booksHaveCategories || n < L.recent + L.before || !months.every((m, i) => i === 0 || addMonths(months[i - 1], 1) === m)) return [];
    const series = categorySeries(k, historyRows, months).filter(s => s.direction === 'OUT').map(s => ({ ...s, values: s.values.map(abs) }));
    const last = months.slice(-L.recent), start = Math.max(0, n - L.recent - 12), before = (v: bigint[]) => v.slice(start, n - L.recent), count = BigInt(n - L.recent - start);
    const none = series.find(s => s.category === NOT_CLASSIFIED)?.values ?? months.map(() => 0n), all = sum(series.flatMap(s => s.values.slice(start))) / BigInt(n - start);
    return series.flatMap(s => {
        const recent = s.values.slice(-L.recent), own = before(s.values), usual = (sum(own) + sum(before(none))) / count, much = sum(recent) / BigInt(L.recent);
        if (!s.category || s.category === NOT_CLASSIFIED || !k.rows.some(r => r.category === s.category && r.basis === 'BOOKS') || own.filter(v => v !== 0n).length < L.before) return [];
        const year = n >= 12 + L.recent ? sum(s.values.slice(n - 12 - L.recent, n - 12)) + sum(none.slice(n - 12 - L.recent, n - 12)) : 0n;
        if (recent.some(v => v <= usual) || much * 100n < usual * L.percent || (much - usual) * L.share < all || (year && sum(recent) * 100n < year * L.season)) return [];
        // The rise is judged with the unnamed money counted in; what is said is what this category itself used to cost.
        const was = sum(own) / count;
        return [{ category: s.category, months: last, monthlyCents: much.toString(), usualCents: was.toString(), percent: Number((much * 1000n / was - 1000n)) / 10, beforeMonths: Number(count) }];
    }).sort((a, b) => Number(BigInt(b.monthlyCents) - BigInt(b.usualCents) - BigInt(a.monthlyCents) + BigInt(a.usualCents)));
}
