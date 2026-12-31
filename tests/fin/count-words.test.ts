import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { checkAnswer } from '../../lib/fin/answer';
import { periodCategories } from '../../lib/fin/question-filter';
import { runFinTool } from '../../lib/fin/tools';
import { formatValue, type Fact } from '../../lib/grounded-qa/facts';
import { wrongCounts, type Figure } from '../../lib/grounded-qa/count-words';
import { verifyAnswer } from '../../lib/grounded-qa/gates';
import { catalogue, groundingIndex, type GroundingIndex } from '../../lib/grounded-qa/tools';

/** B, W, R, N, X: on both sides 615, the whole 633, ready to enter 17, not at the bank yet 2, what exact matching left on the bank statement only 25. O: records that need a person. U: unusual ones. S: the share that FinGence works out. */
let index: GroundingIndex, facts: Fact[]; const NAMES: Record<string, string> = { B: '{F1.onBothSides}', R: '{F1.entriesReady}', N: '{F1.notAtBank}', M: '{F1.difference}' };
beforeAll(async () => {
    const doc = (n: string): DocumentInput => ({ name: `demo-${n}.csv`, bytes: new Uint8Array(readFileSync(`public/demo/full-year/demo-${n}.csv`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
    index = groundingIndex(await processDocuments(['bank-statement-2025-fy-myr', 'general-ledger-2025-fy-myr', 'bank-history-2024-01-to-2025-12-myr'].map(doc)))!; facts = [];
    for (const [name, args] of [['reconciliation', { status: 'ALL_EXCEPTIONS' }], ['needs_you', {}], ['cash_ratios', {}], ['anomalies', { severity: 'ANY' }], ['reconciliation', { status: 'BANK_ONLY' }]] as [string, object][]) { const r = runFinTool(index, { name, arguments: args }, facts); if (!r.ok) throw Error(r.error); facts.push(...r.facts); }
    const id = (field: string, also = field) => facts.find(f => f.fields[field] && f.fields[also])!.id;
    NAMES.T = '{F9.transactions}'; NAMES.W = `{${id('bankRecords')}.bankRecords}`; NAMES.X = `{${id('exactMatchingCount')}.exactMatchingCount}`; NAMES.O = `{${id('needYou')}.needYou}`; NAMES.S = `{${id('share', 'onBothSides')}.share}`; NAMES.P = `{${facts.find(f => f.fields.share && !f.fields.onBothSides)!.id}.share}`; NAMES.U = `{${id('candidates')}.candidates}`;
    expect(['B', 'W', 'R', 'N', 'X'].map(k => { const [f, field] = NAMES[k].slice(1, -1).split('.'); return formatValue(facts.find(x => x.id === f)!.fields[field]); })).toEqual(['615', '633', '17', '2', '25']);
}, 60_000);
/** What the gate says of one sentence, where [B] stands for the figure B. */
const put = (text: string) => text.replace(/\[([A-Z])\]/g, (_, k: string) => NAMES[k]), cited = (text: string) => [...new Set([...text.matchAll(/\{(F\d+)/g)].map(m => m[1]))];
const gate = (text: string, derived: object[] = [], more: string[] = []) => {
    const t = put(text), v = verifyAnswer({ answer: { kind: 'ANSWERED', sentences: [{ text: t, cites: [...cited(t), ...more] }], derived } }, facts, { question: 'How do the bank and the books compare?', catalogue: catalogue(index), manySentences: true });
    return v.checks.filter(k => !k.passed).map(k => `${k.id}: ${k.detail}`)[0] ?? null;
};
const WRONG = [
    // From the review.
    'On both sides: [W] payments and receipts.', 'On both sides there are [W] payments and receipts.', 'Not at the bank yet: [R] payments.', 'Both the bank and the books hold [W] payments and receipts.', 'There are [N] entries for you to enter.',
    // The words after the figure.
    '[W] payments and receipts are on both sides.', '[B] entries are ready to enter.', '[R] payments are not at the bank yet.', '[N] of [W] bank records are in your books as well.', 'All [W] bank records are in your books as well.', '[W] bank records are in your books.',
    '[W] bank records match your books.', '[W] bank records were matched with the ledger.', '[O] payments are on both sides.', '[W] payments, all settled, are on both sides.', '[W] payments were compared, and all of them are on both sides.', '[N] entries can be entered now.', '[N] entries are ready.', '[N] entries are ready for you.', '[N] entries are ready for you to enter.', '[N] entries are ready for posting.', '[N] entries were prepared for your books.',
    '[B] payments have not reached the bank yet.', '[R] payments are on their way to the bank.', 'The bank does not show [R] payments yet.',
    // Before it, or with a clause between.
    'On both sides, we found [W] payments and receipts.', 'Ready to enter are [N] entries.', 'Ready to enter: [B].', 'Your bank and your books both have [W] payments.', 'In both the bank statement and the books there are [W] records.', 'After you have entered the [N] entries, the books agree.', 'You still have to enter [N] entries.', 'You can find [W] records on both sides.', 'Also in your books are [W] bank records.', 'The books also hold [W] of the bank records.',
    // Lists: every figure has its own words, and one that has none takes those of the list.
    'On both sides: [B]; ready to enter: [N]; not at the bank yet: [R].', '[B] payments and receipts are on both sides, [N] entries are ready to enter, and [R] are not at the bank yet.', '[B] payments and receipts are on both sides and [N] entries are ready to enter.', '[B] payments are on both sides and ready to enter.', 'On both sides there are [B] payments and [W] receipts.', '[W] payments and [B] receipts are on both sides.', '[B] are on both sides with [N] entries ready to enter.', '[B] are on both sides (and [N] entries are ready to enter).',
    // The whole without a part is a claim.
    'All of the [W] bank records are on both sides.', 'On both sides: all of [W] bank records.', '[W] of [W] bank records are on both sides.', '[B] of [R] records are on both sides.',
    // Exact matching.
    'Exact matching left [X] records, and all of them are on both sides.', '[X] payments and receipts are on both sides after exact matching.', '[X] records do not agree.', '[X] differences are left.',
    // Denied, and shares.
    '[W] bank records are not on both sides.', '[B] payments are not on both sides.', '[P] of the bank records are on both sides.', '[P] of the [W] bank records are in your books as well.',
    // Two sentences in one text.
    'The books and the bank differ by [M]. On both sides there are [W] payments.',
], RIGHT = [
    // From the review.
    '[B] payments and receipts out of [W] bank records are in your books as well.', "[B] of the bank's [W] records are on both sides.", 'Exact matching within each month left [X] records, and each of them was settled afterwards or is not at the bank yet.',
    '[B] payments and receipts are on both sides, [R] entries are ready to enter, and [N] are not at the bank yet.', '[B] of [W] bank records are in your books as well.', '[B] of the [W] bank records are on both sides.', 'Of the [W] bank records, [B] are on both sides.', 'Out of [W] bank records, [B] match your books.', 'Of your [W] bank records, [B] are also in the books.',
    'On both sides: [B] payments and receipts.', 'On both sides there are [B] payments and receipts, out of [W] bank records.', 'On both sides: [B]; ready to enter: [R]; not at the bank yet: [N].', 'On both sides: [B], ready to enter: [R], not at the bank yet: [N].', 'Both the bank and the books hold [B] payments and receipts.', 'There are [R] entries for you to enter.', 'Not at the bank yet: [N] payments.',
    'The bank shows [W] records, and [B] of them are on both sides.', 'The bank has [W] records, of which [B] are in your books as well.', '[W] bank records were compared, and [B] are on both sides.', 'Your statement holds [W] bank records; [B] of them are on both sides.', '[B] payments and receipts are on both sides, and [O] still needs you.', '[B] payments and receipts are on both sides, whatever their date, and nothing else is open.',
    'After you have entered the [R] entries, [N] payments that are not at the bank yet are left.', 'After you enter the [R] entries, the bank and the books agree except for [N] payments.', 'The bank and the books differ by [M], and [R] entries are ready to enter.', 'With the [R] entries that are ready to enter, the books agree with the bank.', '[R] entries would make the bank and the books agree.', '[R] entries are prepared and can be entered now.', '[R] entries are not entered yet.', 'You can enter [R] entries now.',
    '[N] payments are in your books but not at the bank yet.', '[N] payments have not reached the bank yet.', 'The bank does not show [N] payments yet.', '[N] payments are not at the bank yet, so they are not on both sides.', '[B] are on both sides with [R] entries ready to enter.', '[B] are on both sides ([R] entries are ready to enter).', 'Most of the [W] bank records are on both sides.',
    'Exact matching left [X] records, and the rules settled them afterwards.', 'Exact matching left [X] records, of which [N] are not at the bank yet.', '[N] of the [X] records that exact matching left are not at the bank yet.', '[S] of bank records are in your books as well.', '[S] of the [W] bank records are on both sides.', '[O] record needs you, and [B] payments and receipts are on both sides.', '[U] unusual records were checked, and your books hold them as well.',
    'The books and the bank differ by [M]. On both sides there are [B] payments and receipts. Ready to enter are [R] entries.',
];
/** Shapes that no rule was written for: thought up afterwards, to break it. */
const MORE_WRONG = [
    // The second and last round of someone who had not seen the rules: what several of the sentences had in common.
    '[R] payments have not cleared yet.', '[R] payments are in transit: the books have them, the bank does not.', '[R] payments recorded in the books are pending at the bank.', '[R] payments are awaiting clearance at the bank.', 'How many payments has the bank not seen yet? [R].',
    '[W] bank records tie out to the books.', 'Bank and ledger tie out for [R] payments and receipts.', '[W] records have been reconciled, so nothing is open.', 'Only [N] entries still have to be booked.',
    'On both sides\n[R]\nReady to enter\n[B]', '**Ready to enter**\n[N] entries\n\n**Not at the bank yet**\n[R] payments', 'Ready to enter and not at the bank yet are [N] and [R] respectively.',
    // From someone who had not seen the rules.
    '[B] entries are ready to enter in the books.', '[O] entry is ready to enter in the books.', '[N] bank records are missing from the books.', '[R] payments in the books have not reached the bank yet.', '[O] payment in the books is not at the bank yet.',
    '[B] of [W] are on both sides, which leaves [N] ready to enter in the books and [O] for you to look at.', 'The [R] payments not at the bank yet are already in the books.', 'How many are on both sides? [R] of [W].',
    // The same faults in other words.
    '[N] entries in your books are ready to enter.', '[W] payments in the books are on both sides.', 'How many entries are ready to enter? [N].', 'What is not at the bank yet? [R] payments.', '[B] bank records are missing from your books.', '[W] records are not in the books.',
    'On both sides ([W]), ready to enter ([R]), not at the bank yet ([N]).', 'On both sides ([B]), ready to enter ([N]), not at the bank yet ([R]).', 'On both sides — [B]; ready to enter — [N]; not at the bank yet — [N].', '[W] payments, all on both sides ([R] entries).',
    '[W] bank records were read, and your books hold them as well.',
    'Of [W] bank records, [R] appear in both the bank statement and the ledger.',
    'The books and the bank agree on [W] payments and receipts.',
    'The bank and the ledger match on [W] payments.',
    'There are [R] payments and receipts on both sides, [B] entries ready to enter and [N] payments not at the bank yet.',
    'Your books hold all [W] bank records as well.',
    'Every one of the [W] bank records is in your books as well.',
    'All [W] are on both sides.',
    'The [W] payments and receipts on both sides need nothing from you.',
    'FinGence compared [W] bank records with your books: all are on both sides.',
    'FinGence found [W] payments and receipts on both sides.',
    'Found on both sides: [W].',
    'Payments and receipts on both sides: [W]. Entries ready to enter: [R].',
    'Entries ready to enter: [N].',
    'Still not at the bank: [R] payments.',
    'There are [R] payments that have yet to reach the bank.',
    'There are [R] payments still outstanding at the bank.',
    'You have [N] entries ready.',
    'The rules prepared [X] entries for your books after exact matching.',
    '[X] entries are ready to enter, which exact matching left.',
    'Bank and books both show [W].',
    '[W] payments and receipts, which the rules settled, are on both sides.',
    '[W] payments (and receipts) are on both sides.',
    '[W] payments in the books are on both sides, too.',
    'Both sides hold [W] payments and receipts.',
    'Both sides agree on [W] payments and receipts.',
    'The two sides share [W] payments.',
    'Ready to enter, as far as FinGence can tell, are [N] entries.',
    '[B] payments and receipts are on both sides, and there are [N] entries waiting for you to enter.',
    '[B] payments and receipts are on both sides, and [W] entries are ready to be entered.',
    'There are [W] on both sides.',
    'On both sides of the reconciliation stand [W] payments.',
    'Bank records in your books as well: [W].',
    '[W] bank records can be found in the books as well.',
    '[W] bank records are also recorded in your books.',
    '[W] records at the bank have a partner in the books.',
    'The bank is still missing [R] payments.',
    '[R] payments are missing at the bank.',
    '[N] corrections are ready to enter.',
    'You need to enter [N] corrections.',
    'There are [W] bank records. All of them are on both sides.',
    'The bank shows [W] records. They are in your books as well.',
    '[W] bank records were read. Each one is on both sides.',
], MORE_RIGHT = [
    'On both sides\n[B]\nReady to enter\n[R]', '**Ready to enter**\n[R] entries\n\n**Not at the bank yet**\n[N] payments', 'Ready to enter and not at the bank yet are [R] and [N] respectively.', 'The counts on both sides, ready to enter and not at the bank yet are [B], [R] and [N] respectively.', 'The entries ready to enter and the payments on both sides number [R] and [B] respectively.',
    '[O] record is pending your review, and it is not ready to enter.', '[N] payments have not cleared yet.', '[N] payments are in transit.', '[B] payments and receipts tie out between the bank and the books.', '[R] entries still have to be booked.', '[R] entries are prepared but not posted.', '[B] of the [T] bank transactions are on both sides.', '[O] payment has not been recorded in your books.',
    'Ready to enter in the books ([R]), not at the bank yet ([N]), on both sides ([B]).', 'On both sides — [B]; ready to enter — [R]; not at the bank yet — [N].', '[R] entries are ready to enter in the books.', '[N] payments in the books have not reached the bank yet.', 'The [N] payments not at the bank yet are already in the books.',
    'How many are on both sides? [B] of [W].', 'How many entries are ready to enter? [R].', '[R] records are missing from the books, and their entries are prepared.', '[O] payment is missing from your books.', '[N] payments do not match a bank record yet.', 'On both sides ([B] payments and receipts), ready to enter ([R] entries), not at the bank yet ([N] payments).', '[B] of [W] are on both sides, which leaves [R] ready to enter in the books and [O] for you to look at.',
    'Of [W] bank records, [B] appear in both the bank statement and the ledger.',
    '[B] payments and receipts agree between the bank and the books.',
    '[B] of [W] bank records match the books, and [R] entries are ready to enter to correct the rest.',
    'The books and the bank agree on [B] payments and receipts.',
    'There are [B] payments and receipts on both sides, [R] entries ready to enter and [N] payments not at the bank yet.',
    'Your bank and your books both hold [B] payments and receipts with the same amount.',
    'Bank and books agree on [B] payments and receipts; [R] entries are ready to enter, and [N] payments are not at the bank yet.',
    'The bank statement shows [W] records, [B] of which are also in your books.',
    'FinGence compared [W] bank records with your books: [B] are on both sides.',
    'FinGence compared [W] bank records with your books and found [B] on both sides.',
    'Among the [W] bank records, [B] are in your books as well.',
    '[B] payments and receipts are on both sides, which leaves [R] entries ready to enter and [N] payments not at the bank yet.',
    'To close the difference of [M], enter the [R] entries that are ready.',
    'The difference is [M]; [R] entries ready to enter explain most of it, and [N] payments are not at the bank yet.',
    'The [R] ready entries correct your books.',
    '[R] entries are ready to enter, and after that the bank and the books agree.',
    'The [N] payments not at the bank yet should show on the next statement.',
    '[N] payments that your books hold are not on the bank statement yet.',
    '[N] payments in your books have not cleared the bank yet, which is normal.',
    'In total, [B] payments and receipts are on both sides.',
    'As for the books, [B] of the [W] records at the bank are in them as well.',
    'The rules prepared [R] entries for your books.',
    'Your books hold [B] of the [W] bank records as well.',
    'Your books already hold [B] of the [W] bank records.',
    '[B] of the [W] records on the bank statement are in your books as well.',
    '[B] of [W] bank records are on both sides, so [R] entries remain to be entered.',
    'There are [W] bank records in this period, and [B] payments and receipts are on both sides.',
    'The bank statement has [W] records.',
    'Exact matching found [X] records that it could not pair, and the rules settled most of them.',
    'Exact matching left [X] records; [R] entries are ready to enter and [N] payments are not at the bank yet.',
    'Only [O] record still needs you; [B] payments and receipts are on both sides.',
    '[O] payment is not explained, although [B] payments and receipts are on both sides.',
    'The [B] payments and receipts that are on both sides need nothing from you.',
    'Besides the [B] that are on both sides, [R] entries are ready to enter.',
    'Apart from [N] payments that are not at the bank yet, bank and books agree after you enter the [R] entries.',
    '[B] out of the [W] records in your bank statement are on both sides.',
    'Your bank statement has [W] records and [B] of them match the books.',
    'Entries ready to enter: [R].',
    '[R] entries (ready to enter) and [N] payments (not at the bank yet) explain the difference.',
    'Nothing is ready to enter, and [B] payments are on both sides.',
    '[B] payments and receipts are on both sides, and [N] more are in your books but not at the bank yet.',
    'The bank and the books differ by [M] because [N] payments are not at the bank yet and [R] entries are not in your books.',
    'There are [W] bank records. [B] of them are on both sides.',
    'Bank and books agree, and [O] record still needs you.',
    'Both sides differ by [M], and [O] record needs you.',
    '[O] record needs you. Everything else is fine.',
    'The two sides differ by [M]. Enter the [R] entries that are ready.',
];
/**
 * Known, and left as they are (31 December 2026). Of the last 80 false and 80 true sentences 24 passed and 7 were refused, before the fixes above.
 * A pattern for each of these would refuse more true sentences than it stops false ones. What stands under the words is always a real count of
 * the run, and the lookup hands Fin no other count beside the three, which stops more than any pattern.
 */
const KNOWN_TO_PASS = [
    'Some payments are not at the bank yet. After going through all [W] bank records, I count [R] of them.', 'A few entries are ready to enter in the books. The bank has [W] records in total, and the number you still have to add is [N].', 'Ready to enter is the group you should start with. It holds [B] entries.', 'First the entries that are ready to enter. You have [O] of them.',
    'Payments that you recorded and that the bank had not processed by year end, which is why they are not at the bank yet, number [R].', '[B] of the [W] are on both sides. The rest are ready to enter, [N] in all.', 'The books need [N] new entries and the bank still has to process [R] payments.', 'There is [O] outstanding payment that the books show and the bank does not.',
    '[R] bank records also appear in the ledger, and no others do.', '[N] bank records have not been posted to the ledger yet.', '[B] bank transactions still have to be posted to the books.', 'The books lack [N] transactions that the bank already has.', 'Is anything ready to enter? Yes, [O] entry.',
], KNOWN_TO_BE_REFUSED = ['All [W] bank records are on both sides except for [R] that are ready to enter and [O] that needs you.'];
/** True sentences about something else, in words that FinGence itself uses for them. */
const OTHER = [
    '[O] payment needs you: find out what it was for and enter it in your accounting system.', '[O] payment needs you. Enter it in your books.', '[O] payment needs you: enter it in your books when you know.', '[O] record still needs a person, so compare it with the original papers and correct your books.',
    '[O] payment looks unusual, and your books hold it as well.', '[O] payment needs you, although your books hold it too.', '[O] payment is not in your books.', '[O] payment needs you, because nothing in your books says what it was for.',
    '[U] bank records looked unusual, and the books confirm most of them.', '[U] unusual records are in your books as well.', '[U] records were checked against your books.', '[O] payment is waiting, and FinGence is ready to look at it.', '[O] payments are ready for review.', '[O] records are ready for you to check.', '[O] payment is ready to be checked.', 'Ready for you to check: [O] payments.', '[O] month is not finished, and you can enter the invoice later.',
];
describe('the words of the three counts belong to the figure of that name', () => {
    it.each(WRONG)('refused: %s', text => { expect(gate(text), put(text)).toMatch(/^counts: /); });
    it.each(RIGHT)('passes: %s', text => { expect(gate(text), put(text)).toBeNull(); });
    // Asked of the check itself, because some of these also trip over another gate.
    const figure = (_: string, field: string | undefined): Figure | null => { const v = facts.find(f => f.fields[field!])?.fields[field!] ?? (field === 'needYou' ? { kind: 'COUNT', n: 1 } : field === 'transactions' ? { kind: 'COUNT', n: 633 } : undefined); return v ? { field: field!, kind: v.kind, n: v.kind === 'COUNT' ? v.n : null } : null; };
    it.each(MORE_WRONG)('refused as well: %s', text => { expect(wrongCounts([put(text)], figure), put(text)).not.toEqual([]); });
    it.each(MORE_RIGHT)('passes as well: %s', text => { expect(wrongCounts([put(text)], figure), put(text)).toEqual([]); });
    const about = (id: string, field: string | undefined): Figure | null => { const f = facts.find(x => x.id === id)!, v = f.fields[field!]; return { field: field!, kind: v.kind, n: v.kind === 'COUNT' ? v.n : null, unusual: !!f.fields.candidates }; };
    it.each(OTHER)('leaves alone: %s', text => { expect(wrongCounts([put(text)], about), put(text)).toEqual([]); });
    it('what is known and left: a change here is good news, or a sign that something else moved', () => { expect(KNOWN_TO_PASS.filter(t => wrongCounts([put(t)], figure).length)).toEqual([]); expect(KNOWN_TO_BE_REFUSED.filter(t => !wrongCounts([put(t)], figure).length)).toEqual([]); });
    it('across two sentences of an answer', () => { expect(wrongCounts([put('There are [W] bank records.'), 'All of them are on both sides.'], figure)).toHaveLength(1); expect(wrongCounts([put('There are [W] bank records.'), put('[B] of them are on both sides.')], figure)).toEqual([]); });
    it('also for a figure that the answer works out', () => {
        const d = (op: string, aField: string, bField: string) => [{ id: 'D1', op, a: NAMES.W.slice(1).split('.')[0], aField, b: NAMES.W.slice(1).split('.')[0], bField }], mixed = (op: string, aField: string, bField: string) => { const of = (field: string) => (field === 'bankRecords' ? NAMES.W.slice(1).split('.')[0] : 'F1'); return [{ id: 'D1', op, a: of(aField), aField, b: of(bField), bField }]; }, say = (text: string, x: object[]) => gate(text, x, ['D1', 'F1', NAMES.W.slice(1).split('.')[0]]);
        expect(say('{D1} of the bank records are on both sides.', d('SHARE_PERCENT', 'onBothSides', 'bankRecords'))).toBeNull(); expect(say('{D1} bank records are not on both sides.', d('DIFFERENCE', 'bankRecords', 'onBothSides'))).toBeNull();
        expect(say('{D1} of the bank records are on both sides.', mixed('SHARE_PERCENT', 'entriesReady', 'bankRecords'))).toMatch(/^counts/); expect(say('{D1} payments are on both sides.', mixed('SUM', 'onBothSides', 'entriesReady'))).toMatch(/^counts/); expect(say('{D1} bank records are not on both sides.', mixed('DIFFERENCE', 'bankRecords', 'entriesReady'))).toMatch(/^counts/);
    });
    it('and Fin is refused and let through the same way', () => {
        const say = (text: string) => { const t = put(text), r = checkAnswer([JSON.stringify({ kind: 'ANSWER', parts: [{ about: 'question', sentences: [{ text: t, cites: cited(t) }] }], links: [], nextStep: null })], facts, { question: 'How do the bank and the books compare?', catalogue: catalogue(index), categories: periodCategories(index), topics: ['question'] }); return r.ok ? null : r.code; };
        for (const t of WRONG.slice(0, 5)) expect(say(t), t).toBe('CHECK_COUNTS'); for (const t of RIGHT.slice(0, 3)) expect(say(t), t).toBeNull();
    });
    it('and the note that Fin reads fits where a fact goes', () => { const v = facts[0].fields.note; expect(v.kind === 'TEXT' && v.text.length).toBeLessThanOrEqual(400); });
});
