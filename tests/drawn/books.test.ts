import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { riverOf, shareOf } from '../../lib/drawn/river';
import { sidesOf } from '../../lib/drawn/sides';
import { papersThrough } from '../../lib/inbox/company';
import { unidentifiedItems } from '../../lib/reconciliation/identify';

/** The two sides and the river hold every record and every cent, and count what the pages count. */
const files = (list: string[]) => list.map(f => ({ name: f.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(`public/demo/${f}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }));
const runs: Record<string, ProcessingContext> = {};
beforeAll(async () => {
    runs.march = await processDocuments(files(['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv']));
    runs.year = await processDocuments(files(['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv']));
    runs.inbox = await processDocuments(papersThrough('2026-12-25').map(f => ({ name: f.name, bytes: new TextEncoder().encode(f.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const })));
}, 60_000);
const each = (check: (c: ProcessingContext, name: string) => void) => { for (const [name, c] of Object.entries(runs)) check(c, name); };

describe('bank and books as two sides', () => {
    it('hold every record of both once', () => each((c, name) => { const s = sidesOf(c)!, n = (side: 'bank' | 'books') => s.threads.reduce((t, x) => t + (x[side] === null ? 0 : x.n), 0); expect([n('bank'), n('books')], name).toEqual([c.outputs.reconciliation!.rows.bank.length, c.outputs.reconciliation!.rows.ledger.length]); }));
    it('count as many threads as the page says are matched, and as many loose ends as need somebody', () => each((c, name) => { const s = sidesOf(c)!, r = c.outputs.resolution!; expect(s.counts.agrees, name).toBe(r.totals.transactions); expect(s.counts.late, name).toBe(r.totals.timing - r.totals.resolutions.TIMING_OPEN); expect(s.counts.need, name).toBe(new Set([...r.attention, ...unidentifiedItems(r)].map(i => i.id)).size); }));
    it('tie a thread at both ends, and stay within the period', () => each((c, name) => { const s = sidesOf(c)!; for (const t of s.threads) { if (t.kind === 'agrees' || t.kind === 'late') expect([t.bank, t.books], name).not.toContain(null); for (const d of [t.bank, t.books]) if (d !== null) { expect(d).toBeGreaterThanOrEqual(0); expect(d).toBeLessThanOrEqual(s.days); } } }));
});
describe('the river of money', () => {
    it('is as wide on both sides, and what stays is the net movement', () => each((c, name) => {
        const k = c.outputs.classification!, r = riverOf(k)!, sum = (l: { cents: bigint }[]) => l.reduce((s, b) => s + b.cents, 0n), net = BigInt(k.current.netCents);
        expect(sum(r.from), name).toBe(sum(r.to)); expect(sum(r.from)).toBe(r.total); expect((net > 0n ? r.to : r.from).find(b => b.kind === 'balance')?.cents ?? 0n).toBe(net < 0n ? -net : net);
    }));
    it('says each share rounded, not cut, and never calls a small one nothing', () => {
        expect(shareOf(2_265_138n, 11_991_312n)).toBe('18.9%'); expect(shareOf(2_604_043n, 11_991_312n)).toBe('21.7%'); expect(shareOf(1n, 2n)).toBe('50.0%'); expect(shareOf(5n, 5n)).toBe('100.0%'); expect(shareOf(2_585n, 6_863_332n)).toBe('under 0.1%');
        each((c, name) => { const r = riverOf(c.outputs.classification!)!; for (const side of [r.from, r.to]) for (const b of side) { const said = shareOf(b.cents, r.total), exact = Number(b.cents) / Number(r.total) * 100; if (said.startsWith('under')) expect(exact, name).toBeLessThan(0.05); else expect(Math.abs(Number(said.slice(0, -1)) - exact), `${name} ${b.name}`).toBeLessThanOrEqual(0.0501); } });
    });
    it('puts the smallest together when there are many, and loses none of them', () => { const k = runs.year.outputs.classification!, out = k.current.categories.filter(c => BigInt(c.outCents) < 0n), r = riverOf(k)!; expect(r.to.filter(b => b.kind !== 'balance').reduce((n, b) => n + b.of, 0)).toBe(out.length); expect(r.to.length).toBeLessThanOrEqual(8); });
    it('takes from the balance what more went out than came in, and is not drawn when it does not add up', () => {
        const k = runs.march.outputs.classification!, cats = [{ ...k.current.categories[0], category: 'In', inCents: '100', outCents: '0' }, { ...k.current.categories[0], category: 'Out', inCents: '0', outCents: '-250' }];
        expect(riverOf({ ...k, current: { ...k.current, categories: cats, netCents: '-150' } })!.from.at(-1)).toMatchObject({ kind: 'balance', cents: 150n }); expect(riverOf({ ...k, current: { ...k.current, categories: cats, netCents: '-149' } })).toBeNull();
    });
});
