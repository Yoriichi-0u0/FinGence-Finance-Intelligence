import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { attentionCounts, needsYou } from '../../lib/demo/attention';
import { fromCents, toCents } from '../../lib/poc-anomalies/source';
import { nextNet, readToday, periodName, type Today } from '../../lib/today';
import { booksStopInFebruary, flagging, run, SAMPLES, settled, withOutputs } from './samples';

let march: ProcessingContext, quarter: ProcessingContext, year: ProcessingContext;
const today = (c: ProcessingContext) => readToday(c)!;
beforeAll(async () => { [march, quarter, year] = await Promise.all([SAMPLES.march, SAMPLES.quarter, SAMPLES.year].map(f => run(f))); });
const sum = (values: string[]) => fromCents(values.reduce((t, v) => t + toCents(v), 0n));

describe('the headline says the one thing to know', () => {
    it('names how many payments have no explanation, or says every one has', () => {
        expect([march, quarter, year].map(c => today(c).headline)).toEqual([
            'Every payment and receipt in March 2026 is explained',
            'One payment from January to March 2026 has no explanation',
            'One payment in 2025 has no explanation',
        ]);
    });
    it('names a period the way a person would', () => {
        expect(periodName(['2026-03'])).toBe('March 2026');
        expect(periodName(['2026-01', '2026-02', '2026-03'])).toBe('January to March 2026');
        expect(periodName(['2025-11', '2025-12', '2026-01'])).toBe('November 2025 to January 2026');
        expect(periodName(Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`))).toBe('2025');
    });
    it('counts in words up to ten and calls money in a receipt', () => {
        const paid = year.outputs.bankRows.filter(r => r.signedAmount.startsWith('-')).map(r => r.rowId), got = year.outputs.bankRows.filter(r => !r.signedAmount.startsWith('-')).map(r => r.rowId);
        const open = (ids: string[]) => today(flagging(year, ids)).headline;
        // Kilat's payment is open whatever is flagged, so a flagged receipt beside it makes two records of both kinds.
        expect(open([paid[0], paid[1]])).toBe('Three payments in 2025 need you');
        expect(open([got[0]])).toBe('Two records in 2025 need you');
        expect(open(paid.slice(0, 12))).toBe('13 payments in 2025 need you');
        expect(today(flagging(march, [got.length ? march.outputs.bankRows.find(r => !r.signedAmount.startsWith('-'))!.rowId : ''])).headline).toBe('One receipt in March 2026 needs you');
    });
    it('follows the shared count, and nothing of its own', () => {
        for (const c of [march, quarter, year, flagging(year, ['BANK-FY-0001', 'BANK-FY-0496'])]) {
            const a = attentionCounts(c);
            expect(today(c).open.length).toBe(needsYou(c).length); expect(today(c).open.length).toBe(a.anomalies + a.reconciliation);
        }
    });
});

describe('it never says everything is explained when something was not checked', () => {
    const claims = /Every payment/;
    it('says so once the last open payment has an account', () => { expect(today(settled(year)).headline).toBe('Every payment and receipt in 2025 is explained'); });
    it('names the month only one document covers', async () => {
        const c = settled(await booksStopInFebruary()), t = today(c);
        expect(t.headline).not.toMatch(claims);
        expect(t.notes.map(n => [n.title, n.detail, n.href])).toContainEqual(['month not compared', 'March 2026: only the bank statement covers it.', '/reconciliation#not-reconciled']);
        expect(t.months!.list.at(-1)).toMatchObject({ period: '2026-03', state: 'apart', word: 'Not compared' });
        expect(t.months).toMatchObject({ title: '2 of 3 months agree', detail: expect.stringMatching(/ March was not compared\.$/) });
    });
    it('names a document that was set aside', () => {
        const c: ProcessingContext = { ...march, quarantine: [{ kind: 'HISTORY', reference: 'x.csv', status: 'NOT_CONSISTENT', reason: 'x' }] };
        expect(today(c).headline).toBe('One document could not be used');
        expect(today(c).notes).toMatchObject([{ count: '1', title: 'document set aside', href: '/data' }]);
    });
    /** Read by OCR below the accepted confidence, for this share of the money. */
    const badlyRead = (c: ProcessingContext): ProcessingContext => ({ ...c, documents: c.documents.map(d => d.role === 'GENERAL_LEDGER' ? { ...d, source: { kind: 'OCR', confidence: 60 } as never } : d) });
    it('puts low confidence before anything else', () => {
        const t = today(badlyRead(year));
        expect(t.headline).toBe('Do not rely on the figures for 2025 yet');
        expect(t.notes[0]).toMatchObject({ level: 'attention', title: 'Low confidence', href: '#how' });
        expect(t.open).toHaveLength(1); expect(t.cash.title).toBe('Cash at the bank');
    });
    it('gives no figure when a stage failed, and says which', () => {
        const c: ProcessingContext = { ...march, stages: march.stages.map(s => s.id === 'ANALYZE' ? { ...s, decision: 'QUARANTINED' as const } : s) }, t = today(c);
        expect(t.headline).toBe('The figures for March 2026 are not confirmed');
        expect(t.notes[0]).toMatchObject({ level: 'attention', title: 'No confidence figure', href: '#how' }); expect(t.notes[0].detail).toContain('did not pass all its checks');
        expect(t.confidence).toBe('No figure');
    });
    it('advises a check between the two', () => {
        // Large payments the books do not confirm: enough to leave the top band.
        const big = [...year.outputs.bankRows].sort((a, b) => (toCents(a.signedAmount) < toCents(b.signedAmount) ? -1 : 1)).slice(0, 2).map(r => r.rowId), t = today(flagging(year, big));
        expect(t.notes.map(n => n.title)).toEqual(['Check advised']); expect(t.headline).toBe('Three payments in 2025 need you');
    });
    it('has no notes when all is well, or when one payment is all there is', () => { for (const c of [march, quarter, year]) expect(today(c).notes).toEqual([]); });
});

describe('what hangs from the cloth', () => {
    it('shows the payment, what it needs and where to look', () => {
        expect(today(year).open).toEqual([{ id: 'bank:BANK-FY-0496', item: 'bank:BANK-FY-0496', date: '21 October', payee: 'Kilat Demo Trading', amount: '−7,450.00', needs: 'Not in your books. Find out what it was for and enter it in your accounting system. Then upload the new ledger on Documents.', href: '/anomalies' }]);
        expect(today(quarter).open).toMatchObject([{ payee: 'Lucky Star Trading', date: '19 March', amount: '−1,299.00' }]);
    });
    it('points at the page that holds the record, for each reason', () => {
        expect(today(withOutputs(year, { anomalyResolution: { ...year.outputs.anomalyResolution!, items: [] } })).open).toMatchObject([{ href: '/reconciliation', payee: 'Kilat Demo Trading' }]);
        const booked = year.outputs.anomalyResolution!.items.find(i => i.booked)!.row.rowId;
        expect(today(flagging(year, [booked])).open[0]).toMatchObject({ href: '/anomalies', needs: 'It looks unusual, and your books could not settle it. Check it against the original papers.' });
        const r = year.outputs.resolution!, item = { ...r.periods.flatMap(p => p.items).find(i => i.resolution === 'ENTRY_PREPARED' && i.bankRecordId)!, resolution: 'UNEXPLAINED' as const, entryIds: [] };
        const c = withOutputs(flagging(year, []), { resolution: { ...r, attention: [item] } });
        expect(today(c).open[0]).toMatchObject({ href: '/reconciliation', needs: 'No rule explains it. Compare it with the original papers and correct your books. Then upload the new ledger on Documents.' });
    });
    it('says the year when the run crosses one', async () => {
        const c: ProcessingContext = { ...year, scope: { ...year.scope!, months: ['2024-12', ...year.scope!.months] } };
        expect(today(c).open[0].date).toBe('21 October 2025');
    });
    it('hangs every open record from a stitch of the cloth', () => {
        for (const c of [quarter, year, flagging(year, ['BANK-FY-0001', 'BANK-FY-0002'])]) { const t = today(c), ids = new Set(t.woven.stitches.map(s => s.id)); for (const o of t.open) expect(ids.has(o.id), o.id).toBe(true); }
    });
});

describe('what is left for the reader', () => {
    // The sentence that said it a second time is gone, so the headline alone has to have the kind and the number right.
    it('says in the headline how many are open, and whether they are payments or something else', () => {
        const paid = year.outputs.bankRows.filter(r => r.signedAmount.startsWith('-')).map(r => r.rowId), got = year.outputs.bankRows.find(r => !r.signedAmount.startsWith('-'))!.rowId, says = (c: ProcessingContext) => today(c).headline;
        expect(says(year)).toMatch(/^One payment /); expect(says(settled(year))).not.toMatch(/\b(need|has no)/);
        expect(says(flagging(year, [paid[0], paid[1]]))).toMatch(/^Three payments /); expect(says(flagging(year, [got]))).toMatch(/^Two records /); expect(says(flagging(year, paid.slice(0, 12)))).toMatch(/^13 payments /);
    });
});

describe('what FinGence did', () => {
    const rows = (t: Today) => Object.fromEntries(t.settled.map(s => [s.label, s.value]));
    it('counts what is on both sides, what has an entry and what the bank has not shown yet', () => {
        expect(rows(today(march))).toEqual({ 'On both sides': '51', 'Entries prepared': '6', 'Not at the bank yet': '2', 'Unusual, but in your books': '6' });
        expect(rows(today(quarter))).toMatchObject({ 'On both sides': '107', 'Entries prepared': '3', 'Not at the bank yet': '1' });
        expect(rows(today(year))).toEqual({ 'On both sides': '615', 'Entries prepared': '17', 'Not at the bank yet': '2', 'Unusual, but in your books': '3' });
    });
    it('leaves out what there is none of', () => { expect(rows(today(flagging(march, [])))).not.toHaveProperty('Unusual, but in your books'); });
    it('adds up, with what is open, to every stitch there is', () => {
        for (const c of [march, quarter, year]) { const t = today(c); expect(t.settled.filter(s => s.kind).reduce((n, s) => n + Number(s.value), 0) + t.open.length).toBe(t.woven.stitches.length); }
    });
    it('gives the confidence and the checks by name', () => {
        expect([march, quarter, year].map(c => today(c).confidence)).toEqual(['100%', '99%', '99.7%']);
        for (const c of [march, quarter, year]) { const all = c.stages.flatMap(s => s.checks); expect(today(c).checks).toEqual({ passed: all.filter(k => k.passed).length, total: all.length }); }
    });
    it('opens with what was compared', () => { expect(today(year).compared).toEqual({ bank: 633, books: 617, both: 615 }); });
});

describe('entries prepared for the books', () => {
    it('groups them by what they are, with who they were for', () => {
        expect(today(year).entries).toEqual({
            title: '17 entries to enter', count: 17, waiting: 1, waits: 'The entry for Kilat Demo Trading waits until you know what it was for.', groups: [
                { what: '12 bank charges', how: 'Debit Bank charges, credit Cash at bank', amount: '−300.00' },
                { what: '4 receipts from Demo Bank Malaysia', how: 'Debit Cash at bank, credit Interest received', amount: '+564.62' },
                { what: '1 payment to Selangor Demo Hardware', how: 'Debit Materials, credit Cash at bank', amount: '−1,684.20', check: 'Check before you post: the same amount also went to Selangor Demo Hardware on 13 May 2025, and your books hold that payment.' },
            ],
        });
    });
    it('describes a correction in words instead of an account nobody knows', () => {
        expect(today(march).entries!.groups).toEqual([
            { what: '2 amounts corrected to the bank’s', how: 'In the account each entry is already in', amount: '−4.50' },
            { what: '1 entry your books hold twice', how: 'The extra one is reversed', amount: '−2,569.94' },
            { what: '2 bank charges', how: 'Debit Bank charges, credit Cash at bank', amount: '−25.85' },
            { what: '1 receipt from GrabFood Marketplace Payout', how: 'Debit Cash at bank, credit Sales receipts', amount: '+1,319.77' },
        ]);
    });
    it('holds every entry that has an account exactly once, and adds up to them', () => {
        for (const c of [march, quarter, year]) {
            const named = c.outputs.resolution!.entries.filter(e => !/to be identified/.test(e.debit.account + e.credit.account)), g = today(c).entries!;
            expect(g.groups.reduce((n, x) => n + Number(x.what.split(' ')[0]), 0)).toBe(named.length);
            expect(sum(g.groups.map(x => x.amount.replace(/,/g, '').replace('−', '-').replace('+', '')))).toBe(sum(named.map(e => e.cashEffect)));
        }
    });
    it('is the number beside "Entries prepared", even when one duplicate needs two entries', () => {
        const r = march.outputs.resolution!, twice = r.entries.find(e => e.category === 'DUPLICATE_LEDGER_POSTING')!, t = today(withOutputs(march, { resolution: { ...r, entries: [...r.entries, { ...twice, id: 'CE-X' }] } }));
        expect(t.entries!.title).toBe('7 entries to enter'); expect(t.settled.find(s => s.label === 'Entries prepared')!.value).toBe('7');
    });
    it('is left out when there is nothing to record', () => { const r = march.outputs.resolution!; expect(today(withOutputs(march, { resolution: { ...r, entries: [] } })).entries).toBeNull(); });
});

describe('cash', () => {
    it('gives the balance, what moved it and the plan for next month', () => {
        expect(today(year).cash).toMatchObject({ title: 'Cash at the bank', closing: { date: '31 December 2025', amount: '417,143.16' }, net: '+193,902.90', next: { month: 'January 2026', balance: '467,257.62', net: '+50,114.46', range: '23,765.67' }, noPlan: null });
        expect(today(march).cash).toMatchObject({ closing: { date: '31 March 2026', amount: '467,143.34' }, net: '+28,232.01', next: { month: 'April 2026', balance: '502,374.14', net: '+35,230.80', range: '3,788.68' } });
        expect(today(quarter).cash).toMatchObject({ closing: { amount: '121,816.06' }, net: '+18,877.08', next: { balance: '129,226.59', net: '+7,410.53', range: '1,616.79' } });
    });
    it('gives cash in and out without a sign, and they make the net', () => {
        for (const c of [march, quarter, year]) {
            const { cashIn, cashOut, net } = today(c).cash, plain = (v: string) => v.replace(/,/g, '');
            expect(cashIn).toMatch(/^\d/); expect(cashOut).toMatch(/^\d/);
            expect(toCents(plain(cashIn)) - toCents(plain(cashOut))).toBe(toCents(plain(net).replace('+', '').replace('−', '-')));
        }
    });
    it('draws month-end balances, then the plan with its range', () => {
        const { line } = today(year).cash;
        expect(line.observed).toHaveLength(24); expect(line.planned).toHaveLength(6); expect(line).toMatchObject({ of: 'balance', by: 'month' });
        expect(line.observed.at(-1)).toEqual({ label: 'December 2025', value: 417143.16 }); expect(line.planned[0]).toEqual({ label: 'January 2026', value: 467257.62, low: 443491.95, high: 491023.29 });
    });
    it('never shows the six-month average as next month', () => {
        const f = year.outputs.forecast!.forecast, text = JSON.stringify(today(year).cash);
        expect(f.status).toBe('AVAILABLE'); if (f.status === 'AVAILABLE') expect(text).not.toContain(Number(f.net).toLocaleString('en-US', { minimumFractionDigits: 2 }));
    });
    it('gives Data the same month and the same net, from the plan', () => {
        for (const c of [march, quarter, year]) { const { month, net } = today(c).cash.next!; expect(nextNet(c.outputs)).toEqual({ net: net.replace(/[+,]/g, ''), detail: `${month}, from the cash plan` }); }
        expect(nextNet(year.outputs)!.net).toBe('50114.46');
    });
    it('falls back to the six-month average by name when there is no plan, and to nothing without a history', () => {
        const short = withOutputs(year, { cashPlan: { status: 'UNAVAILABLE', reason: 'Too short.' } as unknown as ProcessingContext['outputs']['cashPlan'] });
        expect(nextNet(short.outputs)).toEqual({ net: '23937.30', detail: 'January 2026, six-month average' }); expect(nextNet(withOutputs(short, { forecast: null }).outputs)).toBeNull();
    });
    it('shows the change in cash when no balance was verified', () => {
        const plan = year.outputs.cashPlan!; if (plan.status !== 'AVAILABLE') throw new Error('the sample has a plan');
        const c = withOutputs(year, { cashPlan: { ...plan, balanceSource: null, history: plan.history.map(h => ({ ...h, balance: null })), projection: plan.projection.map(p => ({ ...p, balance: null, low: null, high: null })) } }), { cash } = today(c);
        expect(cash).toMatchObject({ title: 'What your cash did', closing: null, next: { balance: null, net: '+50,114.46' } });
        expect(cash.line.of).toBe('movement'); expect(cash.line.planned[0].value - cash.line.observed.at(-1)!.value).toBeCloseTo(50114.46, 2);
    });
    it('says why there is no plan, and draws the days instead', async () => {
        const two = await run(SAMPLES.march.slice(0, 2)), { cash } = today(two);
        expect(two.outputs.cashPlan?.status).toBe('UNAVAILABLE');
        expect(cash).toMatchObject({ closing: null, next: null, net: '+28,232.01' }); expect(cash.noPlan).toMatch(/months/);
        expect(cash.line).toMatchObject({ planned: [], by: 'day' }); expect(cash.line.observed.at(-1)!.value).toBeCloseTo(28232.01, 2);
        // One point a day, also for the days nothing happened, so equal distances on the line are equal times.
        const last = march.outputs.bankRows.map(r => r.date).sort().at(-1)!;
        expect(cash.line.observed.map(p => p.label)).toEqual(Array.from({ length: Number(last.slice(8)) }, (_, i) => `${i + 1} March`));
        // A run with two documents still has its headline: the plan is not a doubt about the figures.
        expect(today(two).headline).toBe('Every payment and receipt in March 2026 is explained');
    });
});

describe('months', () => {
    it('says which month waits, and for whom', () => {
        const m = today(year).months!;
        expect(m.title).toBe('11 of 12 months agree'); expect(m.list).toHaveLength(12);
        expect(m.list.filter(x => x.state !== 'agrees')).toEqual([{ period: '2025-10', name: 'October', state: 'loose', word: 'Waits', look: 0 }]);
        expect(m.detail).toBe('With the ready entries, bank and books agree in 11 months. October waits for Kilat Demo Trading.');
        expect(today(quarter).months!.title).toBe('2 of 3 months agree'); expect(today(settled(year)).months).toMatchObject({ title: 'All 12 months agree', detail: 'With the ready entries, bank and books agree in every month.' });
    });
    it('says a month was never compared even when it also has open records, because settling those would not settle the month', async () => {
        const c = await booksStopInFebruary(), m = readToday(c)!;
        expect(m.open.some(o => o.date.endsWith('March'))).toBe(true);
        expect(m.months!.list.at(-1)).toMatchObject({ period: '2026-03', state: 'apart', word: 'Not compared' }); expect(m.months!.detail).toMatch(/ March was not compared\.$/);
    });
    it('does not call a month settled when its own checks failed', () => {
        const r = settled(year).outputs.resolution!, c = withOutputs(settled(year), { resolution: { ...r, periods: r.periods.map((p, i) => (i === 2 ? { ...p, status: 'CHECKS_FAILED' as const } : p)) } });
        expect(today(c).months!.list[2]).toMatchObject({ period: '2025-03', state: 'loose', word: 'Not confirmed' });
    });
    it('a payment that only looks unusual holds no month back, and the months say all the same that it is left', () => {
        const first = (m: string) => year.outputs.bankRows.find(r => r.date.startsWith(m))!.rowId, m = today(flagging(year, ['2025-01', '2025-02', '2025-03', '2025-04'].map(first))).months!;
        expect(m.title).toBe('11 of 12 months agree'); expect(m.detail).toMatch(/ October waits for Kilat Demo Trading\. 4 records in the months that agree still need you\.$/);
        expect(m.list.filter(x => x.look).map(x => [x.period, x.state, x.look])).toEqual(['01', '02', '03', '04'].map(n => [`2025-${n}`, 'agrees', 1]));
    });
    it('names three months that wait and counts the rest', () => {
        // Entries of five months whose account nobody knows: then so many payments wait for somebody.
        const r = year.outputs.resolution!, months = ['2025-01', '2025-02', '2025-03', '2025-04'], ids = new Set(months.map(m => r.entries.find(e => e.period === m && !/be identified$/.test(e.debit.account + e.credit.account))!.id)), to = (l: { account: string; amount: string }) => (l.account.startsWith('Cash at bank') ? l : { ...l, account: 'Payments to be identified' });
        const m = today(withOutputs(year, { resolution: { ...r, entries: r.entries.map(e => (ids.has(e.id) ? { ...e, debit: to(e.debit), credit: to(e.credit) } : e)) } })).months!;
        expect(m.title).toBe('7 of 12 months agree'); expect(m.detail).toMatch(/ January waits for .+\. February waits for .+\. March waits for .+\. 2 more months wait\.$/); expect(m.list.filter(x => x.word === 'Waits').map(x => x.period)).toEqual([...months, '2025-10']);
    });
    it('has no grid for a single month', () => { expect(today(march).months).toBeNull(); });
});

it('has nothing to show before a run has results', async () => {
    expect(readToday(null)).toBeNull();
    expect(readToday(await run(SAMPLES.march.slice(0, 1)))).toBeNull();
});
