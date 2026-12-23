import { describe, expect, it } from 'vitest';
import { arranged, calendar, companyThreads, DEFAULT_VIEW, directionWords, grouped, moveName, SORTS, viewOf, type SortBy } from '../../lib/history/arrange';
import { teamWork, type TeamRun } from '../../lib/history/team';

/** Ways to look at the team's work: the order, the groups, the calendar, and the choice a browser remembers. */
let n = 0;
const run = (more: Partial<TeamRun> = {}): TeamRun => ({
    id: `run-${++n}`, at: `2026-12-01T00:00:${String(n % 60).padStart(2, '0')}.000Z`, by: 'ana@example.invalid', mine: false, processingId: `p${String(n).padStart(3, '0')}`, status: 'COMPLETED', businessId: 'A', businessName: 'Rimba', period: '2026-03', currency: 'MYR',
    documents: [], confidence: { status: 'MEASURED', percent: 100, band: 'HIGH' }, filesKept: true, ...more,
});
const pieces = (runs: TeamRun[]) => teamWork(runs).businesses.flatMap(b => b.pieces);
const order = (runs: TeamRun[], sort: SortBy, reversed = false) => arranged(pieces(runs), sort, reversed).map(p => p.run.id);

describe('the order', () => {
    it('date processed: the newest first, and the oldest first when turned round', () => {
        const a = run({ at: '2026-12-01T00:00:00.000Z' }), b = run({ at: '2026-12-09T00:00:00.000Z' }), c = run({ at: '2026-12-05T00:00:00.000Z' });
        expect(order([a, b, c], 'worked')).toEqual([b.id, c.id, a.id]); expect(order([a, b, c], 'worked', true)).toEqual([a.id, c.id, b.id]);
    });
    it('period: by the last month it covers, and of two that end together the shorter first', () => {
        const year = run({ period: '2025-01/2025-12' }), march = run({ period: '2026-03' }), quarter = run({ period: '2026-01/2026-03' });
        expect(order([year, quarter, march], 'period')).toEqual([march.id, quarter.id, year.id]);
        expect(order([year, quarter, march], 'period', true)).toEqual([year.id, quarter.id, march.id]);
    });
    it('company: by name whatever its capitals, one name in two currencies side by side', () => {
        const z = run({ businessId: 'Z', businessName: 'Zeta' }), sgd = run({ businessId: 'S', businessName: 'apple', currency: 'SGD' }), myr = run({ businessId: 'S', businessName: 'apple', currency: 'MYR' }), b = run({ businessId: 'B', businessName: 'Banyan' });
        expect(order([z, sgd, b, myr], 'company')).toEqual([myr.id, sgd.id, b.id, z.id]);
    });
    it('person: you first, then by name, and a former member last', () => {
        const gone = run({ by: null }), ben = run({ by: 'ben@example.invalid' }), ana = run(), me = run({ mine: true, by: 'zoe@example.invalid' });
        expect(order([gone, ben, ana, me], 'person')).toEqual([me.id, ana.id, ben.id, gone.id]);
    });
    it('confidence: the lowest first, and a run without a figure is last either way, never a zero or a hundred', () => {
        const none = run({ confidence: { status: 'INCOMPLETE', reason: 'x' } }), low = run({ confidence: { status: 'MEASURED', percent: 61, band: 'LOW' } }), high = run();
        expect(order([none, high, low], 'confidence')).toEqual([low.id, high.id, none.id]); expect(order([none, high, low], 'confidence', true)).toEqual([high.id, low.id, none.id]);
    });
    it('ties always fall the same way, whatever order the list came in', () => {
        const at = '2026-12-01T00:00:00.000Z', a = run({ at }), b = run({ at }), c = run({ at });
        for (const sort of SORTS) expect(order([c, a, b], sort)).toEqual(order([b, c, a], sort));
    });
    it('leaves the list it was given alone, and says each order in words that fit it', () => {
        const list = pieces([run(), run({ at: '2026-12-31T00:00:00.000Z' })]), before = list.map(p => p.run.id); arranged(list, 'worked', true);
        expect(list.map(p => p.run.id)).toEqual(before);
        for (const sort of SORTS) expect(directionWords(sort, false)).not.toBe(directionWords(sort, true));
        expect(directionWords('confidence', false)).toBe('Lowest first'); expect(directionWords('company', true)).toBe('Z to A');
    });
});

