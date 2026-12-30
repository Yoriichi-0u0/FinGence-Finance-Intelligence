import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { SPENDING_LIMITS, judgesSpending, spendingOf } from '../../lib/anomalies/spending';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { checkAnswer, type AnswerContext } from '../../lib/fin/answer';
import { openCheck, periodCategories } from '../../lib/fin/question-filter';
import { NO_HIGH_SPENDING, SPENDING_NOT_JUDGED, runFinTool } from '../../lib/fin/tools';
import { modelView, type Fact } from '../../lib/grounded-qa/facts';
import { catalogue, groundingIndex, type GroundingIndex } from '../../lib/grounded-qa/tools';
import { answerQuestion, route } from '../../lib/poc-finance-qa/answer';
import { qaFacts } from '../../lib/demo/questions';
import { AGENT_RULES } from '../../lib/server/agent/rules';
import { periodMessage } from '../../lib/server/agent/question';
import type { AgentEnv } from '../../lib/server/agent/tools';
import { risingDocuments, steadyDocuments } from '../fixtures/rising';

/** Fin knows about spending that runs high: the figures are the rule's own, and it is never an open item. */
let high: ProcessingContext, calm: ProcessingContext, index: GroundingIndex, still: GroundingIndex;
beforeAll(async () => { [high, calm] = [await processDocuments(risingDocuments()), await processDocuments(steadyDocuments())]; index = groundingIndex(high)!; still = groundingIndex(calm)!; }, 60_000);
const look = (i: GroundingIndex, ledger: Fact[] = []) => { const r = runFinTool(i, { name: 'high_spending', arguments: {} }, ledger); if (!r.ok) throw Error(r.error); return r; };

describe('the lookup', () => {
    it('gives each category as the rule found it, and nothing worked out again', () => {
        const [x, ...more] = spendingOf(high.outputs), r = look(index);
        expect(more).toEqual([]); expect(x.months).toEqual(['2026-01', '2026-02', '2026-03']);
        expect(r.total).toBe(1);
        expect(r.facts[0]).toMatchObject({
            label: 'Spending that runs high #1', primary: 'category',
            fields: {
                category: { kind: 'TEXT', text: x.category }, monthNow: { kind: 'MONEY', cents: x.monthlyCents, currency: 'MYR' }, usualMonth: { kind: 'MONEY', cents: x.usualCents, currency: 'MYR' },
                /* The whole number that the pages and the report print. */ moreThanUsual: { kind: 'TEXT', text: `${x.percent.toFixed(0)}%` }, lastMonths: { kind: 'PERIOD', ym: '2026-01/2026-03' }, /* Only the months before, so Fin cannot say that three months are compared with themselves. */ comparedWith: { kind: 'PERIOD', ym: `${x.seen[0].month}/2025-12` },
            },
        });
        // It leads to payments of that category in those months, and to nothing else.
        const rows = new Map(high.outputs.classification!.rows.map(k => [k.rowId, k]));
        expect(r.facts[0].sources.length).toBeGreaterThan(0);
        for (const s of r.facts[0].sources) if (s.kind === 'BANK_ROW') expect(rows.get(s.id)?.category).toBe(x.category);
    });
    it('leads to the largest payments when there are more than it can name', () => {
        const [x] = spendingOf(high.outputs), all = high.outputs.classification!, paid = all.rows.filter(k => k.category === x.category && x.months.includes(k.period)), top = paid.at(-1)!;
        const small = Array.from({ length: 60 }, (_, n) => ({ ...top, rowId: `SMALL-${n}`, signedCents: `-${n + 1}` }));
        const many = { ...index, context: { ...index.context, outputs: { ...high.outputs, classification: { ...all, rows: [...small, ...all.rows] } } } } as GroundingIndex, ids = look(many).facts[0].sources.map(s => s.id);
        expect(ids).toHaveLength(50); for (const k of paid) expect(ids).toContain(k.rowId); expect(ids).not.toContain('SMALL-0');
    });
    it('is small: one category costs the model less than 400 characters', () => { expect(JSON.stringify(modelView(look(index).facts)).length).toBeLessThan(400); });
    it('says so in words when nothing runs high, without claiming that it could always tell', () => {
        const r = look(still); expect(spendingOf(calm.outputs)).toEqual([]);
        expect(r.facts).toHaveLength(1); expect(r.facts[0]).toMatchObject({ label: 'Spending that runs high', primary: 'status', fields: { status: { kind: 'TEXT', text: expect.stringMatching(/No category .* nine months in a row/) } } });
    });
});

