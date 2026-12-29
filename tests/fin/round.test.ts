import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Stop } from '../../lib/fin/guide';
import { endsRound, LEADS, nextOf, placeOf, scrollFor, standOf } from '../../lib/fin/round';

const stops = ['a', 'b', 'c'].map(key => ({ key })) as Stop[];
describe('the next stop', () => {
    it('is the first one that nobody was led to, and none after the last', () => { expect(nextOf(stops, [])?.key).toBe('a'); expect(nextOf(stops, ['a'])?.key).toBe('b'); expect(nextOf(stops, ['a', 'b', 'c'])).toBeNull(); });
    it('leaves none out and comes to none twice when one is looked after, or moves to the front because someone took it', () => { expect(nextOf(stops.slice(1), ['a'])?.key).toBe('b'); expect(nextOf([stops[1], stops[0], stops[2]], ['a', 'b'])?.key).toBe('c'); });
    it('is counted with those that are looked after by now', () => { expect(placeOf(stops, ['a'])).toEqual({ at: 1, of: 3 }); expect(placeOf(stops.slice(1), ['a', 'b'])).toEqual({ at: 2, of: 3 }); });
});
describe('a stop that is not in the list any more', () => {
    const at = (kind: Stop['kind'], key: string) => ({ kind, key }), record = at('RECORD', 'record:p1:bank:a'), question = at('QUESTION', 'question:p1'), card = at('MORNING', 'morning:t1'), known = { period: 'p1', answers: true, morning: ['t1'] };
    it('is looked after, once everything it depends on is known', () => { expect(standOf(record, [record], known)).toBe('HERE'); expect(standOf(record, [], known)).toBe('OVER'); expect(standOf(question, [], known)).toBe('OVER'); expect(standOf(card, [], { ...known, period: null })).toBe('OVER'); expect(standOf(at('BEGIN', 'begin'), [], known)).toBe('OVER'); });
    it('is never called looked after while a list is still loading', () => { expect(standOf(question, [], { ...known, answers: false })).toBe('HERE'); expect(standOf(card, [], { ...known, period: null, morning: null })).toBe('HERE'); });
    it('nor when another period or another morning is on screen: then the round has ended', () => {
        for (const period of [null, 'p2']) { expect(standOf(record, [], { ...known, period })).toBe('AWAY'); expect(standOf(question, [], { ...known, period, answers: false })).toBe('AWAY'); }
        expect(standOf(card, [], known)).toBe('AWAY'); expect(standOf(card, [], { ...known, period: null, morning: ['t2'] })).toBe('AWAY'); expect(standOf(at('BEGIN', 'begin'), [], { ...known, period: null })).toBe('AWAY'); expect(standOf(at('REPORT', 'report:p1'), [], known)).toBe('AWAY');
    });
});
describe('Escape', () => {
    const at = { key: 'Escape', handled: false, typing: false, inWindow: false, windowOpen: false, onNothing: false };
    it('ends the round from anywhere on the page, also from a button on the card', () => { expect(endsRound(at)).toBe(true); expect(endsRound({ ...at, onNothing: true })).toBe(true); expect(endsRound({ ...at, key: 'Enter' })).toBe(false); });
    it('is left to what it was meant for: a box one types in, an open window, or something that has used it already', () => {
        for (const more of [{ handled: true }, { typing: true }, { inWindow: true, windowOpen: true }, { windowOpen: true, onNothing: true }]) expect(endsRound({ ...at, ...more }), JSON.stringify(more)).toBe(false);
        expect(endsRound({ ...at, windowOpen: true })).toBe(true);
    });
});
it('what Fin says on the round is found by a mark of its own, which nothing else on a page has', () => {
    const files = readdirSync('components', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.tsx')), marked = files.filter(f => readFileSync(`components/${f}`, 'utf8').includes(LEADS)); expect(marked).toEqual([]);
    expect(readFileSync('components/fin/round.tsx', 'utf8').match(/\[LEADS\]: ''|\[\$\{LEADS\}\]/g)).toHaveLength(2);
});
describe('what is in sight', () => {
    const stands = { top: 463, bottom: 517 }, flying = (off: number) => ({ top: stands.top + off, bottom: stands.bottom + off });
    it('is judged by where Fin comes to stand, wherever it is on its way: no page moves when all of it can be seen', () => { for (const off of [0, 121, -300, 900]) expect(scrollFor(flying(off), off, 585, 900), String(off)).toBeNull(); });
    it('brings the higher of the two, Fin or its words, right under the bar', () => { expect(scrollFor({ top: 900, bottom: 954 }, 0, 700, 900)).toBe(700 - 104); expect(scrollFor({ top: 700, bottom: 754 }, 0, 900, 900)).toBe(700 - 104); expect(scrollFor({ top: -40, bottom: 14 }, 0, null, 900)).toBe(-144); });
});
