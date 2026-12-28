/**
 * Notifications in this browser. What is on is what the browser and FinGence both say: a permission alone sends nothing, and neither does a row
 * in the database for a browser that dropped it.
 *
 * - `none`: FinGence sends none here. `cannot`: this browser has no notifications. `home-first`: an iPhone or iPad shows them only for an app on
 *   its home screen. `blocked`: the person said no, and only the browser's own settings can change that.
 */
export type DeviceState = 'none' | 'cannot' | 'home-first' | 'blocked' | 'off' | 'on';
export type Here = { state: DeviceState; /** On how many other devices this person has them on. */ others: number };
export type Trouble = 'SAID_NO' | 'NOT_NOW' | 'TOO_SOON' | 'UNREACHED' | 'UNKNOWN' | 'FAILED';

/** An iPad says it is a Mac, and only its touch screen tells. */
export const isApplePhone = (nav: { userAgent: string; platform: string; maxTouchPoints: number }) => /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
/** Opened from its icon, without the browser's bars. */
export const isApp = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
export const bytesOf = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const textOf = (bytes: ArrayBuffer | null | undefined) => bytes ? btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : null;

/** For which signing key it was made; null when the browser does not say. */
const madeFor = (sub: PushSubscription) => textOf(sub.options?.applicationServerKey);
const can = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const subscription = async () => await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription() ?? null;
type Reply = { ok: boolean; status: number; body: { key?: string | null; on?: boolean; others?: number } | null };
async function ask(body?: object): Promise<Reply> {
    const r = await fetch('/api/workspace/device', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' }).catch(() => null);
    return { ok: !!r?.ok, status: r?.status ?? 0, body: r?.ok ? await r.json().catch(() => null) as Reply['body'] : null };
}
/** The last key the server gave: asking for permission has to follow a tap at once, with nothing to wait for before it. */
let key: string | null = null;

/** Null when FinGence could not be asked. */
export async function deviceNow(): Promise<Here | null> {
    const given = await ask();
    if (!given.ok) return given.status === 404 ? { state: 'none', others: 0 } : null;
    key = given.body?.key ?? null;
    if (!key) return { state: 'none', others: 0 };
    if (!can()) return { state: isApplePhone(navigator) && !isApp() ? 'home-first' : 'cannot', others: 0 };
    const sub = await subscription().catch(() => null);
    const here = sub ? await ask({ action: 'HERE', endpoint: sub.endpoint }) : null;
    if (here && !here.ok) return null;
    // Someone else's on the same browser, one that was ended with its sign-in, or one made for another key: it can only mislead.
    const mine = !!here?.body?.on && (madeFor(sub!) ?? key) === key;
    if (sub && !mine) { if (here?.body?.on) await ask({ action: 'OFF', endpoint: sub.endpoint }); await sub.unsubscribe().catch(() => false); }
    const others = here?.body?.others ?? 0;
    if (Notification.permission === 'denied') return { state: 'blocked', others };
    return { state: mine && Notification.permission === 'granted' ? 'on' : 'off', others };
}

/** For every fresh page, whoever is signed in: a browser that never turned notifications on asks nothing. One that did moves along to the sign-in of today, or is let go when it is not theirs. */
export async function keepDevice(): Promise<void> { if (typeof navigator !== 'undefined' && can() && await subscription().catch(() => null)) await deviceNow().catch(() => null); }

/** A network that blocks the browser's push service gives no error: the browser waits for it without end. */
const PATIENCE_MS = 30_000, within = <T>(work: Promise<T>) => Promise.race([work, new Promise<null>(done => setTimeout(() => done(null), PATIENCE_MS))]);
/** Has to start from a tap. */
export async function turnOn(): Promise<Here | Trouble> {
    if (!key) return 'FAILED';
    const said = await Notification.requestPermission();
    if (said !== 'granted') return said === 'denied' ? 'SAID_NO' : 'NOT_NOW';
    try {
        await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
        const { pushManager } = await navigator.serviceWorker.ready, old = await pushManager.getSubscription();
        if (old && (madeFor(old) ?? key) !== key) await old.unsubscribe();
        // With one that is there already, a browser gives that same one back.
        const sub = await within(pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(key) }));
        if (!sub) return 'UNREACHED';
        const { p256dh, auth } = (sub.toJSON().keys ?? {}) as { p256dh?: string; auth?: string }, r = await ask({ action: 'ON', endpoint: sub.endpoint, p256dh, auth });
        if (r.ok && r.body?.on) return { state: 'on', others: r.body.others ?? 0 };
        await sub.unsubscribe().catch(() => false);
        if (r.status === 400) return 'UNKNOWN';
    } catch { return 'UNREACHED'; }
    return 'FAILED';
}

/** Off in the browser first: from then on nothing can arrive, also when FinGence cannot be reached. */
export async function turnOff(): Promise<Here | Trouble> {
    const sub = await subscription().catch(() => null);
    if (!sub) return { state: 'off', others: 0 };
    const gone = await sub.unsubscribe().catch(() => false), r = await ask({ action: 'OFF', endpoint: sub.endpoint });
    return gone || r.ok ? { state: 'off', others: r.body?.others ?? 0 } : 'FAILED';
}

export async function sendTest(): Promise<'SENT' | Trouble> {
    const sub = await subscription().catch(() => null), r = sub ? await ask({ action: 'TEST', endpoint: sub.endpoint }) : null;
    return r?.ok ? 'SENT' : r?.status === 429 ? 'TOO_SOON' : 'FAILED';
}

/** On signing out: this browser is no longer that person's. It never holds the signing out up for long. */
export async function forgetDevice(): Promise<void> {
    if (typeof navigator === 'undefined' || !can()) return;
    const drop = async () => { await (await subscription())?.unsubscribe(); };
    await Promise.race([drop().catch(() => undefined), new Promise<void>(done => setTimeout(done, 2_000))]);
}
