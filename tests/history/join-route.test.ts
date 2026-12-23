import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const seen = vi.hoisted(() => ({ gate: {} as object, answer: {} as object, asked: [] as unknown[] }));
vi.mock('../../lib/server/workspace/session', async original => ({ ...await original<object>(), processingGate: async () => seen.gate, runRefusal: async () => null }));
vi.mock('../../lib/server/history/join-saved', () => ({ joinSavedRuns: async (_: Headers, runs: unknown) => { seen.asked.push(runs); return seen.answer; } }));
import { POST } from '../../app/api/processing/join/route';

/** The door in front of joining: who may knock, and what each answer looks like. The joining itself is in join-saved.test.ts. */
const LOCAL = 'http://127.0.0.1:54329', member = { principal: { memberId: 'm', organization: { id: 'o' } } };
const ask = (body: unknown, headers: Record<string, string> = {}) => POST(new Request('http://localhost:3000/api/processing/join', { method: 'POST', headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }));

describe('POST /api/processing/join', () => {
    beforeEach(() => {
        vi.stubEnv('NODE_ENV', 'development'); vi.stubEnv('VERCEL', ''); vi.stubEnv('FINGENCE_PROCESSING_JOBS', '1'); vi.stubEnv('FINGENCE_PROCESSING_LOCAL_URL', LOCAL); vi.stubEnv('FINGENCE_WORKSPACE', '1'); vi.stubEnv('FINGENCE_WORKSPACE_LOCAL_URL', LOCAL);
        seen.gate = member; seen.answer = { ok: true, id: 'new', already: false }; seen.asked = [];
    });
    afterEach(() => vi.unstubAllEnvs());

    it('does not exist without server processing or without sign-in', async () => {
        vi.stubEnv('FINGENCE_PROCESSING_JOBS', ''); expect((await ask({ runs: [] })).status).toBe(404);
        vi.stubEnv('FINGENCE_PROCESSING_JOBS', '1'); vi.stubEnv('FINGENCE_WORKSPACE', ''); expect((await ask({ runs: [] })).status).toBe(404);
        expect(seen.asked).toEqual([]);
    });
    it('refuses another site, anyone signed out, and a pause, before any run is opened', async () => {
        expect((await ask({ runs: ['a', 'b'] }, { origin: 'https://elsewhere.example' })).status).toBe(403);
        seen.gate = { principal: null }; expect((await ask({ runs: ['a', 'b'] })).status).toBe(401);
        seen.gate = { refusal: { code: 'PROCESSING_PAUSED', status: 423, reason: 'Checking the bank feed' } };
        const paused = await ask({ runs: ['a', 'b'] });
        expect(paused.status).toBe(423); expect(await paused.json()).toEqual({ code: 'PROCESSING_PAUSED', reason: 'Checking the bank feed' });
        expect(seen.asked).toEqual([]);
    });
    it('passes on only the run IDs, and answers with the run or the reason', async () => {
        const made = await ask({ runs: ['a', 'b'], figures: [1] });
        expect([made.status, await made.json(), seen.asked]).toEqual([201, { id: 'new', already: false }, [['a', 'b']]]);
        seen.answer = { ok: true, id: 'old', already: true }; expect((await ask({ runs: ['a', 'b'] })).status).toBe(200);
        seen.answer = { ok: false, status: 409, code: 'NOT_JOINED', why: 'February 2025 is missing from the bank statements.', next: 'Add it and process again.' };
        const no = await ask({ runs: ['a', 'b'] });
        expect(no.status).toBe(409); expect(await no.json()).toEqual({ code: 'NOT_JOINED', why: 'February 2025 is missing from the bank statements.', next: 'Add it and process again.' });
    });
});
