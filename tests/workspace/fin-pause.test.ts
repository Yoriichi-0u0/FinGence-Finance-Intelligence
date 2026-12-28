import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { runAsCaller, runByItself, setAiCallSink, withAiCall } from '../../lib/ai-calls/index';
import { AGENT_VERSION, MONTH_END_VERSION, REVIEW_VERSION } from '../../lib/fin/agent-wire';
import { agentAnswer, monthEndRun, reviewRun } from '../../lib/server/agent/http';
import { changeFinPause, finWork } from '../../lib/server/workspace/fin-work';
import * as h from '../../lib/server/workspace/handlers';
import { suggestAfterJob } from '../../lib/server/reconciliation/suggest-after-job';
import { byItselfRefusal, processingGate } from '../../lib/server/workspace/session';
import { rpc } from '../../lib/server/workspace/store';
import type { FinWork } from '../../lib/workspace/fin-work';
import { agentWorld, post } from '../agent/world';
import { scriptedClaude, type Step } from '../agent/claude-script';

/**
 * Pausing what Fin does by itself, and the list of what it did, end to end against the real migrations. The calls go to the real log of the
 * database, because that is where "no AI call starts without a click" is checked. Only Claude's replies are scripted.
 */
let w: Awaited<ReturnType<typeof agentWorld>>;
beforeAll(async () => { w = await agentWorld(); }, 120_000);
beforeEach(async () => {
    vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'assistant,review,month-end'); vi.stubEnv('VERCEL', ''); for (const k of ['FINGENCE_AI_BUDGET_REST_URL', 'UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL']) vi.stubEnv(k, '');
    setAiCallSink(async (call, caller, work) => { const r = await rpc('fingence_workspace_record_ai_call', { p_call: { ...call, ...caller, ...work } }, w.deps.store, w.deps.transport); if (!r.ok) throw Error(r.error); });
    await w.db.exec('delete from fingence_workspace.ai_calls; update fingence_workspace.organizations set fin_paused_at = null, fin_paused_by = null;');
});
afterEach(() => { vi.unstubAllEnvs(); setAiCallSink(null); });

const get = (path: string, cookie?: string) => new Request(`http://localhost:3000${path}`, { headers: { host: 'localhost:3000', ...(cookie ? { cookie } : {}) } });
const pause = async (who: string | undefined, paused: boolean) => { const r = await changeFinPause(post('/api/workspace/fin', who, { paused }), w.deps); return { status: r.status, body: await r.json() as { paused?: boolean; code?: string } }; };
const list = async (who?: string) => { const r = await finWork(get('/api/workspace/fin', who), w.deps); return { status: r.status, body: await r.json() as FinWork }; };
const session = async (who: string) => (await h.session(get('/api/workspace/session', who), { ...w.deps, attempts: async () => true })).json() as Promise<{ fin: { paused: boolean } }>;
const usage = { input_tokens: 1000, output_tokens: 100 };
const look: Step = { usage, content: [{ type: 'tool_use', id: 'call_1', name: 'needs_you', input: {} }] };
const wrong: Step = { usage, content: [{ type: 'text', text: 'not an answer' }] };
const TASKS = { review: { run: reviewRun, version: REVIEW_VERSION, more: {} }, 'month-end': { run: monthEndRun, version: MONTH_END_VERSION, more: { part: 'FIRST' } } } as const;
/** One of Fin's own tasks over the run with an open payment. `asked`: a person clicked. The replies never pass a check: only who may start, and what is logged, matters here. */
async function task(name: keyof typeof TASKS, asked: boolean, steps: Parameters<typeof scriptedClaude>[0] = [look, wrong, wrong, wrong], who = w.finance) {
    const t = TASKS[name], c = scriptedClaude(steps), r = await t.run(post(`/api/ai/agent/${name}`, who, { version: t.version, ...w.open, ...t.more, ...(asked ? { asked: true } : {}) }), { ...w.deps, client: c.client, sleep: async () => undefined });
    const lines = (await r.text()).trim().split('\n').map(l => JSON.parse(l) as { code?: string; reply?: { status: string; reason?: string } });
    return { status: r.status, code: lines[0].code, reply: lines.at(-1)!.reply, sent: c.sent.length };
}
const question = async (who = w.finance) => { const c = scriptedClaude([wrong, wrong]); const r = await agentAnswer(post('/api/ai/agent', who, { version: AGENT_VERSION, ...w.open, name: 'Fin', tone: 'concise', page: '/', turns: [{ role: 'user', text: 'What was our net cash movement?' }] }), { ...w.deps, client: c.client, sleep: async () => undefined }); await r.text(); return c.sent.length; };
type Row = { feature: string; by_itself: boolean | null; work_id: string | null; processing_id: string | null };
const logged = async () => (await w.db.query<Row>('select feature, by_itself, work_id::text, processing_id from fingence_workspace.ai_calls order by occurred_at')).rows;

