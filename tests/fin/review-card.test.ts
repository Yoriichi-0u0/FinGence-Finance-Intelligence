import { KNOWN_LIMITATIONS } from '../../lib/help/content';
import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReviewState } from '../../lib/fin/review-client';
const { ReviewCard } = await import('../../components/fin/review');

const draw = (state: ReviewState, start = true) => renderToStaticMarkup(createElement(ReviewCard, { state, name: 'Biru', onStart: start ? () => undefined : null }));
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').replace(/ ([.,;])/g, '$1').trim();
const value = (v: string) => ({ value: v, ref: 'F1', label: '', sources: [], sourceCount: 0 });
const done = (n: number, more: object = {}): ReviewState => ({ status: 'DONE', reply: { status: 'REVIEWED', findings: Array.from({ length: n }, (_, i) => ({ sentences: [[{ text: `Finding ${'abc'[i]}: ` }, value('MYR 4,200.00'), { text: '.' }]] })), nextStep: 'CHECK_OPEN_ITEMS', partial: false, by: 'Claude Opus 5.5', switched: false, tools: ['needs_you', 'transactions'], lookups: 9, seconds: 22.2, ...more } });

describe('the review on Today', () => {
    it('offers to look, and says what that means, before anything is sent', () => {
        const text = words(draw({ status: 'IDLE' }));
        expect(text).toMatch(/Biru can look into this run/); expect(text).toMatch(/uses Claude\./); // That it changes nothing is said once for all of its cards, in Help.
        expect(KNOWN_LIMITATIONS.find(([head]) => head === 'Your assistant changes nothing.')![1]).toMatch(/closes no open item, changes no figure, posts nothing/); expect(text).toMatch(/Look into this run$/);
        expect(draw({ status: 'IDLE' }, false)).not.toContain('<button');
    });
    it('says what it is looking at while it works, to a screen reader too', () => {
        const html = draw({ status: 'RUNNING', tools: ['needs_you', 'exception_detail'], steps: [] });
        expect(html).toContain('role="status"'); expect(words(html)).toMatch(/Looking at what needs a person and one difference/);
    });
    it('lists what it found in order, with every figure marked, the next step and how it worked', () => {
        const html = draw(done(3)), text = words(html);
        expect(html.match(/<li/g)).toHaveLength(3); expect(html.match(/<b [^>]*>MYR 4,200\.00/g)).toHaveLength(3);
        expect(text.indexOf('Finding a')).toBeLessThan(text.indexOf('Finding c'));
        expect(html).toContain('href="/reconciliation"');
        expect(text).toMatch(/Biru made 9 lookups in 22 seconds\. Looking at what needs a person and the transactions\. Written by Claude Opus 5\.5\. FinGence filled in every figure/);
        expect(text).toMatch(/can only read: it changed nothing/);
    });
    it('does not number a single finding, and says when one was left out', () => {
        expect(words(draw(done(1)))).not.toMatch(/ 1 Finding/); expect(words(draw(done(1, { partial: true })))).toMatch(/one finding did not pass, so it was left out/);
    });
    it('says why there is nothing, that the page is still complete, and offers another try', () => {
        const text = words(draw({ status: 'ENDED', note: 'Claude cannot be reached right now.' }));
        expect(text).toMatch(/cannot be reached right now\. Everything else on this page is FinGence's own check and is complete\./); expect(text).toMatch(/Try again$/);
    });
});
