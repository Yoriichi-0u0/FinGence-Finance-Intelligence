import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
// Every sign-in here hashes a password at its full cost, which passes the usual five seconds on a busy machine. More time, same checks.
vi.setConfig({ testTimeout: 30_000 });
import { randomBytes, scryptSync } from 'node:crypto';
import { createJob, getJob } from '../../lib/server/processing/jobs';
import type { ProcessingStore } from '../../lib/server/processing/store';
import * as h from '../../lib/server/workspace/handlers';
import { hashPassword, needsRehash, verifyPassword } from '../../lib/server/workspace/password';
import { newSecret, secretHash, type Store } from '../../lib/server/workspace/store';
import { rpcTransport, workspaceDatabase } from './db';

/** Workspace v11: what an invitation, a job's ID and an old password hash may still do. */
const ORIGIN = 'http://localhost:3000', store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' }, PASSWORD = 'correct horse battery';
let db: PGlite, deps: h.Deps, superadmin: string, organization: string;
const post = (path: string, body: unknown, cookie?: string) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { host: 'localhost:3000', origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const cookieOf = (r: Response) => r.headers.get('set-cookie')!.split(';')[0];
const redeem = async (code: string) => h.join(post('/api/workspace/join', { code, password: PASSWORD }), deps);
const team = async (by: string, body: object) => { const r = await h.teamChange(post('/api/workspace/team', body, by), deps); return [r.status, await r.json()] as [number, { code?: string }]; };
const invite = (by: string, email: string, role: string) => team(by, { action: 'invite', email, role });
const joined = async (by: string, email: string, role: string) => cookieOf(await redeem((await invite(by, email, role))[1].code!));
const member = async (email: string) => (await db.query<{ id: string; version: number; password_hash: string }>('select id::text, version, password_hash from fingence_workspace.members where email = $1', [email])).rows[0];
const change = async (email: string, to: { role: string; active: boolean }) => { const m = await member(email); return (await team(superadmin, { action: 'update-member', memberId: m.id, version: m.version, ...to }))[0]; };
beforeAll(async () => {
    db = await workspaceDatabase(); deps = { store, transport: rpcTransport(db), attempts: async () => true };
    const code = newSecret();
    await db.query('select public.fingence_workspace_bootstrap($1, $2, $3)', ['SAIC', 'super@example.invalid', secretHash(code)]);
    superadmin = cookieOf(await redeem(code)); organization = (await db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id;
}, 60_000);

describe('invitations', () => {
    it('end with the access of the Admin who sent them', async () => {
        for (const [n, to] of [[1, { role: 'ADMIN', active: false }], [2, { role: 'FINANCE', active: true }]] as const) {
            const admin = await joined(superadmin, `admin${n}@example.invalid`, 'ADMIN'), [, sent] = await invite(admin, `friend${n}@example.invalid`, 'FINANCE');
            expect(await change(`admin${n}@example.invalid`, to)).toBe(200);
            expect((await redeem(sent.code!)).headers.get('set-cookie'), JSON.stringify(to)).toBeNull();
        }
    });
    it('of an Admin who keeps their access stay good', async () => {
        const admin = await joined(superadmin, 'admin3@example.invalid', 'ADMIN'), [, sent] = await invite(admin, 'friend3@example.invalid', 'FINANCE');
        expect((await redeem(sent.code!)).status).toBe(200);
    });
    it('for a higher role cannot be replaced by someone who could not have sent them', async () => {
        const admin = await joined(superadmin, 'admin4@example.invalid', 'ADMIN'), [, higher] = await invite(superadmin, 'boss@example.invalid', 'ADMIN');
        expect((await invite(admin, 'boss@example.invalid', 'FINANCE'))[0]).toBe(403);
        expect((await redeem(higher.code!)).status).toBe(200);
        // One for a role below one's own still can be, as when a code was lost.
        await invite(admin, 'lost@example.invalid', 'FINANCE');
        expect((await invite(admin, 'lost@example.invalid', 'FINANCE'))[0]).toBe(200);
    });
});

describe('a server job', () => {
    it('is read by the person who sent it and by Admins, not by another Finance user who has its ID', async () => {
        for (const [email, role] of [['owner@example.invalid', 'FINANCE'], ['other@example.invalid', 'FINANCE'], ['admin5@example.invalid', 'ADMIN']]) await joined(superadmin, email, role);
        const owner = (await member('owner@example.invalid')).id, jobs = { store: { ...store, local: false } satisfies ProcessingStore, transport: deps.transport, organization };
        const made = await createJob([{ name: 'a.csv', bytes: new Uint8Array([97]), provenance: 'USER_SUPPLIED' }], 'a'.repeat(32), { ...jobs, member: owner });
        if ('error' in made) throw Error(made.error);
        const seen = async (email: string) => !!await getJob(made.jobId, false, { ...jobs, viewer: (await member(email)).id });
        expect([await seen('owner@example.invalid'), await seen('admin5@example.invalid'), await seen('other@example.invalid')]).toEqual([true, true, false]);
        // The server's own reading of a job names no viewer.
        expect(await getJob(made.jobId, false, jobs)).not.toBeNull();
    });
});

describe('passwords', () => {
    const old = () => { const salt = randomBytes(16).toString('base64url'); return `scrypt$${salt}$${scryptSync(PASSWORD.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1 }).toString('base64url')}`; };
    it('are hashed at the higher cost, which the hash names', async () => {
        const hash = await hashPassword(PASSWORD);
        expect(hash).toMatch(/^scrypt\$16\$2\$[\w-]{22}\$[\w-]{86}$/);
        expect(needsRehash(hash)).toBe(false);
        expect([await verifyPassword(PASSWORD, hash), await verifyPassword('another password', hash), await verifyPassword(PASSWORD, null)]).toEqual([true, false, false]);
    });
    it('hashed the old way still work, and are hashed again at the next sign-in without ending a session', async () => {
        await joined(superadmin, 'veteran@example.invalid', 'FINANCE');
        const before = old();
        await db.query('update fingence_workspace.members set password_hash = $1 where email = $2', [before, 'veteran@example.invalid']);
        expect([needsRehash(before), await verifyPassword(PASSWORD, before)]).toEqual([true, true]);
        const signIn = (password: string) => h.signIn(post('/api/workspace/sign-in', { email: 'veteran@example.invalid', password }), deps);
        expect((await signIn('a wrong password')).status).toBe(401);
        expect((await member('veteran@example.invalid')).password_hash).toBe(before);
        const first = cookieOf(await signIn(PASSWORD)), after = await member('veteran@example.invalid');
        expect(needsRehash(after.password_hash)).toBe(false);
        expect(await verifyPassword(PASSWORD, after.password_hash)).toBe(true);
        expect((await signIn(PASSWORD)).status).toBe(200);
        const session = await h.session(new Request(`${ORIGIN}/api/workspace/session`, { headers: { cookie: first } }), deps);
        expect((await session.json() as { signedIn: boolean }).signedIn).toBe(true);
    });
    it('do not refuse a second sign-in that overlaps the one replacing the old hash, nor one that overlaps a new password', async () => {
        const email = 'twice@example.invalid', signIn = (transport: typeof fetch) => h.signIn(post('/api/workspace/sign-in', { email, password: PASSWORD }), { ...deps, transport });
        await joined(superadmin, email, 'FINANCE');
        // The stored hash changes after it was read and before the session opens, as when another sign-in got there first.
        const overtaken = (stored: string): typeof fetch => { let done = false; return async (url, init) => {
            if (!done && String(url).endsWith('open_session_checked')) { done = true; await db.query('update fingence_workspace.members set password_hash = $1 where email = $2', [stored, email]); }
            return deps.transport!(url, init);
        }; };
        for (const [stored, status] of [[await hashPassword(PASSWORD), 200], [await hashPassword('a different password'), 401]] as const) {
            await db.query('update fingence_workspace.members set password_hash = $1 where email = $2', [old(), email]);
            expect((await signIn(overtaken(stored))).status).toBe(status);
            expect((await member(email)).password_hash).toBe(stored);
        }
    });
});
