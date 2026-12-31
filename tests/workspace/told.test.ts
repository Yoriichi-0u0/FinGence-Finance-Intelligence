import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { setAiCallSink } from '../../lib/ai-calls/index';
import { instructionsFor, listTold, tell, untell } from '../../lib/server/workspace/told';
import { savedPeriod } from '../../lib/server/agent/saved-period';
import type { Told } from '../../lib/workspace/told';
import { agentWorld, post } from '../agent/world';
import { scriptedClaude, type Step } from '../agent/claude-script';

/** What the team tells Fin, end to end against the real migrations, with scripted replies in Claude's place. */
let w: Awaited<ReturnType<typeof agentWorld>>;
beforeAll(async () => { w = await agentWorld(); }, 120_000);
beforeEach(() => { vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'assistant'); setAiCallSink(async () => undefined); });
afterEach(async () => { vi.unstubAllEnvs(); setAiCallSink(null); const all = await list(w.finance); for (const t of all.told) await untell(new Request(`http://localhost:3000/api/workspace/told?id=${t.id}`, { method: 'DELETE', headers: { host: 'localhost:3000', origin: 'http://localhost:3000', cookie: t.mine ? w.finance : w.other } }), w.deps); });

type Fields = { fits: boolean; kind?: string; by?: string; name?: string; direction?: string; side?: string; amount?: string; byDay?: number };
const says = (f: Fields): Step => ({ content: [{ type: 'text', text: JSON.stringify({ kind: null, by: null, name: null, direction: null, side: null, amount: null, byDay: null, ...f }) }] });
const list = async (who: string) => { const r = await listTold(new Request('http://localhost:3000/api/workspace/told', { headers: { host: 'localhost:3000', cookie: who } }), w.deps); return await r.json() as { told: Told[]; reads: boolean }; };
const ask = async (who: string, said: string, steps: Step[] = [], kind: 'WATCH' | 'GOAL' = 'WATCH') => { const c = scriptedClaude(steps), r = await tell(post('/api/workspace/told', who, { kind, said, run: kind === 'WATCH' ? w.march.run : null }), { ...w.deps, client: c.client, sleep: async () => undefined }); return { status: r.status, body: await r.json() as { told?: Told[]; code?: string }, sent: c.sent }; };
const drop = (who: string, id: string) => untell(new Request(`http://localhost:3000/api/workspace/told?id=${id}`, { method: 'DELETE', headers: { host: 'localhost:3000', origin: 'http://localhost:3000', cookie: who } }), w.deps);
const RENT = says({ fits: true, kind: 'PAYMENT', by: 'CATEGORY', name: 'Rent', direction: 'OUT', side: 'ABOVE', amount: '3500.00' });

