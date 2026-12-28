import { createECDH } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { NextRequest } from 'next/server';
import { changeDevice, noticeKey } from '../../lib/server/notify/http';
import { dailyNotices, LAST_START_MS } from '../../lib/server/notify/cron';
import { pushKey, SLOWEST_MS } from '../../lib/server/notify/push';
import * as h from '../../lib/server/workspace/handlers';
import { proxy } from '../../proxy';
import { agentWorld, post } from '../agent/world';

/** Turning notifications on, and who is told in the morning, against the real migrations. Nothing leaves: the push services are played. */
let w: Awaited<ReturnType<typeof agentWorld>>, sent: { url: string; init: RequestInit }[], answer: (url: string) => number;
beforeAll(async () => { w = await agentWorld(); }, 120_000);
const SECRET = '1f'.repeat(32), CRON = 'a-long-secret-for-the-daily-call', keys = () => { const pair = createECDH('prime256v1'); pair.generateKeys(); return { p256dh: pair.getPublicKey().toString('base64url'), auth: 'BTBZMqHH6r4Tts7J_aSIgg' }; };
const carrier = (async (url: string, init: RequestInit) => { sent.push({ url, init }); return new Response(null, { status: answer(url) }); }) as unknown as typeof fetch;
const at = (name: string) => `https://web.push.apple.com/${name}`, deps = (secret = SECRET) => ({ store: w.deps.store, transport: w.deps.transport, carrier, sleep: async () => undefined, secret });
async function device(who: string | undefined, action: string, name: string, more: object = {}, secret?: string) { const r = await changeDevice(post('/api/workspace/device', who, { action, endpoint: at(name), ...(action === 'ON' ? keys() : {}), ...more }), deps(secret)); return { status: r.status, body: await r.json().catch(() => null) }; }
async function daily(auth = `Bearer ${CRON}`, secret?: string, cron: string | undefined = CRON, now?: () => number) { const r = await dailyNotices(new Request('http://localhost:3000/api/cron/notices', { headers: { authorization: auth } }), { ...deps(secret), cron, now }); return { status: r.status, body: await r.json().catch(() => null) }; }
const told = () => sent.map(s => s.url.split('/').pop()).sort(), rows = async <T,>(sql: string) => (await w.db.query<T>(sql)).rows, member = async (name: string) => (await rows<{ id: string }>(`select id::text from fingence_workspace.members where email = '${name}@example.invalid'`))[0].id;
let day = 0;
/** A morning with this many new things. `by`: who asked Fin to look. */
async function morning(things: number, { by = null as string | null, status = things ? 'FOUND' : 'QUIET', ago = '2 hours' } = {}) {
    const [{ id }] = await rows<{ id: string }>(`insert into fingence_workspace.fin_mornings (organization_id, day, through, status, member_id, by_itself, finished_at) select id, date '2027-01-05' + ${++day}, date '2027-01-04' + ${day}, '${status}', ${by ? `'${by}'` : 'null'}, ${!by}, now() - interval '${ago}' from fingence_workspace.organizations returning id::text`);
    for (let n = 1; n <= things; n++) await w.db.query(`insert into fingence_workspace.fin_things (organization_id, morning_id, place, kind, key, content) select id, '${id}', ${n}, 'OPEN', 'open:${id}:${n}', '{"title":"MYR 5,687.61 to Kunci Demo Kitchen Works"}' from fingence_workspace.organizations`);
    return id;
}
beforeEach(async () => {
    sent = []; answer = () => 201; vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await w.db.exec(`delete from fingence_workspace.fin_devices; delete from fingence_workspace.fin_things; delete from fingence_workspace.fin_mornings; delete from fingence_workspace.inboxes; insert into fingence_workspace.inboxes (organization_id, company) select id, 'DEMO-004' from fingence_workspace.organizations;
        update fingence_workspace.organizations set fin_paused_at = null, processing_paused = false; update fingence_workspace.members set active = true; update fingence_workspace.sessions set ended_at = null, end_reason = null, expires_at = now() + interval '8 hours'`);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('turning notifications on', () => {
    it('is each person\'s own, one device at a time, and off means the row is gone', async () => {
        expect((await device(w.finance, 'ON', 'phone')).body).toEqual({ on: true, others: 0 }); expect((await device(w.finance, 'ON', 'laptop')).body).toEqual({ on: true, others: 1 }); expect((await device(w.finance, 'HERE', 'tablet')).body).toEqual({ on: false, others: 2 });
        expect((await device(w.other, 'HERE', 'phone')).body).toEqual({ on: false, others: 0 }); expect((await device(w.other, 'OFF', 'phone')).body).toEqual({ on: false, others: 0 }); expect((await device(w.finance, 'HERE', 'phone')).body).toEqual({ on: true, others: 1 });
        expect((await device(w.finance, 'OFF', 'phone')).body).toEqual({ on: false, others: 1 }); expect(await rows(`select 1 from fingence_workspace.fin_devices`)).toHaveLength(1);
    });
    it('a browser two people use belongs to whoever turned it on last', async () => { await device(w.finance, 'ON', 'shared'); await device(w.other, 'ON', 'shared'); expect((await device(w.finance, 'HERE', 'shared')).body.on).toBe(false); expect((await device(w.other, 'HERE', 'shared')).body.on).toBe(true); });
    it('ten devices a person, and the oldest go', async () => { for (let n = 0; n < 12; n++) await device(w.finance, 'ON', `d${n}`); expect((await device(w.finance, 'HERE', 'd11')).body).toEqual({ on: true, others: 9 }); expect((await device(w.finance, 'HERE', 'd0')).body.on).toBe(false); });
    it('needs a session, this site, a known push service and proper keys', async () => {
        expect((await device(undefined, 'ON', 'phone')).status).toBe(401); expect((await noticeKey(new Request('http://localhost:3000/api/workspace/device'), deps())).status).toBe(401);
        const cross = new Request('http://localhost:3000/api/workspace/device', { method: 'POST', headers: { host: 'localhost:3000', origin: 'https://evil.example', 'content-type': 'application/json', cookie: w.finance }, body: JSON.stringify({ action: 'OFF', endpoint: at('phone') }) }); expect((await changeDevice(cross, deps())).status).toBe(403);
        for (const more of [{ endpoint: 'https://evil.example/x' }, { endpoint: 'http://127.0.0.1:54331/x' }, { p256dh: 'short' }, { auth: '' }, { member: 'x' }]) expect((await device(w.finance, 'ON', 'phone', more)).status, JSON.stringify(more)).toBe(400);
        expect(await rows(`select 1 from fingence_workspace.fin_devices`)).toHaveLength(0);
    });
    it('without a signing key there is nothing to turn on, and turning off still works', async () => {
        await device(w.finance, 'ON', 'phone'); const key = async (secret?: string) => (await (await noticeKey(new Request('http://localhost:3000/api/workspace/device', { headers: { cookie: w.finance } }), deps(secret))).json()).key;
        expect(await key()).toBe(pushKey(SECRET)!.publicKey); expect(await key('')).toBeNull(); expect((await device(w.finance, 'ON', 'x', {}, '')).status).toBe(404); expect((await device(w.finance, 'OFF', 'phone', {}, '')).body.on).toBe(false);
    });
    it('a test goes to that device alone, not again within ten seconds, and one that is gone is forgotten', async () => {
        await device(w.finance, 'ON', 'phone'); await device(w.finance, 'ON', 'laptop'); expect(await device(w.finance, 'TEST', 'phone')).toMatchObject({ status: 200, body: { sent: true } }); expect(told()).toEqual(['phone']); expect((await device(w.finance, 'TEST', 'phone')).status).toBe(429); expect((await device(w.other, 'TEST', 'laptop')).status).toBe(404);
        answer = () => 410; expect((await device(w.finance, 'TEST', 'laptop')).status).toBe(404); expect((await device(w.finance, 'HERE', 'phone')).body).toEqual({ on: true, others: 0 });
    });
});

describe('the notification of the day', () => {
    it('tells everyone who turned it on, once', async () => {
        await device(w.finance, 'ON', 'phone'); await device(w.other, 'ON', 'laptop'); await morning(2); expect(await daily()).toEqual({ status: 200, body: { devices: 2, counts: { SENT: 2 } } }); expect(told()).toEqual(['laptop', 'phone']);
        sent = []; expect((await daily()).body).toEqual({ devices: 0, counts: {} }); expect(sent).toEqual([]);
    });
    it('two calls at the same moment tell once', async () => { await device(w.finance, 'ON', 'phone'); await morning(1); await Promise.all([daily(), daily()]); expect(told()).toEqual(['phone']); });
    it('says nothing after a morning without news, and nothing that nobody turned on', async () => { await morning(2); await daily(); await device(w.finance, 'ON', 'phone'); await morning(0); expect((await daily()).body.devices).toBe(0); expect(sent).toEqual([]); });
    it('counts only what still waits, and never what the person who looked has seen', async () => {
        const due = async () => (await rows<{ r: { count: number }[] }>(`select public.fingence_workspace_notices_due() r`))[0].r.map(d => d.count); await device(w.finance, 'ON', 'phone');
        const id = await morning(3); await w.db.query(`update fingence_workspace.fin_things set settled_on = '2027-01-06' where morning_id = '${id}' and place = 1`); await w.db.query(`update fingence_workspace.fin_things set not_useful_at = now() where morning_id = '${id}' and place = 2`); expect(await due()).toEqual([1]);
        await morning(2, { by: await member('finance') }); expect(await due()).toEqual([]); await morning(2, { by: await member('other') }); await morning(1); expect(await due()).toEqual([3]);
    });
    it('a find of Saturday waits for Monday, and one of last week is no news', async () => { await device(w.finance, 'ON', 'phone'); await morning(1, { ago: '2 days' }); expect((await daily()).body.devices).toBe(1); await morning(1, { ago: '5 days' }); expect((await daily()).body.devices).toBe(0); expect(JSON.parse(readFileSync('vercel.json', 'utf8')).crons).toContainEqual({ path: '/api/cron/notices', schedule: '0 0 * * 1-5' }); });
    it('is silent while the team paused Fin or processing, or turned the inbox off, and that find goes out when they go on', async () => {
        await device(w.finance, 'ON', 'phone'); await morning(1);
        for (const [stop, go] of [['organizations set fin_paused_at = now()', 'organizations set fin_paused_at = null'], ['organizations set processing_paused = true', 'organizations set processing_paused = false'], ['inboxes set stopped_at = now()', 'inboxes set stopped_at = null']]) { await w.db.exec(`update fingence_workspace.${stop}`); expect((await daily()).body.devices, stop).toBe(0); await w.db.exec(`update fingence_workspace.${go}`); }
        expect((await daily()).body.devices).toBe(1);
    });
    it('has the same secret as the other call, and without a signing key it takes nothing', async () => {
        await device(w.finance, 'ON', 'phone'); await morning(1); expect((await daily('Bearer wrong')).status).toBe(401); expect((await daily(undefined, undefined, '')).status).toBe(404); expect((await daily(undefined, '')).body).toEqual({ code: 'NO_PUSH_KEY' }); expect(sent).toEqual([]); expect((await daily()).body.devices).toBe(1);
    });
    it('ends in time while a push service is down: what is left is counted as a failure, and what is gone was forgotten on the way', async () => {
        for (let n = 0; n < 9; n++) { await device(w.finance, 'ON', `a${n}`); await device(w.other, 'ON', `b${n}`); } await morning(1);
        // Every message takes a minute of this clock, and the first ones find their device gone.
        let clock = 0, first = 3; answer = () => { clock += 60_000; return first-- > 0 ? 410 : 201; }; const r = await daily(undefined, undefined, CRON, () => clock);
        expect(r.status).toBe(500); expect(r.body.devices).toBe(18); expect(r.body.counts.GONE).toBe(3); expect(r.body.counts.LEFT).toBeGreaterThan(0); expect(Object.values(r.body.counts as Record<string, number>).reduce((a, b) => a + b)).toBe(18); expect(await rows(`select 1 from fingence_workspace.fin_devices`)).toHaveLength(15);
        const route = readFileSync('app/api/cron/notices/route.ts', 'utf8'), life = Number(route.match(/maxDuration = (\d+)/)![1]) * 1000; expect(LAST_START_MS + SLOWEST_MS + 15_000).toBeLessThan(life);
    });
    it('forgets a device that is gone, and one that failed shows as a failure', async () => {
        await device(w.finance, 'ON', 'phone'); await device(w.finance, 'ON', 'laptop'); await device(w.other, 'ON', 'desk'); answer = url => url.endsWith('phone') ? 410 : url.endsWith('desk') ? 500 : 201; await morning(1);
        expect(await daily()).toEqual({ status: 500, body: { devices: 3, counts: { SENT: 1, GONE: 1, FAILED: 1 } } }); expect(await rows(`select 1 from fingence_workspace.fin_devices`)).toHaveLength(2);
    });
});

describe('turned off means off', () => {
    const quiet = async () => { await morning(1); sent = []; await daily(); return sent.length; };
    it('signing out ends it there, and a later sign-in does not bring it back', async () => {
        await device(w.finance, 'ON', 'phone'); expect((await h.signOut(post('/api/workspace/sign-out', w.finance, {}), w.deps as never)).status).toBeLessThan(400); expect(await quiet()).toBe(0);
        const [{ id }] = await rows<{ id: string }>(`select id::text from fingence_workspace.members where email = 'finance@example.invalid'`), hash = 'c'.repeat(64); await w.db.query(`insert into fingence_workspace.sessions (member_id, token_hash, expires_at) values ('${id}', '${hash}', now() + interval '1 hour')`);
        const here = await rows<{ r: { on: boolean } }>(`select public.fingence_workspace_device_here('${hash}', '${at('phone')}') r`); expect(here[0].r.on).toBe(false); await w.db.query(`delete from fingence_workspace.sessions where token_hash = '${hash}'`);
    });
    it('a sign-in that merely ran out changes nothing, and the next one takes the device along', async () => {
        await device(w.finance, 'ON', 'phone'); await w.db.exec(`update fingence_workspace.sessions set expires_at = now() - interval '1 hour'`); expect(await quiet()).toBe(1); await w.db.exec(`update fingence_workspace.sessions set expires_at = now() + interval '1 hour'`);
        const hash = 'd'.repeat(64); await w.db.query(`insert into fingence_workspace.sessions (member_id, token_hash, expires_at) values ('${await member('finance')}', '${hash}', now() + interval '1 hour')`); expect((await rows<{ r: { on: boolean } }>(`select public.fingence_workspace_device_here('${hash}', '${at('phone')}') r`))[0].r.on).toBe(true);
        await w.db.query(`select public.fingence_workspace_sign_out('${hash}')`); expect(await quiet()).toBe(0); await w.db.query(`delete from fingence_workspace.sessions where token_hash = '${hash}'`);
    });
    it('ending someone\'s sign-ins, and a new password on another device, end it; the device the password was changed on stays', async () => {
        const act = async (id: string) => (await h.teamChange(post('/api/workspace/team', w.admin, { action: 'end-sessions', memberId: id }), w.deps as never)).status; await device(w.finance, 'ON', 'phone'); expect(await act(await member('finance'))).toBe(200); expect(await quiet()).toBe(0);
        await w.db.exec(`update fingence_workspace.sessions set ended_at = null, end_reason = null`); const hash = 'e'.repeat(64), id = await member('finance'); await w.db.query(`insert into fingence_workspace.sessions (member_id, token_hash, expires_at) values ('${id}', '${hash}', now() + interval '1 hour')`); await device(w.finance, 'ON', 'phone'); await rows(`select public.fingence_workspace_device_on('${hash}', '${at('laptop')}', '${keys().p256dh}', '${keys().auth}')`);
        const [{ now: old }] = await rows<{ now: string }>(`select password_hash as now from fingence_workspace.members where id = '${id}'`); await w.db.query(`select public.fingence_workspace_change_password('${hash}', $1, $2)`, [old, 'n'.repeat(60)]); await quiet(); expect(told()).toEqual(['laptop']);
        await w.db.query(`update fingence_workspace.members set password_hash = $1 where id = '${id}'`, [old]); await w.db.exec(`delete from fingence_workspace.fin_devices`); await w.db.query(`delete from fingence_workspace.sessions where token_hash = '${hash}'`);
    });
    it('a device nobody used for 30 days is told nothing, and what no longer counts is deleted, keys and all', async () => {
        await device(w.finance, 'ON', 'phone'); await w.db.exec(`update fingence_workspace.sessions set expires_at = now() - interval '29 days'`); expect(await quiet()).toBe(1); await w.db.exec(`update fingence_workspace.sessions set expires_at = now() - interval '31 days'`); expect(await quiet()).toBe(0); expect(await rows(`select 1 from fingence_workspace.fin_devices`)).toHaveLength(0);
        await w.db.exec(`update fingence_workspace.sessions set expires_at = now() + interval '1 hour'`); await device(w.finance, 'ON', 'phone'); await device(w.other, 'ON', 'desk'); await h.signOut(post('/api/workspace/sign-out', w.finance, {}), w.deps as never); await daily(); expect(await rows(`select endpoint from fingence_workspace.fin_devices`)).toEqual([{ endpoint: at('desk') }]);
    });
    it('someone whose access an Admin took away is told nothing', async () => { await device(w.finance, 'ON', 'phone'); await w.db.exec(`update fingence_workspace.members set active = false where email = 'finance@example.invalid'`); expect(await quiet()).toBe(0); });
});

describe('the database', () => {
    it('lets nobody but the server near the devices', async () => {
        const [r] = await rows<{ open: boolean; rls: boolean }>(`select bool_or(has_table_privilege(x.r, 'fingence_workspace.fin_devices', 'select')) open, (select relrowsecurity and relforcerowsecurity from pg_class where oid = 'fingence_workspace.fin_devices'::regclass) rls from (values ('anon'), ('authenticated')) x(r)`); expect(r).toEqual({ open: false, rls: true });
        const fns = await rows<{ proname: string; other: boolean; server: boolean }>(`select proname, has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute') other, has_function_privilege('service_role', oid, 'execute') server from pg_proc where proname like 'fingence_workspace_device%' or proname = 'fingence_workspace_notices_due'`); expect(fns).toHaveLength(6); for (const f of fns) expect(f, f.proname).toMatchObject({ other: false, server: true });
    });
    it('takes the file a second time without a change', async () => { await device(w.finance, 'ON', 'phone'); await w.db.exec(readFileSync('supabase/sql/workspace-v21-notices.sql', 'utf8')); expect((await device(w.finance, 'HERE', 'phone')).body.on).toBe(true); });
});

describe('the gate', () => {
    const on = () => { vi.stubEnv('FINGENCE_WORKSPACE', '1'); vi.stubEnv('FINGENCE_INGESTION_STORE', '1'); vi.stubEnv('SUPABASE_URL', 'https://example-project.supabase.co'); vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_not_real'); }, go = (path: string) => proxy(new NextRequest(`http://localhost:3000${path}`));
    it('lets a browser read what makes FinGence an app, and nothing about anyone', () => { on(); for (const p of ['/manifest.webmanifest', '/sw.js', '/api/cron/notices']) expect(go(p).status, p).toBe(200); for (const p of ['/api/workspace/device', '/sw.js.map', '/inbox']) expect(go(p).status, p).not.toBe(200); });
    it('the app on a home screen goes straight to signing in, a visitor to the page that introduces FinGence', () => { on(); expect(go('/?app').headers.get('location')).toBe('http://localhost:3000/sign-in'); expect(go('/').headers.get('location')).toBe('http://localhost:3000/welcome'); });
});
