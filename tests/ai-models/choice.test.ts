import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentField, insideIsPossible, chooseModel, chosenModel, chosenName, CLAUDE_ID, GB10_ID, groqField, loadModels } from '../../lib/ai-models/choice';
import { writeWithClaude } from '../../lib/ai-report/agent-writer';
import { agentAvailable, askAgentTurn, taskAvailable } from '../../lib/fin/agent-client';
import { runTaskStore } from '../../lib/fin/run-task';
import { gatewayQaModel } from '../../lib/grounded-qa/client';

/** The choice in this browser, and that each request follows it. Only `fetch` and the storage are stand-ins. */
const GROQ = 'qwen/qwen3.8-27b', body = { processingId: 'abcdef0123456789', name: 'Fin', tone: 'concise', page: null, turns: [{ role: 'user', text: 'Hi' }] } as const;
let sent: { url: string; body: Record<string, unknown> }[] = [], answer: () => Response;
beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } });
    sent = []; answer = () => Response.json({ code: 'UNAVAILABLE' }, { status: 503 });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => { sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {} }); return answer(); });
    chooseModel(null);
});
afterEach(() => { chooseModel(null); vi.unstubAllGlobals(); });

describe('the choice', () => {
    it('is nothing at first, is kept, and ignores what is not a model', () => {
        expect([chosenModel(), groqField(), agentField()]).toEqual([null, {}, {}]);
        chooseModel(GB10_ID); expect([chosenModel(), agentField(), chosenName()]).toEqual([GB10_ID, { model: GB10_ID }, 'Qwen4']);
        chooseModel(GROQ); expect([groqField(), agentField(), chosenName()]).toEqual([{ model: GROQ }, {}, 'Claude']);
        localStorage.setItem('fingence-ai-model-v1', '<script>'); expect(chosenModel()).toBeNull();
    });
    it('someone who chose Claude keeps Claude when a newer one takes over', () => {
        localStorage.setItem('fingence-ai-model-v1', 'claude-opus-5-5'); expect([chosenModel(), groqField(), agentField()]).toEqual([CLAUDE_ID, {}, { model: CLAUDE_ID }]);
    });
    it('is never taken back by itself: one that is not offered now is shown as such, or the next question would go to another company', async () => {
        answer = () => Response.json({ usual: CLAUDE_ID, models: [{ id: CLAUDE_ID, ready: true }], left: [] });
        for (const id of [GB10_ID, GROQ]) { chooseModel(id); expect((await loadModels())!.models.at(-1)).toMatchObject({ id, ready: false }); expect(chosenModel()).toBe(id); }
        answer = () => new Response('', { status: 500 }); expect(await loadModels()).toBeNull(); expect(chosenModel()).toBe(GROQ);
    });
});
describe('each request follows it', () => {
    it('a Groq model answers from the start: Claude is not asked, and no note says that something went wrong', async () => {
        chooseModel(GROQ); expect(await askAgentTurn('run', body as never, () => undefined)).toEqual({ go: 'OTHER_AI', note: '', code: 'CHOSEN' }); expect(sent).toEqual([]);
        expect(await writeWithClaude('abcdef0123456789', { id: 'run' }, () => undefined)).toBeNull(); expect(sent).toEqual([]);
        await gatewayQaModel.call({ stage: 'plan' } as never).catch(() => undefined); expect(sent[0].body.model).toBe(GROQ);
    });
    it('Qwen4 is named to the server, and when it fails nothing goes to Groq', async () => {
        chooseModel(GB10_ID);
        const down = await askAgentTurn('run', body as never, () => undefined);
        expect([sent[0].body.model, down.go]).toEqual([GB10_ID, 'RULES']); expect('note' in down && down.note).toMatch(/^Qwen4 cannot be reached/);
        expect((await askAgentTurn(null, body as never, () => undefined)).go).toBe('RULES');
        expect((await writeWithClaude('abcdef0123456789', { id: 'run' }, () => undefined))?.runs).toBeTruthy();
    });
    it('with Qwen4 chosen, the smaller path sends nothing at all, and names it where a page still asks', async () => {
        chooseModel(GB10_ID); await expect(gatewayQaModel.call({ stage: 'plan' } as never)).rejects.toMatchObject({ code: 'MODEL_INSIDE_ONLY' }); expect(sent).toEqual([]);
        expect(groqField()).toEqual({ model: GB10_ID });
    });
    it('a choice changed while Qwen4 writes the report does not hand the report to Groq', async () => {
        chooseModel(GB10_ID); const writing = writeWithClaude('abcdef0123456789', { id: 'run' }, () => undefined); chooseModel(null);
        expect(await writing).not.toBeNull(); expect(sent[0].body.model).toBe(GB10_ID);
    });
    it('nor does choosing Qwen4 while Claude writes it: that report stays with Claude, whose stand-in is Groq', async () => {
        const writing = writeWithClaude('abcdef0123456789', { id: 'run' }, () => undefined); chooseModel(GB10_ID); await writing; expect(sent[0].body).not.toHaveProperty('model');
    });
    it('a review or month-end check goes to the model that was chosen when it was started, however long the run takes to be saved', async () => {
        vi.stubGlobal('sessionStorage', localStorage); chooseModel(GB10_ID);
        const store = runTaskStore<{ status: string }, { status: string }>('month-end', 'v', (r): r is { status: string } => r.status === 'CHECKED'), started = store.start('fedcba9876543210', { id: 'run' });
        chooseModel(null); await started;
        expect(sent.filter(s => s.body.version === 'v').map(s => s.body.model)).toEqual([GB10_ID]);
    });
    it('Qwen4 can do a task that Claude is not turned on for, but only for someone who chose it', async () => {
        answer = () => Response.json({ available: false, inside: true });
        expect([await taskAvailable('report'), await agentAvailable()]).toEqual([false, false]); chooseModel(GB10_ID); expect([await taskAvailable('report'), await agentAvailable()]).toEqual([true, true]);
        answer = () => Response.json({ available: false }); expect(await taskAvailable('report')).toBe(false);
    });
    it('while the list cannot be read, only a person or a computer with Qwen4 has to wait for it', async () => {
        answer = () => Response.json({ available: true }); await agentAvailable(); expect(insideIsPossible()).toBe(false);
        chooseModel(GB10_ID); expect(insideIsPossible()).toBe(true); chooseModel(null);
        answer = () => Response.json({ available: true, inside: true }); await agentAvailable(); expect(insideIsPossible()).toBe(true);
        answer = () => Response.json({ available: true }); await agentAvailable(); expect(insideIsPossible()).toBe(false);
    });
    it('gives the server\'s own reason when there is one', async () => {
        chooseModel(GB10_ID); answer = () => Response.json({ code: 'OTHER_PERIOD', reason: 'The saved run is not the period on screen, so Claude did not read it.' }, { status: 409 });
        const r = await askAgentTurn('run', body as never, () => undefined); expect([r.go, 'note' in r && r.note]).toEqual(['RULES', expect.stringMatching(/not the period on screen, so Qwen4 did not read it/)]);
    });
    it('Claude chosen where it does not write reports still lets Groq write it, as before', async () => {
        chooseModel(CLAUDE_ID); answer = () => Response.json({ code: 'MODEL_NOT_AVAILABLE' }, { status: 400 }); expect(await writeWithClaude('abcdef0123456789', { id: 'run' }, () => undefined)).toBeNull();
    });
    it('with nothing chosen it is as before: no model is named, and Groq stands in for Claude', async () => {
        expect((await askAgentTurn('run', body as never, () => undefined)).go).toBe('OTHER_AI'); expect(sent[0].body).not.toHaveProperty('model');
        expect(await writeWithClaude('abcdef0123456789', { id: 'run' }, () => undefined)).toBeNull();
    });
});
