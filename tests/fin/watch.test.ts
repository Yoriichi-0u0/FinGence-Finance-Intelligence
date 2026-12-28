import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { applyRule, ruleFits, ruleSchema, ruleWords, type WatchRule } from '../../lib/fin/watch';

/** What a person asked Fin to watch, applied by code to a year of made-up records. The expected answers are counted from the file itself. */
const file = (name: string) => ({ name, bytes: new Uint8Array(readFileSync(`public/demo/full-year/${name}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const });
const BANK = 'demo-bank-statement-2025-fy-myr.csv', BOOKS = 'demo-general-ledger-2025-fy-myr.csv';
type Paid = { payee: string; date: string; cents: number };
const [head, ...lines] = readFileSync(`public/demo/full-year/${BANK}`, 'utf8').trim().split('\n').map(l => l.split(',')), at = (n: string) => head.indexOf(n);
const paid: Paid[] = lines.map(l => ({ payee: l[at('Counterparty')], date: l[at('ValueDate')], cents: Math.round(Number(l[at('SignedCashMovementMYR')]) * 100) }));
let c: ProcessingContext;
beforeAll(async () => { c = await processDocuments([file(BANK), file(BOOKS)]); }, 60_000);
const payee = (name: string) => ({ by: 'PAYEE' as const, name }), category = (name: string) => ({ by: 'CATEGORY' as const, name }), anyone = { by: 'ANYONE' as const };
const hits = (r: WatchRule) => { const a = applyRule(r, c); return a.status === 'CHECKED' ? a.hits.map(h => [h.date ?? h.month, h.amount]) : a; };
const RENT = 'Shah Alam Demo Industrial Park';

describe('one payment above or below an amount', () => {
    it('finds exactly the payments over the amount, and not one that equals it', () => {
        const over = paid.filter(p => p.cents < -4_000_000).map(p => [p.date, (-p.cents / 100).toFixed(2)]);
        expect(over).toHaveLength(2); expect(hits({ kind: 'PAYMENT', who: anyone, direction: 'OUT', side: 'ABOVE', amount: '40000.00' })).toEqual(over);
        expect(hits({ kind: 'PAYMENT', who: payee(RENT), direction: 'OUT', side: 'ABOVE', amount: '9500.00' })).toEqual([]);
        expect(hits({ kind: 'PAYMENT', who: payee(RENT), direction: 'OUT', side: 'ABOVE', amount: '9499.99' })).toHaveLength(12);
        expect(hits({ kind: 'PAYMENT', who: payee(RENT), direction: 'OUT', side: 'BELOW', amount: '9500.00' })).toEqual([]);
    });
    it('by category, from the books', () => { expect(hits({ kind: 'PAYMENT', who: category('Rent'), direction: 'OUT', side: 'ABOVE', amount: '9000.00' })).toHaveLength(12); });
    it('money in and money out are never mixed', () => {
        const got = paid.filter(p => p.payee === 'Demo Bank Malaysia' && p.cents > 0).length;
        expect(got).toBe(4); expect(hits({ kind: 'PAYMENT', who: payee('Demo Bank Malaysia'), direction: 'IN', side: 'ABOVE', amount: '0.00' })).toHaveLength(got);
    });
});
describe('a whole month', () => {
    const month = (p: Paid) => p.date.slice(0, 7);
    it('adds the payments of each month to the cent', () => {
        const sums = new Map<string, number>(); for (const p of paid) if (p.payee === 'Kayu Demo Timber Supplies') sums.set(month(p), (sums.get(month(p)) ?? 0) - p.cents);
        const limit = 3_500_000, over = [...sums].filter(([, s]) => s > limit).map(([m, s]) => [m, (s / 100).toFixed(2)]);
        expect(over.length).toBeGreaterThan(0); expect(over.length).toBeLessThan(12);
        expect(hits({ kind: 'MONTH_TOTAL', who: payee('Kayu Demo Timber Supplies'), direction: 'OUT', side: 'ABOVE', amount: '35000.00' })).toEqual(over);
    });
    it('a month without any is zero, so it is below', () => { expect(hits({ kind: 'MONTH_TOTAL', who: payee('Lembah Demo Property'), direction: 'IN', side: 'BELOW', amount: '1.00' })).toEqual(['01', '02', '03', '04', '05', '06'].map(m => [`2025-${m}`, '0.00'])); });
});
describe('a payment that should be there', () => {
    it('names the months without it', () => { expect(hits({ kind: 'MISSING', who: payee('SST Payment'), direction: 'OUT', byDay: null })).toEqual(['01', '03', '05', '07', '09', '11'].map(m => [`2025-${m}`, null])); });
    it('late counts as missing on that day', () => {
        expect(hits({ kind: 'MISSING', who: payee(RENT), direction: 'OUT', byDay: 14 })).toEqual([]);
        expect(hits({ kind: 'MISSING', who: payee(RENT), direction: 'OUT', byDay: 13 })).toHaveLength(12);
    });
    it('a month whose records stop part-way is not judged yet, and that is said', async () => {
        const until = async (day: string) => { const cut = (n: string, column: string) => { const [h, ...r] = readFileSync(`public/demo/full-year/${n}`, 'utf8').trim().split('\n'), k = h.split(',').indexOf(column); return { ...file(n), bytes: new TextEncoder().encode([h, ...r.filter(l => l.split(',')[k] <= day)].join('\n') + '\n') }; }; return processDocuments([cut(BANK, 'ValueDate'), cut(BOOKS, 'PostingDate')]); };
        const rule: WatchRule = { kind: 'MISSING', who: payee(RENT), direction: 'OUT', byDay: null }, early = applyRule(rule, await until('2025-03-10')), whole = applyRule(rule, await until('2025-02-28'));
        expect(early).toMatchObject({ status: 'CHECKED', hits: [] }); expect(early.status === 'CHECKED' && early.note).toMatch(/^The records of March 2025 stop on day \d+, so that month is not judged yet\.$/);
        expect(whole).toEqual({ status: 'CHECKED', hits: [], note: null });
        // With a day, the month is judged as soon as the records reach it.
        expect(applyRule({ ...rule, byDay: 5 }, await until('2025-03-10'))).toMatchObject({ hits: [{ month: '2025-01' }, { month: '2025-02' }, { month: '2025-03' }] });
    }, 60_000);
    it('the 31st means the last day of a shorter month', () => { expect(hits({ kind: 'MISSING', who: payee(RENT), direction: 'OUT', byDay: 31 })).toEqual([]); expect(hits({ kind: 'MISSING', who: payee('SST Payment'), direction: 'OUT', byDay: 31 })).toEqual(['01', '03', '05', '07', '09', '11'].map(m => [`2025-${m}`, null])); });
    it('says that rows held back could be it', async () => {
        const text = readFileSync(`public/demo/full-year/${BANK}`, 'utf8').replace(/2025-03-14(,[^\n]*Shah Alam)/, '31 March?$1'), held = await processDocuments([{ ...file(BANK), bytes: new TextEncoder().encode(text) }, file(BOOKS)]);
        expect(held.outputs.heldBack).toHaveLength(1);
        const a = applyRule({ kind: 'MISSING', who: payee(RENT), direction: 'OUT', byDay: null }, held);
        expect(a).toMatchObject({ status: 'CHECKED', hits: [{ month: '2025-03' }] }); expect(a.status === 'CHECKED' && a.note).toMatch(/held back/);
    }, 60_000);
});
describe('someone new', () => {
    it('finds payees never paid before in the records, from the second month on', () => {
        const seen = new Map<string, string>(); for (const p of paid) if (p.cents < 0 && !seen.has(p.payee)) seen.set(p.payee, p.date);
        const fresh = [...seen].filter(([, d]) => !d.startsWith('2025-01')).map(([, d]) => d);
        expect((hits({ kind: 'NEW_PAYEE', direction: 'OUT', over: null }) as unknown[][]).map(h => h[0])).toEqual(fresh);
        expect((hits({ kind: 'NEW_PAYEE', direction: 'OUT', over: '7450.00' }) as unknown[][]).every(h => Number(h[1]) > 7450)).toBe(true);
    });
    it('a small first payment does not hide a large one to the same new payee', async () => {
        const [h, ...r] = readFileSync(`public/demo/full-year/${BANK}`, 'utf8').trim().split('\n'), k = h.split(',').indexOf('Counterparty');
        // Two payments of the sample get a payee nobody paid before: about 1,000 first, 7,450 later.
        const rows = r.map(l => l === r.filter(x => x.includes('Selangor Demo Hardware'))[5] || l.includes('Kilat Demo Trading') ? l.split(',').map((v, i) => i === k ? 'Nova Demo Supplies' : v).join(',') : l);
        const c2 = await processDocuments([{ ...file(BANK), bytes: new TextEncoder().encode([h, ...rows].join('\n') + '\n') }, file(BOOKS)]), a = applyRule({ kind: 'NEW_PAYEE', direction: 'OUT', over: '5000.00' }, c2);
        expect(a.status === 'CHECKED' && a.hits.filter(x => x.payee === 'Nova Demo Supplies').map(x => x.amount)).toEqual(['7450.00']);
    }, 60_000);
});
describe('right, or silent', () => {
    it('a name that is not in the period is said, not counted as nothing found', () => {
        expect(applyRule({ kind: 'PAYMENT', who: payee('Nobody Sdn Bhd'), direction: 'OUT', side: 'ABOVE', amount: '1.00' }, c)).toEqual({ status: 'NOT_HERE', reason: 'No record in this period names Nobody Sdn Bhd.' });
        expect(applyRule({ kind: 'PAYMENT', who: category('Travel'), direction: 'OUT', side: 'ABOVE', amount: '1.00' }, c)).toEqual({ status: 'NOT_HERE', reason: 'Nothing in this period has the category Travel.' });
    });
    it('a missing payment to a payee who is nowhere in the period is a find, because that is what was asked', () => { expect(hits({ kind: 'MISSING', who: payee('Nobody Sdn Bhd'), direction: 'OUT', byDay: null })).toHaveLength(12); });
    it('names match whatever their capitals and spaces', () => { expect(hits({ kind: 'PAYMENT', who: payee('  shah alam demo  industrial park '), direction: 'OUT', side: 'ABOVE', amount: '9000.00' })).toHaveLength(12); });
});
describe('how a rule reads, and whether it is what the person said', () => {
    it.each<[WatchRule, string]>([
        [{ kind: 'PAYMENT', who: category('Rent'), direction: 'OUT', side: 'ABOVE', amount: '3500.00' }, 'A payment in Rent is above MYR 3,500.00'],
        [{ kind: 'PAYMENT', who: anyone, direction: 'OUT', side: 'ABOVE', amount: '5000.00' }, 'Any payment is above MYR 5,000.00'],
        [{ kind: 'PAYMENT', who: payee(RENT), direction: 'IN', side: 'BELOW', amount: '10.00' }, `Money received from ${RENT} is below MYR 10.00`],
        [{ kind: 'MONTH_TOTAL', who: category('Payroll'), direction: 'OUT', side: 'ABOVE', amount: '90000.00' }, 'Payments in Payroll add up to more than MYR 90,000.00 in a month'],
        [{ kind: 'MONTH_TOTAL', who: anyone, direction: 'IN', side: 'BELOW', amount: '1000.00' }, 'All money received adds up to less than MYR 1,000.00 in a month'],
        [{ kind: 'MISSING', who: payee(RENT), direction: 'OUT', byDay: 5 }, `A month has no payment to ${RENT} by day 5`],
        [{ kind: 'NEW_PAYEE', direction: 'OUT', over: '1000.00' }, 'Someone new is paid more than MYR 1,000.00 for the first time'],
    ])('%#', (rule, words) => { expect(ruleSchema.parse(rule)).toEqual(rule); expect(ruleWords(rule, 'MYR')).toBe(words); });
    it('every amount and day must be one the person wrote', () => {
        const rent: WatchRule = { kind: 'PAYMENT', who: category('Rent'), direction: 'OUT', side: 'ABOVE', amount: '3500.00' }, known = { payees: [RENT], categories: ['Rent', 'Payroll'] };
        for (const said of ['Tell me if rent is ever above 3,500', 'rent above RM3500.00', 'rent > 3.5k', 'Rent over 3 500 please']) expect([said, ruleFits(rent, said, known)]).toEqual([said, null]);
        expect(ruleFits(rent, 'Tell me if rent is ever above 5,300', known)).toMatch(/amount/);
        expect(ruleFits({ kind: 'MISSING', who: category('Rent'), direction: 'OUT', byDay: 7 }, 'rent must be there by the 5th', known)).toMatch(/day/);
        expect(ruleFits({ ...rent, amount: '35000.00' }, 'rent above 3,500', known)).toMatch(/amount/);
    });
    it('a year, a day or a percentage in the sentence is not an amount', () => {
        const known = { payees: [], categories: ['Rent'] }, over = (amount: string): WatchRule => ({ kind: 'PAYMENT', who: category('Rent'), direction: 'OUT', side: 'ABOVE', amount });
        expect(ruleFits(over('3500.00'), 'Tell me if rent is above 3,500 in 2025', known)).toBe(null);
        for (const [amount, said] of [['2025.00', 'Tell me if rent is above 3,500 in 2025'], ['5.00', 'Tell me if rent on the 5th is above 3,500'], ['20.00', 'Tell me if rent of 3,500 rises 20%'], ['2025.00', 'Tell me about rent since 2025']]) expect([said, ruleFits(over(amount), said, known)]).toEqual([said, expect.stringMatching(/amount/)]);
        // Written as money, the same number is one.
        for (const said of ['Tell me if rent is above 2,025', 'Tell me if rent is above RM2025', 'Tell me if rent is above 2025.00', 'Tell me if rent is above 2025']) expect([said, ruleFits(over('2025.00'), said, known)]).toEqual([said, null]);
    });
    it.each<[string, string | null, number | null]>([
        ['payroll shouldnt be more than 90k a month', '90000.00', null], ['delivery costs over 5000 in total per month', '5000.00', null], ['Any payment under 30', '30.00', null], ['Beritahu saya jika sewa melebihi RM9,000', '9000.00', null],
        ['If the loan repayment is not made by the 15th, tell me', null, 15], ['Rent must be there by day 5', null, 5], ['utilities above 2,400', '2400.00', null],
    ])('%s', (said, amount, byDay) => { const w = category('Rent'), rule: WatchRule = amount ? { kind: 'PAYMENT', who: w, direction: 'OUT', side: 'ABOVE', amount } : { kind: 'MISSING', who: w, direction: 'OUT', byDay }; expect(ruleFits(rule, said, { payees: [], categories: ['Rent'] })).toBe(null); });
    it('a name must be known in the period, or written by the person', () => {
        const known = { payees: [RENT], categories: ['Rent'] }, to = (name: string): WatchRule => ({ kind: 'MISSING', who: payee(name), direction: 'OUT', byDay: null });
        expect(ruleFits(to(RENT), 'tell me when the landlord is not paid', known)).toBe(null);
        expect(ruleFits(to('Acme Trading'), 'tell me when Acme Trading is not paid', known)).toBe(null);
        expect(ruleFits(to('Zeta Holdings'), 'tell me when the landlord is not paid', known)).toMatch(/Zeta Holdings/);
        expect(ruleFits({ kind: 'MISSING', who: category('Travel'), direction: 'OUT', byDay: null }, 'tell me when travel is not paid', known)).toMatch(/category/);
    });
});
