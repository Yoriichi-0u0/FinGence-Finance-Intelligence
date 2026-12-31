import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { qaFacts } from '../../lib/demo/questions';
import { checkAnswer } from '../../lib/fin/answer';
import { periodCategories } from '../../lib/fin/question-filter';
import { countedBefore, runFinTool } from '../../lib/fin/tools';
import type { Fact } from '../../lib/grounded-qa/facts';
import { catalogue, groundingIndex, type GroundingIndex } from '../../lib/grounded-qa/tools';
import { answerQuestion } from '../../lib/poc-finance-qa/answer';
import { tally } from '../../lib/reconciliation/tally';
import { contentOf, recheck } from '../../lib/server/agent/kept';
import type { Call } from '../../lib/server/agent/loop';
import { envOf } from '../fixtures/saved-before';

/** Fin, the fixed answers and what Fin once found give the number that every page gives (lib/reconciliation/tally.ts). */
const doc = (path: string): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(`public/demo/${path}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const runs: Record<string, GroundingIndex> = {};
beforeAll(async () => {
    for (const [name, files] of Object.entries({
        month: ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'],
        quarter: ['quarter/demo-bank-statement-2026-q1-sgd.csv', 'quarter/demo-general-ledger-2026-q1-sgd.csv', 'quarter/demo-bank-history-2025-04-to-2026-03-sgd.csv'],
        year: ['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'],
    })) runs[name] = groundingIndex(await processDocuments(files.map(doc)))!;
}, 120_000);
const ALL = { status: 'ALL_EXCEPTIONS' };
const facts = (i: GroundingIndex, name: string, args: object, ledger: Fact[] = []) => { const r = runFinTool(i, { name, arguments: args }, ledger); if (!r.ok) throw Error(r.error); return r.facts; };
const n = (f: Fact, k: string) => (f.fields[k] as { n: number }).n;

describe('Fin has the numbers of the pages', () => {
    it('for the whole period, and month by month they add up to it', () => {
        for (const [name, i] of Object.entries(runs)) {
            const t = tally(i.context)!, keys = ['onBothSides', 'entriesReady', 'notAtBank'], read = (args: object) => keys.map(k => n(facts(i, 'reconciliation', { ...ALL, ...args })[0], k));
            expect(read({}), name).toEqual([t.both, t.entries, t.notAtBank]);
            const months = i.statementMonths.map(m => read({ from: m, to: m })); expect(keys.map((_, k) => months.reduce((s, m) => s + m[k], 0)), name).toEqual(read({}));
        }
    });
    it('and a list that is cut short says so, as before', () => { const r = runFinTool(runs.year, { name: 'reconciliation', arguments: ALL }, []); expect(r).toMatchObject({ ok: true, truncated: true, total: 35 }); });
    it('and the counts that were mixed up with them stand elsewhere, so a sentence cannot be written with them by mistake', () => {
        for (const i of Object.values(runs)) {
            const [all] = facts(i, 'reconciliation', ALL), [kind] = facts(i, 'reconciliation', { status: 'BANK_ONLY' }); expect(Object.entries(all.fields).filter(([, v]) => v.kind === 'COUNT').map(([k]) => k).sort()).toEqual(['entriesReady', 'notAtBank', 'onBothSides']);
            expect(n(kind, 'exactMatchingCount')).toBe(i.context.outputs.reconciliation!.counts.BANK_ONLY); expect(n(facts(i, 'cash_ratios', {}).find(f => f.fields.onBothSides)!, 'bankRecords')).toBe(tally(i.context)!.bank);
        }
    });
    it('and none that the first matching pass counted, but how many it lists, by its own name', () => {
        for (const i of Object.values(runs)) for (const f of [...facts(i, 'reconciliation', ALL), ...facts(i, 'cash_ratios', {})]) expect(Object.keys(f.fields).filter(k => /^matched$|exception|settledBy|selected|^bankOnly$|^ledgerOnly$/i.test(k)), f.label).toEqual([]);
    });
});

describe('an old number for the new words does not pass', () => {
    const say = (text: string, cites = ['F1']) => {
        const i = runs.year, all = facts(i, 'reconciliation', ALL); all.push(...facts(i, 'needs_you', {}, all));
        const r = checkAnswer([JSON.stringify({ kind: 'ANSWER', parts: [{ about: 'question', sentences: [{ text, cites }] }], links: [], nextStep: null })], all, { question: 'How do the bank and the books compare?', catalogue: catalogue(i), categories: periodCategories(i), topics: ['question'] });
        return r.ok ? null : `${r.code} ${r.problem}`;
    };
    it.each([
        '{F1.matched} payments and receipts are on both sides.', '608 payments and receipts are on both sides.', '609 of {F1.bankRecords} bank records are in your books as well.', '{F1.exceptions} records are still to settle.', '{F1.settledByRules} differences were settled.',
        // The right kind of figure under the wrong name.
        '{F1.exactMatchingCount} records do not agree.', '{F1.exactMatchingCount} differences were found between the bank and the books.', '{F1.exactMatchingCount} payments and receipts are on both sides after exact matching.',
        '{F1.bankRecords} payments and receipts are on both sides.', '{F1.onBothSides} entries are ready to enter.', '{F1.entriesReady} payments are not at the bank yet.', '{F1.notAtBank} of {F1.bankRecords} bank records are in your books as well.',
    ])('%s', text => { expect(say(text)).not.toBeNull(); });
    it.each([
        '{F1.onBothSides} payments and receipts are on both sides, {F1.entriesReady} entries are ready to enter, and {F1.notAtBank} are not at the bank yet.',
        '{F1.onBothSides} payments and receipts are in your books as well.', 'The bank and the books differ by {F1.difference}, and {F1.entriesReady} entries are ready to enter.',
    ])('and the right one does: %s', text => { expect(say(text)).toBeNull(); });
});

describe('what Fin found before the count changed', () => {
    const value = (ref: string) => ({ value: '1', ref, label: '', sources: [], sourceCount: 0 }), reply = (...refs: string[]) => ({ status: 'REVIEWED', findings: [{ sentences: refs.map(r => [{ text: 'It is ' }, value(r), { text: '.' }]) }], partial: false });
    /** As the code of before kept it: the same lookups, with the facts as they were counted then. */
    const before = (i: GroundingIndex, refs: string[], more: object = {}) => {
        const ledger: Fact[] = [], calls: Call[] = [];
        for (const [name, args] of [['needs_you', {}], ['reconciliation', { ...ALL, ...more }], ['cash_ratios', {}]] as [string, object][]) { const now = facts(i, name, args, ledger), then = countedBefore(i, { name, arguments: args }, now); ledger.push(...now); calls.push({ name, arguments: args, facts: then } as Call); }
        const books = ledger.find(f => f.fields.onBothSides && f.fields.difference)!.id, ratio = ledger.find(f => f.fields.share && f.fields.onBothSides)!.id, put = (r: string) => r.replace('BOOKS', books).replace('RATIO', ratio);
        return contentOf(reply(...refs.map(put)), calls, [...new Set(refs.map(r => put(r).split('.')[0]).filter(x => x.startsWith('F')))]);
    };
    it.each([[['F1.needYou']], [['F1.needYou', 'BOOKS.difference']], [['BOOKS.bankMovement', 'BOOKS']]])('is still shown when it prints nothing that changed: %s', async refs => {
        for (const [name, i] of Object.entries(runs)) { const now = await recheck(envOf(i.context), before(i, refs)); expect(now, name).not.toBeNull(); expect(JSON.stringify(now!.facts), name).not.toMatch(/"matched"|settledByRules/); }
        expect(await recheck(envOf(runs.year.context), before(runs.year, refs, { from: '2025-03', to: '2025-05' }))).not.toBeNull();
    });
    it.each([[['BOOKS.matched']], [['F1.needYou', 'BOOKS.exceptions']], [['BOOKS.settledByRules']], [['RATIO.matched']], [['F1.needYou', 'D1']]])('is let go when it prints a number that no page has any more: %s', async refs => {
        for (const [name, i] of Object.entries(runs)) expect(await recheck(envOf(i.context), before(i, refs)), name).toBeNull();
    });
    it('and one whose share is another now goes too, by its name or without', async () => {
        for (const ref of ['RATIO', 'RATIO.share']) expect(await recheck(envOf(runs.year.context), before(runs.year, [ref])), ref).toBeNull();
    });
});

describe('the fixed answers', () => {
    const ask = (name: string, q: string) => { const a = answerQuestion(qaFacts(runs[name].context)!, q); if (a.status !== 'ANSWERED') throw Error(a.status); return a; };
    it('say how many bank records are in the books as well, and what is left', () => {
        const a = ask('year', 'How many transactions were matched?');
        expect(a.headline).toBe('615 of 633 bank records are in your books as well.');
        expect(a.interpretation).toBe('The amount is the same on both sides, and 7 of them have another date in the books. Once you have entered the 17 entries, 1 open record and 2 that are not at the bank yet are left.');
        expect(ask('month', 'How many transactions were matched?').headline).toBe('51 of 57 bank records are in your books as well.');
    });
    it('never say that bank and books agree about a month that was not compared, or where a check failed', () => {
        const facts = qaFacts(runs.quarter.context)!, t = tally(runs.quarter.context)!, say = (state: string, q: string) => { const a = answerQuestion({ ...facts, counted: { ...t, open: 0, notAtBank: 0, notCompared: 36, months: t.months.map((m, i) => ({ ...m, open: [], state: i === 2 ? state : 'AGREES' })) } as typeof t }, q); if (a.status !== 'ANSWERED') throw Error(a.status); return a.interpretation; };
        for (const q of ['How many transactions were matched?', 'What is the bank-versus-ledger difference?']) {
            expect(say('NOT_COMPARED', q)).toMatch(/the months that were compared agree\. March was not compared, because only one document covers it\.$/); expect(say('NOT_COMPARED', q).match(/only one document covers/g)).toHaveLength(1);
            expect(say('FAILED', q)).toMatch(/A check of FinGence itself did not pass, so no result here is final\.$/); expect(say('FAILED', q)).not.toMatch(/\bagree/);
        }
    });
    it('explain the difference in the same numbers, and quote none of the first pass', () => {
        const a = ask('quarter', 'What is the bank-versus-ledger difference?');
        expect(a.interpretation).toBe('Once you have entered the 3 entries, 1 open record and 1 that is not at the bank yet are left.');
        for (const x of [a, ask('quarter', 'How many transactions were matched?')]) expect(x.facts.filter(f => f.id.startsWith('count.'))).toEqual([]);
    });
});
