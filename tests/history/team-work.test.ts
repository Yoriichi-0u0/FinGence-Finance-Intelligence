import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TeamWorkView } from '../../components/workspace/team-work';
import { DEFAULT_VIEW, LAYOUTS, type View } from '../../lib/history/arrange';
import { teamWork, type TeamRun } from '../../lib/history/team';

/** Today's team work, however it is laid out: the same facts and the same ways on in every layout. */
let n = 0;
const run = (more: Partial<TeamRun> = {}): TeamRun => ({
    id: `run-${++n}`, at: `2026-12-01T00:${String(n % 60).padStart(2, '0')}:00.000Z`, by: 'ana@example.invalid', mine: false, processingId: `p${String(n).padStart(3, '0')}`, status: 'COMPLETED', businessId: 'A', businessName: 'Rimba', period: '2026-03', currency: 'MYR',
    documents: [{ name: 'bank.csv', bytes: 10, stored: true, sha256: 'a' }], confidence: { status: 'MEASURED', percent: 100, band: 'HIGH' }, filesKept: true, ...more,
});
const draw = (runs: TeamRun[], view: Partial<View> = {}, more: { handled?: (id: string) => string | null; busy?: string | null } = {}) => renderToStaticMarkup(createElement(TeamWorkView, { businesses: teamWork(runs).businesses, view: { ...DEFAULT_VIEW, ...view }, onView: () => {}, handled: () => null, busy: null, onOpen: () => {}, ...more }));
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ');
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>.*?<\/button>/g)].map(m => m[0]);

describe.each(LAYOUTS)('laid out as %s', layout => {
    it('says the period, the company and currency, who, when and how sure, and opens it', () => {
        const html = draw([run({ period: '2026-01/2026-03' })], { layout }), words = text(html);
        for (const said of ['January to March 2026', 'Rimba, MYR', 'Ana', '1 Dec 2026', '100% confidence']) expect(words).toContain(said);
        expect(buttons(html).filter(b => /Open.*January to March 2026/.test(text(b)))).toHaveLength(1);
    });
    it('says who is on it, how often it was processed, and a figure that falls short', () => {
        const same = { processingId: 'same', confidence: { status: 'MEASURED', percent: 61, band: 'LOW' } } as const, words = text(draw([run(same), run(same)], { layout }, { handled: () => '1 being looked into' }));
        for (const said of ['1 being looked into', 'Processed 2 times', '61% confidence, low']) expect(words).toContain(said);
    });
    it('gives no figure where there is none, and does not offer to open what was not kept', () => {
        const html = draw([run({ confidence: { status: 'INCOMPLETE', reason: 'x' }, filesKept: false })], { layout }), words = text(html);
        expect(words).toContain('No confidence figure'); expect(words).not.toMatch(/\d% confidence/); expect(words).toContain('Its documents were not kept, so it cannot be opened.');
        expect(buttons(html).find(b => /Open/.test(text(b)))).toMatch(/ disabled=""/);
    });
    it('shows which one is opening, and holds the others back', () => {
        const a = run(), html = draw([a, run({ period: '2026-04' })], { layout }, { busy: a.id }), open = buttons(html).filter(b => /^ ?Open/.test(text(b)));
        expect(open.length).toBeGreaterThan(0); for (const b of open) expect(b).toMatch(/ disabled=""/);
    });
    it('offers the layouts by name with the one in use marked', () => {
        const group = /<div role="group" aria-label="Layout"[^>]*>(.*?)<\/div>/.exec(draw([run(), run()], { layout }))![1];
        expect(buttons(group).map(b => [text(b).trim(), / aria-pressed="true"/.test(b)])).toEqual([['Tiles', layout === 'tiles'], ['List', layout === 'list'], ['Calendar', layout === 'calendar']]);
        for (const b of buttons(group)) expect(b).toMatch(/min-h-11/);
    });
});

