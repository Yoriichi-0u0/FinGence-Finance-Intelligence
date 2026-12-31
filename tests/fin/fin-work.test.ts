import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/fin', useRouter: () => ({ push: () => undefined }) }));
import { AI_FEATURES } from '../../lib/ai-calls/features';
import { costWords, didWords, endWords, timeWords, type FinWork, type Work } from '../../lib/workspace/fin-work';
const { FinWorkView } = await import('../../components/fin/work');
const { MonthEndCard } = await import('../../components/fin/month-end');
const { ReviewCard } = await import('../../components/fin/review');

const work = (more: Partial<Work> = {}): Work => ({ id: '1', at: '2026-12-28T04:00:00Z', feature: 'fin-month-end', byItself: true, by: 'finance@example.invalid', mine: false, calls: 6, seconds: 26.4, usd: 0.2134, unpriced: 0, status: 'OK', verdict: 'ANSWERED', business: 'Demo Kitchen', period: '2026-03', ...more });
const page = (more: Partial<FinWork> = {}): FinWork => ({ since: '2026-11-28T04:00:00Z', everyone: false, paused: null, limit: 100, totals: { byItself: { works: 1, usd: 0.2134, unpriced: 0 }, asked: { works: 2, usd: 0.05, unpriced: 0 } }, works: [work()], ...more });
const draw = (data: FinWork, more: object = {}) => renderToStaticMarkup(createElement(FinWorkView, { data, name: 'Biru', busy: false, problem: null, onPause: () => undefined, ...more }));
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;|’/g, "'").replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim();

