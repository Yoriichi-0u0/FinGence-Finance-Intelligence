import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import type { CheckedPart } from '../../lib/fin/answer';
import type { Fact } from '../../lib/grounded-qa/facts';
import { notEarlier } from '../../lib/server/agent/review';

/**
 * "The largest earlier payment was …" must name a payment from before the open one. In the trial of 25 December 2026 Claude named the
 * open payment itself and Qwen4 one that came five weeks later; every other check let both through, because the figures were real.
 */
const tx = (id: string, label: string, iso: string, cents: string, who = 'Tiong Flour Mills'): Fact => ({ id, label, primary: 'amount', sources: [], fields: { amount: { kind: 'MONEY', cents, currency: 'SGD' }, date: { kind: 'DATE', iso }, counterparty: { kind: 'TEXT', text: who } } }) as unknown as Fact;
const facts = [
    tx('F1', 'Needs a person #1', '2026-02-16', '486000'), tx('F2', 'Latest #1 of money-out transactions', '2026-03-24', '36089'),
    tx('F3', 'Largest #1 of money-out transactions', '2026-02-16', '486000'), tx('F4', 'Largest #1 of money-out transactions', '2025-11-24', '65819'),
    tx('F5', 'Latest #1 of money-out transactions', '2026-03-24', '900', 'Someone Else'),
];
const byId = new Map(facts.map(f => [f.id, f]));
const part = (said: string): CheckedPart => ({ about: 'item 1', cited: ['F1', ...new Set([...said.matchAll(/\{(F\d)/g)].map(m => m[1]))], sentences: [said.split(/(\{F\d(?:\.\w+)?\})/).filter(Boolean).map(s => {
    const m = /^\{(F\d)(?:\.(\w+))?\}$/.exec(s);
    return m ? { value: 'x', ref: m[2] ? `${m[1]}.${m[2]}` : m[1], label: '', sources: [] } : { text: s };
})] }) as unknown as CheckedPart;

describe('a payment called earlier came earlier', () => {
    it('refuses the open payment itself, and one that came after it', () => {
        expect(notEarlier(part('The latest before that day was {F4.amount}, and the largest earlier payment was {F3.amount}.'), byId)).toMatch(/not before/);
        expect(notEarlier(part('Earlier payments run in the hundreds: the largest before it was {F4.amount} on {F4.date}, and the latest was {F2.amount} on {F2.date}.'), byId)).toMatch(/not before/);
        expect(notEarlier(part('The most recent previous payment was {F2}.'), byId)).toMatch(/not before/);
    });
    it('leaves right sentences alone', () => {
        for (const right of [
            'The largest earlier payment was {F4.amount} on {F4.date}.', '{F1.amount} is far above the largest earlier payment of {F4.amount}.',
            'The latest payment to them was {F2.amount} on {F2.date}.', 'Earlier payments were far below {F1.amount}.',
            'The largest earlier payment was {F4.amount}, and the latest to someone else was {F5.amount}.',
        ]) expect(notEarlier(part(right), byId), right).toBeNull();
    });
    it('says nothing where no open payment is cited', () => expect(notEarlier({ ...part('The largest earlier payment was {F3.amount}.'), cited: ['F3'] }, byId)).toBeNull());
});