describe('arranging it', () => {
    const three = () => [run({ period: '2026-01', at: '2026-12-01T00:00:00.000Z' }), run({ businessId: 'B', businessName: 'Straits', currency: 'SGD', at: '2026-12-03T00:00:00.000Z' }), run({ period: '2026-02', at: '2026-12-02T00:00:00.000Z' })];
    it.each(['tiles', 'list'] as const)('%s follow the order that was chosen', layout => {
        const at = (html: string, words: string[]) => words.map(w => text(html).indexOf(w));
        const newest = at(draw(three(), { layout }), ['Open March', 'Open February', 'Open January']); expect(newest).toEqual([...newest].sort((a, b) => a - b)); expect(newest[0]).toBeGreaterThan(-1);
        const early = at(draw(three(), { layout, sort: 'period', reversed: true }), ['Open January', 'Open February', 'Open March']); expect(early).toEqual([...early].sort((a, b) => a - b));
    });
    it('the headings of the list sort it, and say which one does and which way', () => {
        const html = draw(three(), { layout: 'list', sort: 'company' }), heads = [...html.matchAll(/<th[^>]*scope="col"[^>]*>.*?<\/th>/g)].map(m => m[0]);
        expect(heads.filter(h => /aria-sort="(ascending|descending)"/.test(h)).map(h => text(h).trim())).toEqual(['Company']); expect(heads.filter(h => /<button/.test(h))).toHaveLength(5);
        expect(draw(three(), { layout: 'list', sort: 'worked' })).toMatch(/aria-sort="descending"/); expect(draw(three(), { layout: 'list', sort: 'worked', reversed: true })).toMatch(/aria-sort="ascending"/);
    });
    it('puts groups under headings, and says the direction in words beside the arrow', () => {
        for (const layout of ['tiles', 'list'] as const) { const words = text(draw(three(), { layout, group: 'company' })); expect(words.match(/Straits, SGD \(1\)/g)).toHaveLength(1); expect(words.match(/Rimba, MYR \(2\)/g)).toHaveLength(1); expect(words).toContain('Newest first'); }
    });
    it('offers no sorting where there is nothing to sort, and none on the calendar, which time sorts', () => {
        expect(draw([run()])).not.toContain('<select'); expect(draw(three())).toContain('<select'); expect(draw(three(), { layout: 'calendar' })).not.toContain('<select');
    });
    it.each(['tiles', 'list'] as const)('%s count a whole group, not only what is shown of it', layout => {
        const many = Array.from({ length: 16 }, (_, i) => run({ businessId: i < 7 ? 'A' : 'B', businessName: i < 7 ? 'Rimba' : 'Straits', period: `2025-${String(i % 12 + 1).padStart(2, '0')}` })), words = text(draw(many, { layout, group: 'company' }));
        expect(words).toContain('Straits, MYR (9)'); expect(words).toContain('Rimba, MYR (3 of 7)');
    });
    it('calls the date what it is: when the copy that opens was processed, which a later copy without documents does not change', () => {
        const kept = run({ processingId: 'same', at: '2026-12-01T00:00:00.000Z' }), later = run({ processingId: 'same', at: '2026-12-08T00:00:00.000Z', by: 'ben@example.invalid', filesKept: false });
        const words = text(draw([kept, later, run({ period: '2026-01' })], { layout: 'list' })); expect(words).toContain('Ana 1 Dec 2026'); expect(words).toContain('Date processed'); expect(words).not.toContain('Last processed');
    });
    it('keeps Today short: twelve, and how many more there are', () => {
        const many = Array.from({ length: 15 }, (_, i) => run({ period: `2025-${String(i % 12 + 1).padStart(2, '0')}` })), html = draw(many);
        expect(buttons(html).filter(b => /^ ?Open/.test(text(b)))).toHaveLength(12); expect(text(html)).toContain('Show all 15');
    });
});

describe('what the pictures show', () => {
    it('a tile weaves exactly the months of its period, a row for each year', () => {
        const strips = (period: string) => [...draw([run({ period })]).matchAll(/data-months="([^"]+)"/g)].map(m => m[1]);
        expect(strips('2026-03')).toEqual(['2026-03/2026-03']); expect(strips('2025-11/2026-02')).toEqual(['2025-11/2025-12', '2026-01/2026-02']);
    });
    it('the calendar names a missing month and explains the chosen period, the newest one at first', () => {
        const html = draw([run({ period: '2026-01', at: '2026-12-01T00:00:00.000Z' }), run({ period: '2026-03', at: '2026-12-05T00:00:00.000Z' })], { layout: 'calendar' });
        expect(text(html)).toContain('February 2026 is missing'); expect(text(html)).toContain('Dashed months are missing'); expect(buttons(html).filter(b => / aria-pressed="true"/.test(b)).map(b => text(b)).join()).toContain('March 2026');
        expect(buttons(html).filter(b => /^ ?Open/.test(text(b)))).toHaveLength(1);
    });
});

describe('the calendar in reach of a phone', () => {
    it('says in words that a run of months is missing, and explains dashes only where there are some', () => {
        expect(text(draw([run({ period: '2026-01' }), run({ period: '2026-06' })], { layout: 'calendar' }))).toContain('Feb to May missing');
        expect(text(draw([run()], { layout: 'calendar' }))).not.toContain('Dashed');
    });
    it('keeps the name of a long strip in the part that can be seen', () => {
        expect(draw([run({ period: '2025-01/2025-12' })], { layout: 'calendar' })).toMatch(/<span aria-hidden="true" class="[^"]*sticky left-6 right-4[^"]*">Jan to Dec, Ana</);
    });
    it('keeps the year and the company in sight while the months move', () => {
        const html = draw([run({ period: '2025-11/2026-02' })], { layout: 'calendar' });
        for (const said of ['2025', '2026', 'Rimba, MYR']) expect(html, said).toMatch(new RegExp(`class="[^"]*sticky left-5[^"]*"[^>]*>${said}<`));
    });
});

describe('Today around it', () => {
    const page = readFileSync('components/workspace/team-latest.tsx', 'utf8');
    it('keeps new documents, the rest of the work and the missing months in reach', () => {
        for (const href of ['/data', '/history']) expect(page).toContain(`href="${href}"`);
        expect(page).toContain('missing.'); expect(page).toContain('See which'); expect(page).toContain('role="status"');
    });
    it('has a heading for each piece right under the page title, and one level lower inside a group', () => {
        const levels = (view: Partial<View>) => [...draw([run(), run({ period: '2026-04' })], view).matchAll(/<h(\d)/g)].map(m => m[1]).join('');
        expect(levels({ layout: 'tiles' })).toBe('22'); expect(levels({ layout: 'tiles', group: 'company' })).toBe('233');
    });
    it('reads the choice only once there is work to show, and writes it outside the state updater', () => {
        const source = readFileSync('components/workspace/team-work.tsx', 'utf8');
        expect(page).not.toContain('useTeamView'); expect(page.indexOf('<TeamWork ')).toBeGreaterThan(page.indexOf('if (!data)'));
        expect(source).not.toMatch(/setView\((?:now|\w+) =>/);
    });
    it('keeps the choice in this browser only', () => { expect(page + readFileSync('components/workspace/team-work.tsx', 'utf8')).not.toMatch(/fetch\(/); });
});
