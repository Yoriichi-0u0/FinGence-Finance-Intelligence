import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { readFileSync } from 'node:fs';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { needsYou } from '../../lib/demo/attention';
import { unidentifiedItems } from '../../lib/reconciliation/identify';
import { toCents } from '../../lib/poc-anomalies/source';
import { weave, type Woven } from '../../lib/woven/stitches';
import { layOut } from '../../lib/woven/layout';
import { stitchWords } from '../../lib/woven/words';

const SAMPLES = {
    'one month': ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'],
    'a quarter in SGD': ['quarter/demo-bank-statement-2026-q1-sgd.csv', 'quarter/demo-general-ledger-2026-q1-sgd.csv', 'quarter/demo-bank-history-2025-04-to-2026-03-sgd.csv'],
    'a full year': ['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'],
};
const read = (files: string[], change: (text: string, name: string) => string = t => t) => processDocuments(files.map(f => ({ name: f.split('/').pop()!, bytes: new TextEncoder().encode(change(readFileSync(`public/demo/${f}`, 'utf8'), f)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const })));
const total = (values: bigint[]) => values.reduce((a, b) => a + b, 0n);
const count = (w: Woven) => Object.fromEntries(Object.entries(w.counts).filter(([, n]) => n));

describe.each(Object.entries(SAMPLES))('the stitches of %s', (name, files) => {
    let c: ProcessingContext, w: Woven;
    beforeAll(async () => { c = await read(files); w = weave(c)!; });

    it('holds every bank and book record exactly once', () => {
        const ids = (side: 'bank' | 'ledger') => c.outputs[side]!.rows.map(r => r.recordId).sort();
        expect(w.stitches.flatMap(s => s.bank ? [s.bank.id] : []).sort()).toEqual(ids('bank'));
        expect(w.stitches.flatMap(s => s.books.map(b => b.id)).sort()).toEqual(ids('ledger'));
    });
    it('adds up to the same cash movement as the reconciliation, to the cent, on both sides', () => {
        const move = c.outputs.reconciliation!.cashMovement;
        expect(total(w.stitches.flatMap(s => s.bank ? [s.bank.cents] : []))).toBe(toCents(move.bank));
        expect(total(w.stitches.flatMap(s => s.books.map(b => b.cents)))).toBe(toCents(move.ledger));
    });
    it('says a stitch agrees only when both sides hold it on the same day for the same amount', () => {
        for (const s of w.stitches.filter(x => x.kind === 'agrees')) expect([s.books.length, s.books[0]?.date, s.books[0]?.cents], s.id).toEqual([1, s.bank?.date, s.bank?.cents]);
        for (const s of w.stitches.filter(x => x.kind === 'dates')) expect(s.books[0].date, s.id).not.toBe(s.bank!.date);
    });
    it('hangs loose exactly what the shared "Needs you" rule leaves open', () => {
        const open = needsYou(c).filter(r => r.reconciliation);
        expect(w.stitches.filter(s => s.kind === 'loose').map(s => s.bank?.id)).toEqual(open.map(r => r.bankRecordId));
    });
    it('agrees with Reconciliation: what matched, what was resolved and what needs you are all the stitches there are', () => {
        const r = c.outputs.resolution!, open = needsYou(c).filter(x => x.reconciliation).length, k = w.counts;
        const settled = r.totals.timing + r.totals.resolutions.ENTRY_PREPARED - unidentifiedItems(r).length; // by the layer's own counts, not by the weave's
        expect(r.totals.transactions + settled + open).toBe(w.stitches.length);
        expect(k.agrees + k.dates).toBe(r.totals.transactions + r.totals.timing - r.totals.resolutions.TIMING_OPEN);
        expect(k.drafted).toBe(r.totals.entries - open);
        expect(k.waiting).toBe(r.totals.resolutions.TIMING_OPEN);
    });
    it('uses the books\' own categories for at most six threads, each payee on one of them', () => {
        expect(w.groups.length).toBeGreaterThan(1); expect(w.groups.length).toBeLessThanOrEqual(6);
        expect(new Set(w.groups.map(g => g.thread)).size).toBe(w.groups.length);
        const threads = new Map<string, Set<number>>();
        for (const s of w.stitches) threads.set(s.payee, (threads.get(s.payee) ?? new Set()).add(s.thread));
        for (const [payee, t] of threads) expect(t.size, payee).toBe(1);
    });
    it('is the same cloth every time it is woven', () => {
        expect(weave(c)).toEqual(w);
        expect(layOut(w, 1200)).toEqual(layOut(w, 1200));
    });
    it.each([300, 720, 1200])('places every stitch inside a picture %i px wide', width => {
        const l = layOut(w, width);
        expect(l.marks.map(m => m.stitch.id).sort()).toEqual(w.stitches.map(s => s.id).sort());
        // Every thread of every stitch, not only the middle of it: a large payment on the last day must not be cut off.
        for (const x of l.strands.flatMap(t => [...t.d.matchAll(/M([\d.-]+) [\d.]+H([\d.-]+)/g)].flatMap(m => [Number(m[1]), Number(m[2])]))) { if (x < 0 || x > width) expect(x).toBe('inside the cloth'); }
        for (const m of l.marks) { expect(m.y - m.half).toBeGreaterThanOrEqual(0); expect(m.y + m.half).toBeLessThanOrEqual(l.height); }
        expect(l.height).toBeLessThan(520);
    });
    it('keeps two months of the same large payment apart on a phone', () => {
        const l = layOut(w, 343), month = Math.min(...l.months.map(m => m.width));
        for (const m of l.marks) expect(2 * m.wide, m.stitch.id).toBeLessThanOrEqual(Math.max(month, 12));
    });
    it('never draws a bigger amount smaller', () => {
        const size = (m: { stitch: Woven['stitches'][number] }) => { const v = (m.stitch.bank ?? m.stitch.books[0]).cents; return v < 0n ? -v : v; };
        const marks = [...layOut(w, 1200).marks].sort((a, b) => (size(a) < size(b) ? -1 : 1));
        for (let i = 1; i < marks.length; i++) expect(marks[i].half).toBeGreaterThanOrEqual(marks[i - 1].half);
    });
    it(`counts what ${name} holds`, () => {
        expect(count(w)).toEqual({
            // 46 exact matches and one whose reference differs but whose day and amount are the same.
            'one month': { agrees: 47, dates: 4, drafted: 6, waiting: 2 },
            'a quarter in SGD': { agrees: 103, dates: 4, drafted: 3, loose: 1, waiting: 1 },
            'a full year': { agrees: 608, dates: 7, drafted: 17, loose: 1, waiting: 2 },
        }[name]);
    });
});

describe('what a stitch may not claim', () => {
    it('shows a month only one document covers as not compared, never as agreeing or needing you', async () => {
        const files = SAMPLES['a quarter in SGD'];
        // The books stop at the end of February.
        const c = await read(files, (text, f) => f.includes('ledger') ? text.split('\n').filter(line => !line.includes('2026-03-')).join('\n') : text), w = weave(c)!;
        expect(c.outputs.notReconciled).toMatchObject([{ side: 'BANK', period: '2026-03' }]);
        const march = w.stitches.filter(s => s.bank?.date.startsWith('2026-03') && !s.books.length);
        expect(march.length).toBeGreaterThan(20);
        expect(new Set(march.map(s => s.kind))).toEqual(new Set(['apart']));
    });
    /** A run where the reconciliation could not explain one item, whichever side holds it. */
    const unexplained = async (pick: (i: { bankRecordId: string | null; ledgerRecordIds: string[] }) => boolean) => {
        const c = await read(SAMPLES['one month']), r = c.outputs.resolution!, item = r.periods.flatMap(p => p.items).find(pick)!, open = { ...item, resolution: 'UNEXPLAINED' as const, entryIds: [] };
        const resolution = { ...r, attention: [open], periods: r.periods.map(p => ({ ...p, items: p.items.map(i => (i.id === item.id ? open : i)) })) };
        return { item, w: weave({ ...c, outputs: { ...c.outputs, resolution } })! };
    };
    it('hangs a difference loose when only the books hold it', async () => {
        const { item, w } = await unexplained(i => !i.bankRecordId && i.ledgerRecordIds.length > 0), loose = w.stitches.filter(s => s.kind === 'loose');
        expect(loose.map(s => [s.bank, s.books.map(b => b.id)])).toEqual([[null, item.ledgerRecordIds]]);
        expect(stitchWords(loose[0], 'MYR').detail).toBe('The bank does not show it, and no rule explains why.');
        expect(layOut(w, 900).marks.find(m => m.stitch.id === loose[0].id)!.halves.map(h => [h.side, h.look])).toEqual([[1, 'whole']]);
    });
    it('never draws an unexplained difference as a whole stitch, though both sides hold something', async () => {
        const { item, w } = await unexplained(i => !!i.bankRecordId && i.ledgerRecordIds.length > 0), loose = w.stitches.filter(s => s.kind === 'loose');
        expect(loose.map(s => s.bank!.id)).toEqual([item.bankRecordId]);
        expect(stitchWords(loose[0], 'MYR').detail).toBe('The two sides differ, and no rule explains why.');
        expect(layOut(w, 900).marks.find(m => m.stitch.id === loose[0].id)!.halves.filter(h => h.side === 1).every(h => h.look === 'faint')).toBe(true);
    });
    it('keeps a flagged payment whole when the books hold it: it needs you, but it is not loose', async () => {
        const c = await read(SAMPLES['a full year']), a = c.outputs.anomalyResolution!, known = a.items.find(i => i.resolution === 'CORROBORATED_BY_BOOKS')!;
        const w = weave({ ...c, outputs: { ...c.outputs, anomalyResolution: { ...a, flagged: a.flagged + 1, items: a.items.map(i => (i === known ? { ...i, resolution: 'FLAGGED' as const } : i)) } } } as ProcessingContext)!;
        expect(w.stitches.find(s => s.bank?.id === known.row.rowId)!.kind).toBe('agrees');
        expect(w.counts.loose).toBe(1);
    });
    it('has nothing to draw until a run has been reconciled', async () => {
        const c = await read(SAMPLES['one month'].slice(0, 1));
        expect(weave(c)).toBeNull();
    });
});
