import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/inbox', useRouter: () => ({ push: () => undefined }) }));
import { teamWork, whoDid, type TeamRun } from '../../lib/history/team';
import { joinableRanges } from '../../lib/history/join';
import { byMorning, dayInMalaysia, type InboxView, type MorningView, type Thing } from '../../lib/workspace/inbox';
const { Things } = await import('../../components/inbox/things');
const { InboxShown, newestWords } = await import('../../components/inbox/inbox');
const { morningOf } = await import('../../components/workspace/team-latest');

const thing = (more: Partial<Thing> = {}): Thing => ({ id: 't1', kind: 'OPEN', settledOn: null, notUseful: false, content: { title: 'MYR 10.00 to Someone, 4 January 2027', sentences: [[{ text: 'It stands out.' }]], by: 'Claude Opus 5.5', end: { kind: 'ASK', text: 'The invoice for MYR 10.00.' }, item: 'bank:1', asked: null }, ...more });
const morning = (more: Partial<MorningView> = {}): MorningView => ({ id: 'm1', day: '2027-01-05', status: 'FOUND', reason: null, through: '2027-01-04', papers: ['a.csv'], stillOpen: 1, more: 0, at: '2027-01-04T22:05:00Z', run: 'r1', byItself: true, by: null, mine: false, things: [thing()], ...more });
const view = (...mornings: MorningView[]): InboxView => ({ inbox: { company: 'DEMO-004', since: '2027-01-01T00:00:00Z', by: 'admin@example.invalid', mine: false }, today: '2027-01-05', due: '2027-01-04', mornings });
const draw = (data: InboxView, more: object = {}) => renderToStaticMarkup(createElement(InboxShown, { data, name: 'Biru', admin: false, paused: false, busy: null, problem: null, opening: null, onChange: () => undefined, onOpen: () => undefined, ...more }));
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|’/g, "'").replace(/\s+/g, ' ');
const quiet = morning({ id: 'm0', status: 'QUIET', things: [], run: null });

