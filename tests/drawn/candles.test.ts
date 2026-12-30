import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { BEFORE, candlesOf, type Candle, type Every } from '../../lib/drawn/candles';
import { papersThrough } from '../../lib/inbox/company';
import { toCents } from '../../lib/poc-anomalies/source';

/** Candles of the balance, held against the bank's own running balance, which the code under test never reads. */
const FILES = { march: ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'], year: ['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'] };
type Doc = { name: string; bytes: Uint8Array; provenance: 'PUBLIC_SYNTHETIC_SAMPLE' };
const docs = (list: string[]): Doc[] => list.map(f => ({ name: f.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(`public/demo/${f}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }));
const text = (d: Doc) => new TextDecoder().decode(d.bytes), inbox = papersThrough('2026-12-25').map((f): Doc => ({ name: f.name, bytes: new TextEncoder().encode(f.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }));
/** The balance the bank prints at the end of each day, and the one before the first record. */
function printed(csv: string) {
    const [head, ...lines] = csv.trim().split(/\r?\n/).map(l => l.split(',')), at = (n: string) => head.indexOf(n), days = new Map<string, bigint>(); let before: bigint | null = null;
    for (const l of lines) { const balance = toCents(l[at('RunningBalanceMYR')]); before ??= balance - toCents(l[at('SignedCashMovementMYR')]); days.set(l[at('TransactionDate')], balance); }
    return { before: before!, days: [...days] };
}
const runs: Record<string, { c: ProcessingContext; csv: string }> = {};
beforeAll(async () => { for (const [name, list] of Object.entries({ march: docs(FILES.march), year: docs(FILES.year), inbox })) { const past = list.find(d => /RunningBalance/.test(text(d).split('\n')[0]) && /history/.test(d.name))!; runs[name] = { c: await processDocuments(list), csv: text(past) }; } }, 60_000);
const each = (check: (list: Candle[], bank: ReturnType<typeof printed>, name: string, every: Every) => void) => { for (const [name, r] of Object.entries(runs)) for (const every of ['WEEK', 'MONTH'] as const) check(candlesOf(r.c, every)!, printed(r.csv), `${name} ${every}`, every); };
const DAY = 86_400_000, most = (v: bigint[]) => v.reduce((a, b) => b > a ? b : a), least = (v: bigint[]) => v.reduce((a, b) => b < a ? b : a);

describe('the balance as candles', () => {
    it('opens, closes, rises and falls as the bank printed it', () => each((list, bank, name) => {
        let open = bank.before;
        for (const k of list) {
            const inside = bank.days.filter(([d]) => d >= k.from && d <= k.to).map(([, b]) => b);
            expect(k.open, `${name} ${k.from}`).toBe(open); expect(k.close, `${name} ${k.from}`).toBe(inside.at(-1) ?? open);
            expect(k.high, `${name} ${k.from}`).toBe(most([open, ...inside])); expect(k.low, `${name} ${k.from}`).toBe(least([open, ...inside])); open = k.close;
        }
        expect(open).toBe(bank.days.at(-1)![1]);
    }));
    it('moves by the money in less the money out, and holds every record once', () => each((list, _, name) => {
        const rows = runs[name.split(' ')[0]].c.outputs.history.rows.map(r => toCents(r.signedAmount)), sum = (v: bigint[]) => v.reduce((a, b) => a + b, 0n);
        for (const k of list) expect(k.close - k.open, `${name} ${k.from}`).toBe(k.in - k.out);
        expect(sum(list.map(k => k.in)), name).toBe(sum(rows.filter(v => v > 0n))); expect(sum(list.map(k => k.out)), name).toBe(-sum(rows.filter(v => v < 0n)));
    }));
    it('goes on without a hole: weeks from Monday to Sunday, or whole months', () => each((list, _, name, every) => list.forEach((k, i) => {
        if (i) expect(Date.parse(k.from) - Date.parse(list[i - 1].to), name).toBe(DAY);
        if (every === 'WEEK') { expect(new Date(k.from).getUTCDay(), name).toBe(1); expect(Date.parse(k.to) - Date.parse(k.from)).toBe(6 * DAY); } else expect(k.from, name).toMatch(/-01$/);
    })));
    it('says the average with its own close, the highest and lowest without itself, and neither before there is enough', () => each((list, _, name, every) => {
        const n = BEFORE[every];
        list.forEach((k, i) => {
            const own = list.slice(Math.max(0, i - n + 1), i + 1).map(x => x.close), prior = list.slice(Math.max(0, i - n), i);
            expect(k.average, `${name} ${i}`).toBe(own.length < n ? null : own.reduce((a, b) => a + b, 0n) / BigInt(n));
            expect(k.before, `${name} ${i}`).toEqual(prior.length < n ? null : { high: most(prior.map(x => x.high)), low: least(prior.map(x => x.low)) });
            expect(k.newLow, `${name} ${i}`).toBe(prior.length === n && k.low < least(prior.map(x => x.low)));
        });
    }));
    it('shows the dip of August 2025, which a line of month ends hides', () => {
        const k = candlesOf(runs.year.c, 'WEEK')!.find(x => x.from === '2025-08-11')!, m = candlesOf(runs.year.c, 'MONTH')!.find(x => x.from === '2025-08-01')!;
        expect([k.low, k.newLow, m.low, m.close]).toEqual([m.low, true, k.low, 28_075_300n + m.close % 100n]);
    });
});
describe('no candle is drawn from a balance that is not proven', () => {
    const with2 = async (change: (csv: string) => string) => { const [bank, books, past] = docs(FILES.march); return processDocuments([bank, books, { ...past, bytes: new TextEncoder().encode(change(text(past))) }]); };
    it('without a running balance, or with one that does not run through', async () => {
        const bare = await with2(csv => csv.replace('RunningBalanceMYR', 'Something')), off = await with2(csv => { const l = csv.split('\n'), i = l[0].split(',').indexOf('RunningBalanceMYR'), r = l[9].split(','); r[i] = (Number(r[i]) + 1).toFixed(2); l[9] = r.join(','); return l.join('\n'); });
        for (const c of [bare, off]) { expect(c.outputs.history.accepted).toBe(true); expect(candlesOf(c, 'WEEK')).toBeNull(); expect(candlesOf(c, 'MONTH')).toBeNull(); }
    });
    it('without a history, or when the balances and the records do not agree', async () => {
        const [bank, books] = docs(FILES.march), c = runs.march.c, rows = c.outputs.history.rows; expect(candlesOf(await processDocuments([bank, books]), 'WEEK')).toBeNull();
        expect(candlesOf({ ...c, outputs: { ...c.outputs, history: { ...c.outputs.history, rows: rows.filter((_, i) => i !== 40) } } }, 'WEEK')).toBeNull();
    });
    it('a week without records is there, and flat', () => {
        const c = runs.march.c, rows = c.outputs.history.rows, plan = c.outputs.cashPlan; if (plan?.status !== 'AVAILABLE') throw Error('no plan');
        // The records of one week happen on the first day of the next instead, in the same month.
        const moved = { ...c, outputs: { ...c.outputs, history: { ...c.outputs.history, rows: rows.map(r => r.date >= '2025-07-07' && r.date <= '2025-07-13' ? { ...r, date: '2025-07-14' } : r) } } }, k = candlesOf(moved, 'WEEK')!.find(x => x.from === '2025-07-07')!;
        expect([k.high, k.low, k.close, k.in, k.out]).toEqual([k.open, k.open, k.open, 0n, 0n]);
    });
});
