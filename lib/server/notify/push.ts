import 'server-only';
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign, type ECDH } from 'node:crypto';

/**
 * Web Push, as browsers and phones receive it: a message only one device can read (RFC 8291), signed with FinGence's own key, so the push
 * service knows who sends (VAPID, RFC 8292). The company that carries it (Apple, Google, Mozilla or Microsoft) sees that something was sent,
 * and not what it says.
 */
export type PushKey = { publicKey: string; sign: (text: string) => string };
export type Device = { endpoint: string; p256dh: string; auth: string };
export type Sent = 'SENT' | 'GONE' | 'FAILED';

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url'), CURVE = 'prime256v1';
function pairOf(d: Uint8Array): ECDH | null { const e = createECDH(CURVE); try { e.setPrivateKey(d); e.getPublicKey(); return e; } catch { return null; } }

/** FINGENCE_PUSH_KEY is 32 random bytes as 64 hex digits: `openssl rand -hex 32`. The public half is worked out from it. Null: no notifications here. */
export function pushKey(secret = process.env.FINGENCE_PUSH_KEY): PushKey | null {
    const hex = secret?.trim();
    if (!hex || !/^[0-9a-f]{64}$/i.test(hex)) return null;
    const pair = pairOf(Buffer.from(hex, 'hex'));
    if (!pair) return null;
    const pub = pair.getPublicKey(), key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33, 65)), d: b64(Buffer.from(hex, 'hex')) } });
    return { publicKey: b64(pub), sign: text => sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
}

/** The push services of the browsers there are. The address comes from a browser, so without this list FinGence would call any address a person names. */
const SERVICES = [/^fcm\.googleapis\.com$/, /* Google's own test service, for test builds of Chrome */ /^jmt17\.google\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
export function knownService(endpoint: string): boolean {
    if (!URL.canParse(endpoint)) return false;
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && SERVICES.some(s => s.test(u.hostname));
}

/** One message for one device. `fixed`: the salt and the one-time key of the standard's own example, for the test. */
export function encrypt(text: string, device: Pick<Device, 'p256dh' | 'auth'>, fixed?: { salt: Uint8Array; once: Uint8Array }): Buffer {
    const salt = fixed?.salt ?? randomBytes(16), theirs = Buffer.from(device.p256dh, 'base64url'), once = createECDH(CURVE);
    if (fixed) once.setPrivateKey(fixed.once); else once.generateKeys();
    const ours = once.getPublicKey(), derive = (from: Uint8Array, by: Uint8Array, info: Uint8Array, size: number) => Buffer.from(hkdfSync('sha256', from, by, info, size));
    const secret = derive(once.computeSecret(theirs), Buffer.from(device.auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32);
    const cipher = createCipheriv('aes-128-gcm', derive(secret, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), derive(secret, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    // One record: its size (4096), the length of our one-time key, the key, and the text with the mark that ends the last record.
    return Buffer.concat([salt, Buffer.from([0, 0, 0x10, 0, ours.length]), ours, cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
}

/** How a push service could reach whoever sends: FinGence's own address, and nobody's email. */
const contact = () => `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'fingence-financeintelligence.vercel.app'}`;
export function signedBy(key: PushKey, endpoint: string, now = Date.now()): string {
    const part = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 3_600, sub: contact() })}`;
    return `vapid t=${text}.${key.sign(text)}, k=${key.publicKey}`;
}

/** Undelivered until the evening, it is no longer worth a buzz. A newer one takes the place of one that still waits (`Topic`). It is the only one of
 *  the day, so a phone that saves its battery need not hold it back (`Urgency`). */
const KEEP_SECONDS = 10 * 3_600, TRIES = 3, ONE_TRY_MS = 10_000, BETWEEN_MS = 1_000;
/** The longest one message can take. */
export const SLOWEST_MS = TRIES * ONE_TRY_MS + (TRIES - 1) * BETWEEN_MS;
const pause = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
export async function push(device: Device, message: object, key: PushKey, { transport = fetch, sleep = pause }: { transport?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {}): Promise<Sent> {
    if (!knownService(device.endpoint)) return 'GONE';
    let body: Buffer<ArrayBuffer>;
    // Keys that are no keys: the device can never be reached with them.
    try { body = Buffer.from(encrypt(JSON.stringify(message), device)); } catch { return 'GONE'; }
    for (let left = TRIES - 1; ; left--) {
        const r = await transport(device.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(ONE_TRY_MS), body, headers: { Authorization: signedBy(key, device.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(KEEP_SECONDS), Urgency: 'high', Topic: 'fingence' } }).catch(() => null);
        if (r?.ok) return 'SENT';
        if (r?.status === 404 || r?.status === 410) return 'GONE';
        // A refusal stays one; a service that is busy or out of reach is asked twice more.
        if (!left || (r && r.status !== 429 && r.status < 500)) { console.error(JSON.stringify({ event: 'NOTICE_NOT_SENT', service: new URL(device.endpoint).hostname, status: r?.status ?? null })); return 'FAILED'; }
        await sleep(BETWEEN_MS);
    }
}
