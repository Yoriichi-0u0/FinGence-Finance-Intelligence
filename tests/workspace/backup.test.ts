import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { NextRequest } from 'next/server';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { savedRunPayload } from '../../lib/history/saved-run';
import { MemoryCounterStore } from '../../lib/server/ai/budget';
import { memoryFiles } from '../../lib/server/files/store';
import { countServerError, health, recentHealth } from '../../lib/server/health';
import { saveRun } from '../../lib/server/history/save';
import { downloadBackup } from '../../lib/server/workspace/backup';
import { changeFinPause } from '../../lib/server/workspace/fin-work';
import * as h from '../../lib/server/workspace/handlers';
import { newSecret, secretHash, type Store } from '../../lib/server/workspace/store';
import { BACKUP_FORMAT, BACKUP_TABLES, wholeBackup } from '../../lib/workspace/backup-format';
import { proxy } from '../../proxy';
import { verifyBackup } from '../../scripts/backup-verify.mjs';
import { rpcTransport, workspaceDatabase } from './db';

/** A backup is only worth something if it restores, so these tests restore it. And the live check's yes or no. */
const ORIGIN = 'http://localhost:3000', store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' }, files = memoryFiles();
let db: PGlite, transport: typeof fetch, superadmin: string, admin: string, finance: string;
const post = (path: string, body: unknown, cookie?: string, origin = ORIGIN) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { host: 'localhost:3000', origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const hdeps = () => ({ store, transport, attempts: async () => true });
const redeem = async (code: string) => (await h.join(post('/api/workspace/join', { code, password: 'correct horse battery' }), hdeps())).headers.get('set-cookie')!.split(';')[0];
const invite = async (by: string, email: string, role: string) => (await (await h.teamChange(post('/api/workspace/team', { action: 'invite', email, role }, by), hdeps())).json()).code as string;
const backup = (cookie?: string, origin?: string, kept = files) => downloadBackup(post('/api/workspace/backup', {}, cookie, origin), { store, transport, files: kept }, new Date('2026-12-19T06:00:00Z'));
const whole = (text: string) => wholeBackup(new Blob([text])), verify = (text: string) => verifyBackup(text.trimEnd().split('\n'));
const lines = (text: string) => text.trimEnd().split('\n').map(l => JSON.parse(l) as Record<string, unknown>);

beforeAll(async () => {
    db = await workspaceDatabase(); transport = rpcTransport(db);
    const code = newSecret();
    await db.query('select public.fingence_workspace_bootstrap($1, $2, $3)', ['SAIC', 'super@example.invalid', secretHash(code)]);
    superadmin = await redeem(code); admin = await redeem(await invite(superadmin, 'admin@example.invalid', 'ADMIN')); finance = await redeem(await invite(admin, 'finance@example.invalid', 'FINANCE'));
    const row = async (sql: string) => (await db.query<{ id: string }>(sql)).rows[0].id, organization = await row('select id::text from fingence_workspace.organizations'), member = await row(`select id::text from fingence_workspace.members where email = 'finance@example.invalid'`);
    const documents: DocumentInput[] = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv'].map(name => ({ name, bytes: new Uint8Array(readFileSync(join('public/demo', name))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }));
    const c = await processDocuments(documents), payload = await savedRunPayload(c, documents, { interpretations: {} }, '2026-12-19T03:00:00.000Z');
    // Twelve runs of the same two documents: more than one page of runs, and each document once.
    for (let n = 0; n < 12; n++) { const saved = await saveRun(organization, member, payload, documents, { store, transport, files }); if ('error' in saved) throw Error(saved.error); }
    // The pause points back at a member, which a restore has to put in after the members.
    await h.operationsChange(post('/api/workspace/operations', { action: 'pause', reason: 'Testing' }, admin), hdeps());
    await changeFinPause(post('/api/workspace/fin', { paused: true }, finance), { store, transport });
    // The inbox, a morning over one of the saved runs, and something Fin said in it.
    await db.exec(`insert into fingence_workspace.inboxes (organization_id, company, member_id) select organization_id, 'DEMO-004', id from fingence_workspace.members where role = 'ADMIN' limit 1;
        insert into fingence_workspace.fin_mornings (organization_id, day, status, through, papers, run_id, by_itself, finished_at) select organization_id, '2027-01-05', 'FOUND', '2027-01-04', '["a.csv"]', id, true, now() from fingence_workspace.saved_runs limit 1;
        insert into fingence_workspace.fin_things (organization_id, morning_id, place, kind, key, about_day, content) select organization_id, id, 1, 'OPEN', 'open:DEMO-004:bank:1', '2027-01-04', '{"title":"x"}' from fingence_workspace.fin_mornings;
        insert into fingence_workspace.payment_comments (organization_id, business, record, title, said, member_id, run_id) select organization_id, 'DEMO-004', 'bank|2027-01-04|-1.00|payee:x|1', 'MYR 1.00 to x', 'Seen.', member_id, id from fingence_workspace.saved_runs limit 1`);
}, 60_000);

afterEach(() => { vi.restoreAllMocks(); });
describe('a backup', () => {
    it('restores completely into an empty database, with every document as it was', async () => {
        const r = await backup(superadmin), text = await r.text();
        expect([r.status, r.headers.get('content-disposition'), r.headers.get('cache-control')]).toEqual([200, 'attachment; filename="fingence-backup-2026-12-19.ndjson"', 'no-store']);
        expect(await whole(text)).toBe(true);
        expect(lines(text)[0]).toEqual({ backup: BACKUP_FORMAT, at: '2026-12-19T06:00:00.000Z' });
        const { counts } = await verify(text);
        expect(counts).toMatchObject({ organizations: 1, members: 3, saved_runs: 12, saved_files: 2, documents: 2 });
        expect(Object.keys(counts)).toEqual([...BACKUP_TABLES, 'documents']);
    }, 60_000);
    it('reads several documents at once, but never many, and keeps them in order', async () => {
        // Two documents are stored; a longer list is made by listing them again and again.
        let now = 0, most = 0; const slow = { ...files, read: async (path: string) => { now++; most = Math.max(most, now); await new Promise(r => setTimeout(r, 5)); now--; return files.read(path); } };
        const many: typeof fetch = async (url, init) => {
            const r = await transport(url, init);
            if (!String(url).endsWith('fingence_workspace_backup') || JSON.parse(String(init!.body)).p_table !== 'saved_files') return r;
            const page = await r.json() as { rows: { sha256: string }[]; fingerprint: string }, rows = Array.from({ length: 20 }, (_, i) => page.rows[i % 2]);
            return Response.json({ ...page, rows, fingerprint: createHash('md5').update(rows.map(x => x.sha256).join(',')).digest('hex') });
        };
        const text = await (await downloadBackup(post('/api/workspace/backup', {}, superadmin), { store, transport: many, files: slow })).text(), all = lines(text);
        expect(all.filter(l => l.document).map(l => l.document)).toEqual(all.filter(l => l.table === 'saved_files').map(l => (l.row as { sha256: string }).sha256));
        expect(most).toBe(6);
    });
    it('holds no password, session, invitation or reset code', async () => {
        const { id } = (await db.query<{ id: string }>("select id::text from fingence_workspace.members where role = 'FINANCE' limit 1")).rows[0];
        expect((await h.teamChange(post('/api/workspace/team', { action: 'reset-code', memberId: id }, superadmin), hdeps())).status).toBe(200);
        const text = await (await backup(superadmin)).text();
        expect(text).not.toMatch(/scrypt|password_hash|token_hash|code_hash/);
        expect(lines(text).map(l => l.table)).not.toContain('sessions');
        expect(text).not.toContain('password_resets');
    });
    it('is for a Superadmin on this site, and its download is in the audit trail', async () => {
        expect([(await backup()).status, (await backup(finance)).status, (await backup(admin)).status]).toEqual([401, 403, 403]);
        expect((await backup(superadmin, 'https://elsewhere.example')).status).toBe(403);
        const logged = async () => (await db.query<{ started: number; downloaded: number }>(`select count(*) filter (where action = 'backup.started')::int started, count(*) filter (where action = 'backup.downloaded')::int downloaded from fingence_workspace.audit`)).rows[0];
        const before = await logged();
        await (await backup(superadmin)).text();
        expect(await logged()).toEqual({ started: before.started + 1, downloaded: before.downloaded + 1 });
        // One that broke off is there as well, but never as a backup that exists.
        await (await backup(superadmin, undefined, memoryFiles())).text().catch(() => '');
        expect(await logged()).toEqual({ started: before.started + 2, downloaded: before.downloaded + 1 });
    });
    it('is not disturbed by rows written while it is read, such as sign-ins and AI calls', async () => {
        let written = 0;
        const busy: typeof fetch = async (url, init) => {
            if (String(url).endsWith('fingence_workspace_backup') && JSON.parse(String(init!.body)).p_table === 'audit') { written++; await db.query(`insert into fingence_workspace.audit (organization_id, action) select id, 'session.opened' from fingence_workspace.organizations`); }
            return transport(url, init);
        };
        const text = await (await downloadBackup(post('/api/workspace/backup', {}, superadmin), { store, transport: busy, files })).text();
        expect(written).toBeGreaterThan(0);
        expect(await whole(text)).toBe(true);
    });
    it('that was cut short, or whose rows or documents changed, is refused', async () => {
        const all = (await (await backup(superadmin)).text()).trimEnd().split('\n'), cut = all.slice(0, -1).join('\n');
        expect(await whole(cut)).toBe(false);
        await expect(verify(cut)).rejects.toThrow(/cut short/);
        const i = all.findIndex(l => l.startsWith('{"document"')), changed = [...all];
        changed[i] = JSON.stringify({ ...JSON.parse(all[i]), base64: Buffer.from('something else').toString('base64') });
        await expect(verify(changed.join('\n'))).rejects.toThrow(/not the one it was saved as/);
        const morning = JSON.parse(all.find(l => l.startsWith('{"table":"fin_mornings"'))!).row.run_id as string, without = (one: boolean) => { const run = all.findIndex(l => l.startsWith('{"table":"saved_runs"') && l.includes(morning) === one); return all.filter((_, n) => n !== run).join('\n'); };
        await expect(verify(without(false))).rejects.toThrow(/saved_runs: 11 restored, 12 expected/);
        // A run that a morning was about is missed by the morning itself.
        await expect(verify(without(true))).rejects.toThrow(/foreign key/);
        await expect(verify('{"hello":1}')).rejects.toThrow(/not a FinGence backup/);
        // An ending that leaves a table out, or names something that is no table, proves nothing.
        const ending = (change: (end: Record<string, number>) => void) => { const end = JSON.parse(all.at(-1)!).end as Record<string, number>; change(end); return [...all.slice(0, -1), JSON.stringify({ end })].join('\n'); };
        await expect(verify(ending(e => { delete e.saved_runs; }))).rejects.toThrow(/ending does not name the tables/);
        await expect(verify(ending(e => { e['members; drop table x'] = 1; }))).rejects.toThrow(/ending does not name the tables/);
    }, 60_000);
    it('from before the team-memory tables still restores, and one that names only half of them does not', async () => {
        const all = (await (await backup(superadmin)).text()).trimEnd().split('\n'), ending = (drop: string[]) => { const end = JSON.parse(all.at(-1)!).end as Record<string, number>; for (const t of drop) delete end[t]; return [...all.slice(0, -1).filter(l => !drop.some(t => l.startsWith(`{"table":"${t}"`))), JSON.stringify({ end })].join('\n'); };
        expect((await verify(ending(['item_work', 'fin_findings']))).counts).toMatchObject({ saved_runs: 12, item_work: 0, fin_findings: 0 });
        await expect(verify(ending(['item_work']))).rejects.toThrow(/ending does not name the tables/);
        // Each later version's tables on their own: a file from between v14 and v17 has the first two and not the third.
        expect((await verify(ending(['fin_told']))).counts).toMatchObject({ saved_runs: 12, fin_told: 0 });
        expect((await verify(ending(['payment_comments']))).counts).toMatchObject({ saved_runs: 12, fin_things: 1, payment_comments: 0 });
        expect((await verify(ending(['inboxes', 'fin_mornings', 'fin_things']))).counts).toMatchObject({ saved_runs: 12, inboxes: 0, fin_things: 0 });
        expect((await verify(ending(['fin_answers', 'inboxes', 'fin_mornings', 'fin_things']))).counts).toMatchObject({ saved_runs: 12, fin_answers: 0 });
        expect((await verify(ending(['item_work', 'fin_findings', 'fin_told', 'fin_answers', 'inboxes', 'fin_mornings', 'fin_things']))).counts).toMatchObject({ item_work: 0, fin_told: 0 });
    }, 60_000);
    it('logs the store\'s own code, and of any other error only its kind', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const down: typeof fetch = async (url, init) => String(url).endsWith('fingence_workspace_backup') && JSON.parse(String(init!.body)).p_table === 'members' ? new Response('', { status: 503 }) : transport(url, init);
        await (await downloadBackup(post('/api/workspace/backup', {}, superadmin), { store, transport: down, files })).text().catch(() => '');
        expect(log.mock.lastCall).toEqual(['Backup stopped:', 'STORE_HTTP_503']);
        // The store hands on what the database answers, so its words are only written down when they are a code.
        const wordy: typeof fetch = async (url, init) => String(url).endsWith('fingence_workspace_backup') && JSON.parse(String(init!.body)).p_table === 'members' ? Response.json({ error: 'Key (email)=(ana@example.invalid) already exists' }) : transport(url, init);
        await (await downloadBackup(post('/api/workspace/backup', {}, superadmin), { store, transport: wordy, files })).text().catch(() => '');
        expect(log.mock.lastCall).toEqual(['Backup stopped:', 'STORE_ERROR']);
        // Even a message that looks like a code may be a name, so it is not written down.
        for (const thrown of [new TypeError('could not read Ana\'s file'), new TypeError('ANA')]) {
            const broken = { ...files, read: async () => { throw thrown; } }; await (await backup(superadmin, undefined, broken)).text().catch(() => '');
            expect(log.mock.lastCall).toEqual(['Backup stopped:', 'TypeError']);
        }
    });
    it('has no ending when a document cannot be read, so it is never taken for a whole one', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined), r = await backup(superadmin, undefined, memoryFiles());
        expect(await whole(await r.text().catch(() => ''))).toBe(false);
        // The page can only say that the connection broke, so the server's log says why: a code, never a name or a row.
        expect(log.mock.calls).toEqual([['Backup stopped:', 'DOCUMENT_UNREADABLE']]);
    });
    it('has no ending when a run was deleted while it was read, even if a new one makes up the number', async () => {
        const meanwhile = (change: string): typeof fetch => async (url, init) => {
            const r = await transport(url, init);
            // Right after the first page of runs: the next page then starts one run too late.
            if (String(url).endsWith('fingence_workspace_backup')) { const asked = JSON.parse(String(init!.body)); if (asked.p_table === 'saved_runs' && asked.p_offset === 0) await db.exec(change); }
            return r;
        };
        const made = async (change: string) => { const r = await downloadBackup(post('/api/workspace/backup', {}, superadmin), { store, transport: meanwhile(change), files }); return whole(await r.text().catch(() => '')); };
        const columns = (await db.query<{ c: string }>(`select string_agg(quote_ident(column_name), ', ') c from information_schema.columns where table_schema = 'fingence_workspace' and table_name = 'saved_runs' and column_name not in ('id', 'created_at')`)).rows[0].c;
        const add = `insert into fingence_workspace.saved_runs (created_at, ${columns}) select clock_timestamp(), ${columns} from fingence_workspace.saved_runs order by created_at desc limit 1;`;
        const remove = 'delete from fingence_workspace.saved_runs where id = (select id from fingence_workspace.saved_runs order by created_at, id limit 1);';
        expect(await made(add)).toBe(true);
        expect(await made(remove + add)).toBe(false);
        expect(await made('select 1;')).toBe(true);
    });
});

