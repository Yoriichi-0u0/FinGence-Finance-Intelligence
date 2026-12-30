import type { ProcessingContext } from '../demo/pipeline';
import { toCents } from '../poc-anomalies/source';

/**
 * The balance at the bank as candles: what a week or a month began with, its highest, its lowest and what it ended with. A line from month
 * end to month end hides how low the money went in between. Highest and lowest are those of the days' ends, because a statement does not say
 * the order within a day. Nothing is guessed: there are candles only where the bank's running balances agree with every record, and
 * none for a planned month, whose highest and lowest nobody knows. Pure, exact cents, no model.
 */
export type Every = 'WEEK' | 'MONTH';
export type Candle = {
    /** The first and the last day, both included. A week runs from Monday to Sunday. */ from: string; to: string;
    open: bigint; high: bigint; low: bigint; close: bigint; in: bigint; out: bigint;
    /** Of this close and those just before it, `BEFORE` in all; null while there are fewer. */ average: bigint | null;
    /** The highest and the lowest of the `BEFORE` candles before this one, itself left out; null while there are fewer. */ before: { high: bigint; low: bigint } | null;
    /** Lower than in all of those. It says what happened, and asks nobody for anything. */ newLow: boolean;
};
/** How many candles the average, the highest and the lowest look back on. */
export const BEFORE: Record<Every, number> = { WEEK: 8, MONTH: 3 };
const DAY = 86_400_000, at = (iso: string) => Date.parse(`${iso}T00:00:00Z`), iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const highest = (v: bigint[]) => v.reduce((a, b) => b > a ? b : a), lowest = (v: bigint[]) => v.reduce((a, b) => b < a ? b : a);
const startOf = (day: string, every: Every) => every === 'MONTH' ? `${day.slice(0, 7)}-01` : iso(at(day) - (new Date(at(day)).getUTCDay() + 6) % 7 * DAY);
const nextOf = (from: string, every: Every) => every === 'MONTH' ? iso(Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)), 1)) : iso(at(from) + 7 * DAY);

/** Both kinds, or neither: Forecasting draws them only together, and Today names them only then. */
export function allCandlesOf(c: ProcessingContext): { weeks: Candle[]; months: Candle[] } | null { const weeks = candlesOf(c, 'WEEK'), months = weeks && candlesOf(c, 'MONTH'); return weeks && months ? { weeks, months } : null; }
export function candlesOf(c: ProcessingContext, every: Every): Candle[] | null {
    const { cashPlan: plan, history } = c.outputs, days = new Map<string, { in: bigint; out: bigint }>();
    if (plan?.status !== 'AVAILABLE' || !history.accepted || !history.rows.length) return null;
    const ends = new Map(plan.history.map(h => [h.period, h.balance === null ? null : toCents(h.balance)])), moved = new Map(plan.history.map(h => [h.period, toCents(h.net)])), last = ends.get(plan.history.at(-1)!.period);
    if (last === null || last === undefined) return null;
    for (const r of history.rows) { const d = days.get(r.date) ?? { in: 0n, out: 0n }, v = toCents(r.signedAmount); if (v > 0n) d.in += v; else d.out -= v; days.set(r.date, d); }
    const dates = [...days.keys()].sort(), list: Candle[] = [];
    let balance = last, net = 0n; for (const d of days.values()) balance -= d.in - d.out;
    for (let from = startOf(dates[0], every), i = 0; i < dates.length;) {
        const next = nextOf(from, every), k = { from, to: iso(at(next) - DAY), open: balance, high: balance, low: balance, close: balance, in: 0n, out: 0n };
        for (; i < dates.length && dates[i] < next; i++) {
            const d = days.get(dates[i])!, month = dates[i].slice(0, 7); balance += d.in - d.out; net += d.in - d.out; k.in += d.in; k.out += d.out; k.close = balance;
            if (balance > k.high) k.high = balance; if (balance < k.low) k.low = balance;
            if (dates[i + 1]?.slice(0, 7) === month) continue;
            // At the end of every month the sum has to be the balance that was proven against the bank's own, and the month has to have moved
            // as the plan says: a record that is missing in the first month would otherwise only shift where it all began.
            if (balance !== ends.get(month) || net !== moved.get(month)) return null;
            net = 0n;
        }
        const n = BEFORE[every], prior = list.slice(-n), closes = [...list.slice(1 - n).map(x => x.close), balance], before = prior.length < n ? null : { high: highest(prior.map(x => x.high)), low: lowest(prior.map(x => x.low)) };
        list.push({ ...k, average: closes.length < n ? null : closes.reduce((a, b) => a + b, 0n) / BigInt(n), before, newLow: before !== null && k.low < before.low });
        from = next;
    }
    return list;
}
