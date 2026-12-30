import type { CashForecastPlan } from '../cash-forecast/plan';
import { groupDigits } from '../poc-anomalies/format';
import { fromCents, toCents } from '../poc-anomalies/source';
import { BEFORE, type Candle, type Every } from './candles';

/**
 * How the candles are laid out and read: which stand on the screen, the scale beside them, where the words go, and one candle in a sentence.
 * What a candle is stands in candles.ts. Pure, so it is tested without a page. Cents become a plain number only to choose a place on the screen.
 */
type Month = Extract<CashForecastPlan, { status: 'AVAILABLE' }>['projection'][number];
/** A planned month: a balance at its end, and how far the plan was off on months that are known. It has no highest and no lowest. */
export type Planned = { period: string; balance: bigint; low: bigint | null; high: bigint | null; in: bigint; out: bigint };
const size = (v: bigint) => v < 0n ? -v : v;
export const plannedOf = (projection: Month[]): Planned[] => projection.flatMap(m => m.balance === null ? [] : [{ period: m.period, balance: toCents(m.balance), low: m.low === null ? null : toCents(m.low), high: m.high === null ? null : toCents(m.high), in: size(toCents(m.receipts)), out: size(toCents(m.payments)) }]);

export const NAME: Record<Every, { one: string; more: string }> = { WEEK: { one: 'week', more: 'weeks' }, MONTH: { one: 'month', more: 'months' } };
const DAY = 86_400_000, days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY), endOf = (period: string) => new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5)), 0)).toISOString().slice(0, 10);
/**
 * What stands on the screen, and where, in columns: a candle is one wide, and time goes on at the same pace in the plan, or the plan would look
 * steeper than it is. So beside weeks a planned month is as wide as its weeks. `ends`: where each planned month ends, counted from the last candle.
 * A year and the whole plan where they have the room; on a narrow screen half a year of weeks and three planned months.
 */
export function layOut(list: Candle[], planned: Planned[], every: Every, room: number): { shown: Candle[]; ahead: Planned[]; ends: number[]; columns: number } {
    const narrow = every === 'WEEK' && room / 78 < 7, shown = list.slice(-(every === 'MONTH' ? 12 : narrow ? 26 : 52)), ahead = narrow ? planned.slice(0, 3) : planned;
    const ends = ahead.map((p, i) => every === 'MONTH' ? i + 1 : days(shown.at(-1)!.to, endOf(p.period)) / 7); return { shown, ahead, ends, columns: shown.length + (ends.at(-1) ?? 0) };
}