describe('it is no open item', () => {
    it('changes neither what needs a person nor its count, nor any other lookup', () => {
        const needs = runFinTool(index, { name: 'needs_you', arguments: {} }, []);
        expect(needs.ok && needs.facts[0].fields.needYou).toEqual({ kind: 'COUNT', n: needsYou(high).length });
        expect(JSON.stringify(needs)).not.toMatch(/runs high/i);
        for (const [name, args] of [['biggest_changes', { limit: 6 }], ['categories', { limit: 19 }], ['anomalies', { severity: 'ANY' }], ['cash_flow_statement', {}]] as const) expect(JSON.stringify(runFinTool(index, { name, arguments: args }, [])), name).not.toMatch(/monthNow|usualMonth/);
    });
});

describe('Fin hears of it before it looks', () => {
    const env = (i: GroundingIndex): AgentEnv => ({ index: i, instructions: null, opened: new Set(), otherRuns: async () => [], openRun: async () => { throw Error('none'); } });
    it('by the name alone, and only when there is one', () => {
        expect(periodMessage(env(index))).toMatchObject({ spendingRunsHigh: [spendingOf(high.outputs)[0].category] });
        expect(periodMessage(env(still))).not.toHaveProperty('spendingRunsHigh');
        expect(AGENT_RULES).toContain('"high_spending"'); expect(AGENT_RULES).toContain('"spendingRunsHigh"');
    });
    it('and a question about it is let through', () => { for (const q of ['Why did my costs go up?', 'What costs more than usual?', 'Is any spending higher than normal?']) expect(openCheck(q, [], periodCategories(index)), q).toBeNull(); });
});

