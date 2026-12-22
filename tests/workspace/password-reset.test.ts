import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path, resolve } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
// Every sign-in here hashes a password at its full cost, which passes the usual five seconds on a busy machine. More time, same checks.
vi.setConfig({ testTimeout: 30_000 });
import * as h from '../../lib/server/workspace/handlers';
import { caller } from '../../lib/server/workspace/session';
import { newSecret, secretHash, type Store } from '../../lib/server/workspace/store';
import { rpcTransport, workspaceDatabase } from './db';

/** Workspace v15: a person who forgot their password gets a one-time code from someone above them, and chooses a new one. */
const ORIGIN = 'http://localhost:3000', store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' };
const OLD = 'correct horse battery', NEW = 'a brand new passphrase';
let db: PGlite, deps: h.Deps, superadmin: string, admin: string;
const post = (path: string, body: unknown, cookie?: string, origin = ORIGIN) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { host: 'localhost:3000', origin, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const answer = async (r: Response) => [r.status, await r.json()] as [number, { code?: string; expiresAt?: string; role?: string }];
const cookieOf = (r: Response) => r.headers.get('set-cookie')!.split(';')[0];
const team = async (by: string | undefined, body: object) => answer(await h.teamChange(post('/api/workspace/team', body, by), deps));
const join = (body: object) => h.join(post('/api/workspace/join', body), deps);
const invite = async (by: string, email: string, role: string) => (await team(by, { action: 'invite', email, role }))[1].code!;
const joined = async (by: string, email: string, role = 'FINANCE') => cookieOf(await join({ code: await invite(by, email, role), password: OLD }));
const member = async (email: string) => (await db.query<{ id: string; version: number; role: string; active: boolean; password_hash: string }>('select id::text, version, role, active, password_hash from fingence_workspace.members where email = $1', [email])).rows[0];
const makeCode = async (by: string | undefined, email: string) => team(by, { action: 'reset-code', memberId: (await member(email)).id });
const codeFor = async (by: string, email: string) => (await makeCode(by, email))[1].code!;
const reset = (email: string, code: string, password = NEW, over: Partial<h.Deps> = {}) => h.resetPassword(post('/api/workspace/reset-password', { email, code, password }), { ...deps, ...over });
const signIn = (email: string, password: string) => h.signIn(post('/api/workspace/sign-in', { email, password }), deps);
const kind = async (cookie: string) => (await caller(new Headers({ cookie }), store, deps.transport)).kind;
const access = async (email: string, to: { role: string; active: boolean }) => { const m = await member(email); return (await team(superadmin, { action: 'update-member', memberId: m.id, version: m.version, ...to }))[0]; };
const REFUSED = [400, { code: 'RESET_UNAVAILABLE' }];

beforeAll(async () => {
    db = await workspaceDatabase(); deps = { store, transport: rpcTransport(db), attempts: async () => true };
    const code = newSecret();
    await db.query('select public.fingence_workspace_bootstrap($1, $2, $3)', ['SAIC', 'super@example.invalid', secretHash(code)]);
    superadmin = cookieOf(await join({ code, password: OLD }));
    admin = await joined(superadmin, 'admin@example.invalid', 'ADMIN');
}, 60_000);

describe('making a reset code', () => {
    it('gives it once, for a day, and keeps only its hash', async () => {
        await joined(admin, 'once@example.invalid');
        const before = Date.now(), [status, made] = await makeCode(admin, 'once@example.invalid');
        expect(status).toBe(200);
        expect(made.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(Math.round((Date.parse(made.expiresAt!) - before) / 3_600_000)).toBe(24);
        const rows = JSON.stringify((await db.query('select * from fingence_workspace.password_resets')).rows);
        expect(rows).toContain(secretHash(made.code!)); expect(rows).not.toContain(made.code!);
    });
    it('is only for people below one\'s own role, never oneself', async () => {
        const finance = await joined(admin, 'plain@example.invalid');
        await joined(superadmin, 'admin2@example.invalid', 'ADMIN');
        expect((await makeCode(undefined, 'plain@example.invalid'))[0]).toBe(401);
        expect(await makeCode(finance, 'once@example.invalid')).toEqual([403, { code: 'FORBIDDEN' }]);
        for (const [by, of] of [[admin, 'admin2@example.invalid'], [admin, 'admin@example.invalid'], [admin, 'super@example.invalid'], [superadmin, 'super@example.invalid']])
            expect(await makeCode(by, of), of).toEqual([403, { code: 'ROLE_NOT_ALLOWED' }]);
        expect((await makeCode(superadmin, 'admin2@example.invalid'))[0]).toBe(200);
        expect((await team(admin, { action: 'reset-code', memberId: crypto.randomUUID() }))[0]).toBe(404);
        // The database refuses on its own, whatever the server asks.
        const asked = await db.query<{ r: unknown }>('select public.fingence_workspace_make_reset($1, $2, $3) r', [secretHash(finance.split('=')[1]), (await member('once@example.invalid')).id, secretHash(newSecret())]);
        expect(asked.rows[0].r).toEqual({ error: 'FORBIDDEN' });
    });
    it('is refused for someone whose access is off', async () => {
        await joined(admin, 'off@example.invalid'); await access('off@example.invalid', { role: 'FINANCE', active: false });
        expect(await makeCode(admin, 'off@example.invalid')).toEqual([409, { code: 'ACCESS_OFF' }]);
    });
});

describe('using a reset code', () => {
    it('sets the new password, signs in here, ends every other sign-in, and keeps the role and saved work', async () => {
        const email = 'forgot@example.invalid', first = await joined(admin, email), before = await member(email);
        await h.assistantSettingsChange(new Request(`${ORIGIN}/api/workspace/assistant`, { method: 'PUT', headers: { host: 'localhost:3000', origin: ORIGIN, 'content-type': 'application/json', cookie: first }, body: JSON.stringify({ settings: { v: 1, name: 'Nori' } }) }), deps);
        const code = await codeFor(admin, email);
        // Until the code is used nothing has changed for them.
        const second = await signIn(email, OLD);
        expect([second.status, await kind(first)]).toEqual([200, 'SIGNED_IN']);
        // As a person types it: capitals and spaces around it are forgiven, as at sign-in.
        const done = await reset(' Forgot@Example.invalid ', ` ${code} `);
        expect((await answer(done.clone()))).toMatchObject([200, { signedIn: true, role: 'FINANCE', email }]);
        expect([await kind(cookieOf(done)), await kind(first), await kind(cookieOf(second))]).toEqual(['SIGNED_IN', 'ENDED', 'ENDED']);
        expect([(await signIn(email, OLD)).status, (await signIn(email, NEW)).status]).toEqual([401, 200]);
        const after = await member(email);
        expect([after.id, after.role, after.active]).toEqual([before.id, before.role, true]);
        const kept = await h.assistantSettings(new Request(`${ORIGIN}/api/workspace/assistant`, { headers: { cookie: cookieOf(done) } }), deps);
        expect(JSON.stringify(await kept.json())).toContain('Nori');
    });
    it('works once, and a newer code ends the older one', async () => {
        await joined(admin, 'twice@example.invalid');
        const older = await codeFor(admin, 'twice@example.invalid'), newer = await codeFor(admin, 'twice@example.invalid');
        expect(await answer(await reset('twice@example.invalid', older))).toEqual(REFUSED);
        expect((await reset('twice@example.invalid', newer)).status).toBe(200);
        expect(await answer(await reset('twice@example.invalid', newer, 'one more passphrase'))).toEqual(REFUSED);
        expect((await signIn('twice@example.invalid', NEW)).status).toBe(200);
    });
    it('is for one use even when it is sent twice at the same moment', async () => {
        await joined(admin, 'race@example.invalid');
        const code = await codeFor(admin, 'race@example.invalid');
        expect((await Promise.all([reset('race@example.invalid', code), reset('race@example.invalid', code, 'another passphrase')])).map(r => r.status).sort()).toEqual([200, 400]);
    });
    it('stops working after its day', async () => {
        await joined(admin, 'late@example.invalid');
        const code = await codeFor(admin, 'late@example.invalid');
        await db.query("update fingence_workspace.password_resets set expires_at = now() - interval '1 second' where code_hash = $1", [secretHash(code)]);
        expect(await answer(await reset('late@example.invalid', code))).toEqual(REFUSED);
        expect((await signIn('late@example.invalid', OLD)).status).toBe(200);
    });
    it('ends for good when the person\'s access changes, even if it is turned on again', async () => {
        await joined(admin, 'paused@example.invalid');
        const code = await codeFor(admin, 'paused@example.invalid');
        await access('paused@example.invalid', { role: 'FINANCE', active: false });
        expect(await answer(await reset('paused@example.invalid', code))).toEqual(REFUSED);
        await access('paused@example.invalid', { role: 'FINANCE', active: true });
        expect(await answer(await reset('paused@example.invalid', code))).toEqual(REFUSED);
    });
    it('ends when the Admin who made it loses their access or role', async () => {
        for (const [n, to] of [[6, { role: 'ADMIN', active: false }], [7, { role: 'FINANCE', active: true }]] as const) {
            const by = await joined(superadmin, `admin${n}@example.invalid`, 'ADMIN'), email = `person${n}@example.invalid`;
            await joined(by, email);
            const code = await codeFor(by, email);
            await access(`admin${n}@example.invalid`, to);
            expect(await answer(await reset(email, code)), JSON.stringify(to)).toEqual(REFUSED);
        }
    });
    it('ends when the person remembers their password and changes it', async () => {
        const email = 'remembered@example.invalid', cookie = await joined(admin, email), code = await codeFor(admin, email);
        expect((await h.changePassword(post('/api/workspace/password', { current: OLD, next: 'remembered it after all' }, cookie), deps)).status).toBe(200);
        expect(await answer(await reset(email, code))).toEqual(REFUSED);
    });
});

describe('someone guessing', () => {
    it('gets one answer, whether or not the email has an account or the code exists', async () => {
        await joined(admin, 'target@example.invalid');
        const code = await codeFor(admin, 'target@example.invalid'), answers = [];
        for (const [email, tried] of [['nobody@example.invalid', newSecret()], ['target@example.invalid', newSecret()], ['nobody@example.invalid', code], ['once@example.invalid', code], ['target@example.invalid', 'too-short'], ['not an email', code]])
            answers.push(await answer(await reset(email, tried)));
        for (const a of answers) expect(a).toEqual(REFUSED);
        // None of that used the code up.
        expect((await reset('target@example.invalid', code)).status).toBe(200);
    });
    it('is stopped by the attempt limit and by another site\'s page, before the code is looked at', async () => {
        await joined(admin, 'limit@example.invalid');
        const code = await codeFor(admin, 'limit@example.invalid'), seen: (string | null)[] = [];
        expect(await answer(await reset('limit@example.invalid', code, NEW, { attempts: async (_, email) => { seen.push(email); return false; } }))).toEqual([429, { code: 'TOO_MANY_ATTEMPTS' }]);
        // Counted for the client only, as joining is: naming someone's email here must not use up their own sign-in tries.
        expect(seen).toEqual([null]);
        expect((await h.resetPassword(post('/api/workspace/reset-password', { email: 'limit@example.invalid', code, password: NEW }, undefined, 'https://elsewhere.example'), deps)).status).toBe(403);
        expect(await answer(await reset('limit@example.invalid', code, 'too short'))).toEqual([400, { code: 'PASSWORD_RULE' }]);
        expect((await reset('limit@example.invalid', code)).status).toBe(200);
    });
});

describe('what is kept', () => {
    it('the audit trail names both steps and the person, never the code or a password', async () => {
        const email = 'audited@example.invalid'; await joined(admin, email);
        const code = await codeFor(admin, email); await reset(email, code);
        const id = (await member(email)).id, rows = (await db.query<{ action: string; actor: string; detail: unknown }>("select x.action, m.email actor, x.detail from fingence_workspace.audit x join fingence_workspace.members m on m.id = x.actor_id where x.target_id = $1 and x.action like 'member.%reset%' order by x.id", [id])).rows;
        expect(rows).toEqual([{ action: 'member.reset_issued', actor: 'admin@example.invalid', detail: { email } }, { action: 'member.password_reset', actor: email, detail: {} }]);
        const all = JSON.stringify((await db.query('select * from fingence_workspace.audit')).rows);
        for (const secret of [code, secretHash(code), NEW, 'scrypt']) expect(all).not.toContain(secret);
        const operations = readFileSync('components/workspace/operations.tsx', 'utf8');
        for (const { action } of rows) expect(operations).toContain(`'${action}'`);
    });
    it('only the service role runs the functions, and nobody reads the table', async () => {
        for (const f of ['fingence_workspace_make_reset(text, uuid, text)', 'fingence_workspace_reset_password(text, text, text)', 'fingence_workspace_redeem(text, text, text)', 'fingence_workspace_change_password(text, text, text)'])
            expect((await db.query(`select has_function_privilege('anon', 'public.${f}', 'execute') a, has_function_privilege('authenticated', 'public.${f}', 'execute') b, has_function_privilege('service_role', 'public.${f}', 'execute') c, (select prosecdef from pg_proc where oid = 'public.${f}'::regprocedure) d`)).rows[0], f).toEqual({ a: false, b: false, c: true, d: true });
        expect((await db.query("select relrowsecurity a, relforcerowsecurity b, has_table_privilege('anon', oid, 'select') c, has_table_privilege('authenticated', oid, 'select') d, has_table_privilege('service_role', oid, 'select') e from pg_class where oid = 'fingence_workspace.password_resets'::regclass")).rows[0]).toEqual({ a: true, b: true, c: false, d: false, e: false });
    });
    it('the SQL can be run again without losing a code', async () => {
        await joined(admin, 'again@example.invalid');
        const code = await codeFor(admin, 'again@example.invalid');
        await db.exec(readFileSync('supabase/sql/workspace-v15-password-reset.sql', 'utf8'));
        expect((await reset('again@example.invalid', code)).status).toBe(200);
    });
});

/** The owner's way: the script writes the code to a private file and prints one line of SQL, which is then run as the database's owner. */
function ownerScript(...args: string[]) {
    const cwd = mkdtempSync(path(tmpdir(), 'fingence-owner-'));
    try {
        const printed = execFileSync(process.execPath, [resolve('scripts/workspace-owner-code.mjs'), ...args], { cwd, encoding: 'utf8', stdio: 'pipe' });
        const dir = path(cwd, '.local/workspace'), [file] = readdirSync(dir), text = readFileSync(path(dir, file), 'utf8');
        const mode = (p: string) => (statSync(p).mode & 0o777).toString(8);
        return { printed, text, code: text.match(/^Code: (.+)$/m)![1], sql: printed.match(/^select .+;$/m)![0], modes: [mode(path(cwd, '.local')), mode(dir), mode(path(dir, file))] };
    } finally { rmSync(cwd, { recursive: true, force: true }); }
}
const recover = (email: string, hash: string) => db.query('select fingence_workspace.recover_superadmin($1, $2)', [email, hash]);

describe('a Superadmin who forgot their password', () => {
    // A Superadmin of their own for each test, joined with an owner code, so that the one above stays signed in.
    const another = async (email: string) => { const made = ownerScript('SAIC', email); await db.exec(made.sql); return cookieOf(await join({ code: made.code, password: OLD })); };
    const recovered = async (email: string) => { const made = ownerScript('--reset', email); await db.exec(made.sql); return made.code; };

    it('gets back in with a code from the owner\'s script and the one line it prints', async () => {
        const email = 'super-lost@example.invalid', first = await another(email), before = await member(email);
        const made = ownerScript('--reset', ' Super-Lost@example.invalid ');
        // Until the line is run, the code is worth nothing.
        expect(await answer(await reset(email, made.code))).toEqual(REFUSED);
        await db.exec(made.sql);
        expect([(await signIn(email, OLD)).status, await kind(first)]).toEqual([200, 'SIGNED_IN']);
        const done = await reset(email, made.code);
        expect(await answer(done.clone())).toMatchObject([200, { signedIn: true, role: 'SUPERADMIN', email }]);
        expect([await kind(cookieOf(done)), await kind(first)]).toEqual(['SIGNED_IN', 'ENDED']);
        expect([(await signIn(email, OLD)).status, (await signIn(email, NEW)).status]).toEqual([401, 200]);
        expect((await member(email)).id).toBe(before.id);
        expect(await answer(await reset(email, made.code, 'one more passphrase'))).toEqual(REFUSED);
    });
    it('the script never prints the code, and only its owner can read the file', () => {
        const made = ownerScript('--reset', 'super@example.invalid');
        expect(made.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(made.printed).not.toContain(made.code);
        expect(made.sql).toBe(`select fingence_workspace.recover_superadmin('super@example.invalid', '${secretHash(made.code)}');`);
        expect(made.text).toContain('/reset-password');
        expect(made.modes).toEqual(['700', '700', '600']);
        for (const wrong of [['--reset'], ['--reset', 'not an email'], ['--reset', 'a@example.invalid', 'extra']]) expect(() => ownerScript(...wrong), wrong.join(' ')).toThrow(/Usage/);
    });
    it('the code lasts a day, and ends when a newer one is made or the password is changed', async () => {
        const email = 'super-codes@example.invalid', cookie = await another(email), older = await recovered(email), newer = await recovered(email);
        expect(await answer(await reset(email, older))).toEqual(REFUSED);
        const hours = async (code: string) => (await db.query<{ h: number }>('select round(extract(epoch from expires_at - created_at) / 3600)::int h from fingence_workspace.password_resets where code_hash = $1', [secretHash(code)])).rows[0].h;
        expect(await hours(newer)).toBe(24);
        expect((await h.changePassword(post('/api/workspace/password', { current: OLD, next: 'remembered it after all' }, cookie), deps)).status).toBe(200);
        expect(await answer(await reset(email, newer))).toEqual(REFUSED);
        const late = await recovered(email);
        await db.query("update fingence_workspace.password_resets set expires_at = now() - interval '1 second' where code_hash = $1", [secretHash(late)]);
        expect(await answer(await reset(email, late))).toEqual(REFUSED);
        // A change of their access or role, however it is made, ends it too.
        const changed = await recovered(email);
        await db.query('update fingence_workspace.members set version = version + 1 where email = $1', [email]);
        expect(await answer(await reset(email, changed))).toEqual(REFUSED);
    });
    it('is the only one it works for: everyone else has someone above them', async () => {
        await joined(admin, 'not-super@example.invalid');
        const count = async () => (await db.query<{ n: number }>('select count(*)::int n from fingence_workspace.password_resets')).rows[0].n, before = await count();
        for (const email of ['not-super@example.invalid', 'admin@example.invalid', 'nobody@example.invalid']) await expect(recover(email, secretHash(newSecret())), email).rejects.toThrow(/No Superadmin/);
        await another('super-off@example.invalid');
        await db.query("update fingence_workspace.members set active = false where email = 'super-off@example.invalid'");
        await expect(recover('super-off@example.invalid', secretHash(newSecret()))).rejects.toThrow(/No Superadmin/);
        // The code itself, pasted where its hash belongs, is refused rather than kept.
        await expect(recover('super@example.invalid', newSecret())).rejects.toThrow();
        expect(await count()).toBe(before);
    });
    it('the app cannot make one: not with its own key, nor through the address it calls', async () => {
        const f = 'fingence_workspace.recover_superadmin(text, text)', sql = readFileSync('supabase/sql/workspace-v15-password-reset.sql', 'utf8');
        const may = async () => (await db.query(`select has_function_privilege('anon', '${f}', 'execute') a, has_function_privilege('authenticated', '${f}', 'execute') b, has_function_privilege('service_role', '${f}', 'execute') c`)).rows[0];
        expect(await may()).toEqual({ a: false, b: false, c: false });
        // Supabase can give new functions to these roles by default; the SQL takes that back.
        await db.exec(`grant execute on function ${f} to public, anon, authenticated, service_role`);
        await db.exec(sql);
        expect(await may()).toEqual({ a: false, b: false, c: false });
        // The app reaches functions in the public schema only.
        expect((await db.query("select n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like '%recover_superadmin%'")).rows).toEqual([{ nspname: 'fingence_workspace' }]);
    });
    it('is in the audit trail as the owner\'s doing, without the code', async () => {
        const email = 'super-audited@example.invalid'; await another(email);
        const code = await recovered(email); await reset(email, code);
        const rows = (await db.query("select x.action, m.email actor, x.detail from fingence_workspace.audit x left join fingence_workspace.members m on m.id = x.actor_id where x.target_id = $1 and x.action like 'member.%reset%' order by x.id", [(await member(email)).id])).rows;
        expect(rows).toEqual([{ action: 'member.reset_issued', actor: null, detail: { email, issuer: 'OWNER' } }, { action: 'member.password_reset', actor: email, detail: {} }]);
        const all = JSON.stringify((await db.query('select * from fingence_workspace.audit')).rows);
        for (const secret of [code, secretHash(code)]) expect(all).not.toContain(secret);
    });
    it('lets everyone back in after a restored backup, when nobody has a password', async () => {
        const world = await workspaceDatabase(), kept = [db, deps] as const;
        try {
            db = world; deps = { ...deps, transport: rpcTransport(world) };
            await db.exec(`insert into fingence_workspace.organizations (name) values ('SAIC');
                insert into fingence_workspace.members (organization_id, email, role, password_hash) select id, e, r, repeat('x', 40) from fingence_workspace.organizations, (values ('s@example.invalid', 'SUPERADMIN'), ('a@example.invalid', 'ADMIN'), ('f@example.invalid', 'FINANCE')) v(e, r)`);
            const s = cookieOf(await reset('s@example.invalid', await recovered('s@example.invalid')));
            const a = cookieOf(await reset('a@example.invalid', await codeFor(s, 'a@example.invalid')));
            expect((await reset('f@example.invalid', await codeFor(a, 'f@example.invalid'))).status).toBe(200);
        } finally { [db, deps] = kept; await world.close(); }
    });
    it('is told whom to ask on the sign-in page', () => {
        expect(readFileSync('components/workspace/access.tsx', 'utf8')).toMatch(/A Superadmin asks the person who runs FinGence’s database\./);
    });
    it('the SQL also repairs a store that already has the first version of the table', async () => {
        await db.exec(`alter table fingence_workspace.password_resets drop constraint password_resets_issuer; delete from fingence_workspace.password_resets where issued_by is null;
            alter table fingence_workspace.password_resets alter column issued_by set not null, alter column issuer_version set not null`);
        await db.exec(readFileSync('supabase/sql/workspace-v15-password-reset.sql', 'utf8'));
        const email = 'super-old-store@example.invalid'; await another(email);
        expect((await reset(email, await recovered(email))).status).toBe(200);
        // Half an issuer is no issuer.
        await expect(db.query("update fingence_workspace.password_resets set issuer_version = 1 where issued_by is null")).rejects.toThrow(/password_resets_issuer/);
    });
});

describe('joining with an email', () => {
    it('needs the one the invitation was sent to, and a wrong one neither uses the code nor says whose it is', async () => {
        const code = await invite(admin, 'newcomer@example.invalid', 'FINANCE');
        const wrong = await answer(await join({ code, email: 'someone@example.invalid', password: OLD }));
        expect(wrong).toEqual(await answer(await join({ code: newSecret(), email: 'someone@example.invalid', password: OLD })));
        expect(JSON.stringify(wrong)).not.toContain('newcomer');
        expect(await answer(await join({ code, email: 'Newcomer@example.invalid', password: OLD }))).toMatchObject([200, { email: 'newcomer@example.invalid' }]);
    });
});

it('is absent when the workspace is off', async () => {
    expect((await reset('a@example.invalid', newSecret(), NEW, { store: null })).status).toBe(404);
});
