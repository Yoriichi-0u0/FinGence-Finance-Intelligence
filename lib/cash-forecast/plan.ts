/**
 * Cash forecast v2: a category-driven cash plan for the next months, built only from verified bank history.
 *
 * Every category the books use (see lib/cash-classification) gets a monthly series over the verified history.
 * Each series is read by stated rules:
 * - REGULAR: present in at least three quarters of the last twelve months. It is forecast by the six-month average or by
 *   the same month last year scaled by the recent trend, whichever missed less when tested on months already known.
 * - PERIODIC: a fixed gap of 2, 3, 4, 6 or 12 months between occurrences. It is forecast in the months it falls due, at
 *   the average of its last three amounts.
 * - IRREGULAR: present sometimes, with no fixed gap. It is forecast at its monthly average over the last twelve months.
 * - ONE_OFF: seen once or twice, or missing from the books. It is listed and left out of the forecast.
 *
 * Earlier money to or from a payee that this period's books do not name has no category, yet most of it comes again: with
 * one month of books it can be half of everything. It is planned as one line each way: all the money that goes this way,
 * planned together, less what the categories plan. Two things in it are one-offs: a loan or shares by payee, and equipment as a whole, seen in one or two months; and a payee seen in
 * one or two months, each time further above the largest other month that way than that one is above the smallest.
 *
 * The whole plan is then tested the same way on months already known (rolling origin), which gives its accuracy and
 * the range shown around each month: the average size of its past misses at that distance ahead.
 * It is refused, with the reason, without twelve consecutive verified months or without categories from the books.
 * Pure and deterministic: integer cents, no I/O, no model.
 */
import { DUPLICATE_BANK, NOT_CLASSIFIED, NOT_IN_BOOKS, activityOf, payeeKey, type Activity, type CashClassification } from '../cash-classification/classify';
import type { SourceRow } from '../poc-anomalies/source';
import { fromCents, namesCounterparty, toCents } from '../poc-anomalies/source';

export const CASH_FORECAST_VERSION = 'fingence-cash-forecast-v2';
export const MIN_HISTORY = 12;
export const HORIZON = 6;
export type Pattern = 'REGULAR' | 'PERIODIC' | 'IRREGULAR' | 'ONE_OFF';
export type Method = 'SIX_MONTH_AVERAGE' | 'SAME_MONTH_LAST_YEAR' | 'WHEN_DUE' | 'TWELVE_MONTH_AVERAGE' | 'REST_OF_ALL' | 'LEFT_OUT';
export const METHOD_LABEL: Record<Method, string> = {
    SIX_MONTH_AVERAGE: 'Average of the last six months', SAME_MONTH_LAST_YEAR: 'Same month last year, adjusted for the recent trend',
    WHEN_DUE: 'Average of its last three amounts, in the months it falls due', TWELVE_MONTH_AVERAGE: 'Monthly average of the last twelve months', REST_OF_ALL: 'All the money planned together, less the categories', LEFT_OUT: 'Not expected to recur; left out',
};
export const PATTERN_LABEL: Record<Pattern, string> = { REGULAR: 'Every month', PERIODIC: 'At fixed intervals', IRREGULAR: 'Now and then', ONE_OFF: 'One-off' };
/** Earlier money without a category that is not expected again. */
export const NOT_REPEATED = 'Not classified, not expected again';
const UNEXPLAINED = new Set([NOT_IN_BOOKS, NOT_REPEATED, DUPLICATE_BANK]);

