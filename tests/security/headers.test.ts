import { describe, expect, it } from 'vitest';
import nextConfig from '../../next.config';

/** Every response carries the plain browser protections; the Content Security Policy is set per request elsewhere. */
async function rules() {
    expect(typeof nextConfig.headers).toBe('function');
    return nextConfig.headers!();
}
async function sent() {
    const all = await rules();
    const everything = all.find(rule => rule.source === '/:path*');
    expect(everything, 'one rule covers every path').toBeDefined();
    return Object.fromEntries(everything!.headers.map(h => [h.key.toLowerCase(), h.value]));
}

describe('security headers on every response', () => {
    it('stops file-type guessing, framing and leaking full addresses to other sites', async () => {
        const h = await sent();
        expect(h['x-content-type-options']).toBe('nosniff');
        expect(h['x-frame-options']).toBe('DENY');
        expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
        expect(h['cross-origin-opener-policy']).toBe('same-origin');
    });
    it('turns off browser features FinGence never uses, but keeps the clipboard for copying join links', async () => {
        const policy = (await sent())['permissions-policy'];
        for (const feature of ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'browsing-topics']) expect(policy).toContain(`${feature}=()`);
        expect(policy).not.toMatch(/clipboard/);
    });
    it('leaves HSTS to Vercel and the Content Security Policy to the proxy', async () => {
        const h = await sent();
        expect(h['strict-transport-security']).toBeUndefined();
        expect(h['content-security-policy']).toBeUndefined();
        expect(h['content-security-policy-report-only']).toBeUndefined();
    });
    it('is the only header rule, so no path is left out or given a weaker set', async () => {
        expect((await rules()).map(rule => rule.source)).toEqual(['/:path*']);
    });
});
