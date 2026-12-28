import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/account' }));
import { NoticesCard } from '../../components/notify/notices';
import manifest from '../../app/manifest';
import { bytesOf, deviceNow, forgetDevice, isApplePhone, keepDevice, sendTest, textOf, turnOff, turnOn } from '../../lib/notify/device';
import { morningNotice } from '../../lib/notify/words';
import { pushKey } from '../../lib/server/notify/push';

/** The service worker itself, run as a browser runs it. */
type Shown = { title: string; options: { body: string; tag: string; data: { url: string } } };
function worker(windows: { url: string }[] = []) {
    const on: Record<string, (e: object) => void> = {}, shown: Shown[] = [], opened: string[] = [], focused: string[] = [];
    const self = { location: { origin: 'https://fingence.example' }, addEventListener: (n: string, f: (e: object) => void) => { on[n] = f; }, registration: { showNotification: async (title: string, options: Shown['options']) => { shown.push({ title, options }); } }, clients: { matchAll: async () => windows.map(w => ({ ...w, focus: async () => { focused.push(w.url); } })), openWindow: async (u: string) => { opened.push(u); } } };
    runInNewContext(readFileSync('public/sw.js', 'utf8'), { self, URL });
    const fire = async (name: string, event: object) => { let work: Promise<unknown> = Promise.resolve(); on[name]({ ...event, waitUntil: (p: Promise<unknown>) => { work = p; } }); await work; };
    return { shown, opened, focused, push: (json: () => unknown) => fire('push', { data: { json } }), click: (url?: string) => fire('notificationclick', { notification: { close() {}, data: url ? { url } : undefined } }), handlers: Object.keys(on) };
}
describe('the service worker', () => {
    it('shows what was sent, one at a time', async () => { const w = worker(); await w.push(() => morningNotice(2)); expect(w.shown[0]).toMatchObject({ title: '2 things need you', options: { tag: 'fingence', data: { url: '/inbox' } } }); });
    it('always shows something, or a phone takes the permission away', async () => { const w = worker(); await w.push(() => { throw Error('no text'); }); await w.push(() => null); await w.push(() => ({ title: 5 })); expect(w.shown.map(s => s.title)).toEqual(['FinGence', 'FinGence', 'FinGence']); });
    it('opens pages of FinGence and nothing else', async () => { const w = worker(); for (const url of ['https://evil.example/', '//evil.example', 'javascript:alert(1)', '/\\evil.example', 7]) await w.push(() => ({ url })); expect(w.shown.map(s => s.options.data.url)).toEqual(['/', '/', '/', '/', '/']); });
    it('brings a window that shows the page to the front, and leaves any other as it is', async () => { const a = worker([{ url: 'https://fingence.example/data' }, { url: 'https://fingence.example/inbox' }]); await a.click('/inbox'); expect([a.focused, a.opened]).toEqual([['https://fingence.example/inbox'], []]); const b = worker([{ url: 'https://fingence.example/data' }]); await b.click('/inbox'); expect([b.focused, b.opened]).toEqual([[], ['https://fingence.example/inbox']]); });
    it('answers no request, so no page is ever an old one', () => { expect(worker().handlers.sort()).toEqual(['notificationclick', 'push']); });
});

describe('the app on a home screen', () => {
    it('opens full screen, by its own start, with icons that exist', () => { const m = manifest(); expect(m).toMatchObject({ name: 'FinGence', short_name: 'FinGence', display: 'standalone', start_url: '/?app', scope: '/' }); for (const i of m.icons!) { const b = readFileSync(`public${i.src}`), side = Number(i.sizes!.split('x')[0]); expect([b.readUInt32BE(16), b.readUInt32BE(20)], i.src).toEqual([side, side]); } expect(m.icons!.some(i => i.purpose === 'maskable')).toBe(true); });
});