/** `full`: the values with the category's likely share of earlier money that has no category; what it is planned from. */
export type Series = { key: string; category: string; activity: Activity; direction: 'IN' | 'OUT'; values: bigint[]; full?: bigint[] };
export type CategoryPlan = {
    category: string; activity: Activity; direction: 'IN' | 'OUT'; pattern: Pattern; method: Method; everyMonths: number | null;
    /** Signed cents per forecast month. */
    forecasts: string[];
    occurrences: number; lastSeen: string | null; typical: string;
    /** Steady enough to treat as a commitment: every month with little variation, or due at a fixed interval. */
    committed: boolean;
};
export type ProjectionMonth = { period: string; receipts: string; payments: string; net: string; cumulativeNet: string; range: string | null; balance: string | null; low: string | null; high: string | null };
export type CashForecastPlan =
    | {
        version: typeof CASH_FORECAST_VERSION; status: 'AVAILABLE'; currency: string;
        history: { period: string; receipts: string; payments: string; net: string; balance: string | null }[];
        categories: CategoryPlan[]; projection: ProjectionMonth[];
        oneOffs: { category: string; direction: 'IN' | 'OUT'; total: string; months: string[] }[];
        /** Steady or scheduled payments over the next three months: amount is their three-month total. */
        commitments: { months: string[]; items: { category: string; amount: string; pattern: Pattern; everyMonths: number | null; months: string[] }[]; total: string };
        accuracy: { tests: number; receiptsWape: string | null; paymentsWape: string | null; netMiss: string; baseline: { receiptsWape: string | null; paymentsWape: string | null; netMiss: string } } | null;
        balanceSource: string | null;
        /** Set when the ten largest receipts of the last twelve months are 40% of them or more: one that comes early or late then moves the plan a lot. */
        fewReceipts: { receipts: number; share: number } | null;
        /** Revenue on its own, planned and tested as the rest is; null when the books name no category that counts. */
        revenue: { categories: string[]; /** Whether earlier receipts without a category are counted in. */ unnamed: boolean; months: { period: string; amount: string }[]; history: { period: string; amount: string }[]; accuracy: { tests: number; wape: string | null; baseline: string | null } | null } | null;
    }
    | { version: typeof CASH_FORECAST_VERSION; status: 'UNAVAILABLE'; reason: string };

