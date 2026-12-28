import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { answersAbout, askOf, asksOf, stillToAsk, subjectOf, type TeamAnswer } from '../../lib/fin/asks';

/** What Fin asks a person: chosen by code from the verified records, once for each payee, and never what the records already say. */
const doc = (path: string, edit: (text: string) => string = t => t): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: new TextEncoder().encode(edit(readFileSync(join('public/demo', path), 'utf8'))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const MARCH = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'], YEAR = ['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'];
const without = (re: RegExp) => (t: string) => t.split('\n').filter(l => !re.test(l)).join('\n');
let march: ProcessingContext, year: ProcessingContext;
beforeAll(async () => { march = await processDocuments(MARCH.map(n => doc(n))); year = await processDocuments(YEAR.map(n => doc(n))); }, 60_000);
const told = (a: Partial<TeamAnswer>): TeamAnswer => ({ id: 'a', kind: 'PURPOSE', direction: 'OUT', subject: 'payee:kilat demo trading', question: 'What was it for?', answer: 'Van repairs', by: 'ana@example.invalid', mine: false, open: false, at: '2026-12-28T03:00:00Z', ...a });

describe('what is worth asking', () => {
    it('a payment to someone the books and the earlier months do not know', () => {
        expect(asksOf(year)).toMatchObject([{ key: 'PURPOSE:OUT:payee:kilat demo trading', question: 'What was the MYR 7,450.00 to Kilat Demo Trading on 21 October 2025 for?' }]);
    });
    it('a payment far above what the payee is usually paid, which the books hold but do not explain', () => {
        const [a, ...rest] = asksOf(march);
        expect(rest).toEqual([]); expect(a).toMatchObject({ kind: 'LARGER', question: 'Why was the MYR 6,850.00 to Borneo Fresh Supplies on 18 March 2026 so much more than usual?' }); expect(a.why).toMatch(/times the most/);
    });
    it('not a regular payment that the books miss: that is a gap in the books, not something to explain', async () => {
        const c = await processDocuments([doc(MARCH[0]), doc(MARCH[1], without(/JALAN DEMO PROPERTIES/i)), doc(MARCH[2])]);
        expect(needsYou(c)).toHaveLength(2); expect(asksOf(c).map(a => a.kind)).toEqual(['LARGER']);
    });
    it('one question for a payee, about its largest payment, however many are open', async () => {
        const c = await processDocuments([doc(MARCH[0]), doc(MARCH[1], without(/BORNEO/i))]), open = needsYou(c).filter(r => r.reconciliation === 'UNIDENTIFIED');
        expect(open.length).toBeGreaterThan(5); expect(asksOf(c).filter(a => a.subject === 'payee:borneo fresh supplies')).toMatchObject([{ kind: 'PURPOSE', question: expect.stringContaining('6,850.00') }]);
    });
    it('not when the books hold the same amount under another name: then there is something to compare', async () => {
        const line = readFileSync(join('public/demo', YEAR[1]), 'utf8').split('\n').find(l => /Selangor Demo Hardware/i.test(l) && l.includes('2025-10'))!, amount = /\d+\.\d\d(?=,-)/.exec(line)![0], ref = line.split(',').find(x => /^[A-Z0-9]{12}$/.test(x))!;
        const other = line.replace(/^[^,]+/, 'GL-OTHER-1').replaceAll(amount, '7450.00').replace(ref, 'ZZ9988776655').replace(/Selangor Demo Hardware/gi, 'KDT Motors').replace(/2025-10-\d\d/g, '2025-10-26');
        const c = await processDocuments([doc(YEAR[0]), doc(YEAR[1], t => `${t.trimEnd()}\n${other}\n`), doc(YEAR[2])]);
        expect(needsYou(c).map(r => [r.bankRecordId === null, r.cents])).toContainEqual([true, 745000n]); expect(asksOf(c)).toEqual([]);
    });
    it('the payee with the largest open payment comes first, whatever else it was paid', async () => {
        const c = await processDocuments([doc(MARCH[0]), doc(MARCH[1], without(/BORNEO|SARAWAK ENERGY/i))]); expect(asksOf(c).filter(a => a.kind === 'PURPOSE').map(a => a.subject)).toEqual(['payee:borneo fresh supplies', 'payee:sarawak energy']);
    });
    it('nothing without results', () => { expect(asksOf(null)).toEqual([]); });
    it('every question is about an open item, and asking changes nothing', () => {
        const before = JSON.stringify(needsYou(year), (_, v) => typeof v === 'bigint' ? String(v) : v);
        for (const a of asksOf(year)) expect(needsYou(year).some(r => r.bankRecordId === a.bankRecordId)).toBe(true);
        expect(JSON.stringify(needsYou(year), (_, v) => typeof v === 'bigint' ? String(v) : v)).toBe(before);
    });
});

describe('who or what a payment is about', () => {
    const row = (counterparty: string, description: string, direction: 'Debit' | 'Credit' = 'Debit') => ({ counterparty, description, direction });
    it('the payee, whatever the capitals and spaces', () => { expect(subjectOf(row(' KILAT  Demo Trading', 'x'))).toBe(subjectOf(row('Kilat Demo Trading', 'y'))); });
    it('without a payee, the bank\'s own words without numbers and months', () => {
        expect(subjectOf(row('Not stated in source', '[debit] CARD TERMINAL RENTAL MAR 2026 004411'))).toBe('words:card terminal rental');
        expect(subjectOf(row('Not stated in source', '[debit] CARD TERMINAL RENTAL APRIL 2026 004412'))).toBe('words:card terminal rental');
    });
    it.each(['[debit] IBG TRANSFER 00441', 'PAYMENT', '[credit] 1234567', 'DUITNOW TRANSFER TO'])('"%s" says nothing that could be remembered', d => { expect(subjectOf(row('Not stated in source', d))).toBe(null); });
    it('two payments that name nobody are never one payee', () => { expect(subjectOf(row('Cash', 'CARD TERMINAL RENTAL'))).toBe('words:card terminal rental'); });
});

describe('what is remembered', () => {
    it('an answered question is not asked again, and nor is one that was skipped', () => {
        expect(stillToAsk(asksOf(year), [])).toHaveLength(1); expect(stillToAsk(asksOf(year), [told({})])).toEqual([]); expect(stillToAsk(asksOf(year), [told({ answer: null })])).toEqual([]);
        expect(stillToAsk(asksOf(year), [told({ direction: 'IN' })])).toHaveLength(1);
    });
    it('an answer comes back with every payment to that payee, and says when it was about another one', () => {
        const id = asksOf(year)[0].bankRecordId, same = asksOf(year)[0].question;
        expect(answersAbout(year, id, [told({ question: same })])).toMatchObject([{ answer: 'Van repairs', about: null }]);
        expect(answersAbout(year, id, [told({ question: 'What was the MYR 90.00 to Kilat Demo Trading on 3 May 2025 for?' })])).toMatchObject([{ about: 'What was the MYR 90.00 to Kilat Demo Trading on 3 May 2025 for?' }]);
        expect(answersAbout(year, id, [told({ answer: null }), told({ subject: 'payee:someone else' }), told({ direction: 'IN' })])).toEqual([]);
        expect(answersAbout(year, null, [told({})])).toEqual([]);
    });
    it('the key leads back to the question, and a made-up key to nothing', () => {
        expect(askOf(year, 'PURPOSE:OUT:payee:kilat demo trading')?.question).toMatch(/Kilat/); expect(askOf(year, 'PURPOSE:OUT:payee:someone else')).toBe(null);
    });
});
