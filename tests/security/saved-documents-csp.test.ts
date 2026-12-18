import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { NextRequest } from 'next/server';
import { proxy } from '../../proxy';
import { FILES_BUCKET, fileStore, objectPath } from '../../lib/server/files/store';

/**
 * Opening a saved run from History fetches its documents, and the hosted app answers with a redirect to a short-lived
 * link at Supabase Storage. The page's own policy must let the browser follow it. Local development streams the bytes
 * itself, so only a check like this one sees a policy that blocks the hosted app.
 */
const HOST = 'https://example-project.supabase.co';
const STORE = { url: HOST, key: 'sb_secret_not_real' };
const path = objectPath('00000000-0000-4000-8000-000000000001', 'a'.repeat(64), '00000000-0000-4000-8000-000000000002');
const signing = (async () => Response.json({ signedURL: `/object/sign/${FILES_BUCKET}/${path}?token=not-real` })) as unknown as typeof fetch;

const connect = (at: string) => {
    const policy = proxy(new NextRequest(`http://localhost:3000${at}`, { headers: { cookie: `fingence_session=${'a'.repeat(43)}` } })).headers.get('content-security-policy')!;
    return policy.split(';').map(d => d.trim().split(/\s+/)).find(([name]) => name === 'connect-src')!.slice(1);
};
/** How a browser matches a request to a source with a path: same origin, and under the path when it ends in a slash. */
const allows = (sources: string[], link: string) => sources.filter(s => s.startsWith('https://')).some(s => {
    const source = new URL(s), url = new URL(link);
    return source.origin === url.origin && (source.pathname === '/' || (source.pathname.endsWith('/') ? url.pathname.startsWith(source.pathname) : url.pathname === source.pathname));
});
const hosted = () => {
    vi.stubEnv('FINGENCE_WORKSPACE', '1'); vi.stubEnv('FINGENCE_INGESTION_STORE', '1');
    vi.stubEnv('SUPABASE_URL', HOST); vi.stubEnv('SUPABASE_SECRET_KEY', STORE.key);
};
afterEach(() => vi.unstubAllEnvs());

describe('the policy and the documents of a saved run', () => {
    it('lets every page fetch the link History is redirected to', async () => {
        hosted();
        const link = await fileStore(STORE, signing)!.signedUrl(path);
        expect(link).toContain('?token=');
        // The sign-in page too: moving on from it does not load a new document, so its policy stays in force.
        for (const page of ['/history', '/', '/data', '/sign-in']) expect(allows(connect(page), link!), page).toBe(true);
    });
    it('opens only those links: not the rest of that project, and no other project', () => {
        hosted();
        const sources = connect('/history');
        for (const url of [`${HOST}/rest/v1/rpc/anything`, `${HOST}/auth/v1/token`, `${HOST}/storage/v1/object/sign/another-bucket/x`, `${HOST}/storage/v1/object/${FILES_BUCKET}/x`, `https://other-project.supabase.co/storage/v1/object/sign/${FILES_BUCKET}/x`])
            expect(allows(sources, url), url).toBe(false);
        expect(sources.join(' ')).not.toMatch(/\*|sb_secret/);
    });
    it('adds nothing when documents do not come from there', () => {
        vi.stubEnv('FINGENCE_WORKSPACE', '');
        expect(connect('/history')).toEqual(["'self'", 'https://cdn.jsdelivr.net']);
        vi.stubEnv('FINGENCE_WORKSPACE', '1'); vi.stubEnv('NODE_ENV', 'development'); vi.stubEnv('VERCEL', ''); vi.stubEnv('FINGENCE_WORKSPACE_LOCAL_URL', 'http://127.0.0.1:54331');
        expect(connect('/history')).toEqual(["'self'", 'https://cdn.jsdelivr.net']);
    });
});
