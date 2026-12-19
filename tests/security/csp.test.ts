import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { NextRequest } from 'next/server';
import { config, proxy } from '../../proxy';
import { contentSecurityPolicy, makeNonce, NONCE_HEADER } from '../../lib/security/csp';

/** A strict Content Security Policy: only scripts stamped with this request's nonce run, and what they load. */
const directives = (policy: string) => Object.fromEntries(policy.split(';').map(d => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
const at = (path: string, cookie?: string) => proxy(new NextRequest(`http://localhost:3000${path}`, cookie ? { headers: { cookie } } : {}));
const nonceOf = (policy: string | null) => policy?.match(/'nonce-([^']+)'/)?.[1];
const workspaceOn = () => {
    vi.stubEnv('FINGENCE_WORKSPACE', '1'); vi.stubEnv('FINGENCE_INGESTION_STORE', '1');
    vi.stubEnv('SUPABASE_URL', 'https://example-project.supabase.co'); vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_not_real');
};
afterEach(() => vi.unstubAllEnvs());

describe('the policy', () => {
    it('lets only nonce-stamped scripts (and the scripts they load) run in production', () => {
        const d = directives(contentSecurityPolicy('abc123', false));
        expect(d['script-src']).toEqual(["'self'", "'nonce-abc123'", "'strict-dynamic'", "'wasm-unsafe-eval'"]);
        expect(d['script-src']).not.toContain("'unsafe-inline'");
        expect(d['script-src']).not.toContain("'unsafe-eval'");
    });
    it('allows eval only in development, where React uses it for server error stacks', () => {
        expect(directives(contentSecurityPolicy('abc123', true))['script-src']).toContain("'unsafe-eval'");
    });
    it('allows only our own origin, plus blob workers and images: no other host', () => {
        expect(directives(contentSecurityPolicy('abc123', false))).toEqual({
            'default-src': ["'self'"],
            'script-src': ["'self'", "'nonce-abc123'", "'strict-dynamic'", "'wasm-unsafe-eval'"],
            'style-src': ["'self'", "'unsafe-inline'"],
            'img-src': ["'self'", 'blob:', 'data:'],
            'font-src': ["'self'"],
            'connect-src': ["'self'"],
            'worker-src': ["'self'", 'blob:'],
            'object-src': ["'none'"],
            'base-uri': ["'self'"],
            'form-action': ["'self'"],
            'frame-ancestors': ["'none'"],
        });
    });
    it('makes a fresh 128-bit nonce each time', () => {
        const seen = new Set(Array.from({ length: 200 }, makeNonce));
        expect(seen.size).toBe(200);
        for (const nonce of seen) expect(atob(nonce)).toHaveLength(16);
    });
});

describe('browser OCR', () => {
    it('finds every file it loads on our own origin, copied from the installed packages', async () => {
        const { ocrAssets } = await import('../../scripts/ocr-assets.mjs'), { mkdtempSync, statSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path');
        const files = ocrAssets(mkdtempSync(join(tmpdir(), 'fingence-ocr-')));
        expect(files.map(f => f.to.split('/').at(-1))).toEqual(['worker.min.js', 'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js', 'eng.traineddata.gz']);
        for (const f of files) expect(statSync(f.to).size).toBe(statSync(f.from).size);
        // Without these three paths the reader would fall back to a public host.
        expect(readFileSync('lib/interpretation/ocr.ts', 'utf8')).toMatch(/workerPath: '\/ocr\/worker\.min\.js', corePath: '\/ocr', langPath: '\/ocr'/);
    });
});

describe('the proxy sends the policy', () => {
    it('on every answer: sign-in redirect, refused API, open pages and signed-in pages', () => {
        workspaceOn();
        const answers = [at('/data'), at('/api/workspace/team'), at('/sign-in'), at('/api/workspace/sign-in'), at('/data', `fingence_session=${'a'.repeat(43)}`)];
        expect(answers.map(r => r.status)).toEqual([307, 401, 200, 200, 200]);
        for (const res of answers) expect(nonceOf(res.headers.get('content-security-policy'))).toBeTruthy();
    });
    it('with the workspace off too', () => {
        vi.stubEnv('FINGENCE_WORKSPACE', '');
        expect(nonceOf(at('/data').headers.get('content-security-policy'))).toBeTruthy();
    });
    it('hands the same nonce to the page render, and a different one to each request', () => {
        workspaceOn();
        const first = at('/sign-in'), second = at('/sign-in');
        const nonce = nonceOf(first.headers.get('content-security-policy'));
        expect(first.headers.get(`x-middleware-request-${NONCE_HEADER}`)).toBe(nonce);
        expect(nonceOf(first.headers.get('x-middleware-request-content-security-policy'))).toBe(nonce);
        expect(nonceOf(second.headers.get('content-security-policy'))).not.toBe(nonce);
    });
    it('keeps the sign-in gate on every page and API, prefetches included', () => {
        expect(config.matcher).toEqual(['/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|branding/).*)']);
    });
});

describe('in the browser, before the app starts', () => {
    it('tells Zod not to probe for eval, which the policy would report as a violation on every page', async () => {
        const g = globalThis as { __zod_globalConfig?: { jitless?: boolean } };
        delete g.__zod_globalConfig?.jitless;
        await import('../../instrumentation-client');
        expect(g.__zod_globalConfig?.jitless).toBe(true);
    });
});

describe('the root layout', () => {
    const layout = readFileSync('app/layout.tsx', 'utf8');
    it('reads the nonce for the request and stamps the theme script with it', () => {
        expect(layout).toMatch(/await headers\(\)\)\.get\(NONCE_HEADER\)/);
        expect(layout).toMatch(/<script nonce=\{nonce\} dangerouslySetInnerHTML=/);
    });
    it('has no other raw script', () => {
        expect(layout.match(/<script\b/g)).toHaveLength(1);
    });
});
