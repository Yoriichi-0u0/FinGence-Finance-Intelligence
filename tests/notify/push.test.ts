import { createDecipheriv, createECDH, createPublicKey, hkdfSync, verify } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { morningNotice, TEST_NOTICE } from '../../lib/notify/words';
import { encrypt, knownService, push, pushKey, signedBy } from '../../lib/server/notify/push';

const raw = (s: string) => Buffer.from(s, 'base64url'), SECRET = '1f'.repeat(32), APPLE = 'https://web.push.apple.com/QOjVo-1';
/** A phone: its own key pair and the secret it shares with whoever writes to it. */
function phone() { const pair = createECDH('prime256v1'); pair.generateKeys(); const auth = raw('BTBZMqHH6r4Tts7J_aSIgg'); return { p256dh: pair.getPublicKey().toString('base64url'), auth: auth.toString('base64url'), read(sealed: Buffer) {
    const salt = sealed.subarray(0, 16), size = sealed[20], from = sealed.subarray(21, 21 + size), rest = sealed.subarray(21 + size), d = (a: Buffer, b: Buffer, i: Buffer, n: number) => Buffer.from(hkdfSync('sha256', a, b, i, n));
    const ikm = d(pair.computeSecret(from), auth, Buffer.concat([Buffer.from('WebPush: info\0'), pair.getPublicKey(), from]), 32), open = createDecipheriv('aes-128-gcm', d(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), d(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    open.setAuthTag(rest.subarray(-16)); const text = Buffer.concat([open.update(rest.subarray(0, -16)), open.final()]); expect(text.at(-1)).toBe(2); return text.subarray(0, -1).toString(); } }; }
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('a message only one device can read', () => {
    it('is written exactly as the example of the standard (RFC 8291, appendix A)', () => {
        const sealed = encrypt('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { salt: raw('DGv6ra1nlYgDCS1FRnbzlw'), once: raw('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw') });
        expect(sealed.toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
    });
    it('is never sealed the same way twice, and a phone reads it back', () => { const p = phone(), a = encrypt('ä 2 things', p), b = encrypt('ä 2 things', p); expect(a.equals(b)).toBe(false); expect([p.read(a), p.read(b)]).toEqual(['ä 2 things', 'ä 2 things']); });
});

describe('the signing key', () => {
    it('is 32 random bytes from the settings, and anything else is no key', () => {
        expect(pushKey(SECRET)!.publicKey).toMatch(/^B[A-Za-z0-9_-]{86}$/); expect(pushKey(` ${SECRET.toUpperCase()}\n`)!.publicKey).toBe(pushKey(SECRET)!.publicKey);
        for (const no of ['', 'short', SECRET.slice(1), `${SECRET}0`, 'z'.repeat(64), '0'.repeat(64), 'f'.repeat(64)]) expect(pushKey(no), no).toBeNull();
    });
    it('signs who sends, for one push service and one hour, and names no person', () => {
        vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'fingence.example'); const key = pushKey(SECRET)!, now = Date.parse('2027-01-05T00:10:00Z'), [, token, k] = signedBy(key, APPLE, now).match(/^vapid t=(.+), k=(.+)$/)!, [h, c, s] = token.split('.'), pub = raw(k);
        expect(k).toBe(key.publicKey); expect(JSON.parse(raw(h).toString())).toEqual({ typ: 'JWT', alg: 'ES256' }); expect(JSON.parse(raw(c).toString())).toEqual({ aud: 'https://web.push.apple.com', exp: now / 1000 + 3600, sub: 'https://fingence.example' });
        const asKey = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
        expect(verify('sha256', Buffer.from(`${h}.${c}`), { key: asKey, dsaEncoding: 'ieee-p1363' }, raw(s))).toBe(true);
    });
});

it('names FinGence\'s own address where Vercel names none, and no one\'s account', () => { vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', ''); const claims = JSON.parse(raw(signedBy(pushKey(SECRET)!, APPLE).split('.')[1]).toString()); expect(claims.sub).toBe('https://fingence-financeintelligence.vercel.app'); });

describe('where a message may go', () => {
    it('only to the push services of the browsers, never to an address someone made up', () => {
        for (const yes of [APPLE, 'https://fcm.googleapis.com/fcm/send/x:y', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x', 'https://jmt17.google.com/fcm/send/x']) expect(knownService(yes), yes).toBe(true);
        for (const no of ['http://web.push.apple.com/x', 'https://web.push.apple.com:8443/x', 'https://web.push.apple.com.evil.example/x', 'https://evil.example/web.push.apple.com', 'https://a@web.push.apple.com/x', 'https://127.0.0.1/x', 'https://evilpush.apple.com.', 'https://xpush.apple.com/x', 'https://mail.google.com/x', 'nothing', '']) expect(knownService(no), no).toBe(false);
    });
    const to = async (answers: (number | Error)[], device = { endpoint: APPLE, ...phone() }) => { const asked: { url: string; init: RequestInit }[] = [], transport = (async (url: string, init: RequestInit) => { asked.push({ url, init }); const a = answers.shift(); if (a instanceof Error || a === undefined) throw a ?? Error('none left'); return new Response(null, { status: a }); }) as unknown as typeof fetch; vi.spyOn(console, 'error').mockImplementation(() => undefined); return { came: await push(device, morningNotice(2), pushKey(SECRET)!, { transport, sleep: async () => undefined }), asked, device }; };
    it('goes out sealed, for ten hours, and the newest takes the place of one that waits', async () => {
        const { came, asked, device } = await to([201]); expect(came).toBe('SENT'); expect(asked).toHaveLength(1); expect(asked[0].url).toBe(APPLE);
        expect(asked[0].init.headers).toMatchObject({ TTL: '36000', Topic: 'fingence', 'Content-Encoding': 'aes128gcm' }); expect(asked[0].init.redirect).toBe('error');
        expect(JSON.parse(device.read(asked[0].init.body as Buffer))).toEqual(morningNotice(2));
    });
    it('a service that is busy is asked again, one that refuses is not, and a device that is gone is known as gone', async () => {
        expect(await to([503, Error('down'), 201])).toMatchObject({ came: 'SENT' }); const never = await to([500, 500, 500, 201]); expect([never.came, never.asked.length]).toEqual(['FAILED', 3]);
        const no = await to([403, 201]); expect([no.came, no.asked.length]).toEqual(['FAILED', 1]); for (const s of [404, 410]) expect((await to([s])).came).toBe('GONE');
        const odd = await to([201], { ...phone(), endpoint: APPLE, p256dh: 'A'.repeat(87) }); expect([odd.came, odd.asked.length]).toEqual(['GONE', 0]); const away = await to([201], { ...phone(), endpoint: 'https://evil.example/x' }); expect([away.came, away.asked.length]).toEqual(['GONE', 0]);
    });
});

describe('what it says', () => {
    it('is a number and nothing of the books', () => { expect(morningNotice(1).title).toBe('1 thing needs you'); expect(morningNotice(3).title).toBe('3 things need you'); for (const n of [morningNotice(1), morningNotice(3), TEST_NOTICE]) { expect(JSON.stringify(n)).not.toMatch(/MYR|RM|Demo|Bayu|Catering|\d[.,]\d/); expect(n.url).toBe('/inbox'); } });
});
