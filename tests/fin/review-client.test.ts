import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewReply } from '../../lib/fin/agent-wire';

/** The browser's side of Fin's own review: started once, kept with the run, and quiet about nothing. */
const REVIEWED: ReviewReply = { status: 'REVIEWED', findings: [{ sentences: [[{ text: 'Nothing needs you.' }]] }], nextStep: null, partial: false, by: 'Claude Opus 5.5', switched: false, tools: ['needs_you'], lookups: 1, seconds: 20 };
const RUN = '11111111-1111-4111-8111-111111111111';
let client: typeof import('../../lib/fin/review-client'), store: Map<string, string>, asked: { url: string; body: unknown }[], runs: object[], answer: () => Response;
const stream = (...events: object[]) => new Response(events.map(e => `${JSON.stringify(e)}\n`).join(''), { status: 200 });
const load = async () => { vi.resetModules(); client = await import('../../lib/fin/review-client'); };
beforeEach(async () => {
    store = new Map(); asked = []; runs = [{ id: RUN, processingId: 'abc', filesKept: true }];
    answer = () => stream({ type: 'step', tools: ['needs_you'] }, { type: 'done', reply: REVIEWED });
    vi.stubGlobal('window', {}); vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { if (init?.method === 'POST') { asked.push({ url, body: JSON.parse(String(init.body)) }); return answer(); } return Response.json(url.includes('/history') ? { runs } : { available: true }); });
    await load();
});
afterEach(() => vi.unstubAllGlobals());
const now = async () => undefined;