describe('a sentence becomes a rule', () => {
    it('is kept with its words, and the whole team sees it', async () => {
        const r = await ask(w.finance, 'Tell me if rent is ever above 3,500', [RENT]);
        expect(r).toMatchObject({ status: 200, body: { told: [{ kind: 'RULE', said: 'Tell me if rent is ever above 3,500', mine: true, rule: { kind: 'PAYMENT', who: { by: 'CATEGORY', name: 'Rent' }, side: 'ABOVE', amount: '3500.00' } }] } });
        expect((await list(w.other)).told).toMatchObject([{ kind: 'RULE', mine: false, by: 'finance@example.invalid' }]);
        // The names of the period are given, and no amount of the books.
        const first = JSON.parse(String((r.sent[0].body.messages[0] as { content: string }).content)) as Record<string, unknown>;
        expect(Object.keys(first).sort()).toEqual(['categories', 'currency', 'payees', 'sentence']);
    });
    it('is read from the last piece of the reply when an earlier one was left unfinished', async () => {
        const split: Step = { content: [{ type: 'text', text: '{"fits": tr' }, ...(RENT as { content: Record<string, unknown>[] }).content] }, r = await ask(w.finance, 'Tell me if rent is ever above 3,500', [split]);
        expect(r.sent).toHaveLength(1); expect(r).toMatchObject({ status: 200 }); expect(JSON.stringify(r.body)).toMatch(/3500|3,500/);
    });
    it('the last piece counts, also after one that says there is no rule', async () => {
        const pieces = [says({ fits: false }), RENT].flatMap(s => (s as { content: Record<string, unknown>[] }).content), r = await ask(w.finance, 'Tell me if rent is ever above 3,500', [{ content: pieces }]);
        expect(r.sent).toHaveLength(1); expect(r.body.told).toMatchObject([{ kind: 'RULE' }]);
    });
    it('a wrong amount is sent back once, and the corrected reading is used', async () => {
        const wrong = says({ fits: true, kind: 'PAYMENT', by: 'CATEGORY', name: 'Rent', direction: 'OUT', side: 'ABOVE', amount: '35000.00' }), r = await ask(w.finance, 'Tell me if rent is ever above 3,500', [wrong, RENT]);
        expect(r.sent).toHaveLength(2); expect(JSON.stringify(r.sent[1].body.messages)).toContain('the amount 35000.00 is not in the sentence'); expect(r.body.told).toMatchObject([{ kind: 'RULE' }]);
    });
    it.each<[string, Fields]>([
        ['an amount nobody wrote', { fits: true, kind: 'PAYMENT', by: 'ANYONE', direction: 'OUT', side: 'ABOVE', amount: '9999.00' }],
        ['a payee nobody named', { fits: true, kind: 'MISSING', by: 'PAYEE', name: 'Zeta Holdings', direction: 'OUT' }],
        ['a category that is not there', { fits: true, kind: 'MISSING', by: 'CATEGORY', name: 'Space travel', direction: 'OUT' }],
        ['a field left out', { fits: true, kind: 'PAYMENT', by: 'ANYONE', direction: 'OUT', amount: '3500.00' }],
    ])('%s never becomes a rule, however often it is read that way', async (_, f) => {
        const r = await ask(w.finance, 'Tell me if rent is ever above 3,500', [says(f), says(f)]);
        expect(r.body.told).toMatchObject([{ kind: 'NOTE', rule: null }]); expect(r.sent).toHaveLength(2);
    });
    it('a sentence no rule fits is kept as a note', async () => { expect((await ask(w.finance, 'Compare fuel with last year', [says({ fits: false })])).body.told).toMatchObject([{ kind: 'NOTE', rule: null, said: 'Compare fuel with last year' }]); });
    it('when Claude cannot be reached, nothing is kept and the person is told', async () => {
        expect(await ask(w.finance, 'Tell me if rent is ever above 3,500', [{ status: 401 }])).toMatchObject({ status: 503, body: { code: 'NOT_READ' } }); expect((await list(w.finance)).told).toEqual([]);
    });
});
describe('who may do what', () => {
    it('one goal for the team: a new one takes the place of the old one, and no AI is asked', async () => {
        await ask(w.finance, 'Close March with nothing unexplained', [], 'GOAL'); const r = await ask(w.other, 'Close by the 5th', [], 'GOAL');
        expect(r.body.told).toMatchObject([{ kind: 'GOAL', said: 'Close by the 5th', mine: true }]); expect(r.sent).toHaveLength(0);
    });
    it('a Finance user takes back their own, and not a teammate\'s', async () => {
        const id = (await ask(w.finance, 'Compare fuel with last year', [says({ fits: false })])).body.told![0].id;
        expect((await drop(w.other, id)).status).toBe(403); expect((await list(w.other)).told).toHaveLength(1);
        expect((await drop(w.finance, id)).status).toBe(200); expect((await list(w.finance)).told).toEqual([]); expect((await drop(w.finance, id)).status).toBe(404);
    });
    it('nobody without a session reads or writes', async () => {
        expect((await listTold(new Request('http://localhost:3000/api/workspace/told', { headers: { host: 'localhost:3000' } }), w.deps)).status).toBe(401);
        expect((await ask('fingence_session=nope', 'Close by the 5th', [], 'GOAL')).status).toBe(401);
    });
    it('twenty is the most, and the next is refused before Claude is asked', async () => {
        await w.db.query(`insert into fingence_workspace.fin_told (organization_id, member_id, kind, said) select m.organization_id, m.id, 'NOTE', 'Note ' || n from fingence_workspace.members m, generate_series(1, 20) n where m.email = 'finance@example.invalid'`);
        const r = await ask(w.finance, 'Tell me if rent is ever above 3,500', [RENT]); expect(r).toMatchObject({ status: 429, body: { code: 'TOO_MANY' } }); expect(r.sent).toHaveLength(0);
        expect((await ask(w.finance, 'Close by the 5th', [], 'GOAL')).status).toBe(200);
    });
    it('too short, too long and the wrong shape are refused', async () => { for (const said of ['', 'ab', 'x'.repeat(301)]) expect((await ask(w.finance, said, [], 'GOAL')).status).toBe(400); });
});
it('Fin gets the goal and the sentences for its own tasks', async () => {
    const headers = new Headers({ host: 'localhost:3000', cookie: w.other }), p = await savedPeriod(headers, w.march.run, w.deps); if (!p.ok) throw Error(p.reason);
    expect(await instructionsFor(headers, w.deps, p.index.context)).toBe(null);
    await ask(w.finance, 'Close March with nothing unexplained', [], 'GOAL'); await ask(w.finance, 'Tell me if rent is ever above 3,500', [RENT]);
    expect(await instructionsFor(headers, w.deps, p.index.context)).toEqual({ goal: 'Close March with nothing unexplained', instructions: ['Tell me if rent is ever above 3,500'], answers: [] });
});