const day = (iso: string, how: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...how, timeZone: 'UTC' });
export const monthWords = (period: string) => day(`${period}-01`, { month: 'long', year: 'numeric' });
/** "5 to 11 May 2025". `last`: the day the papers end, which may be in the middle of the last week. */
export function spanWords(k: Pick<Candle, 'from' | 'to'>, every: Every, last: string): string {
    if (every === 'MONTH') return monthWords(k.from.slice(0, 7));
    const to = k.to > last ? last : k.to, full = { day: 'numeric', month: 'long', year: 'numeric' } as const;
    if (k.from >= to) return day(to, full);
    return `${day(k.from, k.from.slice(0, 7) === to.slice(0, 7) ? { day: 'numeric' } : k.from.slice(0, 4) === to.slice(0, 4) ? { day: 'numeric', month: 'long' } : full)} to ${day(to, full)}`;
}
export const moneyWords = (currency: string, v: bigint) => `${v < 0n ? '−' : ''}${currency} ${groupDigits(fromCents(size(v)))}`;
export const turnOf = (k: Pick<Candle, 'open' | 'close'>) => k.close > k.open ? 'GREW' as const : k.close < k.open ? 'FELL' as const : 'SAME' as const;
export const turnWords = (k: Pick<Candle, 'open' | 'close'>, currency: string) => ({ GREW: `Grew by ${moneyWords(currency, k.close - k.open)}`, FELL: `Fell by ${moneyWords(currency, k.open - k.close)}`, SAME: 'Ended as it began' })[turnOf(k)];
/** One candle for somebody who hears it. */
export function candleWords(k: Candle, every: Every, currency: string, last: string): string {
    const m = (v: bigint) => moneyWords(currency, v), { more } = NAME[every], n = BEFORE[every];
    return `${spanWords(k, every, last)}. ${turnWords(k, currency)}, from ${m(k.open)} to ${m(k.close)}. Highest ${m(k.high)}, lowest ${m(k.low)}. Money in ${m(k.in)}, money out ${m(k.out)}.${k.average === null ? '' : ` Average of ${n} ${more} ${m(k.average)}.`}${k.newLow ? ` Lower than in the ${n} ${more} before.` : ''}`;
}
export const plannedWords = (p: Planned, currency: string) => `${monthWords(p.period)}, planned. ${moneyWords(currency, p.balance)} at the end of the month${p.low === null ? '' : `, likely between ${moneyWords(currency, p.low)} and ${moneyWords(currency, p.high!)}`}. Money in ${moneyWords(currency, p.in)}, money out ${moneyWords(currency, p.out)}.`;
/** All of it in a few sentences, for somebody who cannot see the drawing. */
export function drawingWords(list: Candle[], planned: Planned[], every: Every, currency: string, last: string): string {
    const a = list[0], z = list.at(-1)!, top = list.reduce((x, k) => k.high > x.high ? k : x), low = list.reduce((x, k) => k.low < x.low ? k : x), fell = list.filter(k => turnOf(k) === 'FELL').length, lows = list.filter(k => k.newLow), m = (v: bigint) => moneyWords(currency, v), { one, more } = NAME[every];
    return `The balance at the bank over ${list.length} ${list.length === 1 ? one : more}: from ${m(a.open)} to ${m(z.close)}. It fell in ${fell} of them. The highest was ${m(top.high)} (${spanWords(top, every, last)}), the lowest ${m(low.low)} (${spanWords(low, every, last)}).${lows.length ? ` Lower than in the ${BEFORE[every]} ${more} before: ${lows.map(k => `${m(k.low)} (${spanWords(k, every, last)})`).join(', ')}.` : ''}${planned.length ? ` Planned for the end of ${monthWords(planned.at(-1)!.period)}: ${m(planned.at(-1)!.balance)}.` : ''}`;
}

/** Round steps for the scale. It begins at zero when the money came near it, and otherwise a little under the lowest: between months of plan and one bad week, the candles need the room. */
export function scaleOf(values: bigint[], steps = 5): { from: number; to: number; ticks: number[] } {
    const v = values.map(Number), most = Math.max(...v), least = Math.min(...v), near = least >= 0 && least <= most * .2, wide = Math.max(1, most - (near ? 0 : least)), from = near ? 0 : least - wide * .06, to = most + wide * .04;
    const raw = (to - from) / steps, ten = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(f => f * ten).find(f => f >= raw)!, first = Math.ceil(from / step);
    return { from, to, ticks: Array.from({ length: Math.floor(to / step) - first + 1 }, (_, i) => (first + i) * step) };
}
/** On the scale, in thousands or millions: the exact amount stands in the words. */
export const tickWords = (cents: number) => { const v = cents / 100, a = Math.abs(v), s = v < 0 ? '−' : ''; return a >= 1e6 ? `${s}${+(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${s}${+(a / 1e3).toFixed(1)}K` : `${s}${+a.toFixed(0)}`; };

/** Which of the marks get words: the lowest first, and one that would lie over another's, or over a mark, stands a line lower. A mark that still finds no room can be read by pointing at it. */
export function placed<T extends { x: number; y: number; wide: number }>(marks: T[], room: { left: number; right: number }): (T & { at: number; down: number })[] {
    const out: (T & { at: number; down: number })[] = [];
    for (const m of [...marks].sort((a, b) => b.y - a.y)) {
        const at = Math.min(room.right - m.wide / 2, Math.max(room.left + m.wide / 2, m.x)), free = (down: number) => !marks.some(o => o !== m && Math.abs(o.x - at) < m.wide / 2 + 8 && Math.abs(o.y + 10 - (m.y + 24 + down)) < 14) && !out.some(o => Math.abs(o.at - at) < (o.wide + m.wide) / 2 + 8 && Math.abs(o.y + o.down - m.y - down) < 17), down = [0, 18].find(free);
        if (down !== undefined) out.push({ ...m, at, down });
    }
    return out;
}
/** Names along the line, from left to right, each only where the one before has ended. */
export function named<T extends { x: number }>(ticks: T[], wide: number): T[] { let end = -Infinity; return ticks.filter(t => { if (t.x - wide / 2 < end) return false; end = t.x + wide / 2; return true; }); }
