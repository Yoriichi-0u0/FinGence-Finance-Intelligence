import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CommentBox, CommentList, whenSaid } from '../../components/comments/comments';
import { LatestShown } from '../../components/comments/latest';
import type { Comment, LatestComment } from '../../lib/workspace/comments';

const act = () => undefined, text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const says = (id: string, said: string, more: Partial<Comment> = {}): Comment => ({ id, record: 'r', title: 'MYR 10.00 to Someone, 1 March 2026', said, normal: false, by: 'ben@example.invalid', mine: false, again: null, at: `2026-03-0${id}T02:00:00Z`, ...more });
const list = (comments: Comment[], more: Partial<Parameters<typeof CommentList>[0]> = {}) => renderToStaticMarkup(createElement(CommentList, { list: comments, stays: null, name: 'Mira', admin: false, busy: false, onRemove: act, ...more }));
const three = [says('1', 'The first.'), says('2', 'The second.'), says('3', 'The third.')];

describe('comments under a payment', () => {
    it('keep the newest in sight and say how many there are', () => { const html = list(three); expect(html).toContain('The third.'); expect(html).not.toContain('The first.'); expect(html).toContain('All 3 comments'); expect(html).toContain('aria-expanded="false"'); expect(html).toContain('data-comments="3"'); expect(list([])).toBe(''); });
    it('offer to go on reading a long one, and nothing more under a short one', () => { expect(list([says('1', 'word '.repeat(60))])).toContain('Read it all'); expect(list([three[0]])).not.toContain('aria-expanded'); });
    it('stand all open, oldest first, where a person just asked for them', () => { const html = text(list(three, { all: true })); expect(html.indexOf('The first.')).toBeLessThan(html.indexOf('The third.')); expect(html).toContain('The second.'); });
    it('can be removed by the person who wrote them or an Admin, and by nobody else', () => { expect(list([says('1', 'Mine.', { mine: true })])).toContain('Remove'); expect(list([three[0]], { admin: true })).toContain('Remove'); expect(list([three[0]])).not.toContain('Remove'); });
    it('show the one that explained a payment, whatever was said after it, and let anyone ask again', () => {
        const normal = says('1', 'One invoice for the quarter.', { normal: true }), html = list([normal, three[1]], { lead: normal, onAgain: act });
        expect(html).toContain('One invoice for the quarter.'); expect(html).not.toContain('The second.'); expect(html).toContain('Ask again'); expect(text(html)).toContain('Ben says this is normal'); expect(text(list([{ ...normal, mine: true }]))).toContain('You say this is normal');
    });
    it('say who asked again, keep the words, and offer it no second time', () => { const html = list([says('1', 'One invoice.', { normal: true, again: { by: 'ana@example.invalid', mine: false, at: '2026-03-02T02:00:00Z' } })], { onAgain: act }); expect(text(html)).toMatch(/One invoice\..*Ben said this is normal.*Ana asked again, 2 Mar/); expect(html).not.toContain('Ask again'); });
    it('end with why it stays open, in the name the team gave Fin', () => { const html = list(three, { stays: 'The books differ.' }); expect(html).toContain('data-fin-says'); expect(text(html)).toContain('Mira: The books differ.'); });
    it('name today and else the day, where the team works', () => { const now = new Date('2026-12-28T17:00:00Z'); expect(whenSaid('2026-12-28T16:30:00Z', now)).toBe('today'); expect(whenSaid('2026-12-28T15:30:00Z', now)).toBe('28 Dec'); expect(whenSaid('2025-12-29T02:00:00Z', new Date('2026-12-29T03:00:00Z'))).toBe('29 Dec'); });
});
describe('the box', () => {
    const box = (mayBeNormal: boolean, onDone: (() => void) | null) => text(renderToStaticMarkup(createElement(CommentBox, { mayBeNormal, busy: false, about: 'Someone', onSay: act, onDone, onCancel: act })));
    it('offers "normal" only where a reason is all that is missing, and says what it does', () => { expect(box(true, null)).toMatch(/This is normal, stop asking about it.*nobody has to look at it any more.*Anyone can ask again/); expect(box(false, null)).not.toContain('normal'); });
    it('finishes with the same words only for the person who has it', () => { expect(box(false, act)).toContain('Mark as done'); expect(box(false, null)).not.toContain('Mark as done'); });
});
it('the latest from the team is three at most, and opens only what is still kept', () => {
    const latest = (n: number, run: string | null): LatestComment[] => Array.from({ length: n }, (_, i) => ({ ...says(String(i + 1), `Words ${i + 1}.`), run, business: 'B' })), shown = (l: LatestComment[]) => renderToStaticMarkup(createElement(LatestShown, { list: l, opening: null, onOpen: act }));
    expect(shown(latest(5, 'r1')).match(/<li/g)).toHaveLength(3); expect(shown(latest(1, 'r1'))).toContain('<button'); expect(shown(latest(1, null))).not.toContain('<button'); expect(shown([])).toBe('');
});
