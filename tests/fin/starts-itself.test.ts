import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { leftForAClick, offersReview, startsItself, type Moment } from '../../lib/fin/starts-itself';

/** What Fin may start, and pay for, without being asked. */
const JUST_PROCESSED: Moment = { here: true, allowed: true, ready: true, reopened: false, started: false, modelsKnown: true, shared: false, paused: false };
describe('work that Fin starts by itself', () => {
    it('begins after a run was processed here', () => { expect(startsItself(JUST_PROCESSED)).toBe(true); });
    it.each<[string, Partial<Moment>]>([
        ['for a run opened from History', { reopened: true }], ['a second time for the same run', { started: true }], ['while the run is still being processed', { ready: false }],
        ['where this work is not turned on', { here: false }], ['when AI is off, processing is paused, or nobody is signed in', { allowed: false }],
        ['on a machine that others use too', { shared: true }], ['while someone in the team has paused it', { paused: true }], ['before it is known which model would work', { modelsKnown: false }],
    ])('but not %s', (_, change) => { expect(startsItself({ ...JUST_PROCESSED, ...change })).toBe(false); });
});

describe('work that a pause held back', () => {
    it('is left for a click for good, so ending the pause does not start it days later in every open tab', () => { expect(leftForAClick({ ...JUST_PROCESSED, paused: true })).toBe(true); });
    it('is only what would have started now: nothing else is marked', () => { for (const change of [{}, { paused: true, reopened: true }, { paused: true, started: true }, { paused: true, ready: false }, { paused: true, allowed: false }]) expect(leftForAClick({ ...JUST_PROCESSED, ...change })).toBe(false); });
    it('and in both cards a click says that a person asked, and what starts by itself never does', () => {
        for (const [file, start] of [['month-end', 'monthEnd.start('], ['review', 'startReview(']]) {
            const calls = readFileSync(`components/fin/${file}.tsx`, 'utf8').split(`void ${start}`).slice(1).map(x => x.slice(0, x.indexOf(';')));
            expect(calls).toHaveLength(2); expect(calls[0]).not.toMatch(/true\)$/); expect(calls[1]).toMatch(/, true\)$/);
        }
    });
});

describe('the offer to review a run', () => {
    const HISTORY = { open: 2, checkHere: true, check: 'IDLE' as const, waitsForShared: false };
    it('comes after the open items: not while their check is still only offered, or at work', () => { expect([offersReview(HISTORY), offersReview({ ...HISTORY, check: 'RUNNING' })]).toEqual([false, false]); });
    it('comes once they are looked into, and also when that did not work out', () => { expect([offersReview({ ...HISTORY, check: 'DONE' }), offersReview({ ...HISTORY, check: 'ENDED' })]).toEqual([true, true]); });
    it('comes at once with nothing open, without that check, or when it only waits because the machine is shared', () => { expect([{ open: 0 }, { checkHere: false }, { waitsForShared: true }].map(x => offersReview({ ...HISTORY, ...x }))).toEqual([true, true, true]); });
});