/** A browser, as far as notifications go, and FinGence's answers. */
const pushKeyOf = (two = '1f') => pushKey(two.repeat(32))!.publicKey, KEY = pushKeyOf(), OLD = bytesOf(pushKeyOf('2e')).buffer;
function browser({ permission = 'default' as NotificationPermission, asks = 'granted' as NotificationPermission, sub = null as { key?: ArrayBuffer } | null, server = { on: true, others: 0 } as object, status = 200, key = KEY as string | null, supported = true, agent = 'Mozilla/5.0 (Macintosh)', standalone = false } = {}) {
    const asked: { action?: string }[] = []; let has: { endpoint: string; options: object; toJSON: () => object; unsubscribe: () => Promise<boolean> } | null = null;
    const made = (k: ArrayBuffer) => ({ endpoint: 'https://web.push.apple.com/x', options: { applicationServerKey: k }, toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => { has = null; return true; } });
    if (sub) has = made(sub.key ?? bytesOf(KEY).buffer);
    const reg = { pushManager: { getSubscription: async () => has, subscribe: async (o: { applicationServerKey: Uint8Array<ArrayBuffer> }) => (has = made(o.applicationServerKey.buffer)) } }, N = { permission, requestPermission: async () => (N.permission = asks) };
    vi.stubGlobal('window', { matchMedia: () => ({ matches: standalone }), ...(supported ? { PushManager: {}, Notification: N } : {}) }); vi.stubGlobal('Notification', N);
    vi.stubGlobal('navigator', { userAgent: agent, platform: 'MacIntel', maxTouchPoints: 0, ...(supported ? { serviceWorker: { getRegistration: async () => reg, register: async () => reg, ready: Promise.resolve(reg) } } : {}) });
    vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => { const b = init?.body ? JSON.parse(String(init.body)) as { action: string } : null; asked.push(b ?? {}); return b ? Response.json(server, { status }) : Response.json({ key }); });
    return { asked, has: () => !!has };
}
afterEach(() => vi.unstubAllGlobals());
describe('what this device is', () => {
    it('is said by the browser and FinGence together', async () => {
        browser({ key: null }); expect(await deviceNow()).toEqual({ state: 'none', others: 0 }); browser({ supported: false }); expect((await deviceNow())!.state).toBe('cannot'); browser(); expect((await deviceNow())!.state).toBe('off');
        browser({ permission: 'denied' }); expect((await deviceNow())!.state).toBe('blocked'); browser({ permission: 'granted' }); expect((await deviceNow())!.state).toBe('off'); browser({ permission: 'granted', sub: {}, server: { on: true, others: 2 } }); expect(await deviceNow()).toEqual({ state: 'on', others: 2 });
        const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)'; browser({ supported: false, agent: phone }); expect((await deviceNow())!.state).toBe('home-first'); browser({ agent: phone }); expect((await deviceNow())!.state).toBe('home-first'); browser({ agent: phone, standalone: true }); expect((await deviceNow())!.state).toBe('off'); browser({ supported: false, agent: phone, standalone: true }); expect((await deviceNow())!.state).toBe('cannot');
        expect(isApplePhone({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true); expect(isApplePhone({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false);
    });
    it('is let go when it is someone else\'s, or was made for another key', async () => {
        const theirs = browser({ permission: 'granted', sub: {}, server: { on: false, others: 0 } }); expect((await deviceNow())!.state).toBe('off'); expect(theirs.has()).toBe(false);
        const old = browser({ permission: 'granted', sub: { key: OLD as ArrayBuffer } }); expect((await deviceNow())!.state).toBe('off'); expect(old.has()).toBe(false); expect(old.asked.map(a => a.action)).toEqual([undefined, 'HERE', 'OFF']);
    });
    it('stays as it is while FinGence cannot be reached', async () => { const b = browser({ permission: 'granted', sub: {}, status: 503 }); expect(await deviceNow()).toBeNull(); expect(b.has()).toBe(true); });
    it('a browser without notifications asks nothing on a fresh page', async () => { const b = browser({ permission: 'granted' }); await keepDevice(); expect(b.asked).toEqual([]); const c = browser({ permission: 'granted', sub: {} }); await keepDevice(); expect(c.asked.map(a => a.action)).toEqual([undefined, 'HERE']); });
    it('turning on asks the person once, and a no or a closed question changes nothing', async () => {
        const yes = browser(); await deviceNow(); expect(await turnOn()).toEqual({ state: 'on', others: 0 }); expect(yes.asked.at(-1)).toMatchObject({ action: 'ON', endpoint: 'https://web.push.apple.com/x', p256dh: 'p', auth: 'a' });
        for (const [asks, word] of [['denied', 'SAID_NO'], ['default', 'NOT_NOW']] as const) { const b = browser({ asks }); await deviceNow(); expect(await turnOn()).toBe(word); expect(b.has()).toBe(false); }
        const down = browser({ status: 503 }); await deviceNow(); expect(await turnOn()).toBe('FAILED'); expect(down.has()).toBe(false);
    });
    it('a push service that never answers, as on a network that blocks it, is given up after a while', async () => {
        vi.useFakeTimers(); try { const b = browser(); await deviceNow(); Object.assign((await navigator.serviceWorker.ready).pushManager, { subscribe: () => new Promise(() => undefined) }); const asked = turnOn(); await vi.advanceTimersByTimeAsync(31_000); expect(await Promise.race([asked, Promise.resolve('still waiting')])).toBe('UNREACHED'); expect(b.asked.some(a => a.action === 'ON')).toBe(false); } finally { vi.useRealTimers(); }
    });
    it('a service FinGence does not know is said as that, and not as something to try again', async () => { const b = browser({ status: 400 }); await deviceNow(); expect(await turnOn()).toBe('UNKNOWN'); expect(b.has()).toBe(false); });
    it('one made for another key is replaced, and never handed in', async () => { const b = browser({ permission: 'granted' }); await deviceNow(); const manager = (await navigator.serviceWorker.ready).pushManager; await manager.subscribe({ applicationServerKey: new Uint8Array(OLD as ArrayBuffer) }); await turnOn(); expect(textOf((await manager.getSubscription())!.options.applicationServerKey)).toBe(KEY); expect(b.asked.at(-1)).toMatchObject({ action: 'ON' }); });
    it('a browser that does not say which key it was made for keeps it', async () => { const b = browser({ permission: 'granted', sub: {} }); Object.assign((await (await navigator.serviceWorker.ready).pushManager.getSubscription())!.options, { applicationServerKey: null }); expect((await deviceNow())!.state).toBe('on'); expect(b.has()).toBe(true); });
    describe('a browser that never answers a question, as the iPhone simulator does', () => {
        const never = () => new Promise<never>(() => undefined), silent = async (o: Parameters<typeof browser>[0]) => { const b = browser(o); Object.assign((await navigator.serviceWorker.ready).pushManager, { getSubscription: never }); return b; };
        const after = async <T,>(ms: number, work: () => Promise<T>) => { vi.useFakeTimers(); try { const w = work(); await vi.advanceTimersByTimeAsync(ms); return await Promise.race([w, Promise.resolve('still waiting' as const)]); } finally { vi.useRealTimers(); } };
        it('is not asked where nothing can be on: without a permission the card is there at once', async () => { await silent({}); expect(await deviceNow()).toEqual({ state: 'off', others: 0 }); await silent({ permission: 'denied' }); expect(await deviceNow()).toEqual({ state: 'blocked', others: 0 }); });
        it('could not be checked, which is not the same as off', async () => { await silent({ permission: 'granted' }); expect(await after(6_000, deviceNow)).toBeNull(); expect(await after(6_000, keepDevice)).toBeUndefined(); expect(await after(6_000, turnOff)).toBe('FAILED'); expect(await after(6_000, sendTest)).toBe('FAILED'); });
        it('turning on ends with a word, and what comes later is let go', async () => {
            const b = browser(); await deviceNow(); const manager = (await navigator.serviceWorker.ready).pushManager, real = manager.getSubscription.bind(manager); let answer: () => void = () => undefined; Object.assign(manager, { getSubscription: () => new Promise(r => { answer = () => r(null); }) });
            expect(await after(31_000, turnOn)).toBe('UNREACHED'); Object.assign(manager, { getSubscription: real }); answer(); await new Promise(r => setTimeout(r, 5)); expect(b.asked.some(a => a.action === 'ON')).toBe(false); expect(b.has()).toBe(false);
        });
        it('nor does a worker that never gets ready', async () => { browser(); await deviceNow(); Object.defineProperty(navigator.serviceWorker, 'ready', { value: never() }); expect(await after(31_000, turnOn)).toBe('UNREACHED'); });
    });
    it('turning off works without FinGence too, and signing out does the same', async () => { const b = browser({ permission: 'granted', sub: {}, status: 503 }); expect(await turnOff()).toMatchObject({ state: 'off' }); expect(b.has()).toBe(false); const c = browser({ permission: 'granted', sub: {} }); await forgetDevice(); expect(c.has()).toBe(false); });
    it('a test says how it went', async () => { browser({ sub: {} }); expect(await sendTest()).toBe('SENT'); browser({ sub: {}, status: 429 }); expect(await sendTest()).toBe('TOO_SOON'); browser({ sub: {}, status: 502 }); expect(await sendTest()).toBe('FAILED'); browser(); expect(await sendTest()).toBe('FAILED'); });
    it('reads a key back as it was given', () => { expect(textOf(bytesOf(KEY).buffer)).toBe(KEY); expect(textOf(null)).toBeNull(); });
});

describe('the card', () => {
    const card = (state: Parameters<typeof NoticesCard>[0]['here'], more: Partial<Parameters<typeof NoticesCard>[0]> = {}) => renderToStaticMarkup(createElement(NoticesCard, { here: state, busy: null, problem: null, sent: false, onAct: () => undefined, onAgain: () => undefined, ...more }));
    it('is not there where FinGence sends none, or before it is known', () => { expect(card({ state: 'none', others: 0 })).toBe(''); expect(card(undefined)).toBe(''); });
    it('offers what this device can do, and nothing else', () => {
        expect(card({ state: 'off', others: 0 })).toMatch(/<button[^>]*>Turn on</); const on = card({ state: 'on', others: 1 }); expect(on).toMatch(/Send a test/); expect(on).toMatch(/Turn off/); expect(on).toMatch(/one other device/);
        for (const state of ['cannot', 'home-first', 'blocked'] as const) expect(card({ state, others: 0 }), state).not.toMatch(/<button/); expect(card({ state: 'home-first', others: 0 })).toMatch(/Add to Home Screen/); expect(card(null)).toMatch(/Try again/);
    });
    it('says when, how often and what, before anyone turns it on', () => { const off = card({ state: 'off', others: 0 }).replace(/<[^>]+>/g, ' '); expect(off).toMatch(/one a day/i); expect(off).toMatch(/8 and 9/); expect(off).toMatch(/no amount/i); });
});
