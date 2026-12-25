import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { chooseModel } from '../../lib/ai-models/choice';
import { CLAUDE_ID, GB10_ID, type ModelList } from '../../lib/ai-models/index';
const { goesTo, groupsOf, idToKeep, inUse, ModelChoices, nameOf, offered, reviewerOf } = await import('../../components/fin/models');
const { askFin } = await import('../../components/fin/fin');
const { ReviewCard } = await import('../../components/fin/review');
const { MonthEndCard } = await import('../../components/fin/month-end');

/** What a person sees of the AI models: which one works for them, what each is for, and where their question goes. */
const GROQ_NOTE = 'For answers and the AI report. Fast, with a small daily allowance.';
const claude = { id: CLAUDE_ID, name: 'Claude Opus 5.5', from: 'Anthropic', does: 'EVERYTHING', ready: true, note: 'Looks things up step by step.' } as const;
const qwen = { id: GB10_ID, name: 'Qwen4 35B', from: 'GB10 at SAIC', does: 'EVERYTHING', ready: true, note: 'Runs inside SAIC.' } as const;
const oss = { id: 'openai/gpt-oss-120b', name: 'GPT OSS 120B', from: 'Groq', does: 'ANSWERS', ready: true, note: GROQ_NOTE } as const, small = { ...oss, id: 'openai/gpt-oss-20b', name: 'GPT OSS 20B' } as const;
const list = (more: Partial<ModelList> = {}): ModelList => ({ usual: CLAUDE_ID, models: [claude, qwen, oss, small], left: [{ id: 'whisper', name: 'Whisper', why: 'It is made for speech, not for text.' }, { id: 'orpheus', name: 'Orpheus', why: 'It is made for speech, not for text.' }, { id: 'guard', name: 'Guard', why: 'It is made for safety checks, not for answers.' }], ...more });
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim();
const draw = (l: ModelList, chosen: string | null) => renderToStaticMarkup(createElement(ModelChoices, { list: l, chosen, assistant: 'Biru', onChoose: () => undefined }));
const option = (html: string, name: string) => html.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*${name}.*?</button>`, 's'))![0];

describe('the model that works for a person', () => {
    it('is the usual one until they choose, and again when their choice is no longer offered', () => {
        expect(inUse(list(), null)?.id).toBe(CLAUDE_ID); expect(inUse(list(), GB10_ID)?.id).toBe(GB10_ID); expect(inUse(list(), 'gone')?.id).toBe(CLAUDE_ID); expect(inUse(null, GB10_ID)).toBeNull();
    });
    it('is the usual one for the review and the month-end check when the chosen one only answers', () => {
        expect(reviewerOf(list(), oss.id)?.id).toBe(CLAUDE_ID); expect(reviewerOf(list(), GB10_ID)?.id).toBe(GB10_ID); expect(reviewerOf(list({ usual: oss.id, models: [oss, small] }), oss.id)).toBeNull();
    });
    it('has a name before the list is there, too', () => { expect([nameOf(null, null), nameOf(null, GB10_ID), nameOf(list(), null), nameOf(list(), oss.id)]).toEqual(['Claude', 'Qwen4', 'Claude Opus 5.5', 'GPT OSS 120B']); });
    it('is not asked about where there is nothing to choose', () => { expect([offered(null), offered(list({ models: [] })), offered(list({ models: [claude] })), offered(list())]).toEqual([false, false, false, true]); });
    it('is kept as "the usual one" only for Claude: a model inside SAIC is always named, so nothing else steps in for it', () => {
        expect([idToKeep(list(), CLAUDE_ID), idToKeep(list(), oss.id), idToKeep(list({ usual: GB10_ID, models: [qwen, oss] }), GB10_ID)]).toEqual([null, oss.id, GB10_ID]);
    });
    it('and the person is told where their question goes', () => {
        expect(goesTo(claude)).toMatch(/sent to Anthropic\.$/); expect(goesTo(oss)).toMatch(/sent to Groq\.$/); expect(goesTo(qwen)).toMatch(/no outside AI company\.$/); expect(goesTo(qwen)).not.toMatch(/Anthropic|Groq/);
    });
});

describe('the list', () => {
    it('stands in groups by where a model runs, and says a note that all of a group share once', () => {
        expect(groupsOf(list()).map(g => [g.from, g.models.length, g.note, g.answersOnly])).toEqual([['Anthropic', 1, null, false], ['GB10 at SAIC', 1, null, false], ['Groq', 2, GROQ_NOTE, true]]);
        const text = words(draw(list(), null)); expect(text.split(GROQ_NOTE)).toHaveLength(2); for (const said of ['Anthropic', 'GB10 at SAIC', 'Groq', claude.note, qwen.note]) expect(text).toContain(said);
    });
    it('marks the one that answers now, for the eye and for a screen reader, and only that one', () => {
        for (const [chosen, name] of [[null, 'Claude Opus 5.5'], [oss.id, 'GPT OSS 120B']] as const) { const html = draw(list(), chosen); expect(html.match(/aria-checked="true"/g)).toHaveLength(1); expect(option(html, name)).toContain('aria-checked="true"'); expect(option(html, name)).toContain('<svg'); }
    });
    it('shows one that does not answer right now, which cannot be chosen', () => {
        const off = option(draw(list({ models: [claude, { ...qwen, ready: false }] }), null), 'Qwen4 35B'); expect(off).toContain('aria-disabled="true"'); expect(words(off)).toContain('Not reachable right now'); expect(option(draw(list(), null), 'Qwen4 35B')).not.toContain('aria-disabled');
    });
    it('says that the review and the month-end check stay with the usual model', () => {
        expect(words(draw(list(), null))).toContain("Biru's own review and the month-end check stay with Claude Opus 5.5."); expect(words(draw(list({ usual: oss.id, models: [oss, small] }), null))).not.toContain('month-end');
    });
    it('keeps what cannot be used behind one closed line, each reason once with its models', () => {
        const html = draw(list(), null), folded = html.match(/<details.*?<\/details>/s)![0]; expect(folded).not.toMatch(/<details[^>]* open/);
        expect(words(folded)).toBe("3 more Groq models cannot be used here It is made for speech, not for text. Whisper, Orpheus It is made for safety checks, not for answers. Guard");
        expect(draw(list({ left: [] }), null)).not.toContain('<details');
    });
});

describe('the two checks name the model that works', () => {
    const review = (state: object, model?: string) => words(renderToStaticMarkup(createElement(ReviewCard, { state: state as never, name: 'Biru', model, onStart: () => undefined })));
    const month = (state: object, model?: string) => words(renderToStaticMarkup(createElement(MonthEndCard, { state: state as never, name: 'Biru', model, open: 2, onStart: () => undefined })));
    it('before, while and after', () => {
        for (const card of [review, month]) {
            expect(card({ status: 'IDLE' }, 'Qwen4 35B')).toMatch(/uses Qwen4 35B/); expect(card({ status: 'IDLE' })).toMatch(/uses Claude/);
            expect(card({ status: 'RUNNING', tools: [], steps: [] }, 'Qwen4 35B')).toMatch(/Qwen4 35B/);
            const ended = card({ status: 'ENDED', note: 'Claude cannot be reached right now.' }, 'Qwen4 35B'); expect(ended).toContain('Qwen4 35B cannot be reached right now.'); expect(ended).not.toContain('Claude');
        }
    });
});

describe('a message to the assistant without the agent', () => {
    it('carries the Groq model a person chose, and names none otherwise', async () => {
        const sent: Record<string, unknown>[] = [], req = { version: 'x', name: 'Fin' } as never;
        vi.stubGlobal('fetch', async (_: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body)) as Record<string, unknown>); return Response.json({ content: {} }); });
        try { for (const id of [null, GB10_ID, oss.id]) { chooseModel(id); await askFin(req); } } finally { chooseModel(null); vi.unstubAllGlobals(); }
        expect(sent.map(b => b.model)).toEqual([undefined, undefined, oss.id]); expect(sent[2].name).toBe('Fin');
    });
});
