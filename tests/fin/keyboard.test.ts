import { describe, expect, it } from 'vitest';
import { roomAbove } from '../../lib/fin/keyboard';

/** A phone's keyboard lies over the page and tells it nothing: only the part that is still seen gets smaller. Sizes are an iPhone 18 Pro Max's in Safari. */
const seen = (height: number, offsetTop = 0, scale = 1) => ({ height, offsetTop, scale });

describe('the room above a phone\'s keyboard', () => {
    it('is all of it while there is no keyboard, also while Safari\'s own bars come and go', () => { expect(roomAbove(seen(763), 763)).toBeNull(); expect(roomAbove(seen(800), 763)).toBeNull(); expect(roomAbove(seen(700), 763)).toBeNull(); });
    it('ends where the keyboard begins, wherever Safari has moved the page to show what is typed', () => { expect(roomAbove(seen(428), 763)).toEqual({ top: 0, height: 428 }); expect(roomAbove(seen(428.4, 335.2), 763)).toEqual({ top: 335, height: 428 }); });
    it('is not measured while someone has zoomed in: less is seen then without any keyboard', () => { expect(roomAbove(seen(380, 100, 2), 763)).toBeNull(); expect(roomAbove(seen(428, 0, 1.004), 763)).toEqual({ top: 0, height: 428 }); });
    it('is nothing to go by where a browser cannot say', () => { expect(roomAbove(null, 763)).toBeNull(); });
});
