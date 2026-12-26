import { describe, expect, it } from 'vitest';
import { startsItself, type Moment } from '../../lib/fin/starts-itself';

/** What Fin may start, and pay for, without being asked. */
const JUST_PROCESSED: Moment = { here: true, allowed: true, ready: true, reopened: false, started: false, modelsKnown: true, shared: false };
describe('work that Fin starts by itself', () => {
    it('begins after a run was processed here', () => { expect(startsItself(JUST_PROCESSED)).toBe(true); });
    it.each<[string, Partial<Moment>]>([
        ['for a run opened from History', { reopened: true }], ['a second time for the same run', { started: true }], ['while the run is still being processed', { ready: false }],
        ['where this work is not turned on', { here: false }], ['when AI is off, processing is paused, or nobody is signed in', { allowed: false }],
        ['on a machine that others use too', { shared: true }], ['before it is known which model would work', { modelsKnown: false }],
    ])('but not %s', (_, change) => { expect(startsItself({ ...JUST_PROCESSED, ...change })).toBe(false); });
});