describe('Fin\'s own review in the browser', () => {
    it('sends only which run it is, shows each step, then what was found', async () => {
        const seen: string[] = []; client.onReview(() => { const s = client.reviewOf('abc'); seen.push(s.status === 'RUNNING' ? `RUNNING ${s.tools}` : s.status); });
        await client.startReview('abc', null, now);
        expect(asked).toEqual([{ url: '/api/ai/agent/review', body: { version: 'fingence-review-v1', run: RUN, processingId: 'abc' } }]);
        expect(seen).toEqual(['RUNNING ', 'RUNNING needs_you', 'DONE']);
        expect(client.reviewOf('abc')).toEqual({ status: 'DONE', reply: REVIEWED });
    });
    it('says that a person asked only when one did: without that, the server takes it as started by itself', async () => {
        await client.startReview('abc', null, now, undefined, true);
        expect(asked).toEqual([{ url: '/api/ai/agent/review', body: { version: 'fingence-review-v1', run: RUN, processingId: 'abc', asked: true } }]);
    });
    it('one left for a click never starts by itself, and still starts on a click', async () => {
        client.leaveReview('abc'); expect([client.wasStarted('abc'), client.reviewOf('abc').status]).toEqual([true, 'IDLE']); await load(); expect(client.wasStarted('abc')).toBe(true);
        await client.startReview('abc', null, now, undefined, true); expect(client.reviewOf('abc').status).toBe('DONE');
    });
    it('what stopped because AI was turned off says that, and not that Claude cannot be reached', async () => {
        answer = () => stream({ type: 'done', reply: { status: 'STOPPED', reason: 'UNAVAILABLE', code: 'AI_OFF' } }); await client.startReview('abc', null, now); expect(client.reviewOf('abc')).toMatchObject({ status: 'ENDED', note: expect.stringMatching(/turned off/) });
    });
    it('has words of its own for every reason the gate can give, and never blames Claude for FinGence\'s own database', async () => {
        const codes = new Set([...readFileSync('lib/server/workspace/session.ts', 'utf8').split('export async function requireRole')[0].matchAll(/refusal: \{ code: '([A-Z_]+)'/g)].map(m => m[1])); expect(codes).toContain('WORKSPACE_UNAVAILABLE');
        for (const code of codes) for (const said of [() => Response.json({ code }, { status: 503 }), () => stream({ type: 'done', reply: { status: 'STOPPED', reason: 'UNAVAILABLE', code } })]) {
            answer = said; store.clear(); await load(); await client.startReview('abc', null, now);
            const note = (client.reviewOf('abc') as { note: string }).note; expect(note, code).not.toMatch(/cannot be reached|could not be finished/); if (code === 'WORKSPACE_UNAVAILABLE') expect(note).toMatch(/FinGence cannot reach its database/);
        }
    });
    it('remembers that a pause held it back, also after a reload, and says so of no other run', async () => {
        client.leaveReview('abc'); await client.startReview('other', null, now); expect([client.reviewLeft('abc'), client.reviewLeft('other')]).toEqual([true, false]); await load(); expect(client.reviewLeft('abc')).toBe(true);
    });
    it('when the team paused it, before it began or halfway, it says that it waits for a click', async () => {
        for (const paused of [() => Response.json({ code: 'FIN_PAUSED' }, { status: 423 }), () => stream({ type: 'step', tools: ['needs_you'] }, { type: 'done', reply: { status: 'STOPPED', reason: 'PAUSED', code: 'FIN_PAUSED' } })]) {
            answer = paused; store.clear(); await load(); await client.startReview('abc', null, now);
            expect(client.reviewOf('abc')).toMatchObject({ status: 'ENDED', note: expect.stringMatching(/paused.*click/) });
        }
    });
    it('a second start while it runs asks for nothing, so it is paid for once', async () => {
        await Promise.all([client.startReview('abc', null, now), client.startReview('abc', null, now)]);
        expect(asked).toHaveLength(1);
    });
    it('is kept with the run after a reload, and one that never finished does not start again by itself', async () => {
        expect(client.wasStarted('abc')).toBe(false);
        await client.startReview('abc', null, now); await load();
        expect(client.reviewOf('abc')).toEqual({ status: 'DONE', reply: REVIEWED });
        answer = () => stream({ type: 'step', tools: ['needs_you'] });
        runs = [{ id: RUN, processingId: 'def', filesKept: true }];
        await client.startReview('def', null, now); await load();
        expect([client.reviewOf('def').status, client.wasStarted('def')]).toEqual(['IDLE', true]);
    });
    it('a run reviewed long ago in this tab is not started, and paid for, again', async () => {
        for (let n = 0; n < 8; n++) { runs = [{ id: RUN, processingId: `run${n}`, filesKept: true }]; await client.startReview(`run${n}`, null, now); }
        await load();
        expect(client.reviewOf('run0').status).toBe('IDLE');
        expect(client.wasStarted('run0')).toBe(true);
    });
    it('waits for a run that is still being saved, then says so when it never is', async () => {
        vi.useFakeTimers({ now: 0 }); runs = [];
        await client.startReview('abc', null, async ms => { vi.setSystemTime(Date.now() + ms); runs = [{ id: RUN, processingId: 'abc', filesKept: true }]; });
        expect(client.reviewOf('abc').status).toBe('DONE');
        await client.startReview('never', null, async ms => { vi.setSystemTime(Date.now() + ms); });
        expect(client.reviewOf('never')).toMatchObject({ status: 'ENDED', note: expect.stringMatching(/not in History/) });
        expect(asked).toHaveLength(1); vi.useRealTimers();
    });
    it('says why there is nothing to show, in words', async () => {
        const note = async (response: () => Response) => { answer = response; await load(); await client.startReview('abc', { id: RUN }, now); const s = client.reviewOf('abc'); return s.status === 'ENDED' ? s.note : s.status; };
        expect(await note(() => Response.json({ code: 'BUSY' }, { status: 409 }))).toMatch(/another tab/);
        expect(await note(() => Response.json({ code: 'AI_OFF' }, { status: 403 }))).toMatch(/turned off/);
        expect(await note(() => stream({ type: 'done', reply: { status: 'STOPPED', reason: 'CHECK_FAILED', code: 'CHECK_OPEN_ITEMS' } }))).toMatch(/did not pass/);
        expect(await note(() => stream({ type: 'done', reply: { status: 'STOPPED', reason: 'UNAVAILABLE', code: 'HTTP_402' } }))).toMatch(/cannot be reached/);
        expect(await note(() => stream({ type: 'step', tools: [] }))).toMatch(/could not be finished/);
    });
});
