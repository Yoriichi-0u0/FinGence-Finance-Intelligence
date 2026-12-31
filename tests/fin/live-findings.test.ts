import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { checkAnswer } from '../../lib/fin/answer';
import { periodCategories } from '../../lib/fin/question-filter';
import { runFinTool } from '../../lib/fin/tools';
import { formatValue, type Fact } from '../../lib/grounded-qa/facts';
import { verifyAnswer, opensOrdinarily } from '../../lib/grounded-qa/gates';
import { catalogue, groundingIndex, type GroundingIndex } from '../../lib/grounded-qa/tools';

/** Faults found by reading all 44 live answers of 17 December 2026, each pinned with the words Claude really wrote. */
const doc = (path: string): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(join('public/demo', path))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
let month: GroundingIndex, quarter: GroundingIndex, year: GroundingIndex;
beforeAll(async () => {
    month = groundingIndex(await processDocuments(['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'].map(doc)))!;
    quarter = groundingIndex(await processDocuments(['bank-statement-2026-q1-sgd', 'general-ledger-2026-q1-sgd', 'bank-history-2025-04-to-2026-03-sgd'].map(n => doc(`quarter/demo-${n}.csv`))))!;
    year = groundingIndex(await processDocuments(['bank-statement-2025-fy-myr', 'general-ledger-2025-fy-myr', 'bank-history-2024-01-to-2025-12-myr'].map(n => doc(`full-year/demo-${n}.csv`))))!;
}, 120_000);
const facts = (index: GroundingIndex, name: string, args: object, ledger: Fact[] = []) => { const r = runFinTool(index, { name, arguments: args }, ledger); if (!r.ok) throw Error(r.error); return r.facts; };
const check = (index: GroundingIndex, question: string, all: Fact[], text: string, ...cites: string[]) => {
    const r = checkAnswer([JSON.stringify({ kind: 'ANSWER', parts: [{ about: 'question', sentences: [{ text, cites }] }], links: [], nextStep: null })], all, { question, catalogue: catalogue(index), categories: periodCategories(index), topics: ['question'] });
    return r.ok ? null : `${r.code} ${r.problem}`;
};
const GRAB = { direction: 'IN', counterparty: 'GrabFood Marketplace Payout', sort: 'LARGEST', limit: 3 };

describe('every lookup says which months it covers', () => {
    it('so an answer never has to put something else there', () => {
        const cases: [string, object][] = [['transactions', GRAB], ['counterparties', { direction: 'OUT', limit: 3 }], ['reconciliation', { status: 'ALL_EXCEPTIONS' }], ['anomalies', { severity: 'ANY' }], ['needs_you', {}], ['exceptions', {}], ['cash_flow_statement', {}], ['categories', { limit: 2 }], ['cash_summary', {}]];
        for (const [name, args] of cases) expect(formatValue(facts(month, name, args)[0].fields.period), name).toBe('March 2026');
        for (const f of facts(year, 'counterparties', { direction: 'OUT', limit: 3, from: '2025-10', to: '2025-12' })) expect(formatValue(f.fields.period)).toBe('October 2025 to December 2025');
    });
    it('a name where the months belong fails its check', () => {
        const all = facts(month, 'transactions', GRAB), q = 'How much did we receive from GrabFood Marketplace Payout in March?';
        expect(check(month, q, all, 'In {F1.counterparty} you received {F1.total} from {F1.counterparty}, across {F1.matching} payments.', 'F1')).toMatch(/^CHECK_COUNT_AS_PERIOD/);
        expect(check(month, q, all, 'In {F1.period} you received {F1.total} from {F1.counterparty}, across {F1.matching} payments.', 'F1')).toBeNull();
    });
});

describe('what the first matching pass left is not what is still open', () => {
    const q = 'What is the difference between the bank statement and the ledger?';
    it('the reconciliation counts as every page does, and says of each record it lists what became of it', () => {
        const [head, ...items] = facts(month, 'reconciliation', { status: 'ALL_EXCEPTIONS' });
        const shown = (f: Fact) => ['onBothSides', 'bankRecords', 'entriesReady', 'notAtBank'].map(k => formatValue(f.fields[k]));
        expect(shown(head)).toEqual(['51', '57', '6', '2']);
        // The quarter's flagged payment has a prepared entry and still needs a person, so its entry is not among the three that are ready.
        const [q1, ...rows] = facts(quarter, 'reconciliation', { status: 'BANK_ONLY' });
        expect(shown(q1)).toEqual(['107', '111', '3', '1']);
        expect(rows.filter(f => formatValue(f.fields.settled) === 'Still needs a person').map(f => formatValue(f.fields.bankRecord))).toEqual(['BANK-Q1-0101']);
        for (const f of items) expect(formatValue(f.fields.settled), f.label).toMatch(/^(Matched|Timing difference|Correcting entry)/);
    });
    it('"9 items are still unexplained" no longer passes', () => {
        const all = facts(month, 'reconciliation', { status: 'ALL_EXCEPTIONS' });
        for (const text of ['{F1.onBothSides} records are on both sides, and {F1.notAtBank} items are still unexplained.', '{F1.notAtBank} items are still exceptions.', 'The largest unexplained item is {F2.bankRecord}.']) expect(check(month, q, all, text, 'F1', 'F2'), text).toMatch(/^CHECK_STILL_OPEN/);
        for (const text of ['{F1.onBothSides} of {F1.bankRecords} bank records are on both sides, and {F1.entriesReady} entries are ready to enter.', '{F1.notAtBank} payments are not at the bank yet.']) expect(check(month, q, all, text, 'F1'), text).toBeNull();
        const open = facts(month, 'exceptions', {});
        expect(check(month, q, open, 'There are {F1.items} unexplained differences.', 'F1')).toBeNull();
    });
});