describe('the words for one piece of work', () => {
    it('has its own words for every AI feature, never a code', () => { for (const slug of Object.keys(AI_FEATURES)) { const said = didWords(slug); expect(said, slug).not.toContain(slug); expect(said, slug).toMatch(/^[A-Z]/); } });
    it('says the cost in cents, a tiny one as such, and never calls an unknown one free', () => {
        expect([costWords(0.2134, 0), costWords(0.004, 0), costWords(0, 0), costWords(null, 1), costWords(0.2134, 2)]).toEqual(['US$0.21', 'under US$0.01', 'no cost', 'cost not known', 'at least US$0.21']);
    });
    it('says how long it took', () => { expect([0.3, 26.4, 60, 135].map(timeWords)).toEqual(['1 s', '26 s', '1 min', '2 min 15 s']); });
    it('says how it ended only when it did not end well', () => {
        expect(endWords(work())).toBe(null); expect(endWords(work({ verdict: 'WITHHELD' }))).toMatch(/did not pass/); expect(endWords(work({ status: 'FAILED', verdict: null }))).toMatch(/not finished/);
        // The last call of a check that ended is judged. One that only looked something up was cut short.
        expect(endWords(work({ verdict: null }))).toMatch(/stopped before the end/i); expect(endWords(work({ feature: 'layout-interpretation', verdict: null }))).toBe(null);
    });
});
describe('the page', () => {
    it('shows what was done, for which period, who started it, the time and the cost', () => {
        const said = words(draw(page())); expect(said).toMatch(/What Biru did/); expect(said).toMatch(/Looked into the open items/); expect(said).toMatch(/Demo Kitchen, March 2026/); expect(said).toMatch(/By itself, after Finance processed it/); expect(said).toMatch(/26 s/); expect(said).toMatch(/US\$0\.21/);
        expect(words(draw(page({ works: [work({ byItself: false, mine: true })] })))).toMatch(/You asked/);
    });
    it('has a section for Fin with its button, totals and days, and none of it straight on the page', () => {
        const html = draw(page()), at = html.indexOf('data-fin-paused'), open = html.lastIndexOf('<div class="card ', at); expect(open).toBeGreaterThan(html.indexOf('<h1')); expect(html.slice(html.indexOf('</header>'), open)).not.toMatch(/<p|<h2/);
        expect(html.slice(open, html.indexOf('aria-label="Show"'))).toMatch(/Pause Biru.*Started by itself.*Asked for/s);
    });
    it('one button pauses, and says what that does and what still works', () => {
        const html = draw(page()); expect(html.match(/<button[^>]*data-pause/g)).toHaveLength(1); expect(words(html)).toMatch(/Pause Biru/); expect(words(html)).toMatch(/your questions and every button still work/i);
    });
    it('while paused it says by whom and since when, and only someone who may can end it', () => {
        const paused = { at: '2026-12-28T04:00:00Z', by: 'other@example.invalid', mine: false, mayResume: true };
        expect(words(draw(page({ paused })))).toMatch(/Biru is paused.*Other paused it.*Let Biru go on/);
        const not = draw(page({ paused: { ...paused, mayResume: false } })); expect(not).not.toContain('data-pause'); expect(words(not)).toMatch(/Other or an Admin can/);
    });
    it('tells a Finance user that teammates\' questions are not listed, and an Admin nothing of the kind', () => { expect(words(draw(page()))).toMatch(/questions your teammates asked are not listed/i); expect(words(draw(page({ everyone: true })))).not.toMatch(/not listed/i); });
    it('says when there is nothing yet, and when the list is longer than what is shown', () => {
        expect(words(draw(page({ works: [], totals: { byItself: { works: 0, usd: null, unpriced: 0 }, asked: { works: 0, usd: null, unpriced: 0 } } })))).toMatch(/Nothing yet/);
        expect(words(draw(page({ limit: 1 })))).toMatch(/latest 1 of 3/);
        // An older one that started by itself is sent along for its own filter, and is not mixed into the latest of everything.
        expect(draw(page({ limit: 1, works: [work({ byItself: false }), work({ id: '2' })] })).match(/data-work/g)).toHaveLength(1);
    });
    it('a total with an unknown price says so too, and a change is said aloud', () => {
        expect(words(draw(page({ totals: { byItself: { works: 1, usd: null, unpriced: 1 }, asked: { works: 2, usd: 0.05, unpriced: 1 } } })))).toMatch(/1 time cost not known.*2 times at least US\$0\.05/); expect(draw(page())).toMatch(/<p role="status"/);
    });
    it('older days wait behind a line that says how much, what it cost and whether something went wrong', () => {
        const on = (d: number, more: object = {}) => work({ id: `w${d}`, at: `2026-12-${d}T04:00:00Z`, usd: 0.21, unpriced: 0, ...more }), html = draw(page({ works: [on(24), on(23), on(22), on(22, { id: 'x', status: 'FAILED', verdict: null })] }));
        const lines = html.match(/<summary.*?<\/summary>/gs)!.map(words).filter(l => /December/.test(l)); expect(lines).toEqual([expect.stringMatching(/^Tuesday,? 22 December 2 times, US\$0\.42, 1 with a problem$/)]); expect(html.lastIndexOf('<details')).toBeGreaterThan(html.search(/Wednesday,? 23 December/));
    });
    it('a problem is said aloud', () => { expect(draw(page(), { problem: 'It could not be paused.' })).toMatch(/role="alert"[^>]*>It could not be paused/); });
});
it('the offers on Today say that a pause is why they wait, also when it has ended since', () => {
    const card = (c: typeof MonthEndCard | typeof ReviewCard, more: { paused?: boolean; left?: boolean }) => words(renderToStaticMarkup(createElement(c as never, { state: { status: 'IDLE' }, name: 'Biru', open: 2, ...more, onStart: () => undefined })));
    for (const c of [MonthEndCard, ReviewCard]) {
        for (const left of [false, true]) expect(card(c, { paused: true, left })).toMatch(/Biru is paused, so this waits for your click/);
        expect(card(c, { left: true })).toMatch(/Biru was paused when this would have started, so it waits for your click/); expect(card(c, {})).not.toMatch(/paused/);
    }
});