describe('the checks hold it', () => {
    let facts: Fact[], ctx: AnswerContext;
    beforeAll(() => { const first = look(index).facts, needs = runFinTool(index, { name: 'needs_you', arguments: {} }, first); facts = [...first, ...(needs.ok ? needs.facts : [])]; ctx = { question: 'Why did my costs go up?', catalogue: catalogue(index), categories: periodCategories(index), topics: ['question'] }; });
    const check = (text: string, cites: string[] = ['F1'], question = ctx.question) => checkAnswer([JSON.stringify({ kind: 'ANSWER', parts: [{ about: 'question', sentences: [{ text, cites }] }], links: [], nextStep: null })], facts, { ...ctx, question });
    it.each([
        '{F1.category} now takes {F1.monthNow} a month, against a usual month of {F1.usualMonth}.',
        'In {F1.lastMonths}, {F1.category} cost {F1.moreThanUsual} more than usual: {F1.monthNow} a month.',
        '{F1.category} went from {F1.usualMonth} in a usual month to {F1.monthNow} a month.',
        'The records show that {F1.category} costs {F1.moreThanUsual} more than in a usual month, but not the reason.',
        // The words our own rules and pages use (lib/server/agent/rules.ts, SPENDING_CHECK).
        '{F1.category} costs {F1.moreThanUsual} more than usual. It is no open item, and that is not a wrong payment.',
        '{F1.category} costs {F1.moreThanUsual} more than usual, which is not an open item.',
        '{F1.category} was not flagged: it costs {F1.moreThanUsual} more than usual.',
        '{F1.category} runs high at {F1.monthNow} a month. That isn\'t anyone\'s fault.',
        '{F1.category} runs high at {F1.monthNow} a month. The records cannot say whether a price went up or entries went to the wrong account.',
        // "Down", "less" and "lower" do not always say that it fell.
        '{F1.category} costs {F1.monthNow} a month; the records cannot say whether a price was entered lower before, or the cost can be brought down.',
        '{F1.category}, broken down by month, takes {F1.monthNow} a month now.',
        '{F1.category} costs no less than {F1.monthNow} a month now.',
        '{F1.category} costs {F1.monthNow} a month now, and the price or the volume may have gone up or down.',
        '{F1.category} now takes {F1.monthNow} a month, against a lower usual month of {F1.usualMonth}.',
    ])('a fair sentence passes: %s', text => { const c = check(text); expect(c.ok, c.ok ? '' : c.problem).toBe(true); });
    it.each([
        ['a month\'s figure as the total of three', 'In {F1.lastMonths}, you paid {F1.monthNow} for {F1.category}.'],
        ['the usual month as the one now', '{F1.category} now costs {F1.usualMonth} a month.'],
        ['the month now as the usual one', '{F1.category} usually costs {F1.monthNow} a month.'],
        ['the two the wrong way round', '{F1.category} went from {F1.monthNow} to {F1.usualMonth} a month.'],
        ['a rise as a fall', '{F1.category} costs {F1.moreThanUsual} less than in a usual month.'],
        ['a typed figure', '{F1.category} costs 60% more than usual.'],
        ['an accusation', '{F1.category} costs {F1.moreThanUsual} more a month, so someone overspent.'],
        ['a verdict', '{F1.category} takes {F1.monthNow} a month, which is excessive.'],
        ['a cause', '{F1.category} costs {F1.moreThanUsual} more because the price went up.'],
        ['an open item', '{F1.category} needs you: it takes {F1.monthNow} a month.'],
        ['a flagged one', '{F1.category} was flagged at {F1.monthNow} a month.'],
        ['an open item with a denial of something else', '{F1.category} is not small: it is an open item at {F1.monthNow} a month.'],
        ['more than an open item', '{F1.category} is not only an open item: it takes {F1.monthNow} a month.'],
        ['a wrong account as a fact', '{F1.category} went to the wrong account and takes {F1.monthNow} a month.'],
        ['an accusation before a wrong account', '{F1.category} takes {F1.monthNow} a month, and we cannot say whether a careless entry went to the wrong account.'],
        ['somebody who did wrong', 'Someone did wrong with {F1.category}: it takes {F1.monthNow} a month.'],
        ['a wrong choice, after a denial', 'It is no open item, but {F1.category} was the wrong choice at {F1.monthNow} a month.'],
        ['a fall in other words', '{F1.category} went down by {F1.moreThanUsual}.'],
        ['a fall beside a breakdown', '{F1.category}, broken down by month and compared, is down {F1.moreThanUsual}.'],
        ['a lower month now', '{F1.category} takes a lower {F1.monthNow} a month.'],
    ])('refuses %s', (_, text) => { expect(check(text).ok, text).toBe(false); });
    it('may stand beside what needs a person, which still comes from its own list', () => {
        const q = 'What needs my attention?', both = check('There are {F2.needYou} records that need you. Besides, {F1.category} costs {F1.moreThanUsual} more than usual.', ['F1', 'F2'], q);
        expect(both.ok, both.ok ? '' : both.problem).toBe(true);
        expect(check('{F1.category} costs {F1.moreThanUsual} more than usual.', ['F1'], q)).toMatchObject({ ok: false, code: 'CHECK_OPEN_ITEMS' });
    });
});

