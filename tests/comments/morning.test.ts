import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
import { MonthEndCard } from '../../components/fin/month-end';
import { Things } from '../../components/inbox/things';
import { aboutThing, standing, withReasons, type InboxView, type Thing } from '../../lib/workspace/inbox';
import type { Comment } from '../../lib/workspace/comments';

/** The morning cards and the month-end card, once someone in the team explained a payment. */
const thing = (id: string, title: string, record: string | null = `bank|${id}`): Thing => ({ id, kind: 'OPEN', content: { title, sentences: [], by: null, end: { kind: 'COMPARE', text: 'Compare it.' }, item: `bank:${id}`, record, reason: !!record, asked: null }, settledOn: null, notUseful: false });
const view = { inbox: { company: 'DEMO-004', since: '', by: null, mine: false }, today: '2026-12-28', due: '2026-12-25', mornings: [{ id: 'm', day: '2026-12-28', status: 'FOUND', reason: null, through: '2026-12-25', papers: [], stillOpen: 2, more: 0, at: '', run: 'r', byItself: true, by: null, mine: false, things: [thing('a', 'MYR 1.00 to A'), thing('b', 'MYR 2.00 to B')] }] } as unknown as InboxView;
const reason = (more: Partial<Comment> = {}): Comment => ({ id: 'c', record: 'bank|a', title: 'MYR 1.00 to A', said: 'Yearly.', normal: true, by: 'ben@example.invalid', mine: false, at: '2026-12-28T01:00:00Z', again: null, ...more }), text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('a morning card', () => {
    it('needs nobody once someone explained it, and says who, never that the papers settled it', () => {
        const now = withReasons(view, [reason()]); expect(standing(now.mornings[0]).map(t => t.id)).toEqual(['b']); const seen = text(renderToStaticMarkup(createElement(Things, { morning: now.mornings[0], opening: null, busy: false, onOpen: () => undefined, onUseful: () => undefined })));
        expect(seen).toContain('Normal, says Ben.'); expect(seen).not.toContain('Settled since');
    });
    it('comes back when someone asks again, and an ordinary comment leaves it as it is', () => { for (const c of [reason({ again: { by: 'ana@example.invalid', mine: false, at: '' } }), reason({ normal: false }), reason({ record: 'bank|c', title: 'MYR 9.00 to C' })]) expect(standing(withReasons(view, [c]).mornings[0])).toHaveLength(2); expect(withReasons(view, [])).toBe(view); });
});
describe('a card whose payment waits for more than a reason', () => {
    it('stays whoever called it normal, as its period does', () => { const a = thing('a', 'MYR 1.00 to A'), v = { ...view, mornings: [{ ...view.mornings[0], things: [{ ...a, content: { ...a.content, reason: false } }] }] }; expect(standing(withReasons(v, [reason()]).mornings[0])).toHaveLength(1); });
});
describe('two payments alike on one day', () => {
    const twins = (a: string | null, b: string | null): InboxView => ({ ...view, mornings: [{ ...view.mornings[0], things: [thing('a', 'MYR 1.00 to A', a), thing('b', 'MYR 1.00 to A', b)] }] });
    it('a reason for one leaves the other as it is, and a comment stands on its own card alone', () => {
        const v = twins('bank|same|1', 'bank|same|2'), said = reason({ record: 'bank|same|2' });
        expect(standing(withReasons(v, [said]).mornings[0]).map(t => t.id)).toEqual(['a']);
        expect(v.mornings[0].things.map(t => aboutThing(t.content, said))).toEqual([false, true]);
    });
    it('a card from before it knew its payment shows the words, and no reason hides it', () => {
        const v = twins(null, null); expect(standing(withReasons(v, [reason()]).mornings[0])).toHaveLength(2); expect(aboutThing(v.mornings[0].things[0].content, reason())).toBe(true);
    });
});
describe('the month-end card', () => {
    const item = (id: string) => ({ item: `bank:${id}`, title: `Title ${id}`, sentences: [], end: { kind: 'ASK', text: `paper ${id}` } }), card = (names: string[], left = 0) => text(renderToStaticMarkup(createElement(MonthEndCard, { state: { status: 'DONE', reply: { status: 'CHECKED', items: [item('a'), item('b')], left, more: left, by: 'Claude', switched: false, tools: [], lookups: 1, seconds: 1 } } as never, items: names, name: 'Fin', open: names.length, onStart: () => undefined })));
    it('goes through what is open on the page now, and counts only that', () => { const all = card(['bank:a', 'bank:b']); expect(all).toContain('Title a'); expect(all).toContain('Every open item'); const one = card(['bank:b']); expect(one).not.toContain('Title a'); expect(one).toContain('Every open item'); expect(card(['bank:a', 'bank:b', 'bank:c'], 1)).toContain('2 of 3 open items'); expect(card(['bank:b'], 1)).not.toMatch(/not covered/); });
});
