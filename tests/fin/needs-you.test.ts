import { readFileSync } from 'node:fs';
import { quietBytes } from '../fixtures/quiet';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { needsYou, openTotal } from '../../lib/demo/attention';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { checkAnswer } from '../../lib/fin/answer';
import { asksWhatNeedsYou, openCheck, periodCategories } from '../../lib/fin/question-filter';
import { runFinTool } from '../../lib/fin/tools';
import { formatValue, type Fact } from '../../lib/grounded-qa/facts';
import { catalogue, groundingIndex, type GroundingIndex } from '../../lib/grounded-qa/tools';
import { QUESTIONS } from '../grounded-qa/eval-set';

/** Three faults the live pilot of 17 December 2026 found, each pinned on the sample it was found in. */
const doc = (path: string): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: quietBytes(readFileSync(join('public/demo', path))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const SAMPLES = {
    month: ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'],
    quarter: ['bank-statement-2026-q1-sgd', 'general-ledger-2026-q1-sgd', 'bank-history-2025-04-to-2026-03-sgd'].map(n => `quarter/demo-${n}.csv`),
    year: ['bank-statement-2025-fy-myr', 'general-ledger-2025-fy-myr', 'bank-history-2024-01-to-2025-12-myr'].map(n => `full-year/demo-${n}.csv`),
} as const;
type Sample = keyof typeof SAMPLES;
const index = {} as Record<Sample, GroundingIndex>;
beforeAll(async () => { for (const k of Object.keys(SAMPLES) as Sample[]) index[k] = groundingIndex(await processDocuments(SAMPLES[k].map(doc)))!; }, 120_000);
const facts = (s: Sample, name: string, args: object = {}, ledger: Fact[] = []) => { const r = runFinTool(index[s], { name, arguments: args }, ledger); if (!r.ok) throw Error(r.error); return r.facts; };
const check = (s: Sample, question: string, all: Fact[], sentences: { text: string; cites: string[] }[]) => {
    const r = checkAnswer([JSON.stringify({ kind: 'ANSWER', parts: [{ about: 'question', sentences }], links: [], nextStep: null })], all, { question, catalogue: catalogue(index[s]), categories: periodCategories(index[s]), topics: ['question'] });
    return r.ok ? null : r.code;
};

describe('what needs a person is what Today shows', () => {
    it.each(['month', 'quarter', 'year'] as const)('%s: the same records, each with its reason and amount', s => {
        const [head, ...rows] = facts(s, 'needs_you'), open = needsYou(index[s].context);
        expect(head.fields.needYou).toEqual({ kind: 'COUNT', n: open.length });
        expect(formatValue(head.fields.total)).toContain(openTotal(open).amount.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
        expect(rows.map(f => f.sources.find(x => x.kind === 'BANK_ROW')?.id)).toEqual(open.map(r => r.bankRecordId));
    });
    it('the quarter has one: a payment to an unverified vendor that the books do not show', () => {
        const [head, row, ...none] = facts('quarter', 'needs_you');
        expect(none).toEqual([]);
        expect(formatValue(head.fields.needYou)).toBe('1');
        expect(Object.fromEntries(Object.entries(row.fields).map(([k, v]) => [k, formatValue(v)]))).toMatchObject({ amount: 'SGD 1,299.00', direction: 'Money out', date: '19 March 2026', counterparty: 'Lucky Star Trading', recordId: 'BANK-Q1-0101', outcome: expect.stringMatching(/^Flagged/), needsYouBecause: expect.stringMatching(/unusual/) });
    });
    it('"none" from the reconciliation alone no longer passes as an answer', () => {
        const all = facts('quarter', 'exceptions'), none = [{ text: 'There are {F1.items} differences waiting for a person.', cites: ['F1'] }];
        for (const q of ['Which differences between the bank and the books still need a person?', 'What should I check first?', 'What should we do next?', 'Does anything need my attention?', 'What is still waiting for me?', 'What needs review?']) {
            expect(openCheck(q, catalogue(index.quarter).counterparties, periodCategories(index.quarter)), q).toBeNull();
            expect(check('quarter', q, all, none), q).toBe('CHECK_OPEN_ITEMS');
        }
        const both = [...all, ...facts('quarter', 'needs_you', {}, all)], [head, row] = both.slice(-2);
        expect(check('quarter', 'Which differences between the bank and the books still need a person?', both, [{ text: `There is {${head.id}.needYou}: {${row.id}.amount} paid to {${row.id}.counterparty} on {${row.id}.date}.`, cites: [head.id, row.id] }])).toBeNull();
        expect(check('quarter', 'What was our net cash movement?', facts('quarter', 'cash_summary'), [{ text: 'Net cash movement was {F1.net}.', cites: ['F1'] }]), 'other questions need no such fact').toBeNull();
    });
});

describe('a cash flow statement may use its own headings', () => {
    it('"investing activities" is a heading, while advice to invest stays blocked', () => {
        const all = facts('year', 'cash_flow_statement'), f = all.find(x => x.label === 'Net cash from investing activities')!, say = (text: string) => check('year', 'Show me the cash flow statement', all, [{ text, cites: [f.id] }]);
        expect(say(`Investing activities came to {${f.id}}.`)).toBeNull();
        for (const text of [`Investing {${f.id}} would be better.`, `Invest {${f.id}} now.`, `You should grow investing activities from {${f.id}}.`]) expect(say(text), text).toBe('CHECK_CONCLUSIONS');
    });
    it('and may be asked about by name', () => {
        const ask = (q: string) => openCheck(q, [], periodCategories(index.year));
        expect(ask('How much cash went into investing activities?')).toBeNull();
        expect(ask('Should we do more investing activities?')).toBe('ADVICE');
        expect(ask('What about investing the spare cash?')).toBe('ADVICE');
    });
});

describe('an answer about some months can say which months', () => {
    const half = { limit: 1, category: 'Rent', from: '2025-07', to: '2025-12' };
    it('categories says which months it covers, on every fact', () => {
        for (const f of facts('year', 'categories', half)) expect(formatValue(f.fields.period)).toBe('July 2025 to December 2025');
        expect(formatValue(facts('month', 'categories', { limit: 1 })[0].fields.period)).toBe('March 2026');
    });
    it('and a count is never taken for the months: "In 14, you paid…" was shown live', () => {
        const all = facts('year', 'categories', half), q = 'How much did we spend on rent in the second half of the year?', say = (text: string) => check('year', q, all, [{ text, cites: ['F1', 'F2'] }]);
        for (const text of ['In {F1}, you paid {F2.moneyOut} under {F2.category}.', 'You paid {F2.moneyOut} under {F2.category} during {F1.categories}.', 'From the start to the end of the period ({F1}) you paid {F2.moneyOut} under {F2.category}.']) expect(say(text), text).toBe('CHECK_COUNT_AS_PERIOD');
        for (const text of ['In {F1.period}, you paid {F2.moneyOut} under {F2.category}.', 'You paid {F2.moneyOut} under {F2.category} in {F2.records} payments.']) expect(say(text), text).toBeNull();
    });
});

describe('money out has no minus sign, because the words already say so', () => {
    const value = (f: Fact, field: string) => BigInt((f.fields[field] as { cents: string }).cents);
    it('in categories, the cash flow statement and the cash plan, while net figures keep theirs', () => {
        const rent = facts('year', 'categories', { limit: 1, category: 'Rent', from: '2025-07', to: '2025-12' })[1];
        expect([formatValue(rent.fields.moneyOut), formatValue(rent.fields.net)]).toEqual(['MYR 57,000.00', '−MYR 57,000.00']);
        for (const f of facts('year', 'categories', { limit: 19 }).slice(1)) expect(value(f, 'net')).toBe(value(f, 'moneyIn') - value(f, 'moneyOut'));
        const flow = facts('year', 'cash_flow_statement'), paid = flow.filter(f => f.label.startsWith('Payments'));
        expect(paid.length).toBeGreaterThan(5);
        expect(paid.every(f => value(f, 'current') >= 0n)).toBe(true);
        expect(formatValue(flow.find(f => f.label === 'Net cash from investing activities')!.fields.current)).toBe('−MYR 86,000.00');
        for (const f of facts('year', 'cash_plan').filter(x => x.label.startsWith('Planned'))) expect(value(f, 'net')).toBe(value(f, 'receipts') - value(f, 'payments'));
    });
    it('the cash flow statement gives its own total, so nothing has to be added up', () => {
        const total = facts('year', 'cash_flow_statement').find(f => f.label === 'Net cash movement, all activities')!;
        expect(formatValue(total.fields.current)).toBe('MYR 193,902.90');
    });
});

describe('the same answer by another door', () => {
    const plain = (kind: string, text: string, question = 'Does anything need my attention?') => {
        const r = checkAnswer([JSON.stringify({ kind, parts: [{ about: 'question', sentences: [{ text, cites: [] }] }], links: [], nextStep: null })], [], { question, catalogue: catalogue(index.quarter), categories: periodCategories(index.quarter), topics: ['question'] });
        return r.ok ? null : r.code;
    };
    it.each(['Nothing is waiting for you.', 'Nothing needs your attention.', 'No records need a person.', 'There is nothing left to review.', 'All clear.'])('a reply without facts may not say it either: %s', text => {
        for (const kind of ['GUIDE', 'CANNOT']) expect(plain(kind, text), kind).toBe('CHECK_UNCITED_CLAIM');
        expect(plain('GUIDE', 'Open Today to see what needs you.')).toBeNull();
    });
    it('nor may the answer to a question that did not ask', () => {
        const all = [...facts('quarter', 'reconciliation', { status: 'ALL_EXCEPTIONS' })];
        expect(check('quarter', 'How many records matched?', all, [{ text: 'There were {F1.onBothSides} payments and receipts on both sides, and nothing needs your attention.', cites: ['F1'] }])).toBe('CHECK_OPEN_ITEMS');
        expect(check('quarter', 'How many records matched?', all, [{ text: 'There were {F1.onBothSides} payments and receipts on both sides.', cites: ['F1'] }])).toBeNull();
    });
    it('nor may an answer that cites the list and contradicts it', () => {
        const q = 'Does anything need my attention?', all = [...facts('quarter', 'exceptions')]; all.push(...facts('quarter', 'needs_you', {}, all));
        const head = all.find(f => f.fields.needYou)!.id, row = all.at(-1)!.id;
        for (const text of ['Nothing needs your attention.', 'There are {F1.items} differences waiting for a person.', 'None of them is waiting for a person.']) expect(check('quarter', q, all, [{ text, cites: ['F1', head] }]), text).toBe('CHECK_OPEN_ITEMS');
        for (const text of [`There is {${head}.needYou} record that needs your attention, for {${row}}.`, `You have {${head}.documentsSetAside} documents set aside, and {${head}.needYou} record needs your attention: {${row}}.`]) expect(check('quarter', q, all, [{ text, cites: [head, row] }]), text).toBeNull();
        const none = facts('month', 'needs_you');
        for (const text of ['Nothing needs your attention.', 'There are {F1.needYou} records waiting for you.']) expect(check('month', q, none, [{ text, cites: ['F1'] }]), text).toBeNull();
    });
    it('but a record that does need review may be called that, from any tool that says so', () => {
        const all = facts('quarter', 'anomalies', { severity: 'ANY' }), flagged = all.find(f => f.fields.outcome && formatValue(f.fields.outcome).startsWith('Flagged'))!, say = (text: string) => check('quarter', 'Which records are unusual?', all, [{ text, cites: [flagged.id] }]);
        for (const text of [`The record for {${flagged.id}.amount} needs review.`, `{${flagged.id}.counterparty} needs attention.`]) expect(say(text), text).toBeNull();
        expect(say('No record needs attention.')).toBe('CHECK_OPEN_ITEMS');
    });
    it('only questions about what is open need the list', () => {
        expect(QUESTIONS.filter(q => asksWhatNeedsYou(q.question)).map(q => q.question)).toEqual([]);
        for (const q of ['How much did we spend on ingredients in March?', 'Who did we pay the most, and what share of all money out was it?', 'Did our net cash get better or worse from January to March?', 'Show me the cash flow statement', 'What is our cash ratio?', 'Why did we pay out more in December than in November?', 'What does the cash plan show for the coming months?', 'What was our opening balance?', 'How much do we need for payroll?', 'Are we waiting for money from GrabFood?']) expect(asksWhatNeedsYou(q), q).toBe(false);
    });
});

describe('a record that is open but not flagged', () => {
    let wrong: GroundingIndex;
    beforeAll(async () => { wrong = groundingIndex(await processDocuments(SAMPLES.month.map(doc).map(d => d.name.includes('ledger') ? { ...d, bytes: new TextEncoder().encode(new TextDecoder().decode(d.bytes).replace('GrabFood Marketplace Payout,1567.26,0.00,1567.26', 'GrabFood Marketplace Payout,1500.00,0.00,1500.00')) } : d)))!; }, 120_000);
    it('has a reason and no outcome, so an answer may say that it needs review', () => {
        const r = runFinTool(wrong, { name: 'needs_you', arguments: {} }, []);
        if (!r.ok) throw Error(r.error);
        const open = needsYou(wrong.context), row = r.facts[1];
        expect(open[0].reason).not.toBe('FLAGGED');
        expect(r.facts).toHaveLength(open.length + 1);
        expect(formatValue(row.fields.needsYouBecause)).toBe('no stated rule explains the difference');
        expect(row.fields.outcome).toBeUndefined();
        const answer = JSON.stringify({ kind: 'ANSWER', parts: [{ about: 'question', sentences: [{ text: `The record for {${row.id}} from {${row.id}.date} is unexplained and needs review.`, cites: [row.id] }] }], links: [], nextStep: null });
        expect(checkAnswer([answer], r.facts, { question: 'What needs review?', catalogue: catalogue(wrong), categories: periodCategories(wrong), topics: ['question'] })).toMatchObject({ ok: true });
    });
    it('without a reconciliation, the list is not known instead of empty', () => {
        const o = wrong.context.outputs, r = runFinTool({ ...wrong, context: { ...wrong.context, outputs: { ...o, reconciliation: null, resolution: null } } }, { name: 'needs_you', arguments: {} }, []);
        expect(r.ok && r.facts).toHaveLength(1);
        expect(r.ok && r.facts[0].fields).toEqual({ status: { kind: 'TEXT', text: expect.stringMatching(/^Not known/) } });
    });
});

describe('the heading is a heading only where the statement is, and never a suggestion', () => {
    it('in an answer with figures', () => {
        const all = facts('year', 'cash_flow_statement'), id = all.find(x => x.label === 'Net cash from investing activities')!.id, total = all[0].id, say = (text: string, ...cites: string[]) => check('year', 'Show me the cash flow statement', all, [{ text, cites }]);
        expect(all[0].label).toBe('Net cash movement, all activities');
        for (const text of [`Cash used in investing activities was {${id}}, against {${id}.prior} before.`, `Net cash from investing activities was {${id}}.`]) expect(say(text, id), text).toBeNull();
        expect(say(`Across operating, investing and financing activities, net cash movement was {${total}}.`, total)).toBeNull();
        for (const text of [`Grow investing activities from {${id}}.`, `It is time to expand investing activities past {${id}}.`, `Investing activities are a good use of {${id}}.`, `More investing activities than {${id}} would help.`, `Your investment of {${id}} is here.`]) expect(say(text, id), text).toBe('CHECK_CONCLUSIONS');
        const cash = facts('year', 'cash_summary', {}, all);
        expect(check('year', 'What was our net cash movement?', [...all, ...cash], [{ text: `Investing activities came to {${cash[0].id}.net}.`, cites: [cash[0].id] }])).toBe('CHECK_CONCLUSIONS');
    });
    it('in a question', () => {
        for (const q of ['Can we put more into investing activities?', 'Would you expand our investing activities?', 'Should we cut investing activities?']) expect(openCheck(q, [], periodCategories(index.year)), q).toBe('ADVICE');
        for (const q of ['Can you show me investing activities?', 'What was our net cash from investing activities?']) expect(openCheck(q, [], periodCategories(index.year)), q).toBeNull();
    });
});
