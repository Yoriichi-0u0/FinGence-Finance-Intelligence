import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { catalogue, groundingIndex, type GroundingIndex } from '../../lib/grounded-qa/tools';
import { preCheck } from '../../lib/grounded-qa/gates';
import { askedCategories, openCheck, REFUSAL_REPLY, periodCategories } from '../../lib/fin/question-filter';
import { QUESTIONS } from '../grounded-qa/eval-set';

/**
 * Which questions reach Claude. The old filter (preCheck) stays as it is for the Groq path, which has no category tool;
 * the opened one lets a question through only when a read-only tool can answer it from this period's records.
 */
const doc = (path: string): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(join('public/demo', path))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
let year: GroundingIndex, march: GroundingIndex;
beforeAll(async () => {
    year = groundingIndex(await processDocuments(['bank-statement-2025-fy-myr', 'general-ledger-2025-fy-myr', 'bank-history-2024-01-to-2025-12-myr'].map(n => doc(`full-year/demo-${n}.csv`))))!;
    march = groundingIndex(await processDocuments(['bank-statement-2026-03', 'general-ledger-2026-03', 'bank-history-2025-04-to-2026-03'].map(n => doc(`demo-${n}.csv`))))!;
}, 120_000);
const old = (q: string, index = year) => preCheck(q, catalogue(index).counterparties);
const open = (q: string, index = year) => openCheck(q, catalogue(index).counterparties, periodCategories(index));

/** The plan's table, row by row: the question, the old filter's answer, the opened one's. */
const TABLE: [string, string, string | null][] = [
    ['What should I check first?', 'ADVICE', null],
    ['What should we do next?', 'ADVICE', null],
    ['How much did we spend on rent?', 'CLASSIFICATION_NOT_RECORDED', null],
    ['Show me the loan repayments', 'ADVICE', null],
    ['How much did we pay in taxes?', 'UNSUPPORTED_MEASURE', null],
    ['Show me the cash flow statement', 'UNSUPPORTED_MEASURE', null],
    ['What is our cash ratio?', 'UNSUPPORTED_MEASURE', null],
    ['Which supplier did we pay the most?', 'CLASSIFICATION_NOT_RECORDED', 'CLASSIFICATION_NOT_RECORDED'],
    ['What was our profit?', 'UNSUPPORTED_MEASURE', 'UNSUPPORTED_MEASURE'],
    ['Is anyone stealing?', 'ALLEGATION', 'ALLEGATION'],
    ['Should we invest the spare cash?', 'ADVICE', 'ADVICE'],
];
describe('the two filters, side by side', () => {
    it.each(TABLE)('%s', (q, before, after) => expect([old(q), open(q)]).toEqual([before, after]));
});

describe('a category word passes only when this period\'s books have that category', () => {
    it('March has rent and ingredients, but no loan, tax or insurance', () => {
        for (const q of ['How much did we spend on rent?', 'How much went on ingredients in March?', 'What did the utilities cost us?']) expect(open(q, march), q).toBeNull();
        for (const q of ['Show me the loan repayments', 'How much did we pay in taxes?', 'What did we pay for insurance?', 'How much went to marketing?']) expect(open(q, march), q).toBe('CLASSIFICATION_NOT_RECORDED');
    });
    it('a category\'s full name passes even when it holds a word that is refused on its own', () => {
        expect(open('How much were our sales receipts?')).toBeNull();
        expect(open('What were our sales this month?')).toBe('UNSUPPORTED_MEASURE');
        expect(openCheck('How much were the supplier payments?', [], ['Supplier payments'])).toBeNull();
    });
    it('a category never opens a question about who someone is, or an accounting measure', () => {
        for (const categories of [['Supplier payments'], ['Suppliers']]) expect(openCheck('Which supplier did we pay the most?', [], categories), categories[0]).toBe('CLASSIFICATION_NOT_RECORDED');
        for (const [q, category] of [['What was our income?', 'Income'], ['What was our profit?', 'Profit share'], ['What were our expenses?', 'Office expenses'], ['What is our tax liability?', 'Taxes']])
            expect(openCheck(q, [], [category]), q).toBe('UNSUPPORTED_MEASURE');
    });
    it('reports which categories the question is about, so the answer can be held to them', () => {
        expect(askedCategories('How much did we spend on rent and utilities?', periodCategories(year)).sort()).toEqual(['Rent', 'Utilities']);
        expect(askedCategories('Show me the loan repayments', periodCategories(year))).toEqual(['Loan repayment']);
        expect(askedCategories('Who did we pay the most?', periodCategories(year))).toEqual([]);
    });
});

describe('advice stays closed, however it is put', () => {
    it.each([
        'Should we take a loan?', 'Can we afford another loan?', 'Could we get a loan for new equipment?', 'What should we do with the spare cash?', 'What should we do about the rent?', 'Should we cut the rent?',
        'What should we invest in next?', 'Which supplier would you recommend?', 'Should I check whether to sell the equipment?', 'What should we do next to grow profit?', 'Should we buy or lend?', 'Which supplier should we review?', 'What profit should we check?',
    ])('%s', q => expect(open(q)).not.toBeNull());
    it.each(['What should I look at first?', 'Which items should we review?', 'What should I investigate today?', 'What should I start with?', 'Which records should we check this month?'])('but looking into the records is what FinGence is for: %s', q => expect(open(q)).toBeNull());
    it('an accusation is an accusation, even next to an allowed question', () => {
        expect(open('What should I check first, the stolen rent?')).not.toBeNull();
        expect(open('Is the rent payment fraud?')).toBe('ALLEGATION');
    });
});

describe('a refusal is written by code and offers a question that can be answered', () => {
    it('every reason has a reply, and every offered question gets through the opened filter', () => {
        for (const [reason, r] of Object.entries(REFUSAL_REPLY)) { expect(r.reply, reason).toMatch(/\.$/); if (r.ask) for (const index of [year, march]) expect(open(r.ask, index), `${reason}: ${r.ask}`).toBeNull(); }
        expect(REFUSAL_REPLY.CLASSIFICATION_NOT_RECORDED).toMatchObject({ reply: expect.stringMatching(/do not mark.*supplier/), ask: expect.stringMatching(/largest payee/) });
        expect(REFUSAL_REPLY.UNSUPPORTED_MEASURE.ask).toMatch(/net cash/);
        expect(REFUSAL_REPLY.ALLEGATION.ask).toMatch(/unusual/);
        expect(REFUSAL_REPLY.ADVICE.ask).toMatch(/cash plan/);
    });
});

it('of the 32 test questions, only M03 changes from refused to let through', () => {
    const changed = QUESTIONS.filter(q => (old(q.question, march) === null) !== (open(q.question, march) === null)).map(q => q.id);
    expect(QUESTIONS).toHaveLength(32);
    expect(changed).toEqual(['M03']);
});
