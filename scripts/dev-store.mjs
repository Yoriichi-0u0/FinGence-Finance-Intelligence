#!/usr/bin/env node
/**
 * Local FinGence store for development: the same Supabase migrations (ingestion layer, server processing, sign-in and roles) in PGlite,
 * persisted under .local/dev/processing-store (git-ignored), behind a PostgREST-shaped RPC endpoint on 127.0.0.1 only.
 *
 *   node scripts/dev-store.mjs            # listens on 127.0.0.1:54329
 *   FINGENCE_PROCESSING_JOBS=1 FINGENCE_PROCESSING_LOCAL_URL=http://127.0.0.1:54329 pnpm dev
 *
 * Nothing leaves this machine, and no hosted database or sign-in is involved. Delete the folder to start empty.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const port = Number(process.env.FINGENCE_DEV_STORE_PORT ?? 54329);
const dir = process.env.FINGENCE_DEV_STORE_DIR ?? '.local/dev/processing-store';
const fresh = !existsSync(dir);
mkdirSync(dirname(dir), { recursive: true });
const db = new PGlite(dir);
if (fresh) {
    await db.exec('create role anon; create role authenticated; create role service_role;');
    await db.exec(readFileSync('supabase/sql/ingestion-layer-v1.sql', 'utf8'));
    await db.exec(readFileSync('supabase/sql/processing-jobs-v1.sql', 'utf8'));
    // Sign-in and roles (SAIC only), for FINGENCE_WORKSPACE=1 with FINGENCE_WORKSPACE_LOCAL_URL pointing here.
    await db.exec(readFileSync('supabase/sql/workspace-v1.sql', 'utf8'));
    await db.exec(readFileSync('supabase/sql/workspace-v2-saic.sql', 'utf8'));
}
// The Technical log (v3) is written to be re-runnable, so an existing local store picks it up too.
await db.exec(readFileSync('supabase/sql/workspace-v3-log.sql', 'utf8'));
// So are member preferences (v4).
await db.exec(readFileSync('supabase/sql/workspace-v4-preferences.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v5-dashboard-cards.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v6-saved-runs.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v7-password.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v8-uat.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v9-assistant.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v10-assistant-controls.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v11-hardening.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v12-operations.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v13-team.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v14-team-memory.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v15-password-reset.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v16-monthly-files.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v17-fin-told.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v18-fin-answers.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v19-fin-work.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v20-inbox.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v21-notices.sql', 'utf8'));
await db.exec(readFileSync('supabase/sql/workspace-v22-comments.sql', 'utf8'));
// One statement at a time, like a single database connection.
let queue = Promise.resolve();
const serial = work => (queue = queue.then(work, work));

// Retention without user activity: fail stopped jobs and delete scan readings older than 15 minutes, every minute.
setInterval(() => serial(() => db.query('select public.fingence_processing_reap_all()').catch(() => undefined)), 60_000).unref();

/**
 * Only the FinGence server on this machine may call the store. A web page in a browser can reach loopback addresses,
 * so a request that looks like it came from a browser is refused: an Origin, Referer or Sec-Fetch-Site header, any content
 * type but JSON (a JSON body forces a CORS preflight, which this store never answers), or a Host other than this
 * loopback address (DNS rebinding).
 */
function fromBrowser(req) {
    const h = req.headers;
    // Node's fetch sends Sec-Fetch-Mode but never Sec-Fetch-Site, Origin or Referer; browsers send Sec-Fetch-Site on every request.
    return !!(h.origin || h['sec-fetch-site'] || h.referer)
        || !(h['content-type'] ?? '').startsWith('application/json')
        || ![`127.0.0.1:${port}`, `localhost:${port}`].includes(h.host ?? '');
}

createServer((req, res) => {
    if (fromBrowser(req)) { res.writeHead(403).end(); return; }
    const fn = req.method === 'POST' ? req.url?.match(/^\/rest\/v1\/rpc\/(fingence_(?:processing|ingestion|workspace)_[a-z_]+)$/)?.[1] : null;
    if (!fn) { res.writeHead(404).end(); return; }
    const chunks = [];
    let size = 0;
    req.on('data', c => { size += c.length; if (size > 16_000_000) req.destroy(); else chunks.push(c); });
    req.on('end', () => serial(async () => {
        try {
            const args = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'), names = Object.keys(args);
            const sql = `select to_jsonb(public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')})) as result`;
            const { rows } = await db.query(sql, names.map(n => (args[n] !== null && typeof args[n] === 'object' ? JSON.stringify(args[n]) : args[n])));
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(rows[0]?.result ?? null));
        } catch (error) {
            res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message: String(error?.message ?? error).slice(0, 300) }));
        }
    }));
}).listen(port, '127.0.0.1', () => console.log(`FinGence local store on http://127.0.0.1:${port} (${fresh ? 'new' : 'existing'} data in ${dir})`));
