import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
const { FinOffer, FinSays, FinStands } = await import('../../components/fin/round');
const { RoundContext } = await import('../../components/fin/round-context');
const { AssistantLook } = await import('../../components/fin/mascot');
import type { Round } from '../../components/fin/round-context';
import type { Stop } from '../../lib/fin/guide';

const stop = (key: string, more: Partial<Stop> = {}): Stop => ({ key, kind: 'RECORD', page: '/', at: key, about: null, why: null, say: `Look at ${key}.`, go: `Go to ${key}`, ...more }), stops = [stop('a'), stop('b')];
const round = (more: Partial<Round> = {}): Round => ({ stops, now: { ...stops[0], on: '/' }, over: false, taken: false, next: stops[1], place: { at: 1, of: 2 }, start: () => undefined, goOn: () => undefined, end: () => undefined, ...more });
const draw = (value: Round | null, ...children: ReactNode[]) => renderToStaticMarkup(createElement(RoundContext.Provider, { value }, ...children)), words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const says = createElement(FinSays, { at: ['a', 'b'], key: 's' }), stands = (at: string) => createElement(FinStands, { at, key: at });

describe('Fin on its round', () => {
    it('stands on the one card it means, and nowhere while there is no round', () => { expect(draw(round(), stands('a'))).toContain('data-fin-here'); expect(draw(round(), stands('b'))).toBe(''); expect(draw(round({ now: null }), stands('a'), says)).toBe(''); expect(draw(null, stands('a'), says)).toBe(''); expect(draw(round({ now: { ...stops[0], on: '/inbox' } }), stands('a'), says)).toBe(''); });
    it('says what to do, why, and the way on, which names the next stop only for a screen reader', () => {
        const html = words(draw(round({ now: { ...stop('a', { why: 'It is open.' }), on: '/' } }), says)); expect(html).toBe('Look at a. It is open. Next : Go to b Stop here 1 of 2');
        expect(words(draw(round({ now: { ...stops[1], on: '/' }, next: null, place: { at: 2, of: 2 } }), says))).toBe('Look at b. Close 2 of 2');
    });
    it('never shows the next stop\'s own word beside this card, and ends without one at the last', () => { const html = draw(round(), says); expect(html).toContain('Next<span class="sr-only">: Go to b</span>'); expect(words(draw(round({ now: { ...stops[1], on: '/' }, next: null, place: { at: 2, of: 2 } }), says))).not.toMatch(/Next|Go to/); });
    it('says that a stop is looked after once it is, and never presses anything itself: its buttons only go on or end', () => {
        expect(words(draw(round({ over: true }), says))).toBe('That one is looked after. Shall we go on? Next : Go to b Stop here'); expect(words(draw(round({ over: true, next: null, stops: [] }), says))).toBe('That one is looked after, and it was the last. Close');
        expect(words(draw(round({ over: true, now: { ...stop('a', { kind: 'BEGIN' }), on: '/' } }), says))).toBe('Your documents are read. Shall we go on? Next : Go to b Stop here');
        expect(draw(round(), says).match(/<button/g)).toHaveLength(2);
    });
    it('is one place for a screen reader, read out when it changes, and its drawing says nothing', () => { const html = draw(round(), says); expect(html).toContain('role="group"'); expect(html).toContain('aria-label="Fin shows you round"'); expect(html).toContain('aria-live="polite"'); expect(draw(round(), stands('a'))).toMatch(/<button[^>]*aria-label="Pat Fin"/); });
    it('stands at the other end of the card each time, and its words point there', () => {
        const at = (n: number) => round({ now: { ...stops[n - 1], on: '/' }, place: { at: n, of: 2 } }), [one, two] = [1, 2].map(n => [draw(at(n), stands(stops[n - 1].at!)), draw(at(n), says)]);
        expect(one[0]).toMatch(/data-fin-here=""[^>]*right:12px/); expect(one[1]).toContain('right-7'); expect(two[0]).toMatch(/data-fin-here=""[^>]*left:12px/); expect(two[1]).toContain('left-7');
    });
    it('has its words in the page at once, for a keyboard and a screen reader, and leaves room for its offer while it is out', () => {
        expect(draw(round(), says)).not.toContain('fin-waits'); const kept = draw(round(), createElement(FinOffer, { key: 'k', keeps: true })); expect(kept).toContain('invisible'); expect(kept).toContain('aria-hidden="true"'); expect(kept).not.toContain('<button');
    });
    it('stands there as a plain mark for someone who wants no character', () => { const html = draw(round(), createElement(AssistantLook.Provider, { value: { character: false, hop: false }, key: 'l' }, stands('a'))); expect(html).toContain('data-fin-here'); expect(html).not.toContain('fin-mascot'); expect(html).not.toContain('<button'); });
    it('offers itself with one button while something waits, and not once it is on its way or nothing does', () => { const offer = createElement(FinOffer, { key: 'o' }); expect(words(draw(round({ now: null }), offer))).toBe('Go to a'); expect(draw(round(), offer)).toBe(''); expect(draw(round({ now: null, stops: [] }), offer)).toBe('');
        const begin = round({ now: null, stops: [stop('begin', { kind: 'BEGIN' })] }); expect(draw(begin, offer)).toBe(''); expect(draw(begin, createElement(FinOffer, { key: 'p', always: true }))).toContain('Go to begin'); });
});
