import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import type { CheckedPart } from '../../lib/fin/answer';
import type { Fact } from '../../lib/grounded-qa/facts';
import { processDocuments } from '../../lib/demo/pipeline';
import { groundingIndex } from '../../lib/grounded-qa/tools';
import { papersThrough, plantedIn } from '../../lib/inbox/company';
import { lastBefore } from '../../lib/server/agent/month-end';
import { notEarlier } from '../../lib/server/agent/review';

/**
 * "The largest earlier payment was …" must name a payment from before the open one. In the trial of 25 December 2026 Claude named the
 * open payment itself and Qwen4 one that came five weeks later; every other check let both through, because the figures were real.
 */
const tx = (id: string, label: string, iso: string, cents: string, who = 'Tiong Flour Mills'): Fact => ({ id, label, primary: 'amount', sources: [], fields: { amount: { kind: 'MONEY', cents, currency: 'SGD' }, date: { kind: 'DATE', iso }, counterparty: { kind: 'TEXT', text: who } } }) as unknown as Fact;
const facts = [
    tx('F1', 'Needs a person #1', '2026-02-16', '486000'), tx('F2', 'Latest #1 of money-out transactions', '2026-03-24', '36089'),
    tx('F3', 'Largest #1 of money-out transactions', '2026-02-16', '486000'), tx('F4', 'Largest #1 of money-out transactions', '2025-11-24', '65819'),
    tx('F6', 'Needs a person #2', '2026-03-24', '36089'), tx('F5', 'Latest #1 of money-out transactions', '2026-03-24', '900', 'Someone Else'),
];
const byId = new Map(facts.map(f => [f.id, f]));
const part = (said: string): CheckedPart => ({ about: 'item 1', cited: ['F1', ...new Set([...said.matchAll(/\{(F\d)/g)].map(m => m[1]))], sentences: [said.split(/(\{F\d(?:\.\w+)?\})/).filter(Boolean).map(s => {
    const m = /^\{(F\d)(?:\.(\w+))?\}$/.exec(s);
    return m ? { value: 'x', ref: m[2] ? `${m[1]}.${m[2]}` : m[1], label: '', sources: [] } : { text: s };
})] }) as unknown as CheckedPart;

describe('a payment called earlier came earlier', () => {
    it('refuses the open payment itself, and one that came after it, however it is put', () => {
        for (const wrong of [
            'The latest before that day was {F4.amount}, and the largest earlier payment was {F3.amount}.', 'Earlier payments run in the hundreds: the largest before it was {F4.amount} on {F4.date}, and the latest was {F2.amount} on {F2.date}.',
            'The most recent previous payment was {F2}.', '{F3.amount} was the largest earlier payment.', 'The largest earlier payment came to {F2.amount}.', 'The largest earlier payment was only {F2.amount}.', 'The largest earlier payment, {F2.amount}, was on {F2.date}.',
        ]) expect(notEarlier(part(wrong), byId), wrong).toMatch(/not before/);
    });
    it('leaves right sentences alone', () => {
        for (const right of [
            'The largest earlier payment was {F4.amount} on {F4.date}.', '{F1.amount} is far above the largest earlier payment of {F4.amount}.', '{F4.amount} was the largest earlier payment.',
            'The latest payment to them was {F2.amount} on {F2.date}.', 'Earlier payments were far below {F1.amount}.', 'The largest earlier payment is far below {F1.amount}.',
            'The largest earlier payment was {F4.amount}, and the latest to someone else was {F5.amount}.', 'Against earlier payments to this payee, this one is by far the largest at {F1.amount}.',
            'Unlike in earlier months, the largest payment to them was {F1.amount} on {F1.date}.', 'The open payment of {F1.amount} came before the latest one of {F2.amount} on {F2.date}.',
        ]) expect(notEarlier(part(right), byId), right).toBeNull();
    });
    it('with two open payments to one payee, the first is earlier than the second', () => {
        const two = part('For {F6.amount} on {F6.date}, the largest earlier payment was {F1.amount} on {F1.date}.'); expect(notEarlier({ ...two, cited: ['F1', 'F6'] }, byId)).toBeNull();
    });
    it('the latest earlier one really is the latest: a lookup that ended with an older month does not make it so', () => {
        // In the recording of 29 December 2026 Claude looked up to December and called that payment the latest, though January had two more.
        for (const wrong of ['The books hold it too, which is the same as the latest earlier payment to this payee, {F4.amount} on {F4.date}.', 'The most recent previous payment was {F4}.', 'The latest before it was {F4.amount} on {F4.date}.', '{F4.amount} was their last earlier payment.', 'The largest before it was {F4.amount} on {F4.date}, and the latest was {F4.amount} on {F4.date}.'])
            expect(notEarlier(part(wrong), byId, { payee: 'Tiong Flour Mills', day: '2026-01-18' }), wrong).toMatch(/2025-11-24 the latest.*2026-01-18/);
        for (const right of ['The largest earlier payment was {F4.amount} on {F4.date}.', 'The latest payment before this period was {F4.amount} on {F4.date}.', 'An earlier payment was {F4.amount} on {F4.date}.', 'The latest earlier payment to someone else was {F5.amount}.']) expect(notEarlier(part(right), byId, { payee: 'Tiong Flour Mills', day: '2026-01-18' }), right).toBeNull();
        expect(notEarlier(part('The latest earlier payment was {F4.amount} on {F4.date}.'), byId, { payee: 'Tiong Flour Mills', day: '2025-11-24' })).toBeNull(); expect(notEarlier(part('The latest earlier payment was {F4.amount} on {F4.date}.'), byId, null)).toBeNull();
    });
    it('holds only the payee whose payments were counted to that day', () => {
        // One part may speak of two open payments: what is the latest for one payee says nothing about the other.
        const both = part('The latest earlier payment was {F7.amount} on {F7.date}.'), ids = new Map([...byId, ['F7', tx('F7', 'Latest #1 of money-out transactions', '2025-12-01', '700', 'Someone Else')], ['F8', tx('F8', 'Needs a person #3', '2026-02-20', '900', 'Someone Else')]]);
        expect(notEarlier({ ...both, cited: ['F1', 'F7', 'F8'] }, ids, { payee: 'Tiong Flour Mills', day: '2026-01-18' })).toBeNull(); expect(notEarlier({ ...both, cited: ['F1', 'F7', 'F8'] }, ids, { payee: 'Someone Else', day: '2026-01-18' })).toMatch(/the latest/);
    });
    it('knows a payee by its name however it is written', () => {
        const ids = new Map([...byId, ['F7', tx('F7', 'Latest #1 of money-out transactions', '2025-12-01', '700', 'TIONG  FLOUR MILLS')], ['F8', tx('F8', 'Latest #2 of money-out transactions', '2026-04-01', '700', 'tiong flour mills')]]), late = { payee: 'Tiong Flour Mills', day: '2026-01-18' };
        expect(notEarlier(part('The latest earlier payment was {F7.amount} on {F7.date}.'), ids, late)).toMatch(/the latest/); expect(notEarlier(part('The latest earlier payment was {F8.amount} on {F8.date}.'), ids, late)).toMatch(/not before/);
    });
    it('says nothing where no open payment is cited', () => expect(notEarlier({ ...part('The largest earlier payment was {F3.amount}.'), cited: ['F3'] }, byId)).toBeNull());
});
describe('the day of the last payment before an open one', () => {
    it('counts the statement as well as the older history, the same payee and the same way only', async () => {
        const c = await processDocuments(papersThrough('2027-02-02').map(p => ({ name: p.name, bytes: new TextEncoder().encode(p.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }))), index = groundingIndex(c)!, rent = plantedIn('2027-02').find(p => p.kind === 'RENT_ROSE')!;
        expect(rent.day).toBe('2027-02-02'); expect(lastBefore(index, rent.bankId)).toEqual({ payee: rent.payee, day: '2027-01-18' }); expect(lastBefore(index, plantedIn('2027-01').find(p => p.kind === 'UNKNOWN_RECEIPT')!.bankId)).toBeNull(); expect(lastBefore(index, null)).toBeNull();
        // The same payee with other capitals and spaces, as a bank's older history may write it.
        const loose = { ...index, history: index.history.map(r => ({ ...r, counterparty: r.counterparty.toUpperCase().replace(/ /g, '  ') })), rows: index.rows.map(r => r.rowId === rent.bankId ? r : { ...r, counterparty: r.counterparty.toUpperCase() }) }; expect(lastBefore(loose, rent.bankId)).toEqual({ payee: rent.payee, day: '2027-01-18' });
    });
});
