import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { setAiCallSink, type AiCall } from '../../lib/ai-calls/index';
import type { TeamAnswer } from '../../lib/fin/asks';
import { changeAnswer, giveAnswer, listAnswers } from '../../lib/server/workspace/answers';
import { instructionsFor } from '../../lib/server/workspace/told';
import { savedPeriod } from '../../lib/server/agent/saved-period';
import { agentWorld, post } from '../agent/world';

/** What Fin asks and remembers, end to end against the real migrations: two Finance users and an Admin, and two runs of one business. */
let w: Awaited<ReturnType<typeof agentWorld>>;
const calls: AiCall[] = [], KEY = 'LARGER:OUT:payee:borneo fresh supplies', PATH = '/api/workspace/answers';
beforeAll(async () => { w = await agentWorld(); setAiCallSink(async c => { calls.push(c); }); }, 120_000);
afterEach(async () => { await w.db.query('delete from fingence_workspace.fin_answers'); });

type Got = { status: number; code?: string; answers?: TeamAnswer[] };
const got = async (r: Response): Promise<Got> => ({ status: r.status, ...await r.json() as object });
const list = async (who: string, business = 'DEMO-001') => got(await listAnswers(new Request(`http://localhost:3000${PATH}?business=${business}`, { headers: { host: 'localhost:3000', cookie: who } }), w.deps));
const say = async (who: string, answer: string | null, more: object = {}) => got(await giveAnswer(post(PATH, who, { run: w.march.run, key: KEY, answer, ...more }), w.deps));
const change = async (who: string, id: string, answer: string | null) => got(await changeAnswer(post(PATH, who, { id, answer }), w.deps));
const known = async (who: string, run: string) => { const headers = new Headers({ host: 'localhost:3000', cookie: who }), p = await savedPeriod(headers, run, w.deps); if (!p.ok) throw Error(p.reason); return instructionsFor(headers, w.deps, p.index.context); };

describe('an answer', () => {
    it('is kept in the person\'s own words with the question the server worded, for the whole team', async () => {
        expect(await say(w.finance, '  Stock for the Raya catering order  ')).toMatchObject({ status: 200, answers: [{ kind: 'LARGER', direction: 'OUT', mine: true, answer: 'Stock for the Raya catering order', question: 'Why was the MYR 6,850.00 to Borneo Fresh Supplies on 18 March 2026 so much more than usual?' }] });
        expect(await list(w.other)).toMatchObject({ answers: [{ mine: false, open: false, by: 'finance@example.invalid', answer: 'Stock for the Raya catering order' }] });
    });
    it('is known to Fin in another run of the same business, whoever opens it, with who said it and when', async () => {
        expect(await known(w.other, w.open.run)).toBe(null);
        await say(w.finance, 'Stock for the Raya catering order');
        expect(await known(w.other, w.open.run)).toEqual({ goal: null, instructions: [], answers: [{ about: 'Borneo Fresh Supplies', question: expect.stringContaining('6,850.00'), answer: 'Stock for the Raya catering order', by: 'Finance', on: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) }] });
    });
    it('asks no AI model', async () => { calls.length = 0; await say(w.finance, 'Raya catering'); expect(calls).toEqual([]); });
    it('leaves no words in the audit log', async () => { await say(w.finance, 'Raya catering secret'); const { rows } = await w.db.query<{ detail: unknown; action: string }>(`select action, detail from fingence_workspace.audit where action like 'fin.%' order by id desc limit 1`); expect(rows).toEqual([{ action: 'fin.answered', detail: { kind: 'LARGER' } }]); });
    it('is another business\'s to answer for itself', async () => { await say(w.finance, 'Raya catering'); expect((await list(w.finance, 'DEMO-002')).answers).toEqual([]); });
});