describe('the live check', () => {
    const NOW = Date.parse('2026-12-19T06:30:00Z'), ask = (counters = new MemoryCounterStore(), t = transport) => health({ store, transport: t, counters }, NOW);
    it('says yes when all is well, in yes and no only', async () => {
        expect(await ask()).toEqual({ ok: true, database: true, counters: true, errors: true, storage: true });
    });
    it('says no for three hours after a request failed on the server', async () => {
        for (const [hoursAgo, fine] of [[0, false], [2.9, false], [4, true]] as const) {
            const counters = new MemoryCounterStore(() => NOW);
            await countServerError(counters, NOW - hoursAgo * 3_600_000);
            expect(await ask(counters), `${hoursAgo} h ago`).toMatchObject({ ok: fine, errors: fine });
        }
    });
    it('says no when the database or the counters cannot be reached, or storage is nearly full', async () => {
        const down = { durable: true, add: async () => { throw Error('down'); } } as unknown as MemoryCounterStore;
        expect(await ask(undefined, (async () => { throw Error('down'); }) as unknown as typeof fetch)).toMatchObject({ ok: false, database: false });
        expect(await ask(down)).toMatchObject({ ok: false, counters: false, errors: true });
        expect(await ask(undefined, (async () => Response.json({ storagePercent: 85 })) as unknown as typeof fetch)).toMatchObject({ ok: false, storage: false });
        await expect(countServerError(down)).resolves.toBeUndefined();
    });
    it('is worked out at most once a minute, however often anyone asks', async () => {
        let asked = 0; const work = async () => { asked++; return { ok: true, database: true, counters: true, errors: true, storage: true }; }, recent = recentHealth(work);
        await Promise.all([recent(NOW), recent(NOW), recent(NOW + 59_000)]);
        expect(asked).toBe(1);
        await recent(NOW + 60_000);
        expect(asked).toBe(2);
        // A check that breaks says no, and never repeats an error for a minute.
        expect(await recentHealth(async () => { throw Error('down'); })(NOW)).toEqual({ ok: false, database: false, counters: false, errors: false, storage: false });
    });
    it('can be asked without an account, unlike everything else', () => {
        for (const [k, v] of Object.entries({ FINGENCE_WORKSPACE: '1', FINGENCE_INGESTION_STORE: '1', SUPABASE_URL: store.url, SUPABASE_SECRET_KEY: store.key })) vi.stubEnv(k, v);
        expect(proxy(new NextRequest(`${ORIGIN}/api/health`)).headers.get('x-middleware-next')).toBe('1');
        expect(proxy(new NextRequest(`${ORIGIN}/api/workspace/backup`)).status).toBe(401);
        vi.unstubAllEnvs();
    });
});
