import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { runPayload } from '../../lib/document-ingestion/run-payload';
import { savedRunPayload } from '../../lib/history/saved-run';
import { memoryFiles } from '../../lib/server/files/store';
import { saveRun } from '../../lib/server/history/save';
import * as h from '../../lib/server/workspace/handlers';
import * as history from '../../lib/server/workspace/history';
import { changeWork, listWork } from '../../lib/server/workspace/work';
import { newSecret, secretHash, type Store } from '../../lib/server/workspace/store';
import { rpcTransport, workspaceDatabase } from './db';
import { choices, workCounts, type Work } from '../../lib/workspace/work';

/**
 * Who is handling which open item, end to end against the real migrations: one person at a time, everyone sees it, only its
 * holder or an Admin moves it, and it goes when the last run of those documents goes.
 */
const ORIGIN = 'http://localhost:3000', store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' }, files = memoryFiles();
const ITEM = 'bank:BANK-0001';
let db: PGlite, transport: typeof fetch, superadmin: string, admin: string, ana: string, ben: string, processingId: string, organization: string;
const post = (path: string, body: unknown, cookie?: string, origin = ORIGIN) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { host: 'localhost:3000', origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const deps = () => ({ store, transport, attempts: async () => true });
const redeem = async (code: string) => (await h.join(post('/api/workspace/join', { code, password: 'correct horse battery' }), deps())).headers.get('set-cookie')!.split(';')[0];
const invite = async (by: string, email: string, role: string) => (await (await h.teamChange(post('/api/workspace/team', { action: 'invite', email, role }, by), deps())).json()).code as string;
type Row = { processingId: string; item: string; state: string; by: string | null; mine: boolean; gone: boolean; note: string | null; at: string };
const change = async (who: string, action: string, more: object = {}) => { const r = await changeWork(post('/api/workspace/work', { processingId, item: ITEM, action, ...more }, who), deps()), b = await r.json(); return { status: r.status, code: b.code as string | undefined, rows: (b.work ?? []) as Row[] }; };
const seen = async (who: string) => (await (await listWork(new Request(`${ORIGIN}/api/workspace/work`, { headers: { host: 'localhost:3000', cookie: who } }), deps())).json()).work as Row[];

async function saveMarch(email: string) {
    const documents: DocumentInput[] = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv'].map(name => ({ name, bytes: new Uint8Array(readFileSync(join('public/demo', name))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }));
    const c = await processDocuments(documents), member = (await db.query<{ id: string }>('select id::text from fingence_workspace.members where email = $1', [email])).rows[0].id;
    const saved = await saveRun(organization, member, await savedRunPayload(c, documents, { interpretations: {} }, '2026-12-20T03:00:00.000Z'), documents, { store, transport, files });
    if ('error' in saved) throw Error(saved.error);
    processingId = c.processingId;
    return saved.id;
}
beforeAll(async () => {
    db = await workspaceDatabase(); transport = rpcTransport(db);
    const code = newSecret();
    await db.query('select public.fingence_workspace_bootstrap($1, $2, $3)', ['SAIC', 'super@example.invalid', secretHash(code)]);
    superadmin = await redeem(code); admin = await redeem(await invite(superadmin, 'admin@example.invalid', 'ADMIN'));
    ana = await redeem(await invite(admin, 'ana@example.invalid', 'FINANCE')); ben = await redeem(await invite(admin, 'ben@example.invalid', 'FINANCE'));
    organization = (await db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id;
    await saveMarch('ana@example.invalid');
}, 60_000);
beforeEach(async () => { await db.query('delete from fingence_workspace.item_work'); });

describe('who is handling an open item', () => {
    it('one person takes it, and the whole team sees who', async () => {
        const took = await change(ana, 'TAKE');
        expect(took).toMatchObject({ status: 200, rows: [{ processingId, item: ITEM, state: 'TAKEN', by: 'ana@example.invalid', mine: true, gone: false, note: null }] });
        for (const who of [ben, admin, superadmin]) expect(await seen(who)).toMatchObject([{ item: ITEM, state: 'TAKEN', by: 'ana@example.invalid', mine: false }]);
    });
    it('a teammate cannot take, finish or give back what someone else has', async () => {
        await change(ana, 'TAKE');
        for (const [action, more] of [['TAKE', {}], ['DONE', { note: 'It was the March rent.' }], ['GIVE_BACK', {}], ['TAKE_OVER', {}]] as const) expect(await change(ben, action, more), action).toMatchObject({ status: 409, code: 'HELD_BY_ANOTHER' });
        expect(await seen(ben)).toMatchObject([{ state: 'TAKEN', by: 'ana@example.invalid' }]);
    });
    it('taking the same item twice, or at the same moment, leaves it with one person', async () => {
        const [a, b] = await Promise.all([change(ana, 'TAKE'), change(ben, 'TAKE')]);
        expect([a.status, b.status].sort()).toEqual([200, 409]); expect(await seen(admin)).toHaveLength(1);
        const holder = a.status === 200 ? ana : ben;
        expect((await change(holder, 'TAKE')).status).toBe(200); expect(await seen(admin)).toHaveLength(1);
    });
    it('done needs a note that says what was found, and everyone reads it', async () => {
        await change(ana, 'TAKE');
        for (const more of [{}, { note: '   ' }, { note: 'x'.repeat(301) }]) expect((await change(ana, 'DONE', more)).status).toBe(400);
        expect(await change(ana, 'DONE', { note: '  It was the March rent.  ' })).toMatchObject({ status: 200, rows: [{ state: 'DONE', note: 'It was the March rent.' }] });
        expect(await seen(ben)).toMatchObject([{ state: 'DONE', by: 'ana@example.invalid', note: 'It was the March rent.' }]);
        expect(await change(ben, 'TAKE')).toMatchObject({ status: 409, code: 'ALREADY_DONE' });
    });
    it('only who finished it, or an Admin, opens it again, and it goes back to that person with its note', async () => {
        await change(ana, 'DONE', { note: 'It was the March rent.' });
        expect(await change(ben, 'REOPEN')).toMatchObject({ status: 409, code: 'HELD_BY_ANOTHER' });
        expect(await change(admin, 'REOPEN')).toMatchObject({ status: 200, rows: [{ state: 'TAKEN', by: 'ana@example.invalid', mine: false, note: 'It was the March rent.' }] });
        expect(await change(admin, 'REOPEN')).toMatchObject({ status: 409, code: 'NOT_DONE' });
    });
    it('the note of the one who finished it never stands under the next person\'s name', async () => {
        const opened = async () => { await db.query('delete from fingence_workspace.item_work'); await change(ana, 'DONE', { note: 'It was the March rent.' }); await change(admin, 'REOPEN'); };
        await opened();
        expect(await change(admin, 'TAKE_OVER')).toMatchObject({ status: 200, rows: [{ state: 'TAKEN', by: 'admin@example.invalid', note: null }] });
        // Someone else who takes it once its holder has no access starts without the note as well.
        await opened(); await db.query("update fingence_workspace.members set active = false where email = 'ana@example.invalid'");
        try { expect(await change(ben, 'TAKE')).toMatchObject({ status: 200, rows: [{ state: 'TAKEN', by: 'ben@example.invalid', note: null }] }); }
        finally { await db.query("update fingence_workspace.members set active = true where email = 'ana@example.invalid'"); }
        // The person who wrote it keeps it, to change or to save again.
        await opened();
        expect(await change(ana, 'TAKE')).toMatchObject({ status: 200, rows: [{ by: 'ana@example.invalid', note: 'It was the March rent.' }] });
        expect(await change(ana, 'DONE', { note: 'It was the April rent.' })).toMatchObject({ status: 200, rows: [{ state: 'DONE', note: 'It was the April rent.' }] });
    });
    it('giving it back frees it, and an Admin can take over or free a teammate\'s', async () => {
        await change(ana, 'TAKE');
        expect(await change(ana, 'GIVE_BACK')).toMatchObject({ status: 200, rows: [] });
        await change(ben, 'TAKE');
        expect(await change(admin, 'TAKE')).toMatchObject({ status: 409, code: 'HELD_BY_ANOTHER' });
        expect(await change(admin, 'TAKE_OVER')).toMatchObject({ status: 200, rows: [{ by: 'admin@example.invalid', mine: true }] });
        await change(admin, 'GIVE_BACK'); await change(ben, 'TAKE');
        expect(await change(admin, 'GIVE_BACK')).toMatchObject({ status: 200, rows: [] });
    });
    it('giving back what nobody has changes nothing and leaves no trace in the audit trail', async () => {
        await db.query("delete from fingence_workspace.audit where action like 'item.%'");
        expect(await change(ana, 'GIVE_BACK')).toMatchObject({ status: 200, rows: [] });
        expect((await db.query("select 1 from fingence_workspace.audit where action like 'item.%'")).rows).toEqual([]);
    });
    it('what someone without access still holds can be taken by anyone', async () => {
        const gone = await redeem(await invite(admin, 'gone@example.invalid', 'FINANCE'));
        await change(gone, 'TAKE');
        await db.query("update fingence_workspace.members set active = false where email = 'gone@example.invalid'");
        expect(await seen(ben)).toMatchObject([{ by: 'gone@example.invalid', gone: true }]);
        expect((await change(gone, 'GIVE_BACK')).status).toBe(401);
        expect(await change(ben, 'TAKE')).toMatchObject({ status: 200, rows: [{ by: 'ben@example.invalid', gone: false }] });
    });
    it('taking over what nobody has is a plain take, for anyone, and is written down as one', async () => {
        await db.query("delete from fingence_workspace.audit where action like 'item.%'");
        expect(await change(ana, 'TAKE_OVER')).toMatchObject({ status: 200, rows: [{ by: 'ana@example.invalid' }] });
        expect((await db.query("select action from fingence_workspace.audit where action like 'item.%'")).rows).toEqual([{ action: 'item.take' }]);
    });
    it('writes to the audit trail who did what to which item, never the note', async () => {
        await db.query("delete from fingence_workspace.audit where action like 'item.%'");
        await change(ana, 'TAKE'); await change(ana, 'DONE', { note: 'A private remark' }); await change(ben, 'TAKE');
        const { rows } = await db.query<{ action: string; detail: object }>("select action, detail from fingence_workspace.audit where action like 'item.%' order by id");
        expect(rows).toEqual([{ action: 'item.take', detail: { processingId, item: ITEM } }, { action: 'item.done', detail: { processingId, item: ITEM } }]);
    });
});

describe('what it refuses', () => {
    it('someone signed out, another site, an unknown run and a body it does not know', async () => {
        expect((await changeWork(post('/x', { processingId, item: ITEM, action: 'TAKE' }), deps())).status).toBe(401);
        expect((await listWork(new Request(`${ORIGIN}/x`), deps())).status).toBe(401);
        // Who is asking comes before what they sent.
        for (const sent of [{}, { processingId, item: ITEM, action: 'DONE', note: 'x'.repeat(5_000) }]) expect((await changeWork(post('/x', sent), deps())).status).toBe(401);
        expect((await changeWork(post('/x', { processingId, item: ITEM, action: 'TAKE' }, ana, 'https://elsewhere.example'), deps())).status).toBe(403);
        expect(await change(ana, 'TAKE', { processingId: 'a'.repeat(24) })).toMatchObject({ status: 404, code: 'NOT_FOUND' });
        for (const more of [{ item: 'cash:1' }, { item: `bank:${'x'.repeat(81)}` }, { amount: '1.00' }]) expect((await change(ana, 'TAKE', more)).status).toBe(400);
        expect((await change(ana, 'APPROVE')).status).toBe(400);
        expect(await seen(ana)).toEqual([]);
    });
    it('a record that the run does not have, where its records are stored', async () => {
        const documents: DocumentInput[] = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv'].map(name => ({ name, bytes: new Uint8Array(readFileSync(join('public/demo', name))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }));
        expect((await h.recordRun(post('/api/ingestion/runs', runPayload(await processDocuments(documents)), ana), deps())).status).toBe(201);
        for (const item of ['bank:FAKE', 'books:FAKE', 'books:BANK-DEMO-0025', 'bank:GL-DEMO-0026']) expect(await change(ana, 'TAKE', { item }), item).toMatchObject({ status: 404, code: 'NOT_FOUND' });
        for (const item of ['bank:BANK-DEMO-0025', 'books:GL-DEMO-0026']) expect((await change(ana, 'TAKE', { item })).status, item).toBe(200);
        await db.query('delete from fingence_ingestion.runs');
    });
    it('more items than a run could ever leave open', async () => {
        await db.query(`insert into fingence_workspace.item_work (organization_id, processing_id, item, state) select $1::uuid, $2, 'bank:made-up-' || n, 'TAKEN' from generate_series(1, 500) n`, [organization, processingId]);
        expect(await change(ana, 'TAKE')).toMatchObject({ status: 429, code: 'TOO_MANY_ITEMS' });
        await db.query("delete from fingence_workspace.item_work where item = 'bank:made-up-1'");
        expect((await change(ana, 'TAKE')).status).toBe(200); expect((await change(ana, 'GIVE_BACK')).status).toBe(200);
    });
    it('callers other than the server, and reading the tables directly', async () => {
        for (const fn of ['fingence_workspace_work(text)', 'fingence_workspace_change_work(text, text, text, text, text)', 'fingence_workspace_save_finding(uuid, uuid, text, text, jsonb, timestamptz)', 'fingence_workspace_finding(text, uuid, text)', 'fingence_workspace_backup(text, text, int)'])
            expect((await db.query(`select has_function_privilege('anon', 'public.${fn}', 'execute') a, has_function_privilege('authenticated', 'public.${fn}', 'execute') b, has_function_privilege('service_role', 'public.${fn}', 'execute') c`)).rows[0], fn).toEqual({ a: false, b: false, c: true });
        for (const t of ['item_work', 'fin_findings']) {
            expect((await db.query(`select has_table_privilege('authenticated', 'fingence_workspace.${t}', 'select') s, relrowsecurity r, relforcerowsecurity f from pg_class where oid = 'fingence_workspace.${t}'::regclass`)).rows[0]).toEqual({ s: false, r: true, f: true });
        }
    });
});

describe('when the runs are deleted', () => {
    it('it stays while another run of the same documents is there, and goes with the last one', async () => {
        const second = await saveMarch('ben@example.invalid');
        await change(ana, 'TAKE');
        const gone = async (id: string) => (await history.deleteSaved(new Request(`${ORIGIN}/x`, { method: 'DELETE', headers: { host: 'localhost:3000', origin: ORIGIN, cookie: admin } }), id, { store, transport, files })).status;
        expect(await gone(second)).toBe(200); expect(await seen(ana)).toHaveLength(1);
        for (const { id } of (await db.query<{ id: string }>('select id::text from fingence_workspace.saved_runs')).rows) await gone(id);
        expect(await seen(ana)).toEqual([]);
        await saveMarch('ana@example.invalid');
    });
});

describe('the buttons a person is offered', () => {
    const work = (more: Partial<Work>): Work => ({ processingId, item: ITEM, state: 'TAKEN', by: 'ana@example.invalid', mine: false, gone: false, note: null, at: '2026-12-20T00:00:00Z', ...more });
    it('are the ones the database accepts from them', async () => {
        const people = [[ana, false, 'ana@example.invalid'], [ben, false, 'ben@example.invalid'], [admin, true, 'admin@example.invalid']] as const, all = ['TAKE', 'TAKE_OVER', 'GIVE_BACK', 'DONE', 'REOPEN'] as const;
        for (const start of ['FREE', 'TAKEN', 'DONE'] as const) for (const [who, isAdmin, email] of people) for (const action of all) {
            await db.query('delete from fingence_workspace.item_work');
            if (start !== 'FREE') await change(ana, start === 'DONE' ? 'DONE' : 'TAKE', start === 'DONE' ? { note: 'Found.' } : {});
            const now = (await seen(who))[0] as Work | undefined, offered = choices(now, isAdmin).includes(action);
            const r = await change(who, action, action === 'DONE' ? { note: 'Found.' } : {});
            if (offered) expect(r.status, `${email} ${action} when ${start}`).toBe(200);
        }
    }, 30_000);
    it('never offer a Finance user a step on a teammate\'s item, unless its holder has no access any more', () => {
        expect(choices(work({}), false)).toEqual([]); expect(choices(work({ state: 'DONE', note: 'x' }), false)).toEqual([]);
        expect(choices(work({ gone: true }), false)).toEqual(['TAKE']);
    });
    it('count what is in hand and what is finished for one set of documents only', () => {
        expect(workCounts([work({}), work({ item: 'bank:2', state: 'DONE', note: 'x' }), work({ processingId: 'b'.repeat(24) })], processingId)).toEqual({ taken: 1, done: 1 });
    });
});
