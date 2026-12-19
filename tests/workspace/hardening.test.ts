import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { runPayload } from '../../lib/document-ingestion/run-payload';
import { savedRunPayload } from '../../lib/history/saved-run';
import { memoryFiles } from '../../lib/server/files/store';
import * as h from '../../lib/server/workspace/handlers';
import { loadSavedRun, saveBrowserRun } from '../../lib/server/workspace/history';
import { attemptAllowed } from '../../lib/server/workspace/session';
import { newSecret, secretHash, type Store } from '../../lib/server/workspace/store';
import { proxy } from '../../proxy';
import { rpcTransport, workspaceDatabase } from './db';

/** What a signed-in member, or someone who only knows an email address, must not be able to do to others. */
const ORIGIN = 'http://localhost:3000', store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' }, files = memoryFiles();
let db: PGlite, deps: h.Deps, finance: string, documents: DocumentInput[];
const head = (cookie?: string) => ({ host: 'localhost:3000', origin: ORIGIN, ...(cookie ? { cookie } : {}) });
const post = (path: string, cookie: string | undefined, body: unknown) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { ...head(cookie), 'content-type': 'application/json' }, body: JSON.stringify(body) });
beforeAll(async () => {
    db = await workspaceDatabase(); deps = { store, transport: rpcTransport(db), attempts: async () => true };
    const code = newSecret(); await db.query('select public.fingence_workspace_bootstrap($1, $2, $3)', ['SAIC', 'super@example.invalid', secretHash(code)]);
    finance = (await h.join(post('/api/workspace/join', undefined, { code, password: 'correct horse battery' }), deps)).headers.get('set-cookie')!.split(';')[0];
    documents = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv'].map(name => ({ name, bytes: new Uint8Array(readFileSync(join('public/demo', name))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }));
}, 60_000);
afterEach(() => vi.unstubAllEnvs());

describe('signing in', () => {
    const from = (ip: string) => new Headers({ 'x-forwarded-for': ip }), HOUR = 3_600_000;
    /** `n` tries from one address, spread so that the ten-a-minute limit never applies. */
    const tries = async (ip: string, email: string, n: number, start: number) => { let allowed = 0; for (let i = 0; i < n; i++) if (await attemptAllowed(from(ip), email, start + Math.floor(i / 10) * 60_000)) allowed++; return allowed; };
    it('someone else guessing from their own address cannot lock a person out of their account', async () => {
        const start = 1_000 * HOUR, victim = 'victim@example.invalid';
        expect(await tries('203.0.113.9', victim, 200, start)).toBe(30);
        expect(await attemptAllowed(from('198.51.100.7'), victim, start + 30 * 60_000)).toBe(true);
    });
    it('guessing one account from many addresses still stops', async () => {
        const start = 2_000 * HOUR; let allowed = 0;
        for (let n = 1; n <= 40; n++) allowed += await tries(`192.0.2.${n}`, 'target@example.invalid', 30, start);
        expect(allowed).toBe(300);
    });
    it('ten a minute from one address, whatever the email', async () => {
        const start = 3_000 * HOUR; let allowed = 0;
        for (let i = 0; i < 25; i++) if (await attemptAllowed(from('203.0.113.50'), `p${i}@example.invalid`, start)) allowed++;
        expect(allowed).toBe(10);
    });
});

describe('a run saved from a browser', () => {
    const save = async (edit: (run: Awaited<ReturnType<typeof savedRunPayload>>) => object) => {
        const form = new FormData(); form.set('run', JSON.stringify(edit(await savedRunPayload(await processDocuments(documents), documents, { interpretations: {} }, '2026-12-19T03:00:00.000Z'))));
        for (const d of documents) form.append('file', new Blob([d.bytes.slice()]), d.name);
        return saveBrowserRun(new Request(`${ORIGIN}/api/workspace/history`, { method: 'POST', headers: head(finance), body: form }), { store, transport: deps.transport, files });
    };
    it('cannot carry readings that claim to come from a server job', async () => {
        const job = { id: '11111111-1111-4111-8111-111111111111', processingId: 'a'.repeat(64) };
        for (const bundle of [{ interpretations: {}, job }, { interpretations: {}, extractions: {} }, { interpretations: {}, job, extractions: { ['b'.repeat(64)]: { base64: '', source: { kind: 'PDF_TEXT' } } } }])
            expect((await save(run => ({ ...run, bundle }))).status).toBe(400);
        expect((await save(run => run)).status).toBe(201);
    });
    it('is stored under the size and type its files really have, not the ones the browser states', async () => {
        const saved = await save(run => ({ ...run, documents: run.documents.map(d => ({ ...d, bytes: 1, contentType: 'text/html' })) }));
        const { id } = await saved.json() as { id: string }, run = await loadSavedRun(new Headers(head(finance)), id, { store, transport: deps.transport, files });
        if (!run.ok) throw Error(run.code);
        expect((run.run.documents as unknown as { bytes: number; contentType: string }[]).map(d => [d.bytes, d.contentType])).toEqual(documents.map(d => [d.bytes.byteLength, 'text/csv']));
    });
});

