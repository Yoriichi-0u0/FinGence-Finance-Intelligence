import { describe, expect, it } from 'vitest';
import { offersReview, startsItself, type Moment } from '../../lib/fin/starts-itself';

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

describe('the offer to review a run', () => {
    const HISTORY = { open: 2, checkHere: true, check: 'IDLE' as const, waitsForShared: false };
    it('comes after the open items: not while their check is still only offered, or at work', () => { expect([offersReview(HISTORY), offersReview({ ...HISTORY, check: 'RUNNING' })]).toEqual([false, false]); });
    it('comes once they are looked into, and also when that did not work out', () => { expect([offersReview({ ...HISTORY, check: 'DONE' }), offersReview({ ...HISTORY, check: 'ENDED' })]).toEqual([true, true]); });
    it('comes at once with nothing open, without that check, or when it only waits because the machine is shared', () => { expect([{ open: 0 }, { checkHere: false }, { waitsForShared: true }].map(x => offersReview({ ...HISTORY, ...x }))).toEqual([true, true, true]); });
});