describe('with pause on, no AI call starts without a click', () => {
    it.each(['review', 'month-end'] as const)('%s does not start by itself, and nothing reaches Claude or the log', async name => {
        await pause(w.finance, true);
        expect(await task(name, false)).toMatchObject({ status: 423, code: 'FIN_PAUSED', sent: 0 }); expect(await logged()).toEqual([]);
    });
    it.each(['review', 'month-end'] as const)('%s still works on a click, and the log says that a person asked', async name => {
        await pause(w.finance, true);
        const r = await task(name, true); expect(r.status).toBe(200); expect(r.sent).toBeGreaterThan(1);
        const rows = await logged(); expect(rows).toHaveLength(r.sent); expect(rows.every(x => x.by_itself === false)).toBe(true);
    });
    it('a question still gets its answer', async () => { await pause(w.finance, true); expect(await question()).toBeGreaterThan(0); expect((await logged()).every(x => x.by_itself === false)).toBe(true); });
    it('it counts for the whole team, not only for whoever pressed it', async () => { await pause(w.other, true); expect(await task('review', false)).toMatchObject({ status: 423, sent: 0 }); });
    it('what is already going on stops before its next call, and says why', async () => {
        const r = await task('month-end', false, [async () => { await pause(w.other, true); return look; }, look, look]);
        expect(r).toMatchObject({ status: 200, sent: 1, reply: { status: 'STOPPED', reason: 'PAUSED' } }); expect(await logged()).toHaveLength(1);
    });
    it('what a person asked for goes on when someone pauses in the middle', async () => { expect((await task('month-end', true, [async () => { await pause(w.other, true); return look; }, wrong, wrong, wrong])).sent).toBeGreaterThan(1); });
    it('and works by itself again once pause is off', async () => { await pause(w.finance, true); await pause(w.finance, false); expect((await task('review', false)).sent).toBeGreaterThan(1); });
});

describe('the door for work nobody asked for', () => {
    const org = async () => (await w.db.query<{ org: string; id: string }>(`select organization_id::text org, id::text from fingence_workspace.members where email = 'finance@example.invalid'`)).rows[0];
    const caller = async () => { const o = await org(); return { organizationId: o.org, memberId: o.id, jobId: null }; };
    const call = (run: () => Promise<unknown>) => withAiCall({ feature: 'recon-suggest', model: 'openai/gpt-oss-120b' }, run);
    it('asks before every single call, and a refused one never runs and is not in the log', async () => {
        const run = vi.fn(async () => ({})), refusal = byItselfRefusal(new Headers({ host: 'localhost:3000', cookie: w.finance }), w.deps.store, w.deps.transport), c = await caller();
        await runByItself(c, refusal, () => call(run)); await pause(w.finance, true);
        await expect(runByItself(c, refusal, () => call(run))).rejects.toMatchObject({ code: 'FIN_PAUSED' });
        expect(run).toHaveBeenCalledTimes(1); expect(await logged()).toMatchObject([{ feature: 'recon-suggest', by_itself: true }]);
    });
    it('also stops when AI is turned off, the person is signed out, or the database does not answer', async () => {
        const refusal = (cookie: string, transport = w.deps.transport) => byItselfRefusal(new Headers({ host: 'localhost:3000', cookie }), w.deps.store, transport)();
        expect(await refusal(w.finance)).toBe(null); expect(await refusal('fingence_session=nope')).toBe('SESSION_ENDED');
        expect(await refusal(w.finance, async () => { throw Error('down'); })).toBe('WORKSPACE_UNAVAILABLE');
        await w.db.exec('update fingence_workspace.organizations set ai_enabled = false'); try { expect(await refusal(w.finance)).toBe('AI_OFF'); } finally { await w.db.exec('update fingence_workspace.organizations set ai_enabled = true'); }
    });
    it('inside a person\'s own work, such as a job they sent, its call is still marked as nobody\'s click', async () => {
        const c = await caller(); await runAsCaller(c, async () => { await call(async () => ({})); await runByItself(c, async () => null, () => call(async () => ({}))); await call(async () => ({})); });
        const rows = await logged(); expect(rows.map(r => r.by_itself)).toEqual([false, true, false]); expect(rows[0].work_id).toBe(rows[2].work_id); expect(rows[1].work_id).not.toBe(rows[0].work_id);
    });
});

