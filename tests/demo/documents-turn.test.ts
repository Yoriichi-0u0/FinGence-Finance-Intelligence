import { describe, expect, it } from 'vitest';
import { pressOn } from '../../components/demo/turn';
import { partOf } from '../../components/fold';

/** The page turns to its result only while nobody has a finger or a button down, so what counts as down has to be right. */
const page = () => { const on = new EventTarget(), press = pressOn(on); return { press, tell: (type: string, more: object = {}) => { on.dispatchEvent(Object.assign(new Event(type), more)); } }; };
const touch = { pointerType: 'touch' }, mouse = { pointerType: 'mouse' };

describe('whether a person has a finger or a button down', () => {
    it('holds from pressing to letting go, for a mouse and for a finger', () => {
        const { press, tell } = page(); expect(press.down()).toBe(false);
        tell('pointerdown', mouse); expect(press.down()).toBe(true); tell('pointerup', mouse); expect(press.down()).toBe(false);
        tell('pointerdown', touch); tell('touchstart', { touches: [1] }); expect(press.down()).toBe(true); tell('pointerup', touch); tell('touchend', { touches: [] }); expect(press.down()).toBe(false);
    });
    it('holds while a finger scrolls, although the browser ends its pointer when the scroll begins', () => {
        const { press, tell } = page(); tell('pointerdown', touch); tell('touchstart', { touches: [1] }); tell('pointercancel', touch); expect(press.down()).toBe(true);
        tell('touchend', { touches: [] }); expect(press.down()).toBe(false);
    });
    it('holds until the last of two fingers is up', () => {
        const { press, tell } = page(); tell('touchstart', { touches: [1, 2] }); tell('pointerup', touch); tell('touchend', { touches: [1] }); expect(press.down()).toBe(true); tell('touchend', { touches: [] }); expect(press.down()).toBe(false);
    });
    it('is not stuck when the browser never says that a button came up: after a menu, a drag or another app', () => {
        const { press, tell } = page();
        tell('pointerdown', mouse); tell('pointermove', { ...mouse, buttons: 1 }); expect(press.down()).toBe(true); tell('pointermove', { ...mouse, buttons: 0 }); expect(press.down()).toBe(false);
        tell('pointerdown', mouse); tell('blur'); expect(press.down()).toBe(false);
        tell('pointerdown', mouse); tell('pointercancel', mouse); expect(press.down()).toBe(false);
    });
    it('stops listening when the page goes', () => { const { press, tell } = page(); press.stop(); tell('pointerdown', mouse); expect(press.down()).toBe(false); });
});

describe('the part of this page a link names', () => {
    const here = 'https://fingence.test/data?x=1#results';
    it('is found for a short link and for one that says the page too', () => { expect(partOf('https://fingence.test/data?x=1#choose', here)).toBe('choose'); expect(partOf('https://fingence.test/data#choose', here)).toBe('choose'); });
    it('is none for another page, another site or no part', () => { for (const to of ['https://fingence.test/#how', 'https://other.test/data#choose', 'https://fingence.test/data', 'https://fingence.test/data#']) expect(partOf(to, here), to).toBeNull(); });
});