describe('"nothing needs you" while spending runs high', () => {
    const empty: Fact = { id: 'F1', label: 'What needs a person', primary: 'needYou', fields: { needYou: { kind: 'COUNT', n: 0 }, documentsSetAside: { kind: 'COUNT', n: 0 } }, sources: [], query: 0 };
    const check = (text: string, cites: string[], runsHigh: boolean) => { const facts = [empty, ...look(index, [empty]).facts]; return checkAnswer([JSON.stringify({ kind: 'ANSWER', parts: [{ about: 'question', sentences: [{ text, cites }] }], links: [], nextStep: null })], facts, { question: 'What needs my attention?', catalogue: catalogue(index), categories: periodCategories(index), topics: ['question'], runsHigh }); };
    it('is not the whole answer', () => {
        expect(check('No record needs you: {F1.needYou}.', ['F1'], true)).toMatchObject({ ok: false, code: 'CHECK_HIGH_SPENDING', problem: expect.stringContaining('high_spending') });
        const both = check('No record needs you: {F1.needYou}. {F2.category} costs {F2.moreThanUsual} more than usual.', ['F1', 'F2'], true); expect(both.ok, both.ok ? '' : both.problem).toBe(true);
        expect(check('No record needs you: {F1.needYou}.', ['F1'], false).ok).toBe(true);
    });
});