describe('the matching suggestions after a server job, which no button asks for', () => {
    const after = async (more: Partial<Parameters<typeof suggestAfterJob>[1]> = {}) => {
        const headers = new Headers({ host: 'localhost:3000', cookie: w.finance }), gate = await processingGate(headers, {}, w.deps.store, w.deps.transport), save = vi.fn(async () => { await withAiCall({ feature: 'recon-suggest', model: 'openai/gpt-oss-120b' }, async () => ({})); });
        if ('refusal' in gate) throw Error(gate.refusal.code);
        const context = { processingId: w.march.processingId } as Parameters<typeof suggestAfterJob>[0], principal = gate.principal!;
        await runAsCaller({ organizationId: principal.organization.id, memberId: principal.memberId, jobId: null }, () => suggestAfterJob(context, { headers, principal, jobId: '00000000-0000-4000-8000-000000000001', client: 'x', startedAt: Date.now(), allowed: () => true, save, store: w.deps.store, transport: w.deps.transport, ...more }));
        return save.mock.calls.length;
    };
    it('are made, and logged as started by itself, with the period', async () => { expect(await after()).toBe(1); expect(await logged()).toMatchObject([{ feature: 'recon-suggest', by_itself: true, processing_id: w.march.processingId }]); });
    it('are not made with pause on', async () => { await pause(w.other, true); expect(await after()).toBe(0); expect(await logged()).toEqual([]); });
    it('are made when Fin went on before the job ended: they were never due during the pause, as with the month-end check in the browser', async () => {
        await pause(w.finance, true); const sent = await processingGate(new Headers({ host: 'localhost:3000', cookie: w.finance }), {}, w.deps.store, w.deps.transport); if ('refusal' in sent) throw Error(sent.refusal.code); expect(sent.principal!.fin!.paused).toBe(true);
        await pause(w.finance, false); expect(await after({ principal: sent.principal })).toBe(1);
    });
    it('nor for someone they are off for, nor when the job took too long', async () => { expect(await after({ allowed: () => false })).toBe(0); expect(await after({ startedAt: Date.now() - 231_000 })).toBe(0); });
});

describe('who may pause', () => {
    it('everyone, and each session says so', async () => {
        expect((await session(w.other)).fin.paused).toBe(false); expect(await pause(w.finance, true)).toEqual({ status: 200, body: { paused: true } }); expect((await session(w.other)).fin.paused).toBe(true);
        expect((await list(w.other)).body.paused).toMatchObject({ by: 'finance@example.invalid', mine: false, mayResume: false }); expect((await list(w.finance)).body.paused).toMatchObject({ mine: true, mayResume: true });
    });
    it('a teammate\'s pause is ended by them or an Admin, and pausing again does not take it over', async () => {
        await pause(w.finance, true); await pause(w.other, true);
        expect((await list(w.other)).body.paused).toMatchObject({ by: 'finance@example.invalid' }); expect(await pause(w.other, false)).toMatchObject({ status: 403, body: { code: 'NOT_YOURS' } });
        expect((await list(w.admin)).body.paused).toMatchObject({ mayResume: true }); expect(await pause(w.admin, false)).toEqual({ status: 200, body: { paused: false } });
    });
    it('anyone may end the pause of someone who can no longer sign in', async () => {
        await pause(w.finance, true); await w.db.exec(`update fingence_workspace.members set active = false where email = 'finance@example.invalid'`);
        try { expect((await list(w.other)).body.paused).toMatchObject({ mayResume: true }); expect((await pause(w.other, false)).status).toBe(200); } finally { await w.db.exec(`update fingence_workspace.members set active = true where email = 'finance@example.invalid'`); }
    });
    it('nobody without a session, from another site, or with another body', async () => {
        expect((await pause(undefined, true)).status).toBe(401); expect((await list()).status).toBe(401);
        expect((await changeFinPause(new Request('http://localhost:3000/api/workspace/fin', { method: 'POST', headers: { host: 'localhost:3000', origin: 'https://evil.example', 'content-type': 'application/json', cookie: w.finance }, body: '{"paused":true}' }), w.deps)).status).toBe(403);
        for (const body of [{}, { paused: 'yes' }, { paused: true, more: 1 }]) expect((await changeFinPause(post('/api/workspace/fin', w.finance, body), w.deps)).status).toBe(400);
        expect((await session(w.finance)).fin.paused).toBe(false);
    });
    it('each change is in the audit trail once', async () => {
        await w.db.exec(`delete from fingence_workspace.audit where action like 'fin.%'`); await pause(w.finance, true); await pause(w.finance, true); await pause(w.finance, false); await pause(w.finance, false);
        expect((await w.db.query<{ action: string }>(`select action from fingence_workspace.audit where action like 'fin.%' order by id`)).rows.map(r => r.action)).toEqual(['fin.paused', 'fin.resumed']);
    });
});

