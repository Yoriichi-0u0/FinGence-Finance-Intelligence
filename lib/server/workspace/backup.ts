import 'server-only';
import { createHash } from 'node:crypto';
import { noStoreJson as json, sameOrigin } from '../ai/request';
import { objectPath } from '../files/store';
import { BACKUP_FORMAT, BACKUP_TABLES, type BackupLine } from '../../workspace/backup-format';
import { filesOf, type HistoryDeps } from './history';
import { requireRole } from './session';
import { rpc } from './store';

/**
 * Everything the workspace holds, as one file for a Superadmin to keep somewhere else: the free Supabase plan makes no
 * backups. One JSON value a line (lib/workspace/backup-format.ts): the rows of each table, then the saved documents, then
 * an ending that counts them, so a file that was cut short can be told from a whole one. No password hash, session or
 * invitation is in it. `scripts/backup-verify.mjs` restores it into an empty database on the same computer.
 */
/** `fingerprint`: of every `key` the table holds when the page is read, in order. */
type Page = { rows: Record<string, unknown>[]; next: number | null; key: string; fingerprint: string };
/** Documents read at the same time: one after another, 38 of them took a minute. */
const AT_ONCE = 6;
/** Why a backup cannot go on: the only message that may be logged. The store hands on what the database answers, so anything but a code becomes one. */
class Stopped extends Error { constructor(code: string) { super(/^[A-Z][A-Z0-9_]*$/.test(code) ? code : 'STORE_ERROR'); } }
export async function downloadBackup(request: Request, deps: HistoryDeps, now = new Date()): Promise<Response> {
    if (!deps.store) return new Response('Not found', { status: 404 });
    if (!sameOrigin(request.headers)) return json({ code: 'CROSS_ORIGIN' }, 403);
    const who = await requireRole(request.headers, 'SUPERADMIN', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    const tokenHash = who.tokenHash, page = (table: string, offset: number) => rpc<Page>('fingence_workspace_backup', { p_token_hash: tokenHash, p_table: table, p_offset: offset }, deps.store, deps.transport);
    // The first page is read before anything is sent, so a refusal is still an answer and not half a file.
    const first = await page(BACKUP_TABLES[0], 0);
    if (!first.ok) return json({ code: first.error.startsWith('STORE_') ? 'WORKSPACE_UNAVAILABLE' : first.error }, first.error === 'FORBIDDEN' ? 403 : 503);

    async function* lines(): AsyncGenerator<BackupLine> {
        const files = filesOf(deps), counts: Record<string, number> = {}, stored: { organization_id: string; sha256: string; object_key: string }[] = [];
        yield { backup: BACKUP_FORMAT, at: now.toISOString() };
        for (const table of BACKUP_TABLES) {
            const keys: unknown[] = []; counts[table] = 0;
            for (let offset: number | null = 0; offset !== null;) {
                const got: typeof first = table === BACKUP_TABLES[0] && offset === 0 ? first : await page(table, offset);
                if (!got.ok) throw new Stopped(got.error);
                for (const row of got.value.rows) { counts[table]++; keys.push(row[got.value.key]); yield { table, row }; if (table === 'saved_files') stored.push(row as typeof stored[number]); }
                offset = got.value.next;
                // Rows written meanwhile come last and are read too. Any other change can hide a row between two pages: no ending, and the person tries again.
                if (offset === null && createHash('md5').update(keys.join(',')).digest('hex') !== got.value.fingerprint) throw new Stopped('CHANGED_WHILE_READ');
            }
        }
        let documents = 0;
        for (let i = 0; i < stored.length; i += AT_ONCE) {
            const group = stored.slice(i, i + AT_ONCE), read = await Promise.all(group.map(f => files?.read(objectPath(f.organization_id, f.sha256, f.object_key)) ?? null));
            for (const [n, bytes] of read.entries()) {
                if (!bytes) throw new Stopped('DOCUMENT_UNREADABLE');
                documents++; yield { document: group[n].sha256, base64: Buffer.from(bytes).toString('base64') };
            }
        }
        const done = await rpc('fingence_workspace_backup_done', { p_token_hash: tokenHash }, deps.store, deps.transport);
        if (!done.ok) throw new Stopped(done.error);
        yield { end: { ...counts, documents } };
    }
    const encoder = new TextEncoder(), from = lines();
    const body = new ReadableStream<Uint8Array>({
        // An error ends the stream with no ending line, which the browser reports and the check refuses.
        async pull(controller) {
            try { const { done, value } = await from.next(); if (done) controller.close(); else controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`)); }
            catch (error) {
                // Half a file is on its way, so the browser learns only that it broke. The log keeps the reason: our own code, or the kind of any other error.
                console.error('Backup stopped:', error instanceof Stopped ? error.message : error instanceof Error ? error.name : 'UNKNOWN');
                throw error;
            }
        },
        async cancel() { await from.return(undefined); },
    });
    return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="fingence-backup-${now.toISOString().slice(0, 10)}.ndjson"` } });
}
