import { readdirSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canPrint } from '@/components/can-print';
import { NoticesCard } from '@/components/notify/notices';
import { InviteFor } from '@/components/notify/invite';
import type { DeviceState } from '@/lib/notify/device';
import { morningNotice } from '@/lib/notify/words';

const act = () => undefined;
const card = (state: DeviceState, more: Partial<Parameters<typeof NoticesCard>[0]> = {}, others = 0) => renderToStaticMarkup(createElement(NoticesCard, { here: { state, others }, busy: null, problem: null, sent: false, onAct: act, onAgain: act, ...more }));
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>(?:<svg.*?<\/svg>)?([^<]*)/g)].map(m => m[1]);

describe('the card on Your account', () => {
    it('offers in each state only what can be done there', () => {
        expect(buttons(card('off'))).toEqual(['Turn on']); expect(buttons(card('on'))).toEqual(['Send a test', 'Turn off']);
        for (const state of ['home-first', 'blocked', 'cannot'] as const) expect(buttons(card(state)), state).toEqual([]);
        expect(buttons(card('off', { here: null }))).toEqual(['Try again']); expect(card('off', { here: null })).toContain('could not check'); expect(card('off', { here: null, problem: 'It did not work.' })).not.toContain('could not check'); expect(card('none')).toBe(''); expect(card('off', { here: undefined })).toBe('');
    });
    it('shows the words that are really sent, before anything is turned on', () => { const { title, body } = morningNotice(2); for (const words of [title, body]) expect(card('off')).toContain(words); });
    it('calls Fin what the team calls it', () => { expect(card('off', { name: 'Mira' })).toContain('only when Mira found'); expect(card('off', { name: 'Mira' })).not.toContain('Fin found'); });
    it('sends an iPhone to its Settings, and any other device to the address bar', () => { expect(card('blocked', { apple: true })).toContain('Settings app'); expect(card('blocked')).toContain('beside the address'); expect(card('blocked', { problem: 'Said twice.' })).not.toContain('Said twice.'); });
    it('says what is going on, and what went wrong, where a screen reader hears it', () => {
        expect(card('off', { busy: 'ON' })).toMatch(/disabled=""[^>]*>.*Turning on/); expect(card('on', { sent: true })).toMatch(/aria-live="polite"[^>]*><p[^>]*>Sent\./);
        expect(card('on', { problem: 'It did not work.' })).toMatch(/aria-live="polite"[^>]*><p[^>]*>It did not work\./); expect(card('on', {}, 1)).toContain('one other device of yours');
    });
});
it('the line on the Inbox page stands only where it leads somewhere', () => {
    const line = (state: DeviceState | undefined) => renderToStaticMarkup(createElement(InviteFor, { state }));
    for (const state of ['off', 'home-first'] as const) expect(line(state)).toContain('href="/account#notifications"');
    for (const state of [undefined, 'none', 'cannot', 'blocked', 'on'] as const) expect(line(state)).toBe('');
});
describe('printing', () => {
    afterEach(() => vi.unstubAllGlobals());
    const on = (userAgent: string, app: boolean) => { vi.stubGlobal('navigator', { userAgent, platform: '', maxTouchPoints: 5 }); vi.stubGlobal('window', { matchMedia: () => ({ matches: app }) }); return canPrint(); };
    it('is asked for nowhere without knowing whether this device can', () => {
        const files = readdirSync('components', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.tsx')).map(f => [f, readFileSync(`components/${f}`, 'utf8')]).filter(([, text]) => text.includes('window.print('));
        expect(files.length).toBeGreaterThan(0); for (const [file, text] of files) expect(text, file).toContain('useCanPrint()');
    });
    it('is not offered on the home screen of an iPhone, where the button would do nothing', () => { expect(on('iPhone', true)).toBe(false); expect(on('iPhone', false)).toBe(true); expect(on('Android', true)).toBe(true); });
});
