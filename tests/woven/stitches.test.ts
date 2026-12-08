import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { readFileSync } from 'node:fs';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { attentionCounts } from '../../lib/demo/attention';
import { toCents } from '../../lib/poc-anomalies/source';
import { weave, type Woven } from '../../lib/woven/stitches';
import { layOut } from '../../lib/woven/layout';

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
    it('leaves nothing the reconciliation flagged looking settled', () => {
        const flagged = new Set(c.outputs.resolution!.attention.flatMap(i => [i.bankRecordId, ...i.ledgerRecordIds]));
        expect(w.stitches.filter(s => s.kind === 'loose' && [s.bank?.id, ...s.books.map(b => b.id)].some(id => id && flagged.has(id))).length).toBe(attentionCounts(c).reconciliation);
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
            'one month': { agrees: 47, dates: 4, drafted: 5, loose: 1, waiting: 2 },
            'a quarter in SGD': { agrees: 103, dates: 4, drafted: 3, loose: 1, waiting: 1 },
            'a full year': { agrees: 608, dates: 7, drafted: 16, loose: 2, waiting: 2 },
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
    it('has nothing to draw until a run has been reconciled', async () => {
        const c = await read(SAMPLES['one month'].slice(0, 1));
        expect(weave(c)).toBeNull();
    });
});