describe('nothing is asked twice', () => {
    it('two people who answer together: the first stays, and the second is told', async () => {
        const both = await Promise.all([say(w.finance, 'Raya catering'), say(w.other, 'A mistake')]);
        expect(both.map(r => r.status).sort()).toEqual([200, 409]); expect((await list(w.admin)).answers).toHaveLength(1);
    });
    it('a skipped question stays skipped for the team, and a teammate who knows may still answer it', async () => {
        expect(await say(w.finance, null)).toMatchObject({ status: 200, answers: [{ answer: null, open: true }] });
        expect(await known(w.other, w.march.run)).toBe(null);
        const id = (await list(w.other)).answers![0].id;
        expect(await change(w.other, id, 'Raya catering')).toMatchObject({ status: 200, answers: [{ answer: 'Raya catering', mine: true, open: false }] });
    });
    it('skipping what a teammate has just answered loses nothing', async () => { await say(w.finance, 'Raya catering'); expect(await say(w.other, null)).toMatchObject({ status: 200, answers: [{ answer: 'Raya catering', mine: false }] }); });
    it('a removed answer is gone from the table and its question stays closed', async () => {
        const id = (await say(w.finance, 'Raya catering')).answers![0].id;
        expect(await change(w.finance, id, null)).toMatchObject({ status: 200, answers: [{ id, answer: null }] });
        expect((await w.db.query(`select 1 from fingence_workspace.fin_answers where answer is not null`)).rows).toEqual([]); expect(await known(w.finance, w.march.run)).toBe(null);
    });
});

describe('who may do what', () => {
    it('a person changes their own answer, an Admin anyone\'s, a teammate neither', async () => {
        const id = (await say(w.finance, 'Raya catering')).answers![0].id;
        expect(await change(w.other, id, 'Something else')).toMatchObject({ status: 403, code: 'NOT_YOURS' }); expect(await change(w.other, id, null)).toMatchObject({ status: 403 });
        expect(await change(w.finance, id, 'Hari Raya catering')).toMatchObject({ status: 200, answers: [{ answer: 'Hari Raya catering' }] });
        expect(await change(w.admin, id, 'Wedding catering')).toMatchObject({ status: 200, answers: [{ answer: 'Wedding catering', by: 'admin@example.invalid', mine: true }] });
    });
    it('what someone without access said, anyone may correct', async () => {
        const id = (await say(w.finance, 'Raya catering')).answers![0].id;
        await w.db.query(`update fingence_workspace.members set active = false where email = 'finance@example.invalid'`);
        try { expect((await list(w.other)).answers).toMatchObject([{ open: true }]); expect(await change(w.other, id, 'Wedding catering')).toMatchObject({ status: 200 }); }
        finally { await w.db.query(`update fingence_workspace.members set active = true where email = 'finance@example.invalid'`); }
    });
    it('nobody without a session, and nothing from another site', async () => {
        for (const r of [await list('fingence_session=nope'), await say('fingence_session=nope', 'Raya catering')]) expect(r.status).toBe(401);
        const r = await giveAnswer(new Request(`http://localhost:3000${PATH}`, { method: 'POST', headers: { host: 'localhost:3000', origin: 'https://elsewhere.example', 'content-type': 'application/json', cookie: w.finance }, body: '{}' }), w.deps); expect(r.status).toBe(403);
    });
    it('a question that the records do not raise, words that are too short or too long, and an unknown answer are refused', async () => {
        expect(await say(w.finance, 'Hello', { key: 'PURPOSE:OUT:payee:zeta holdings' })).toMatchObject({ status: 404 });
        for (const answer of ['', 'x', 'x'.repeat(301)]) expect((await say(w.finance, answer)).status).toBe(400);
        expect((await say(w.finance, 'Hello', { question: 'Did I win?' })).status).toBe(400);
        expect((await change(w.finance, '00000000-0000-4000-8000-000000000000', 'Hello')).status).toBe(404); expect((await list(w.finance)).answers).toEqual([]);
    });
});
