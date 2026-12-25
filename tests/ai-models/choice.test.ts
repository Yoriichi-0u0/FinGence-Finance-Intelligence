import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentField, chooseModel, chosenModel, chosenName, CLAUDE_ID, GB10_ID, groqField, loadModels } from '../../lib/ai-models/choice';
import { writeWithClaude } from '../../lib/ai-report/agent-writer';
import { askAgentTurn } from '../../lib/fin/agent-client';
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
        chooseModel(GB10_ID); expect([chosenModel(), groqField(), agentField(), chosenName()]).toEqual([GB10_ID, {}, { model: GB10_ID }, 'Qwen4']);
        chooseModel(GROQ); expect([groqField(), agentField(), chosenName()]).toEqual([{ model: GROQ }, {}, 'Claude']);
        localStorage.setItem('fingence-ai-model-v1', '<script>'); expect(chosenModel()).toBeNull();
    });
    it('goes back to the usual one when the server no longer offers it', async () => {
        chooseModel(GROQ); answer = () => Response.json({ usual: CLAUDE_ID, models: [{ id: CLAUDE_ID }], left: [] }); await loadModels(); expect(chosenModel()).toBeNull();
        chooseModel(GROQ); answer = () => new Response('', { status: 500 }); expect(await loadModels()).toBeNull(); expect(chosenModel()).toBe(GROQ);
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
    it('with nothing chosen it is as before: no model is named, and Groq stands in for Claude', async () => {
        expect((await askAgentTurn('run', body as never, () => undefined)).go).toBe('OTHER_AI'); expect(sent[0].body).not.toHaveProperty('model');
        expect(await writeWithClaude('abcdef0123456789', { id: 'run' }, () => undefined)).toBeNull();
    });
});
