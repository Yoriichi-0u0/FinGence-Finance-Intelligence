import { describe, expect, it } from 'vitest';
import { alreadyProcessed, monthsOf, onlyMine, teamWork, whoDid, type TeamRun } from '../../lib/history/team';

/** The team's shared work: what was processed, by whom, which month is missing, and whether the same files were done before. */
let n = 0;
const run = (more: Partial<TeamRun> = {}): TeamRun => ({
    id: `run-${++n}`, at: `2026-12-01T00:00:${String(n % 60).padStart(2, '0')}.000Z`, by: 'ana@example.invalid', mine: false, processingId: `p${n}`, status: 'COMPLETED', businessId: 'DEMO-001', businessName: 'Rimba', period: '2026-03', currency: 'MYR',
    documents: [{ name: 'bank.csv', bytes: 10, stored: true, sha256: `a${n}` }, { name: 'books.csv', bytes: 10, stored: true, sha256: `b${n}` }], confidence: { status: 'MEASURED', percent: 100, band: 'HIGH' }, filesKept: true, ...more,
});

describe('who did it', () => {
    it('says You for your own, a name for a teammate, and does not lose a run whose person has left', () => {
        expect(whoDid(run({ mine: true }))).toBe('You');
        expect(whoDid(run())).toBe('Ana');
        expect(whoDid(run({ by: null }))).toBe('A former member');
    });
});

describe('the months a run covers', () => {
    it('one month, a range across a year end, and none when the period is not known', () => {
        expect(monthsOf('2026-03')).toEqual(['2026-03']);
        expect(monthsOf('2025-11/2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
        expect(monthsOf(null)).toEqual([]);
    });
});

describe('the work by business', () => {
    it('keeps each business and currency apart, the one worked on last first, and its newest period first', () => {
        const work = teamWork([
            run({ period: '2026-01', at: '2026-12-01T00:00:00.000Z' }), run({ period: '2026-03', at: '2026-12-02T00:00:00.000Z' }),
            run({ businessId: 'DEMO-002', businessName: 'Straits', currency: 'SGD', at: '2026-12-09T00:00:00.000Z' }), run({ currency: 'SGD', at: '2026-12-03T00:00:00.000Z' }),
        ]);
        expect(work.businesses.map(b => [b.name, b.currency])).toEqual([['Straits', 'SGD'], ['Rimba', 'SGD'], ['Rimba', 'MYR']]);
        expect(work.businesses[2].pieces.map(p => p.run.period)).toEqual(['2026-03', '2026-01']);
    });
    it('names a month that nobody has processed between two that were, and never one outside them', () => {
        const [b] = teamWork([run({ period: '2026-01' }), run({ period: '2026-03/2026-04' }), run({ period: '2026-07' })]).businesses;
        expect(b.missing).toEqual(['2026-02', '2026-05', '2026-06']);
        expect(b.years).toEqual([{ year: '2026', months: ['done', 'missing', 'done', 'done', 'missing', 'missing', 'done', 'outside', 'outside', 'outside', 'outside', 'outside'] }]);
    });
    it('shows every year that was worked on, and the gap across a year end', () => {
        const [b] = teamWork([run({ period: '2025-11' }), run({ period: '2026-02' })]).businesses;
        expect(b.years.map(y => y.year)).toEqual(['2025', '2026']); expect(b.missing).toEqual(['2025-12', '2026-01']);
    });
    it('the same documents processed again are one piece of work that keeps every copy, shown by one that can be opened', () => {
        const old = run({ processingId: 'same', at: '2026-12-01T00:00:00.000Z' }), again = run({ processingId: 'same', at: '2026-12-05T00:00:00.000Z', by: 'ben@example.invalid', filesKept: false });
        const [b] = teamWork([again, old]).businesses;
        expect(b.pieces).toHaveLength(1);
        expect(b.pieces[0].run.id).toBe(old.id); expect(b.pieces[0].copies.map(c => c.id)).toEqual([again.id, old.id]);
    });
    it('only mine shows my own copy of work a teammate repeated, and leaves out theirs', () => {
        const me = run({ processingId: 'same', mine: true, at: '2026-12-01T00:00:00.000Z' }), them = run({ processingId: 'same', at: '2026-12-05T00:00:00.000Z' });
        const own = onlyMine(teamWork([them, me, run({ period: '2026-01' })]).businesses[0].pieces);
        expect(own.map(p => p.run.id)).toEqual([me.id]); expect(own[0].copies).toHaveLength(2);
    });
    it('puts runs without figures apart, so they are not mistaken for finished work', () => {
        const aside = run({ status: 'QUARANTINED', businessName: null, businessId: null, period: null, currency: null }), mismatch = run({ status: 'QUARANTINED' });
        const work = teamWork([aside, mismatch, run()]);
        expect(work.businesses.flatMap(b => b.pieces)).toHaveLength(1);
        expect(work.setAside.map(p => p.run.id).sort()).toEqual([aside.id, mismatch.id].sort());
    });
});

describe('the same files again', () => {
    const files = (...shas: string[]) => shas.map(sha256 => ({ name: 'x.csv', bytes: 1, stored: true, sha256 }));
    it('finds a finished run of exactly these files, in any order', () => {
        const done = run({ documents: files('1', '2') });
        expect(alreadyProcessed([run(), done], ['2', '1'])?.id).toBe(done.id);
    });
    it('says nothing for some of the files, more files, none, or a run that was set aside', () => {
        const runs = [run({ documents: files('1', '2') }), run({ documents: files('8', '9'), status: 'QUARANTINED' })];
        for (const shas of [['1'], ['1', '2', '3'], [], ['8', '9']]) expect(alreadyProcessed(runs, shas)).toBeNull();
    });
});
