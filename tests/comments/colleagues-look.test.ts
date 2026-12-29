import { readdirSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/inbox', useRouter: () => ({ push: () => undefined, prefetch: () => undefined }) }));
import { ColleagueFace } from '../../components/comments/colleague';
import { CommentList, Who } from '../../components/comments/comments';
import { COLLEAGUES, COLLEAGUES_FROM, colleaguesSay } from '../../lib/inbox/colleagues';
import type { InboxView } from '../../lib/workspace/inbox';
const { InboxShown } = await import('../../components/inbox/inbox');

/** Nobody may take a made-up colleague for a teammate, or a teammate for one of them. */
const act = () => undefined, text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/ ,/g, ',').trim(), said = colleaguesSay(Date.parse('2027-02-26T18:00:00+08:00'));
const one = (who: string) => said.find(x => x.madeUp === who)!, real = { ...said[0], id: 'real', by: 'ben@example.invalid', madeUp: undefined };
const list = (comments: typeof said, all = true) => renderToStaticMarkup(createElement(CommentList, { list: comments, all, stays: null, name: 'Fin', admin: false, busy: false, onRemove: act, onAgain: act }));
describe('a made-up colleague', () => {
    it('says "made up" as text beside the role, and has a face, in an open thread, a closed one and the one line of a morning card', () => {
        for (const who of COLLEAGUES) for (const html of [list([one(who)]), list([one(who)], false), renderToStaticMarkup(createElement(Who, { x: one(who), face: true }))]) { expect(text(html), who).toContain(`${who}, made up`); expect(html.match(/<svg/g), who).toHaveLength(1); expect(html).toMatch(new RegExp(`<svg aria-hidden="true"[^>]*data-colleague="${who}"`)); expect(html).not.toContain('(made up)'); }
        // The words are never hidden, on paper or on a phone.
        const mark = /<span data-made-up="" class="([^"]*)"/.exec(list([one('Finance lead')]))![1]; expect(mark).not.toMatch(/hidden|sr-only/);
        // Safari: a box of its own would end a whole sentence on a morning card with "…".
        expect(mark).not.toMatch(/inline-(block|flex)/);
    });
    it('never lends its look to a real person: a teammate stands there as before', () => { const html = list([real]); expect(html).not.toMatch(/<svg|made up|data-made-up/); expect(text(html)).toContain('Ben,'); expect(list([real, one('Accounts clerk')]).match(/data-colleague/g)).toHaveLength(1); });
    it('never shows the top of a third line under two: words that are cut have no padding of their own', () => {
        const all = readdirSync('components', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.tsx')).flatMap(f => [...readFileSync(`components/${f}`, 'utf8').matchAll(/["'`][^"'`\n]*line-clamp-\d[^"'`\n]*["'`]/g)].map(m => m[0]));
        expect(all.length).toBeGreaterThan(2); for (const words of all) expect(words).not.toMatch(/[\s:"'`]p[yb]?-\d/);
    });
    it('keeps its mark when a role is new and has no face yet', () => expect(text(list([{ ...one('Accounts clerk'), madeUp: 'Driver' }]))).toContain('Driver, made up'));
    it('is one of three that look different, and none of them is as Fin is drawn', () => { const faces = COLLEAGUES.map(who => renderToStaticMarkup(createElement(ColleagueFace, { who, size: 36 }))); expect(new Set(faces.map(f => f.replace(/data-colleague="[^"]*"/, ''))).size).toBe(3); for (const f of faces) { expect(f).not.toContain('var(--fin)'); for (const [, d] of f.matchAll(/ d="([^"]+)"/g)) expect(d).toMatch(/^(M\d+ \d+h\d+v1h-\d+z)+$/); } });
});
describe('the Inbox page', () => {
    const page = (today: string, more: Partial<InboxView> = {}) => text(renderToStaticMarkup(createElement(InboxShown, { data: { inbox: { company: 'DEMO-004', since: '2026-12-01T00:00:00Z', by: 'a@example.invalid', mine: false }, today, due: today, mornings: [], ...more } as InboxView, name: 'Fin', admin: false, paused: false, busy: null, problem: null, opening: null, onChange: act, onOpen: act })));
    it('says who the three are and what they never do, from their first day on', () => {
        const shown = page(COLLEAGUES_FROM); for (const who of COLLEAGUES) expect(shown).toContain(`${who}, made up`); for (const fact of ['Three colleagues who are made up', 'no AI writes their words', 'they never settle anything', 'As soon as a real person writes about a payment, they say nothing more about it']) expect(shown).toContain(fact);
        expect(page('2026-12-29')).not.toContain('made up,'); expect(page('2026-12-29')).not.toContain('Three colleagues');
    });
    it('says nothing of them where the inbox was never on', () => expect(page('2027-01-10', { inbox: null })).not.toContain('Three colleagues'));
});
it('a thread of real people alone is laid out as it always was', () => { expect(list([real])).not.toContain('@container'); expect(list([one('Accounts clerk'), real])).toContain('@container'); });