describe('recording runs', () => {
    it('stops at a limit for each person, so nobody can fill the database in a loop', async () => {
        const body = runPayload(await processDocuments(documents)), statuses: number[] = [];
        for (let i = 0; i < 62; i++) statuses.push((await h.recordRun(post('/api/ingestion/runs', finance, body), deps)).status);
        expect(statuses.slice(0, 60).every(s => s === 201)).toBe(true);
        expect(statuses.slice(60)).toEqual([429, 429]);
    }, 60_000);
    it('the same for jobs on the server, which record their own runs', async () => {
        for (const [k, v] of Object.entries({ FINGENCE_WORKSPACE: '1', FINGENCE_INGESTION_STORE: '1', FINGENCE_PROCESSING_JOBS: '1', SUPABASE_URL: store.url, SUPABASE_SECRET_KEY: store.key })) vi.stubEnv(k, v);
        vi.stubGlobal('fetch', deps.transport);
        try {
            const { POST } = await import('../../app/api/processing/jobs/route'), statuses: number[] = [];
            // An empty form is refused as one, until the limit answers first.
            for (let i = 0; i < 62; i++) statuses.push((await POST(new Request(`${ORIGIN}/api/processing/jobs`, { method: 'POST', headers: head(finance), body: new FormData() }))).status);
            expect(new Set(statuses.slice(0, 60))).toEqual(new Set([400])); expect(statuses.slice(60)).toEqual([429, 429]);
        } finally { vi.unstubAllGlobals(); }
    });
    it('says that recording is unavailable, not that there were too many runs, when nothing can count them', async () => {
        vi.stubEnv('NODE_ENV', 'production'); vi.stubEnv('VERCEL', '1'); for (const k of ['FINGENCE_AI_BUDGET_REST_URL', 'UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL']) vi.stubEnv(k, '');
        const r = await h.recordRun(post('/api/ingestion/runs', finance, runPayload(await processDocuments(documents))), deps);
        expect([r.status, await r.json()]).toEqual([503, { code: 'WORKSPACE_UNAVAILABLE' }]);
    });
});

describe('a hosted app whose sign-in is switched on but not set up', () => {
    it('closes instead of opening to everyone', async () => {
        vi.stubEnv('VERCEL', '1'); vi.stubEnv('FINGENCE_WORKSPACE', '1'); vi.stubEnv('FINGENCE_INGESTION_STORE', '1'); vi.stubEnv('SUPABASE_URL', 'not an address'); vi.stubEnv('SUPABASE_SECRET_KEY', '');
        for (const path of ['/', '/data', '/api/ai/ask', '/sign-in']) { const r = proxy(new NextRequest(`${ORIGIN}${path}`)); expect([path, r.status]).toEqual([path, 503]); }
        // Any production build, not only on Vercel; while developing it stays open, as without sign-in.
        vi.stubEnv('VERCEL', ''); expect(proxy(new NextRequest(`${ORIGIN}/data`)).headers.get('x-middleware-next')).toBe('1');
        vi.stubEnv('NODE_ENV', 'production'); expect(proxy(new NextRequest(`${ORIGIN}/data`)).status).toBe(503);
        vi.stubEnv('FINGENCE_WORKSPACE', '');
        expect(proxy(new NextRequest(`${ORIGIN}/data`)).headers.get('x-middleware-next')).toBe('1');
    });
});