describe('the fixed-rule answers', () => {
    it.each(['Why did my costs go up?', 'What costs more than usual?', 'Which spending runs high?', 'Is any spending higher than normal?', 'Why are our costs so high?', 'Do we spend more than we used to?', 'Has our spending risen?', 'What\'s costing more now?'])('answer with the same figures: %s', q => {
        const [x] = spendingOf(high.outputs), a = answerQuestion(qaFacts(high)!, q);
        expect(a).toMatchObject({ status: 'ANSWERED', intent: 'HIGH_SPENDING' }); expect(a.headline).toContain(x.category); expect(a.headline).toContain('more than usual');
        expect(a.facts.map(f => f.value)).toEqual(expect.arrayContaining([x.category, x.percent.toFixed(0)]));
        expect(a.interpretation).toMatch(/not why/); expect(a.interpretation).toContain('January 2026 to March 2026'); expect(a.interpretation).not.toMatch(/\d{4}-\d\d/); expect(`${a.headline} ${a.interpretation}`).not.toMatch(/needs you|overspen|waste|excessive/i);
    });
    it('say in words when nothing runs high, or when this source cannot tell', () => {
        expect(answerQuestion(qaFacts(calm)!, 'Why did my costs go up?')).toMatchObject({ status: 'ANSWERED', intent: 'HIGH_SPENDING', facts: [] });
        // A source without these figures, such as a single uploaded file, answers as it always did.
        expect(answerQuestion({ ...qaFacts(calm)!, highSpending: undefined }, 'Why did my costs go up?')).toMatchObject({ status: 'REFUSED', code: 'CAUSE_NOT_ESTABLISHED' });
    });
    it('name the number of months that the rule takes', () => { expect(SPENDING_LIMITS.recent + SPENDING_LIMITS.before).toBe(9); for (const said of [NO_HIGH_SPENDING, SPENDING_NOT_JUDGED, answerQuestion(qaFacts(calm)!, 'Why did my costs go up?').interpretation]) expect(said).toContain('nine months in a row'); });
    it('do not say that nothing stands out where nothing could be judged', async () => {
        // The month alone, without its bank history: one month in a row, and the rule takes nine.
        const short = await processDocuments(steadyDocuments().slice(0, 2)), said = answerQuestion(qaFacts(short)!, 'Why did my costs go up?');
        expect(short.outputs.classification?.booksHaveCategories).toBe(true); expect(judgesSpending(short.outputs)).toBe(false); expect(judgesSpending(calm.outputs)).toBe(true);
        expect(said).toMatchObject({ status: 'REFUSED', code: 'CAUSE_NOT_ESTABLISHED' }); expect(JSON.stringify(said)).not.toContain('stands out');
        const [fact, ...more] = look(groundingIndex(short)!).facts; expect(more).toEqual([]);
        expect(fact).toMatchObject({ label: 'Spending that runs high', primary: 'status', fields: { status: { kind: 'TEXT', text: expect.stringMatching(/cannot be judged .* nine months in a row/) } } }); expect(JSON.stringify(fact)).not.toContain('stands out');
    });
    it('say that no record needs you, and what runs high, where a page would say it too', () => {
        const none = { flagged: [], unexplained: [], unidentified: [] }, ask = (c: ProcessingContext, more: object = {}) => answerQuestion({ ...qaFacts(c)!, needsYou: none, ...more }, 'Which transactions require review?'), x = spendingOf(high.outputs)[0], as = (...names: string[]) => ({ highSpending: names.map(category => ({ ...x, category })) });
        expect(ask(high).headline).toMatch(/^No record needs you in .*\. Spending on Rent has run high for three months\.$/);
        expect(ask(high, as('Delivery', 'Rent')).headline).toMatch(/Spending on Delivery and Rent has run high for three months\.$/);
        expect(ask(high, as('Delivery', 'Rent', 'Power')).headline).toMatch(/Spending has run high in 3 categories for three months\.$/);
        // Nothing is counted for it, and without it every word is as before.
        expect(ask(high).facts.map(f => f.value)).toEqual(['0', '0', '0']); expect(ask(calm).headline).toMatch(/^Nothing needs you in [^.]*\.$/);
        expect(answerQuestion({ ...qaFacts(high)!, needsYou: { ...none, flagged: ['A'] } }, 'Which transactions require review?').headline).toMatch(/^1 record needs you in .*\. Spending on Rent has run high for three months\.$/);
    });
    // An answer to another question is worse than a refusal. Each with the result it had before there was an answer about rising spending.
    it.each([
        ...['Which payments are higher than MYR 5,000?', 'Show payments of more than 5,000', 'How many payments are more than 1,000?', 'Which bills are higher than 500?', 'Did we pay more than we received?', 'Were payments higher than receipts?',
            'How much did we pay in the month with higher receipts?', 'Which month had higher payments?', 'Which payment was paid more than once?', 'Were any payments made more than once?', 'Did our payments increase?', 'Did we spend more than we have?',
            'Did our electricity costs go up?', 'Which month had higher spending?', 'Did costs go up in June?', 'Do we have to spend more?', 'Did we spend more than 5,000?', 'Is spending higher than receipts?', 'Which costs are higher than 500?', 'Did costs go up more than spending?', 'Who costs us more?', 'Will our costs go up?'].map(q => [q, 'UNSUPPORTED_QUESTION']),
        ['Did cash payments increase in June?', 'CASH_MOVEMENT'], ['Why did rent go up?', 'CAUSE_NOT_ESTABLISHED'], ['Why did our costs go up in June?', 'CAUSE_NOT_ESTABLISHED'],
    ])('do not take another question for it: %s', (q, before) => {
        const r = route(q), a = answerQuestion(qaFacts(high)!, q); expect(r.kind === 'INTENT' ? r.intent : r.code).toBe(before);
        expect(a.intent).not.toBe('HIGH_SPENDING'); expect(before === 'CASH_MOVEMENT' ? a.intent : a.code).toBe(before);
    });
    it('are only for a processed run: the routing that other chats use never names it', () => { for (const q of ['Why did my costs go up?', 'Why are our costs so high?']) expect(route(q)).toEqual({ kind: 'REFUSED', code: 'CAUSE_NOT_ESTABLISHED' }); });
    it('leave every other question where it was', () => {
        const at = (q: string) => answerQuestion(qaFacts(high)!, q);
        expect(at('Why is there a difference?')).toMatchObject({ status: 'REFUSED', code: 'CAUSE_NOT_ESTABLISHED' }); expect(at('Did our costs go up because of fraud?')).toMatchObject({ status: 'REFUSED', code: 'ADVICE_OR_ALLEGATION' });
        expect(at('Which transactions require review?')).toMatchObject({ intent: 'REVIEW_ITEMS' }); expect(at('How many source records, credits and debits are there?')).toMatchObject({ intent: 'SOURCE_TOTALS' });
        expect(at('How much cash movement was recorded?')).toMatchObject({ intent: 'CASH_MOVEMENT' }); expect(at('How did our payments change over the months?')).toMatchObject({ intent: 'MONTHLY_HISTORY' });
    });
});