const NO_REVENUE = /\b(interest|refunds?|rebates?|deposits?|grants?|tax(?:es)?|insurance|claims?|transfers?|other income)\b/i;
/** Money received that counts as revenue: operating money in, less what is not from customers. Earlier receipts without a category count too. */
export const isRevenue = (s: { category: string; activity: Activity; direction: 'IN' | 'OUT' }) => s.direction === 'IN' && s.activity === 'OPERATING' && !UNEXPLAINED.has(s.category) && !NO_REVENUE.test(s.category);
export const REVENUE_RULE = 'Revenue here is money received from customers, on the day the bank had it: operating receipts without interest, refunds, deposits, grants, tax, insurance, transfers and other income. Earlier receipts without a category count as such money too. Sales that are not paid yet are not in it.';
const abs = (v: bigint) => v < 0n ? -v : v;
const sum = (v: bigint[]) => v.reduce((t, x) => t + x, 0n);
/** Integer mean rounded half away from zero. */
function mean(v: bigint[]) {
    if (!v.length) return 0n;
    const s = sum(v), n = BigInt(v.length), q = (2n * abs(s) + n) / (2n * n);
    return s < 0n ? -q : q;
}
function median(v: bigint[]) {
    const x = [...v].sort((a, b) => a < b ? -1 : a > b ? 1 : 0), n = x.length;
    return n === 0 ? 0n : n % 2 ? x[(n - 1) / 2] : (x[n / 2 - 1] + x[n / 2]) / 2n;
}
const wape = (error: bigint, actual: bigint) => actual === 0n ? null : (() => { const bp = (error * 20000n + actual) / (2n * actual); return `${bp / 100n}.${(bp % 100n).toString().padStart(2, '0')}`; })();
export function addMonths(period: string, n: number) {
    const [y, m] = period.split('-').map(Number), i = y * 12 + (m - 1) + n;
    return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

/** Monthly series per category and direction: statement months from the classification, earlier months by payee. */
export function categorySeries(k: CashClassification, historyRows: SourceRow[], months: string[]): Series[] {
    const map = new Map<string, Series>(), index = new Map(months.map((m, i) => [m, i]));
    const add = (category: string, activity: Activity, signed: bigint, period: string) => {
        const i = index.get(period); if (i === undefined || signed === 0n) return;
        const direction = signed < 0n ? 'OUT' : 'IN', key = `${category} · ${direction}`;
        const s = map.get(key) ?? { key, category, activity, direction, values: months.map(() => 0n) };
        s.values[i] += signed; map.set(key, s);
    };
    const current = new Set(k.current.months);
    const whole = { IN: new Map<string, bigint>(), OUT: new Map<string, bigint>() }, side = (signed: bigint) => signed < 0n ? 'OUT' : 'IN';
    // The bank's words of a statement record: by its ID, or by what it is where the history numbers its records in its own way.
    // Each record of the history speaks for one record of the statement only.
    const same = (r: { period: string; counterparty: string }, signed: bigint) => `${r.period} ${signed} ${r.counterparty}`, told = new Map<string, SourceRow[]>();
    for (const r of historyRows) if (current.has(r.period)) { const key = same(r, toCents(r.signedAmount)); told.set(key, [...(told.get(key) ?? []), r]); }
    const words = (r: { rowId: string; period: string; counterparty: string }, signed: bigint) => { const list = told.get(same(r, signed)) ?? [], i = list.findIndex(x => x.rowId === r.rowId); return list.splice(Math.max(0, i), 1)[0]?.description ?? ''; };
    const without: { counterparty: string; description: string; signed: bigint; period: string }[] = [];
    const month = (signed: bigint, period: string) => { if (index.has(period)) whole[side(signed)].set(period, (whole[side(signed)].get(period) ?? 0n) + abs(signed)); };
    for (const r of k.rows) {
        const signed = BigInt(r.signedCents); month(signed, r.period);
        if (r.category === NOT_CLASSIFIED) without.push({ counterparty: r.counterparty, description: words(r, signed), signed, period: r.period }); else add(r.category, r.activity, signed, r.period);
    }
    for (const r of historyRows) {
        if (current.has(r.period)) continue;
        const signed = toCents(r.signedAmount), category = k.payees[payeeKey(r.counterparty, signed)]; month(signed, r.period);
        if (category) add(category, activityOf(category), signed, r.period); else without.push({ counterparty: r.counterparty, description: r.description, signed, period: r.period });
    }
    // What has no category: by payee, or by the bank's words where no payee is named, each with its amount a month.
    const seen = new Map<string, Map<string, bigint>>();
    const items = without.filter(x => index.has(x.period)).map(x => {
        const named = namesCounterparty(x), who = payeeKey(named ? x.counterparty : x.description.replace(/[\d\s]+/g, ' '), x.signed), said = activityOf(`${x.description} ; ${x.counterparty}`);
        // Equipment counts all together, as a category would: one machine is a one-off, a workshop's parts suppliers are not.
        // Money received is no equipment: a customer's name says nothing about what it paid for.
        const kind = said === 'FINANCING' ? `loan or shares · ${who}` : said === 'INVESTING' && x.signed < 0n ? 'equipment' : null;
        // Without a payee, the size sets an owner's transfer apart from sales that the bank words the same way.
        const size = named ? who : `${who} · ${abs(x.signed).toString().length} digits`;
        for (const key of new Set([kind, `size · ${size}`])) if (key) { const m = seen.get(key) ?? new Map<string, bigint>(); m.set(x.period, (m.get(x.period) ?? 0n) + abs(x.signed)); seen.set(key, m); }
        return { ...x, kind, size: `size · ${size}`, activity: kind ? said : 'OPERATING' as Activity };
    });
    /** Seen in one or two months, each time further above the largest other month that way than that one is above the smallest. */
    const outweighs = (x: typeof items[number]) => {
        const own = seen.get(x.size)!; if (own.size > 2) return false;
        const others = months.map(m => (whole[side(x.signed)].get(m) ?? 0n) - (own.get(m) ?? 0n)), most = others.reduce((a, b) => a > b ? a : b), least = others.reduce((a, b) => a < b ? a : b);
        return [...own.values()].every(v => v - most > most - least);
    };
    for (const x of items) {
        const once = (x.kind !== null && seen.get(x.kind)!.size <= 2) || outweighs(x);
        add(once ? NOT_REPEATED : NOT_CLASSIFIED, once ? x.activity : 'OPERATING', x.signed, x.period);
    }
    return [...map.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * The books name more payees in their own months than in earlier ones, so a category whose payees come and go seems to grow where it
 * only became known. What such a category gets in the months of the books from payees that no earlier month names, it is taken to have
 * got before as well, out of the earlier money without a category and never more than there is. Categories whose payees were all known
 * before stay as they are, and so does everything when the books cover the whole history.
 */
function completer(k: CashClassification, historyRows: SourceRow[], months: string[]): (series: Series[], o: number) => Series[] {
    const current = new Set(k.current.months), index = new Map(months.map((m, i) => [m, i])), from = months.findIndex(m => current.has(m));
    if (from < 1) return series => series;
    const before = new Set(historyRows.filter(r => !current.has(r.period)).map(r => payeeKey(r.counterparty, toCents(r.signedAmount))));
    const fresh = k.rows.flatMap(r => {
        const signed = BigInt(r.signedCents), who = payeeKey(r.counterparty, signed);
        return !k.payees[who] || !before.has(who) ? [{ key: `${r.category} · ${signed < 0n ? 'OUT' : 'IN'}`, at: index.get(r.period) ?? months.length, much: abs(signed) }] : [];
    });
    // Seen from month `o`, only the books' months before it count: a test on the past must not know who paid later.
    return (series, o) => {
        const books = months.slice(0, o).filter(m => current.has(m)).length;
        if (!books) return series;
        const got = new Map<string, bigint>(), full = new Map<Series, bigint[]>();
        for (const f of fresh) if (f.at < o) got.set(f.key, (got.get(f.key) ?? 0n) + f.much);
        for (const none of series.filter(s => s.category === NOT_CLASSIFIED)) {
            // A category seen once or twice is a one-off, whoever was paid.
            const due = series.filter(s => s.direction === none.direction && s !== none && !UNEXPLAINED.has(s.category) && got.has(s.key) && s.values.slice(0, o).filter(v => v !== 0n).length > 2);
            const year = none.values.slice(Math.max(0, from - 12), from), usual = sum(year.map(abs)) * BigInt(books), wanted = sum(due.map(s => got.get(s.key)!)) * BigInt(year.length);
            if (!usual || !wanted) continue;
            const whole = wanted > usual ? wanted : usual;
            for (const s of due) full.set(s, s.values.map((v, i) => i < from ? v + none.values[i] * got.get(s.key)! * BigInt(year.length) / whole : v));
        }
        return full.size ? series.map(s => full.has(s) ? { ...s, full: full.get(s)! } : s) : series;
    };
}

/** The gap between occurrences when it is always the same allowed interval. */
function cycle(values: bigint[]): number | null {
    const at = values.map((v, i) => v !== 0n ? i : -1).filter(i => i >= 0);
    if (at.length < 2) return null;
    const gaps = at.slice(1).map((v, i) => v - at[i]);
    return gaps.every(g => g === gaps[0]) && [2, 3, 4, 6, 12].includes(gaps[0]) && values.length - 1 - at.at(-1)! < gaps[0] ? gaps[0] : null;
}
const trend = (v: bigint[], o: number) => { const recent = sum(v.slice(o - 3, o)), year = sum(v.slice(o - 15, o - 12)); return year === 0n ? null : { recent, year }; };
/** Same month last year scaled by the recent trend, the scale clamped to 0.5–2. */
function seasonal(v: bigint[], o: number, h: number): bigint | null {
    // Two full years known: the last twelve months against the twelve before; otherwise the last three against a year earlier.
    const t = o >= 24 && sum(v.slice(o - 24, o - 12)) !== 0n ? { recent: sum(v.slice(o - 12, o)), year: sum(v.slice(o - 24, o - 12)) } : trend(v, o), base = v[o + h - 1 - 12];
    if (!t || o < 15 || base === undefined) return null;
    let num = t.recent, den = t.year; if (den < 0n) { num = -num; den = -den; }
    const lo = den / 2n, hi = den * 2n; if (num < lo) num = lo; if (num > hi) num = hi;
    const q = (2n * abs(base * num) + den) / (2n * den);
    return base * num < 0n ? -q : q;
}

/** Plans one series from its first `o` months: pattern, method and the next `h` months. */
function planSeries(s: Series, o: number, h: number, months: string[]): CategoryPlan {
    const own = s.values.slice(0, o), v = own.filter(x => x !== 0n).length > 2 ? (s.full ?? s.values).slice(0, o) : own, window = v.slice(-12), occ = window.filter(x => x !== 0n).length, all = v.filter(x => x !== 0n).length;
    const base = { category: s.category, activity: s.activity, direction: s.direction, occurrences: all, lastSeen: (() => { const i = v.findLastIndex(x => x !== 0n); return i < 0 ? null : months[i]; })() };
    const leaveOut = (pattern: Pattern): CategoryPlan => ({ ...base, pattern, method: 'LEFT_OUT', everyMonths: null, forecasts: Array(h).fill('0.00'), typical: fromCents(mean(v.filter(x => x !== 0n))), committed: false });
    if (UNEXPLAINED.has(s.category) || all === 0) return leaveOut('ONE_OFF');
    if (occ * 4 >= window.length * 3) {
        const avg = (oo: number) => mean(v.slice(Math.max(0, oo - 6), oo));
        // Pick the method by its one-month-ahead misses on the months already known.
        let errAvg = 0n, errSea = 0n, tests = 0;
        for (let t = 15; t < o; t++) { const se = seasonal(v, t, 1); if (se === null) continue; errAvg += abs(v[t] - avg(t)); errSea += abs(v[t] - se); tests++; }
        const useSeasonal = tests >= 3 && errSea < errAvg && Array.from({ length: h }, (_, i) => seasonal(v, o, i + 1)).every(x => x !== null);
        const forecasts = Array.from({ length: h }, (_, i) => useSeasonal ? seasonal(v, o, i + 1)! : avg(o));
        // Steady: paid in each of the last six months, and a typical month within 10% of the usual amount (median based,
        // so one bonus or catch-up month does not hide a commitment).
        const recent = v.slice(-6), med = median(recent), spread = med === 0n ? 100n : (median(recent.map(x => abs(x - med))) * 100n) / abs(med);
        return { ...base, pattern: 'REGULAR', method: useSeasonal ? 'SAME_MONTH_LAST_YEAR' : 'SIX_MONTH_AVERAGE', everyMonths: 1, forecasts: forecasts.map(fromCents), typical: fromCents(avg(o)), committed: recent.every(x => x !== 0n) && spread <= 10n };
    }
    const g = cycle(v);
    if (g) {
        const amounts = v.filter(x => x !== 0n).slice(-3), amount = mean(amounts), last = v.findLastIndex(x => x !== 0n);
        return { ...base, pattern: 'PERIODIC', method: 'WHEN_DUE', everyMonths: g, forecasts: Array.from({ length: h }, (_, i) => (o + i - last) % g === 0 ? fromCents(amount) : '0.00'), typical: fromCents(amount), committed: true };
    }
    if (all <= 2) return leaveOut('ONE_OFF');
    const avg12 = mean(window);
    return { ...base, pattern: 'IRREGULAR', method: 'TWELVE_MONTH_AVERAGE', everyMonths: null, forecasts: Array(h).fill(fromCents(avg12)), typical: fromCents(mean(window.filter(x => x !== 0n))), committed: false };
}

/**
 * Plans every series. Money without a category is what is left when all the money that goes one way is planned together, by the
 * same rules, less what the categories already plan: never below zero, and never above its own largest month of the last
 * twelve. So nothing counts twice, whether the books cover one month or twelve.
 */
function planAll(known: Series[], o: number, h: number, months: string[], asOf: ReturnType<typeof completer>): CategoryPlan[] {
    const series = asOf(known, o);
    const named = series.filter(s => s.category !== NOT_CLASSIFIED).map(s => ({ s, plan: planSeries(s, o, h, months) }));
    return series.map(s => {
        if (s.category !== NOT_CLASSIFIED) return named.find(n => n.s === s)!.plan;
        const own = planSeries(s, o, h, months); if (own.occurrences <= 2) return { ...own, pattern: 'ONE_OFF', method: 'LEFT_OUT', everyMonths: null, forecasts: Array(h).fill('0.00'), committed: false };
        // What falls due at fixed intervals, and what is left out, is no part of what comes and goes.
        const rest = named.filter(n => n.s.direction === s.direction && (n.plan.pattern === 'REGULAR' || n.plan.pattern === 'IRREGULAR')), all = planSeries({ ...s, values: s.values.map((v, i) => rest.reduce((t, n) => t + n.s.values[i], v)) }, o, h, months);
        const most = s.values.slice(Math.max(0, o - 12), o).map(abs).reduce((a, b) => a > b ? a : b);
        const forecasts = all.forecasts.map((f, i) => { const left = rest.reduce((t, n) => t - toCents(n.plan.forecasts[i]), toCents(f)); return (s.direction === 'IN' ? left > 0n : left < 0n) ? abs(left) > most ? (left < 0n ? -most : most) : left : 0n; });
        return { ...own, pattern: own.pattern === 'REGULAR' ? 'REGULAR' : 'IRREGULAR', method: 'REST_OF_ALL', everyMonths: null, forecasts: forecasts.map(fromCents), committed: false };
    });
}
function fewReceipts(rows: SourceRow[], year: string[]) {
    const inside = new Set(year), v = rows.filter(r => inside.has(r.period)).map(r => toCents(r.signedAmount)).filter(x => x > 0n).sort((a, b) => a > b ? -1 : a < b ? 1 : 0), all = sum(v), top = sum(v.slice(0, 10));
    return v.length >= 20 && top * 100n >= all * 40n ? { receipts: 10, share: Number((top * 200n + all) / (2n * all)) } : null;
}
function totals(plans: CategoryPlan[], h: number) {
    return Array.from({ length: h }, (_, i) => {
        let inn = 0n, out = 0n;
        for (const p of plans) { const f = toCents(p.forecasts[i]); if (f > 0n) inn += f; else out += f; }
        return { receipts: inn, payments: out, net: inn + out };
    });
}

/**
 * The cash plan. `historyRows` and `months` are the verified, consecutive history; `closing` is the verified month-end
 * bank balance per month when the history states running balances that agree with its records.
 */
export function planCash(input: { classification: CashClassification; historyRows: SourceRow[]; months: string[]; currency: string; closing?: Record<string, bigint> | null; balanceSource?: string | null }): CashForecastPlan {
    const { months } = input, n = months.length;
    const consecutive = months.every((m, i) => i === 0 || addMonths(months[i - 1], 1) === m);
    if (n < MIN_HISTORY || !consecutive) return { version: CASH_FORECAST_VERSION, status: 'UNAVAILABLE', reason: `The cash plan needs at least ${MIN_HISTORY} consecutive months of verified bank history; ${n} ${consecutive ? '' : 'non-consecutive '}month${n === 1 ? '' : 's'} available.` };
    // Without the books' categories every record is unexplained and left out, so a plan would be zeros (or bank charges
    // alone) that missed every month it was tested on. Say so instead.
    if (!input.classification.booksHaveCategories) return { version: CASH_FORECAST_VERSION, status: 'UNAVAILABLE', reason: "The cash plan is built category by category and needs your books' categories; none were read from the books for this run." };
    const series = categorySeries(input.classification, input.historyRows, months), asOf = completer(input.classification, input.historyRows, months);
    const actual = months.map((_, i) => { let inn = 0n, out = 0n; for (const s of series) { const v = s.values[i]; if (v > 0n) inn += v; else out += v; } return { receipts: inn, payments: out, net: inn + out }; });

    // Test the whole plan on months already known: each origin plans only from the months before it.
    const firstOrigin = Math.max(7, n - 12), missByH = Array.from({ length: HORIZON }, () => [] as bigint[]);
    let eIn = 0n, eOut = 0n, aIn = 0n, aOut = 0n, eNet = 0n, bIn = 0n, bOut = 0n, bNet = 0n, tests = 0, eRev = 0n, aRev = 0n, bRev = 0n;
    const customers = series.filter(isRevenue), earned = months.map((_, i) => sum(customers.map(s => s.values[i]))), fromCustomers = (plans: CategoryPlan[], i: number) => sum(plans.filter(isRevenue).map(p => toCents(p.forecasts[i])));
    for (let o = firstOrigin; o < n; o++) {
        const h = Math.min(HORIZON, n - o), tried = planAll(series, o, h, months, asOf), t = totals(tried, h);
        let cumulative = 0n;
        for (let j = 0; j < h; j++) { cumulative += actual[o + j].net - t[j].net; missByH[j].push(abs(cumulative)); }
        const a = actual[o], f = t[0], bi = mean(actual.slice(o - 6, o).map(x => x.receipts)), bo = mean(actual.slice(o - 6, o).map(x => x.payments));
        eIn += abs(a.receipts - f.receipts); eOut += abs(a.payments - f.payments); eNet += abs(a.net - f.net); aIn += a.receipts; aOut += abs(a.payments);
        bIn += abs(a.receipts - bi); bOut += abs(a.payments - bo); bNet += abs(a.net - (bi + bo)); tests++;
        eRev += abs(earned[o] - fromCustomers(tried, 0)); aRev += earned[o]; bRev += abs(earned[o] - mean(earned.slice(o - 6, o)));
    }
    const range = missByH.map(list => list.length >= 3 ? mean(list) : null);

    const plans = planAll(series, n, HORIZON, months, asOf), projected = totals(plans, HORIZON), last = months[n - 1];
    const opening = input.closing?.[last] ?? null;
    let cumulative = 0n;
    const projection: ProjectionMonth[] = projected.map((p, i) => {
        cumulative += p.net; const r = range[i], balance = opening === null ? null : opening + cumulative;
        return { period: addMonths(last, i + 1), receipts: fromCents(p.receipts), payments: fromCents(p.payments), net: fromCents(p.net), cumulativeNet: fromCents(cumulative), range: r === null ? null : fromCents(r), balance: balance === null ? null : fromCents(balance), low: balance === null || r === null ? null : fromCents(balance - r), high: balance === null || r === null ? null : fromCents(balance + r) };
    });
    // Steady and scheduled payments over the next three months: what is already as good as committed.
    const window = projection.slice(0, 3).map(p => p.period);
    const committed = plans.filter(p => p.committed && p.direction === 'OUT').map(p => ({ category: p.category, pattern: p.pattern, everyMonths: p.everyMonths, months: window.filter((_, i) => toCents(p.forecasts[i]) !== 0n), amount: fromCents(sum(p.forecasts.slice(0, 3).map(toCents))) }))
        .filter(p => p.months.length).sort((a, b) => Number(toCents(a.amount) - toCents(b.amount)));
    const oneOffs = series.flatMap(s => { const p = plans.find(x => x.category === s.category && x.direction === s.direction)!; return p.pattern === 'ONE_OFF' ? [{ category: s.category, direction: s.direction, total: fromCents(sum(s.values.slice(-12))), months: s.values.map((v, i) => v !== 0n ? months[i] : '').filter(m => m && m >= addMonths(last, -11)) }] : []; }).filter(x => x.months.length);
    const order = (p: CategoryPlan) => abs(sum(p.forecasts.map(toCents)));
    return {
        version: CASH_FORECAST_VERSION, status: 'AVAILABLE', currency: input.currency,
        history: months.map((period, i) => ({ period, receipts: fromCents(actual[i].receipts), payments: fromCents(actual[i].payments), net: fromCents(actual[i].net), balance: input.closing?.[period] === undefined ? null : fromCents(input.closing[period]) })),
        categories: plans.sort((a, b) => (a.pattern === 'ONE_OFF' ? 1 : 0) - (b.pattern === 'ONE_OFF' ? 1 : 0) || (order(b) > order(a) ? 1 : order(b) < order(a) ? -1 : a.category.localeCompare(b.category))),
        projection, oneOffs,
        commitments: { months: window, items: committed, total: fromCents(sum(committed.map(c => toCents(c.amount)))) },
        accuracy: tests ? { tests, receiptsWape: wape(eIn, aIn), paymentsWape: wape(eOut, aOut), netMiss: fromCents(eNet / BigInt(tests)), baseline: { receiptsWape: wape(bIn, aIn), paymentsWape: wape(bOut, aOut), netMiss: fromCents(bNet / BigInt(tests)) } } : null,
        balanceSource: opening === null ? null : input.balanceSource ?? null,
        fewReceipts: fewReceipts(input.historyRows, months.slice(-12)),
        revenue: customers.some(s => s.category !== NOT_CLASSIFIED) ? {
            categories: customers.map(s => s.category).filter(c => c !== NOT_CLASSIFIED), unnamed: customers.some(s => s.category === NOT_CLASSIFIED), months: projection.map((p, i) => ({ period: p.period, amount: fromCents(fromCustomers(plans, i)) })), history: months.map((period, i) => ({ period, amount: fromCents(earned[i]) })),
            accuracy: tests ? { tests, wape: wape(eRev, aRev), baseline: wape(bRev, aRev) } : null,
        } : null,
    };
}

/**
 * Month-end bank balances from a history file's running balance column, only when the records are in date order and
 * every record's balance equals the previous balance plus its own signed amount. Otherwise null: a balance is never assumed.
 */
export function verifiedClosingBalances(raw: Record<string, string>[], rows: SourceRow[]): Record<string, bigint> | null {
    const column = ['RunningBalanceMYR', 'RunningBalance', 'Balance'].find(c => raw.length && c in raw[0]);
    if (!column || raw.length !== rows.length) return null;
    const out: Record<string, bigint> = {};
    let previous: bigint | null = null, lastDate = '';
    for (const [i, r] of rows.entries()) {
        // Month-end balances need the records in date order: a record dated before the one above it means the last
        // balance listed in a month need not be that month's closing balance.
        if (r.date < lastDate || r.period !== r.date.slice(0, 7)) return null;
        lastDate = r.date;
        const text = (raw[i][column] ?? '').trim();
        if (!/^-?\d{1,14}(?:\.\d{1,2})?$/.test(text)) return null;
        const [whole, fraction = ''] = text.split('.'), balance = toCents(`${whole}.${fraction.padEnd(2, '0')}`), signed = toCents(r.signedAmount);
        if (previous !== null && balance !== previous + signed) return null;
        previous = balance; out[r.period] = balance;
    }
    return out;
}
