import { beforeAll, describe, expect, it } from 'vitest';
import { catalogue, groundingIndex, type GroundingIndex } from '../../lib/grounded-qa/tools';
import type { Fact } from '../../lib/grounded-qa/facts';
import { ANSWER_FORMAT, checkAnswer, NEXT_STEPS, plainWords, type AnswerContext } from '../../lib/fin/answer';
import { FIN_LINKS } from '../../lib/fin/contracts';
import { periodCategories } from '../../lib/fin/question-filter';
import { runFinTool } from '../../lib/fin/tools';
import { phase1 } from '../grounded-qa/fixtures';

/** Claude's answer is untrusted until code has checked every part of it and filled in every figure. */
let index: GroundingIndex, facts: Fact[];
beforeAll(async () => {
    index = groundingIndex(await phase1())!; facts = [];
    for (const [name, args] of [['cash_summary', {}], ['categories', { limit: 10 }], ['counterparties', { direction: 'OUT', limit: 3 }]] as const) { const r = runFinTool(index, { name, arguments: args }, facts); if (r.ok) facts.push(...r.facts); }
});
const ctx = (question = 'What was our net cash movement?', more: Partial<AnswerContext> = {}): AnswerContext => ({ question, catalogue: catalogue(index), categories: periodCategories(index), topics: ['question'], ...more });
const sentence = (text: string, ...cites: string[]) => ({ text, cites });
const answer = (sentences: object[], more: object = {}) => JSON.stringify({ kind: 'ANSWER', parts: [{ about: 'question', sentences }], links: [], nextStep: null, ...more });
const categoryFact = (name: string) => facts.find(f => f.fields.category?.kind === 'TEXT' && f.fields.category.text === name)!.id;
const problem = (texts: string[], c = ctx()) => { const r = checkAnswer(texts, facts, c); return r.ok ? null : r.code; };

describe('an answer with figures', () => {
    it('is shown with every figure filled in by code, its links and its next step', () => {
        const r = checkAnswer([answer([sentence('Net cash movement was {F1.net}.', 'F1')], { links: ['/analytics', '/analytics'], nextStep: 'CHECK_OPEN_ITEMS' })], facts, ctx());
        expect(r).toMatchObject({ ok: true, answer: { kind: 'ANSWER', links: ['/analytics'], nextStep: 'CHECK_OPEN_ITEMS' } });
        expect(r.ok && r.answer.kind === 'ANSWER' && plainWords(r.answer.parts[0])).toMatch(/^Net cash movement was −?MYR [\d,]+\.\d\d\.$/);
    });
    it.each([
        ['a typed figure', [sentence('Net cash movement was MYR 100.00.', 'F1')], 'CHECK_NO_FREE_FIGURES'],
        ['a fact that does not exist', [sentence('Net cash movement was {F9999.net}.', 'F1')], 'CHECK_PLACEHOLDERS'],
        ['a figure without its citation', [sentence('Net cash movement was {F1.net}.', 'F2')], 'CHECK_PLACEHOLDERS'],
        ['a conclusion cash records cannot carry', [sentence('That is a healthy profit of {F1.net}.', 'F1')], 'CHECK_CONCLUSIONS'],
        ['nothing cited', [sentence('It was fine.')], 'CHECK_ANSWER_SCHEMA'],
        ['no sentence at all', [], 'CHECK_ANSWER_SCHEMA'],
    ])('%s is withheld', (_, sentences, code) => expect(problem([answer(sentences)])).toBe(code));
    it('a fact past the ninety-ninth can still be cited', () => {
        const many = Array.from({ length: 120 }, (_, n) => ({ ...facts[0], id: `F${n + 1}` }));
        expect(checkAnswer([answer([sentence('Net cash movement was {F112.net}.', 'F112')])], many, ctx()).ok).toBe(true);
    });
    it('a question about one category cannot be answered with another', () => {
        const rent = categoryFact('Rent'), payroll = categoryFact('Payroll'), c = ctx('How much did we spend on rent?');
        expect(problem([answer([sentence(`{${rent}.category} came to {${rent}.moneyOut}.`, rent)])], c)).toBeNull();
        expect(problem([answer([sentence(`That came to {${payroll}.moneyOut}.`, payroll)])], c)).toBe('CHECK_RELEVANCE');
        expect(problem([answer([sentence(`Rent came to {${rent}.moneyOut}.`, rent)])], c), 'a category is never typed').toBe('CHECK_CLASSIFICATION');
    });
});