describe('a name the records do not have', () => {
    const say = (text: string) => { const r = checkAnswer([JSON.stringify({ kind: 'CANNOT', parts: [{ about: 'question', sentences: [{ text, cites: [] }] }], links: [], nextStep: null })], [], { question: 'List the payments we made to Acme Holdings Sdn Bhd.', catalogue: catalogue(month), categories: periodCategories(month), topics: ['question'] }); return r.ok ? null : r.code; };
    it('can be said not to be there, with what else to look at', () => {
        for (const text of ['I can list the payments to any name that does appear in this period.', 'You can also look through every record on the Transactions page.']) expect(say(text), text).toBeNull();
        for (const text of ['Your cash looks good.', 'The payments appear normal.', 'It looks like fraud.']) expect(say(text), text).toBe('CHECK_UNCITED_CLAIM');
    });
});

describe('the reason a record needs a person', () => {
    const q = 'What should we do next?';
    it('may follow "because", and a second sentence may start with an ordinary word', () => {
        const all = facts(year, 'needs_you', {});
        expect(check(year, q, all, 'It needs a person because {F2.needsYouBecause}. Its amount is {F2.amount}.', 'F2')).toBeNull();
        expect(check(year, q, all, 'It needs a person because prices went up, for {F2.amount}.', 'F2')).toMatch(/^CHECK_CONCLUSIONS/);
        for (const text of ['It needs a person. Being listed is a reason to look at {F2.amount}.', 'It was paid on {F2.date}. Correcting entries are prepared but not posted.', 'It needs a person. It\'s {F2.amount}, paid on {F2.date}.']) expect(check(year, q, all, text, 'F2'), text).toBeNull();
        for (const text of ['It needs a person. Acme Holdings was paid {F2.amount}.', 'It needs a person, and Acme was paid {F2.amount}.']) expect(check(year, q, all, text, 'F2'), text).toMatch(/^CHECK_ENTITIES/);
    });
    it('no sentence may open with a name the records do not have, first or later (#193 review)', () => {
        const all = facts(year, 'needs_you', {});
        for (const text of ['Acme paid us {F2.amount}.', 'It needs a person. Acme paid us {F2.amount}.', 'It needs a person! Acme, on {F2.date}, paid {F2.amount}.', 'It needs a person (see {F2.recordId}.) Acme paid {F2.amount}.', "Acme's payment was {F2.amount}.", 'Total Energies paid {F2.amount}.', 'It needs a person.\nAcme paid {F2.amount}.'])
            expect(check(year, q, all, text, 'F2'), text).toMatch(/^CHECK_ENTITIES/);
        // A name the question itself uses may be answered about.
        expect(check(year, 'What is open with Acme?', all, 'Acme is not in these records, but {F2.amount} needs a person.', 'F2') ?? '').not.toMatch(/^CHECK_ENTITIES/);
    });
    it('every word that opened a sentence in the recorded live answers still may', () => {
        const opened = ['A', 'Across', 'All', 'Being', 'Confidence', 'Correcting', 'December', 'Everything', 'FinGence', 'Financing', 'For', 'From', 'I', 'If', 'In', 'Initial', 'Investing', 'It', "It's", 'Its', 'Look', 'Money', 'Most', 'Net', 'Next', 'No', 'None', 'Not', 'Nothing', 'Only', 'Operating', 'Outside', 'Over', 'Second', 'Separately', 'Smaller', 'Stated', 'That', 'The', 'There', 'These', 'They', 'This', 'Those', 'What', 'Yes', 'You', 'Your'];
        expect(opened.filter(w => !opensOrdinarily(w))).toEqual([]);
        expect(['Acme', 'Grab', 'Shell', 'Tiong', "Acme's"].filter(opensOrdinarily)).toEqual([]);
    });
    it('may name a page of FinGence, which is no company', () => {
        const all = facts(year, 'needs_you', {});
        for (const text of ['You can open the Anomalies page to see {F2.recordId}.', 'It is {F2.amount}; the Documents and Forecasting pages hold the rest.']) expect(check(year, q, all, text, 'F2'), text).toBeNull();
        expect(check(year, q, all, 'You can ask Anomalia Holdings about {F2.recordId}.', 'F2')).toMatch(/^CHECK_ENTITIES/);
    });
    it('the Groq path\'s own check is unchanged', () => {
        const all = facts(year, 'needs_you', {}), verdict = verifyAnswer({ answer: { kind: 'ANSWERED', sentences: [{ text: 'It is {F2.amount}. Its date is {F2.date}.', cites: ['F2'] }], derived: [] } }, all, { question: q, catalogue: catalogue(year) });
        expect(verdict.checks.filter(c => !c.passed).map(c => c.id)).toEqual(['entities']);
    });
});