describe('the groups', () => {
    it('stand in the order of the work in them and keep it inside', () => {
        const a = run({ at: '2026-12-01T00:00:00.000Z' }), b = run({ businessId: 'B', businessName: 'Straits', currency: 'SGD', at: '2026-12-05T00:00:00.000Z' }), c = run({ at: '2026-12-09T00:00:00.000Z', period: '2026-04' });
        const groups = grouped(arranged(pieces([a, b, c]), 'worked', false), 'company');
        expect(groups.map(g => [g.label, g.pieces.map(p => p.run.id)])).toEqual([['Rimba, MYR', [c.id, a.id]], ['Straits, SGD', [b.id]]]);
    });
    it('two people who share a first name stay two people', () => {
        const groups = grouped(pieces([run({ by: 'ana@one.invalid' }), run({ by: 'ana@two.invalid' })]), 'person');
        expect(groups).toHaveLength(2); expect(new Set(groups.map(g => g.key)).size).toBe(2);
    });
    it('without groups it is one, with no heading', () => { expect(grouped(pieces([run(), run()]), 'none')).toMatchObject([{ label: null, pieces: [{}, {}] }]); });
});

describe('the calendar', () => {
    it('runs over whole years, and puts each period on exactly its own months', () => {
        const { months, rows } = calendar(teamWork([run({ period: '2025-11/2026-02' })]).businesses);
        expect(months).toHaveLength(24); expect([months[0], months.at(-1)]).toEqual(['2025-01', '2026-12']);
        expect(rows[0].strips).toMatchObject([{ from: 10, to: 13, lane: 0 }]);
    });
    it('gives periods that overlap a lane each, and lets one that follows share it', () => {
        const [row] = calendar(teamWork([run({ period: '2026-01/2026-03' }), run({ period: '2026-02' }), run({ period: '2026-04' })]).businesses).rows;
        expect(row.strips.map(s => [s.piece.run.period, s.lane])).toEqual([['2026-01/2026-03', 0], ['2026-02', 1], ['2026-04', 0]]); expect(row.lanes).toBe(2);
    });
    it('marks the months missing in between, and none before the first or after the last', () => {
        const [row] = calendar(teamWork([run({ period: '2026-02' }), run({ period: '2026-05' })]).businesses).rows;
        expect(row.gaps).toEqual([{ from: 2, to: 3 }]);
    });
    it('keeps gaps apart where work lies between them, and joins one across a year end', () => {
        const [row] = calendar(teamWork([run({ period: '2025-10' }), run({ period: '2026-02' }), run({ period: '2026-04' })]).businesses).rows;
        expect(row.gaps).toEqual([{ from: 10, to: 12 }, { from: 14, to: 14 }]);
    });
    it('leaves out a period whose months do not exist, rather than draw it in the wrong place', () => {
        const [row] = calendar(teamWork([run({ period: '2026-03' }), run({ period: '2026-13' })]).businesses).rows;
        expect(row.strips.map(s => s.piece.run.period)).toEqual(['2026-03']); expect(row.gaps.flatMap(g => [g.from, g.to]).every(Number.isInteger)).toBe(true);
    });
    it('is empty without work', () => { expect(calendar([])).toEqual({ months: [], rows: [] }); });
});

describe('the colour of a company', () => {
    it('goes to the one the team worked on first, so a new company never repaints another; after five they share the plain one', () => {
        const of = (count: number) => companyThreads(teamWork(Array.from({ length: count }, (_, i) => run({ businessId: `B${i}`, businessName: `B${i}`, at: `2026-11-${10 + i}T00:00:00.000Z` }))).businesses);
        const few = of(2), many = of(7);
        for (const [key, thread] of few) expect(many.get(key)).toBe(thread);
        expect([...many.values()].sort()).toEqual([1, 2, 3, 4, 5, 6, 6]);
    });
});

describe('the name a piece moves under', () => {
    it('is its own for every id, also for two that differ only in their punctuation, and one that CSS accepts', () => {
        const names = ['a.b', 'a-b', 'a_b', 'a:b', 'ab', 'a_2e_b'].map(moveName);
        expect(new Set(names).size).toBe(names.length); for (const name of names) expect(name).toMatch(/^work-\w+$/);
    });
});

describe('the view a browser remembers', () => {
    it('is read back as it was, and anything else falls back to the usual, one part at a time', () => {
        const mine = { layout: 'calendar', sort: 'confidence', reversed: true, group: 'person' } as const;
        expect(viewOf(JSON.parse(JSON.stringify(mine)))).toEqual(mine);
        for (const bad of [null, 'x', 7, [], { layout: 'constructor', sort: 1, reversed: 'yes', group: {} }]) expect(viewOf(bad)).toEqual(DEFAULT_VIEW);
        expect(viewOf({ layout: 'list', sort: 'gone' })).toEqual({ ...DEFAULT_VIEW, layout: 'list' });
    });
});