describe('what Fin did', () => {
    it('is one line for each piece of work, with its time, its cost, the period and who started it', async () => {
        const mine = await task('review', false), asked = await task('month-end', true, undefined, w.other), { body } = await list(w.finance);
        expect(body.works).toHaveLength(2);
        expect(body.works[0]).toMatchObject({ feature: 'fin-month-end', byItself: false, by: 'other@example.invalid', mine: false, calls: asked.sent });
        expect(body.works[1]).toMatchObject({ feature: 'fin-review', byItself: true, by: 'finance@example.invalid', mine: true, calls: mine.sent, period: '2026-03', business: expect.any(String), status: 'OK', verdict: 'WITHHELD' });
        expect(body.works[1].seconds).toBeGreaterThanOrEqual(0); expect(body.works[1].usd).toBeGreaterThan(0);
        expect(body.totals.byItself).toEqual({ works: 1, usd: expect.closeTo(body.works[1].usd!, 6), unpriced: 0 }); expect(body.totals.asked).toEqual({ works: 1, usd: expect.closeTo(body.works[0].usd!, 6), unpriced: 0 });
    });
    it('a teammate\'s questions are only for an Admin, in the list and in the totals', async () => {
        await question(w.finance);
        expect((await list(w.finance)).body.works).toMatchObject([{ feature: 'fin-assistant', mine: true }]); expect((await list(w.admin)).body.works).toHaveLength(1);
        expect((await list(w.other)).body).toMatchObject({ works: [], totals: { asked: { works: 0 } } });
    });
    it('holds nothing of what was sent, answered or found', async () => { await task('review', false); expect(JSON.stringify((await list(w.finance)).body)).not.toMatch(/not an answer|JALAN|\d,\d{3}\.\d\d/i); });
    it('leaves out calls from before it was recorded who started them: nobody can say what they belong to', async () => {
        await w.db.exec(`insert into fingence_workspace.ai_calls (organization_id, feature, provider, model, status, latency_ms) select id, 'fin-review', 'ANTHROPIC', 'claude-opus-5-5', 'OK', 5 from fingence_workspace.organizations`);
        expect((await list(w.admin)).body.works).toEqual([]);
    });
    it('one without a known price is not counted as free', async () => {
        const o = (await w.db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id;
        await runAsCaller({ organizationId: o, memberId: null, jobId: null }, () => withAiCall({ feature: 'layout-interpretation', model: 'some/new-model' }, async () => ({ id: 'x', usage: { prompt_tokens: 1, completion_tokens: 1 } })));
        expect((await list(w.finance)).body).toMatchObject({ works: [{ usd: null, unpriced: 1 }], totals: { asked: { works: 1, usd: null, unpriced: 1 } } });
    });
    it('a question that code refused before any AI was asked is not the AI\'s work', async () => {
        const c = scriptedClaude([]); await (await agentAnswer(post('/api/ai/agent', w.finance, { version: AGENT_VERSION, ...w.open, name: 'Fin', tone: 'concise', page: '/', turns: [{ role: 'user', text: 'Should we invest the spare cash?' }] }), { ...w.deps, client: c.client })).text();
        expect(await logged()).toHaveLength(1); expect((await list(w.finance)).body.works).toEqual([]);
    });
    it('one that started by itself stays in the list, however much was asked for since', async () => {
        await task('review', false);
        await w.db.exec(`insert into fingence_workspace.ai_calls (organization_id, feature, provider, model, status, latency_ms, by_itself, work_id, occurred_at) select id, 'report-explain', 'GROQ', 'openai/gpt-oss-120b', 'OK', 5, false, gen_random_uuid(), now() + interval '1 minute' from fingence_workspace.organizations, generate_series(1, 105)`);
        const { works, limit, totals } = (await list(w.finance)).body; expect(totals.asked.works).toBe(105); expect(works).toHaveLength(limit + 1); expect(works.at(-1)).toMatchObject({ byItself: true });
    });
    it('the Technical log says for each call whether it was started by itself', async () => {
        await task('review', false); await question();
        const out = await (await h.technicalLog(get('/api/workspace/log?days=1', w.admin), { ...w.deps, attempts: async () => true })).json() as { aiCalls: { feature: string; byItself: boolean | null }[] };
        expect(new Set(out.aiCalls.map(c => `${c.feature} ${c.byItself}`))).toEqual(new Set(['fin-review true', 'fin-assistant false']));
    });
    it('only the service role may call the new functions', async () => {
        for (const fn of ['fingence_workspace_fin_work(text, timestamptz)', 'fingence_workspace_pause_fin(text, boolean)']) expect((await w.db.query(`select has_function_privilege('anon', 'public.${fn}', 'execute') anon, has_function_privilege('authenticated', 'public.${fn}', 'execute') person, has_function_privilege('service_role', 'public.${fn}', 'execute') service`)).rows[0]).toEqual({ anon: false, person: false, service: true });
    });
});