describe('what Today says about the morning', () => {
    it('nothing while the inbox is off or unread', () => { expect(morningOf(null, 'Fin')).toBe(null); expect(morningOf({ ...view(morning()), inbox: null }, 'Fin')).toBe(null); });
    it('how many new things still stand, and never an older morning as this one', () => {
        expect(morningOf(view(morning({ more: 2 })), 'Fin')).toMatchObject({ new: 1, more: 2, waiting: false, title: '1 new thing this morning' }); expect(morningOf(view(morning({ stillOpen: 0, things: [thing({ notUseful: true })] })), 'Fin')).toMatchObject({ new: 0, line: 'Fin looked at the newest papers: nothing left to look at.' });
        expect(morningOf(view(morning({ day: '2027-01-04', through: '2027-01-01' })), 'Fin')).toMatchObject({ new: 0, waiting: true, line: 'New papers came in. Fin has not looked at them yet.' });
    });
    it('a quiet morning in one line, with what is still open from before', () => {
        expect(morningOf(view({ ...quiet, stillOpen: 0 }), 'Biru')!.line).toBe('Biru looked at the newest papers: nothing new.'); expect(morningOf(view({ ...quiet, stillOpen: 2 }), 'Biru')!.line).toMatch(/nothing new\. 2 records in them are still open\.$/); expect(morningOf(view(quiet), 'Biru')!.line).toMatch(/1 record in them is still open\.$/);
    });
    it('on a Monday, what was found in Friday\'s papers, and says so', () => { const v = { ...view(morning({ day: '2027-01-09', through: '2027-01-08' })), today: '2027-01-11', due: '2027-01-08' }; expect(morningOf(v, 'Fin')).toMatchObject({ new: 1, waiting: false, title: '1 new thing in Friday’s papers' }); });
    it('that a check failed, and offers another', () => { expect(morningOf(view(morning({ status: 'FAILED', things: [] })), 'Biru')).toMatchObject({ waiting: true, line: 'Biru could not check the newest papers.' }); });
});
describe('the inbox page', () => {
    it('off: says what it would do, and only an Admin gets the button', () => { const off = { ...view(), inbox: null }; expect(words(draw(off))).toMatch(/made-up company.*An Admin can turn it on/); expect(draw(off)).not.toContain('data-turn'); expect(draw(off, { admin: true })).toContain('data-turn'); expect(draw(off)).not.toContain('data-look'); });
    it('offers to look now only while today has not been looked at', () => { expect(draw(view(morning({ day: '2027-01-04', through: '2027-01-01' })))).toContain('data-look'); expect(draw(view(morning()))).not.toContain('data-look'); expect(draw(view(morning({ status: 'FAILED', things: [], papers: [] })))).toContain('data-look'); });
    it('says that a pause is why nobody looked, and that asking still works', () => { expect(words(draw(view(), { paused: true }))).toMatch(/Biru is paused, so nothing is looked at by itself\. You can still ask\./); });
    it('leads with the record and what to do; what the AI wrote waits behind a line that names it', () => {
        const html = draw(view(morning())), at = (t: string) => html.indexOf(t); expect(at('to Someone')).toBeLessThan(at('The invoice for')); expect(at('The invoice for')).toBeLessThan(at('What Fin saw')); expect(html).toMatch(/<details[^>]*>.*It stands out\..*Written by Claude Opus 5\.5, checked by FinGence/); expect(html).not.toMatch(/<details[^>]* open/);
    });
    it('says who asked for what a rule found, in sight', () => { const html = draw(view(morning({ things: [thing({ kind: 'WATCH', content: { title: 'Any payment is above MYR 5.00', sentences: [[{ text: 'MYR 10.00 to Someone.' }]], by: null, end: null, item: null, asked: { said: 'Tell me about payments over 5', by: 'ana@example.invalid' } } })] }))); expect(words(html)).toMatch(/Ana asked Fin: “Tell me about payments over 5”/); expect(html.indexOf('MYR 10.00 to Someone.')).toBeGreaterThan(0); expect(words(html)).not.toMatch(/What \w+ saw/); });
    it('something settled or put away has no actions but to bring it back, and a run that was deleted no link', () => {
        expect(words(draw(view(morning({ things: [thing({ settledOn: '2027-01-05' })] }))))).toMatch(/Settled since: it was no longer open in the papers of 5 January/); const away = words(draw(view(morning({ things: [thing({ notUseful: true })] })))); expect(away).toMatch(/Put away as not useful.*Bring it back/); expect(away).not.toMatch(/Open the period/); expect(words(draw(view(morning({ run: null }))))).not.toMatch(/Open the period/);
    });
});
describe('three things at a glance', () => {
    const three = morning({ things: ['One', 'Two', 'Three'].map((who, i) => thing({ id: `t${i}`, content: { ...thing().content, title: `MYR 1,0${i}0.00 to ${who}, 4 January 2027` } })) });
    it('the amount stands out, and the heading still reads as the record is called', () => { const html = draw(view(three)); /* Larger than the words after it, and its currency smaller again. */ const head = html.match(/<h3[^>]*>(<span[^>]*text-\[\d+px\][^>]*><span[^>]*>MYR<\/span> 1,000\.00<\/span>)/); expect(head).not.toBeNull(); expect(words(head![1]).trim()).toBe('MYR 1,000.00'); expect(words(html)).toMatch(/MYR 1,000\.00 to One, 4 January 2027/); });
    it('what to do comes before anything one can press', () => { const card = draw(view(morning())).match(/<li data-thing.*?<\/li>/s)![0]; expect(card.indexOf('The invoice for')).toBeLessThan(card.search(/<button|<summary/)); });
    it('all three open the same period, so there is one button for it, after them', () => { const html = draw(view(three)); expect(html.match(/Open the period/g)).toHaveLength(1); expect(html.indexOf('Open the period')).toBeGreaterThan(html.indexOf('to Three')); expect(html.match(/Not useful/g)).toHaveLength(3); });
    it('one that is settled or put away steps back behind those that still stand', () => { const html = draw(view({ ...three, things: [{ ...three.things[0], notUseful: true }, ...three.things.slice(1)] })); expect(html.indexOf('to One')).toBeGreaterThan(html.indexOf('to Three')); expect(html.match(/Open the period/g)).toHaveLength(1); });
    it('a paper to find is asked for, and anything else is said as it is', () => { expect(words(draw(view(morning())))).toMatch(/Find: The invoice for/); expect(words(draw(view(morning({ things: [thing({ content: { ...thing().content, end: { kind: 'COMPARE', text: 'Compare it with the payment of 9 December.' } } })] }))))).not.toMatch(/Find:/); });
    it('on paper, what is said beside the button stays and the button goes', () => { const html = renderToStaticMarkup(createElement(Things, { morning: morning(), opening: null, busy: false, onOpen: () => undefined, onUseful: () => undefined, beside: 'There are 2 more in the period.' })); expect(html).toMatch(/<button[^>]*print:hidden[^>]*>Open the period/); expect(html.match(/<div class="([^"]*)"><button[^>]*>Open the period/)![1]).not.toContain('print:hidden'); });
    it('a title that does not begin with an amount is shown as it is', () => { expect(words(draw(view(morning({ things: [thing({ content: { ...thing().content, title: 'Any payment is above MYR 5.00' } })] }))))).toContain('Any payment is above MYR 5.00'); });
});
describe('a month of mornings', () => {
    const on = (d: number, more: Partial<MorningView> = {}) => morning({ id: `d${d}`, day: `2027-01-${String(d).padStart(2, '0')}`, through: `2027-01-${String(d - 1).padStart(2, '0')}`, ...more }), calm = (d: number) => on(d, { status: 'QUIET', things: [], run: null, stillOpen: 0 });
    const month = { ...view(on(20), calm(19), calm(18), calm(15), on(14, { status: 'FAILED', things: [], papers: [] }), calm(13), on(12)), today: '2027-01-20', due: '2027-01-19' };
    it('quiet mornings in a row are one line; one that failed or found something keeps its own', () => { const { newest, earlier } = byMorning(month); expect(newest?.day).toBe('2027-01-20'); expect(earlier.map(r => r.map(m => m.day.slice(-2)))).toEqual([['19', '18', '15'], ['14'], ['13'], ['12']]); });
    it('the line says how many and from when to when, and every one of them is still inside', () => { const html = draw(month), said = words(html); expect(said).toMatch(/15 to 19 January.*Nothing new on 3 mornings/); expect(html.match(/data-morning=/g)).toHaveLength(7); for (const day of ['Friday 15 January', 'Monday 18 January', 'Tuesday 19 January']) expect(said).toContain(day); });
    it('says in sight that a check failed, and what an earlier morning found', () => { const rows = draw(month).match(/<summary.*?<\/summary>|<li data-morning="FAILED".*?<\/li>/gs)!.map(words); expect(rows.some(r => /Thursday 14 January.*could not be checked/.test(r))).toBe(true); expect(rows.some(r => /Tuesday 12 January MYR 10\.00 to Someone/.test(r))).toBe(true); });
    it('leaves out one that is being read, and a failed check of the newest papers, which the top says', () => { for (const status of ['RUNNING', 'FAILED'] as const) expect(byMorning({ ...month, mornings: [on(20, { status, things: [] }), calm(19)] })).toMatchObject({ newest: null, earlier: [[{ day: '2027-01-19' }]] }); });
    it('a failed check of the newest papers keeps them at hand, and is not hidden when the inbox is off', () => {
        const v = { ...month, mornings: [on(20, { status: 'FAILED', things: [], run: null, papers: ['b.csv'] }), calm(19)] }, html = draw(v); expect(html).toContain('b.csv'); expect(words(html)).toMatch(/could not check the newest papers/); expect(byMorning(v).failed?.day).toBe('2027-01-20');
        const off = { ...v, inbox: null }; expect(byMorning(off)).toMatchObject({ failed: null, earlier: [[{ day: '2027-01-20' }], [{ day: '2027-01-19' }]] }); expect(words(draw(off))).toMatch(/Wednesday 20 January The papers could not be checked/);
    });
    it('a failed morning stands out, also when its papers wait behind it', () => { const row = draw({ ...month, mornings: [on(20), on(14, { status: 'FAILED', things: [], run: null, papers: ['c.csv'] })] }).match(/<li data-morning="FAILED".*?<\/summary>/s)![0]; expect(row).toContain('--warn-ink'); });
    it('the headline counts what still stands, and the line under it never says another number of new things', () => {
        const m = on(20, { more: 2, things: [thing(), thing({ id: 't2', settledOn: '2027-01-20' }), thing({ id: 't3', notUseful: true })] }), shown = words(draw({ ...month, mornings: [m] }).replace(/<p role="status" class="sr-only">.*?<\/p>/, ''));
        expect(shown).toContain('1 new thing this morning'); expect(shown).toContain('2 others need nothing more, and 2 more in the period.'); expect(shown).not.toContain('3 new things');
        // Somebody who cannot see the page hears the same.
        const heard = /<p role="status" class="sr-only">(.*?)<\/p>/.exec(draw({ ...month, mornings: [m] }))![1]; expect(heard).toContain('1 new thing. 2 others need nothing more'); expect(heard).not.toContain('3 new things');
        expect(newestWords(on(20))).toBe('1 new thing.'); expect(newestWords(on(20, { things: [thing({ notUseful: true })] }))).toBe('1 new thing.');
    });
    it('says aloud what came of a check, in a place that is there from the start', () => { const said = (v: InboxView) => draw(v).match(/<p role="status" class="sr-only">(.*?)<\/p>/)?.[1]; expect(said({ ...month, mornings: [] })).toBe(''); expect(said(month)).toMatch(/has looked at the newest papers\. 1 new thing\./); });
});
describe('its runs in History', () => {
    const run = (id: string, more: Partial<TeamRun> = {}): TeamRun => ({ id, at: `2027-01-0${id}T00:00:00Z`, by: null, mine: false, byFin: true, processingId: `p${id}`, status: 'COMPLETED', businessId: 'DEMO-004', businessName: 'Bayu', period: '2026-12/2027-01', currency: 'MYR', documents: [], confidence: { status: 'INCOMPLETE' }, filesKept: true, ...more });
    it('do not make the month that was still going on count as done', () => {
        const months = (runs: TeamRun[]) => { const b = teamWork(runs).businesses[0]; return { done: b.years.flatMap(y => y.months.flatMap((s, i) => s === 'done' ? [`${y.year}-${String(i + 1).padStart(2, '0')}`] : [])), missing: b.missing }; };
        expect(months([run('1')])).toEqual({ done: ['2026-12'], missing: [] }); expect(months([run('1'), run('2', { period: '2027-01/2027-02' })])).toEqual({ done: ['2026-12', '2027-01'], missing: [] });
        expect(months([run('1'), run('2', { byFin: false })])).toEqual({ done: ['2026-12', '2027-01'], missing: [] }); expect(months([run('1', { period: '2027-01' })]).missing).toEqual([]);
    });
    it('are one piece for each period, the newest first, by FinGence and nobody else, and are not offered to be joined', () => {
        const work = teamWork([run('1'), run('3'), run('2'), run('4', { period: '2027-01/2027-02' }), run('5', { byFin: false, by: 'ana@example.invalid' })]).businesses[0]; expect(work.pieces.map(p => [p.run.id, p.copies.length])).toEqual([['4', 1], ['5', 1], ['3', 3]]); expect(whoDid(run('1'))).toBe('FinGence'); expect(joinableRanges(work)).toEqual([]);
        // What was set aside is one list for every business, so there they stay apart by business, and without a period by their papers.
        const aside = teamWork([run('6', { status: 'QUARANTINED' }), run('7', { status: 'QUARANTINED', businessId: 'OTHER' }), run('8', { status: 'QUARANTINED', period: null }), run('9', { status: 'QUARANTINED', period: null })]).setAside; expect(aside).toHaveLength(4);
    });
});
it('the day is Malaysia\'s, whatever the server\'s clock is set to', () => { expect([dayInMalaysia('2027-01-04T15:59:59Z'), dayInMalaysia('2027-01-04T16:00:00Z'), dayInMalaysia('2027-01-04T22:05:00Z')]).toEqual(['2027-01-04', '2027-01-05', '2027-01-05']); });