describe('a task with several parts', () => {
    const part = (about: string, text: string) => ({ about, sentences: [sentence(text, 'F1')] });
    const several = (...parts: object[]) => [JSON.stringify({ kind: 'ANSWER', parts, links: [], nextStep: null })], c = () => ctx('', { topics: ['item-a', 'item-b'] });
    it('needs every part once, and nothing that was not asked', () => {
        expect(checkAnswer(several(part('item-a', 'It was {F1.net}.'), part('item-b', 'Also {F1.moneyIn}.')), facts, c()).ok).toBe(true);
        expect(problem(several(part('item-a', 'It was {F1.net}.')), c())).toBe('CHECK_PARTS');
        expect(problem(several(part('item-a', 'It was {F1.net}.'), part('item-b', 'x {F1.net}.'), part('item-z', 'Also {F1.net}.')), c())).toBe('CHECK_PARTS');
        expect(problem(several(part('item-a', 'It was {F1.net}.'), part('item-a', 'Also {F1.net}.')), c())).toBe('CHECK_PARTS');
    });
    it('keeps the parts that passed when another did not', () => {
        const r = checkAnswer(several(part('item-a', 'It was {F1.net}.'), part('item-b', 'It was 5.')), facts, c());
        expect(r.ok).toBe(false);
        expect(!r.ok && r.passed.map(p => p.about)).toEqual(['item-a']);
        expect(!r.ok && r.problem).toMatch(/item-b/);
    });
});

describe('a guide answer, or one that says it cannot', () => {
    const say = (kind: string, text: string, links: string[] = []) => [JSON.stringify({ kind, parts: [{ about: 'question', sentences: [{ text, cites: [] }] }], links, nextStep: null })];
    it('is shown as written, with links only to pages that exist', () => {
        expect(checkAnswer(say('GUIDE', 'Open Reconciliation to see what is still unexplained.', ['/reconciliation']), facts, ctx())).toEqual({ ok: true, answer: { kind: 'GUIDE', text: 'Open Reconciliation to see what is still unexplained.', links: ['/reconciliation'], nextStep: null } });
        expect(checkAnswer(say('CANNOT', 'The records do not say why.'), facts, ctx())).toMatchObject({ ok: true, answer: { kind: 'CANNOT' } });
        expect(problem(say('GUIDE', 'Look here.', ['https://example.com']))).toBe('FORMAT');
    });
    it('may carry no figure and no claim about a counterparty, because nothing there is cited', () => {
        expect(problem(say('GUIDE', 'You paid about twenty thousand.'))).toBe('CHECK_FIGURE_IN_REPLY');
        expect(problem(say('GUIDE', 'Borneo Fresh Supplies was paid the most.'))).toBe('CHECK_UNCITED_NAME');
        expect(problem(say('CANNOT', 'The records do not say why Borneo Fresh Supplies changed its prices.'), ctx('Why did Borneo Fresh Supplies raise its prices?'))).toBeNull();
    });
});

describe('the reply itself', () => {
    it('that is not the agreed format fails its check', () => {
        for (const text of ['', 'Sorry, here you go.', '{"kind":"ANSWER"}', answer([sentence('x {F1.net}', 'F1')], { extra: 1 }), answer([], { nextStep: 'DELETE_EVERYTHING' })]) expect(problem([text]), text).toBe('FORMAT');
    });
    it('after a change of model, either the whole text or only the second model\'s may be the answer', () => {
        const good = answer([sentence('Net cash movement was {F1.net}.', 'F1')]);
        expect(problem([`{"kind":"ANS${good}`, good])).toBeNull();
        expect(problem([good, good.slice(20)])).toBeNull();
    });
    it('the format is fixed: no period, name or fact in it, and every object closed', () => {
        const text = JSON.stringify(ANSWER_FORMAT);
        expect(text).not.toMatch(/F\d|2026|Borneo/);
        const objects = [...text.matchAll(/"type":"object"/g)].length;
        expect([...text.matchAll(/"additionalProperties":false/g)]).toHaveLength(objects);
        expect(text).not.toMatch(/minLength|maxLength|minItems|maxItems|\$schema/);
    });
    it('every next step is written by code and opens a page that exists', () => {
        for (const s of Object.values(NEXT_STEPS)) { expect(FIN_LINKS).toContain(s.href); expect(s.label).toMatch(/^[A-Z]/); }
    });
});
