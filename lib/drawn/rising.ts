import type { RisingSpending } from '../anomalies/spending';
import { groupDigits } from '../poc-anomalies/format';
import { fromCents } from '../poc-anomalies/source';

/**
 * The months a rise in spending was judged by, for the drawing: how high each stands against the dearest, where the usual month lies, and all of it
 * in a sentence. The figures are those of the rule (lib/anomalies/spending.ts), and nothing is worked out here but a height. Pure.
 */
export type RisingMonth = { month: string; cents: bigint; /** Of the dearest, 0 to 1. */ tall: number; /** One of the last three, which the rise is about. */ now: boolean };
export function risingMonths(x: RisingSpending): { months: RisingMonth[]; usual: number } {
    const all = x.seen.map(s => ({ month: s.month, cents: BigInt(s.cents) })), usual = BigInt(x.usualCents), most = [usual, ...all.map(s => s.cents)].reduce((a, b) => b > a ? b : a), part = (v: bigint) => most ? Number(v * 10_000n / most) / 10_000 : 0;
    return { months: all.map(s => ({ ...s, tall: part(s.cents), now: x.months.includes(s.month) })), usual: part(usual) };
}
const named = (month: string, year: boolean) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' });
export const risingMoney = (currency: string, cents: bigint) => `${currency} ${groupDigits(fromCents(cents))}`;
export function risingWords(x: RisingSpending, currency: string): string {
    const { months } = risingMonths(x), before = months.filter(m => !m.now).map(m => m.cents), now = months.filter(m => m.now), least = before.reduce((a, b) => b < a ? b : a), most = before.reduce((a, b) => b > a ? b : a), m = (v: bigint) => risingMoney(currency, v);
    const said = now.map((n, i) => `${m(n.cents)} in ${named(n.month, i === now.length - 1 || n.month.slice(0, 4) !== now[i + 1].month.slice(0, 4))}`);
    return `${x.category}, month by month. In the ${before.length} months before, between ${m(least)} and ${m(most)}, and ${m(BigInt(x.usualCents))} in a usual month. Then ${said.slice(0, -1).join(', ')} and ${said.at(-1)}.`;
}
