import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { papersThrough } from '../../lib/inbox/company';
import { afterEntries, entriesReady, monthsAgree, standing, tally, type Tally } from '../../lib/reconciliation/tally';
import { weave } from '../../lib/woven/stitches';
import { business } from '../anomalies/business';
import { months as monthlyFiles } from '../document-ingestion/monthly';
import { awkward, STATES } from '../fixtures/awkward';

const doc = (name: string, text: string): DocumentInput => ({ name, bytes: new TextEncoder().encode(text), provenance: 'USER_SUPPLIED' });
const SETS: Record<string, string[]> = { month: ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'], quarter: ['quarter/demo-bank-statement-2026-q1-sgd.csv', 'quarter/demo-general-ledger-2026-q1-sgd.csv', 'quarter/demo-bank-history-2025-04-to-2026-03-sgd.csv'], year: ['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'] };
const sample = (name: string, edit: (file: string, text: string) => string = (_, t) => t) => processDocuments(SETS[name].map(f => doc(f.split('/').at(-1)!, edit(f, readFileSync(`public/demo/${f}`, 'utf8')))));

/** What must hold in any run: each record in one group, each group true, and the groups together everything there is. */
function holds(c: ProcessingContext, name: string) {
    const w = weave(c)!, t = tally(c)!, o = c.outputs, r = o.resolution!, alone = new Set(o.notReconciled.map(n => n.side + n.period)), wrong: string[] = [];
    const seen = (list: string[], all: { recordId: string }[], side: string) => { if (list.length !== all.length || new Set(list).size !== all.length) wrong.push(`${side}: ${list.length} of ${all.length} records, each once`); };
    seen(w.stitches.flatMap(s => s.bank ? [s.bank.id] : []), o.bank!.rows, 'bank'); seen(w.stitches.flatMap(s => s.books.map(b => b.id)), o.ledger!.rows, 'books');
    for (const s of w.stitches) {
        const inBooks = s.books.reduce((n, b) => n + b.cents, 0n), one = !s.bank || !s.books.length, apart = one && alone.has((s.bank ? 'BANK' : 'LEDGER') + (s.bank ?? s.books[0]).date.slice(0, 7));
        if ((s.kind === 'agrees' || s.kind === 'dates') && (one || inBooks !== s.bank!.cents)) wrong.push(`${s.id} is said to be on both sides`);
        if (s.kind === 'waiting' && (s.bank || !s.books.length)) wrong.push(`${s.id} is said not to be at the bank yet`);
        if ((s.kind === 'apart') !== apart) wrong.push(`${s.id}: ${s.kind}, and its month was ${apart ? 'not ' : ''}compared`);
    }
    expect(wrong, name).toEqual([]);
    expect(t.both + t.corrected + t.notAtBank + t.open + t.notCompared, name).toBe(t.all);
    expect(t.open, name).toBe(needsYou(c).filter(x => x.reconciliation).length); expect(t.entries + t.drafts, name).toBe(r.entries.length);
    // One payment can take several entries, and never none.
    expect(t.entries, name).toBeGreaterThanOrEqual(t.corrected); expect(t.corrected === 0, name).toBe(t.entries === 0);
    expect(t.months.reduce((n, m) => n + m.open.length, 0), name).toBe(t.open); expect(t.agree, name).toBe(t.months.filter(m => m.state === 'AGREES').length);
    for (const m of t.months) if (m.state === 'AGREES') expect(m.open, `${name} ${m.period}`).toEqual([]);
    // The summary is written from the matcher's side, the tally from the cloth's: one number all the same.
    expect(r.summary, name).toContain(r.status === 'CHECKS_FAILED' ? 'FinGence stopped' : `: ${standing(t)}.`);
    return t;
}

describe('nobody counts by themselves', () => {
    it('the count of the first matching pass is made where the pass is, and once for what Fin found before', () => {
        const all = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? all(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []);
        // The older workspaces (poc-*) read the first pass of their own uploads and show no processed run.
        expect(all('lib').filter(f => !f.startsWith('lib/poc-') && /MATCH_EXACT[^\n]{0,40}\+[^\n]{0,40}MATCH_DATE_SHIFT/.test(readFileSync(f, 'utf8'))).sort()).toEqual(['lib/fin/tools.ts', 'lib/reconciliation/reconcile.ts']);
    });
});

describe('one count for everything', () => {
    it.each([
        ['month', { all: 59, both: 51, otherDay: 4, corrected: 6, entries: 6, drafts: 0, notAtBank: 2, open: 0, notCompared: 0, bank: 57, books: 57, agree: 1 }],
        ['quarter', { all: 112, both: 107, otherDay: 4, corrected: 3, entries: 3, drafts: 1, notAtBank: 1, open: 1, notCompared: 0, bank: 111, books: 108, agree: 2 }],
        ['year', { all: 635, both: 615, otherDay: 7, corrected: 17, entries: 17, drafts: 1, notAtBank: 2, open: 1, notCompared: 0, bank: 633, books: 617, agree: 11 }],
    ])('the %s', async (name, expected) => { const c = await sample(name); expect(holds(c, name)).toMatchObject(expected); expect(tally(c)).toBe(tally(c)); });

    it('a payment that both hold holds no month back, and is still named in it', async () => {
        const months = tally(await sample('quarter'))!.months;
        expect(months.map(m => [m.period, m.state, m.open.map(s => s.payee), m.look.map(s => s.payee)])).toEqual([['2026-01', 'AGREES', [], []], ['2026-02', 'AGREES', [], ['Tiong Flour Mills']], ['2026-03', 'WAITS', ['Lucky Star Trading'], []]]);
    });
    it('a month that only one document covers is its own group and agrees with nothing', async () => {
        const c = await sample('quarter', (f, t) => f.includes('ledger') ? t.split('\n').filter(l => !l.includes('2026-03-')).join('\n') : t), t = holds(c, 'no books for March');
        expect(t.notCompared).toBeGreaterThan(20); expect(t.months.map(m => m.state)).toEqual(['AGREES', 'AGREES', 'NOT_COMPARED']); expect(t.agree).toBe(2);
    });
    it('booked three times: one payment to correct, two entries to enter', async () => {
        const c = await sample('month', (f, t) => f.includes('ledger') ? `${t.trimEnd()}\n${t.split('\n').find(l => l.startsWith('GL-DEMO-0006,'))!.replace('GL-DEMO-0006', 'GL-DEMO-9006')}\n` : t), t = holds(c, 'booked thrice');
        expect([t.corrected, t.entries]).toEqual([6, 7]);
    });
    it('without a history, and with the year as twelve files a side, it is the same count', async () => {
        const none = await processDocuments(SETS.month.slice(0, 2).map(f => doc(f, readFileSync(`public/demo/${f}`, 'utf8')))); expect(holds(none, 'no history')).toMatchObject({ all: 59, both: 51, entries: 6 });
        const joined = await processDocuments([...monthlyFiles('bank'), ...monthlyFiles('ledger')]); expect(joined.outputs.joined).toHaveLength(2); expect(holds(joined, 'joined')).toMatchObject({ all: 635, both: 615, corrected: 17, notAtBank: 2 });
    }, 30_000);
    it('is null when nothing was reconciled', async () => { expect(tally(null)).toBeNull(); expect(tally(await processDocuments([doc('x.csv', 'a,b\n1,2\n')]))).toBeNull(); });

    it('the made-up food business of the unusual payments, in all three ways a bank writes', async () => {
        for (const style of ['INVOICES', 'PLAIN', 'BOOKS'] as const) for (const seed of [1, 2]) {
            const b = business(seed, style, 14, true), rows = b.rows.filter(r => r.period >= '2025-01'), plain = (v: string) => v.replace('-', ''), quote = (v: string) => `"${v}"`;
            const c = await processDocuments([
                doc('bank.csv', ['BankTransactionID,BusinessID,BusinessName,AccountNumber,Currency,ValueDate,StatementMonth,BankReference,BankDescription,BankDirection,BankAmountMYR,SignedCashMovementMYR,Counterparty,SourceTransactionID', ...rows.map(r => [r.rowId, 'BIZ-1', 'Biz Demo', '****0001', 'MYR', r.date, r.period, r.reference, quote(r.description), r.direction, r.amount, r.signedAmount, quote(r.counterparty), `S${r.rowId}`].join(','))].join('\n')),
                doc('books.csv', ['LedgerEntryID,BusinessID,PostingDate,CashAccount,Currency,LedgerReference,LedgerMemo,Counterparty,CashAccountDebitMYR,CashAccountCreditMYR,SignedCashMovementMYR,CategoryLabel', ...rows.filter(r => b.books.has(r.rowId)).map(r => [`G${r.rowId}`, 'BIZ-1', r.date, '1000-BANK', 'MYR', r.reference, quote(b.books.get(r.rowId)!), quote(r.counterparty), r.direction === 'Credit' ? plain(r.amount) : '0.00', r.direction === 'Debit' ? plain(r.amount) : '0.00', r.signedAmount, 'Operating costs'].join(','))].join('\n')),
            ]);
            expect(holds(c, `${style} ${seed}`).all).toBeGreaterThan(100);
        }
    }, 30_000);
    it('mornings of the inbox company over a year', async () => { for (const day of ['2026-12-28', '2027-02-16', '2027-03-16', '2027-06-15', '2027-09-14', '2027-11-23']) holds(await processDocuments(papersThrough(day).map(p => doc(p.name, p.text))), day); }, 30_000);
    it('sixty runs of everything that goes wrong between a bank and its books', async () => {
        const states = new Set<string>(); let ran = 0, held = 0, apart = 0, several = 0; const currencies = new Set<string>();
        for (let seed = 0; seed < 60; seed++) {
            const a = awkward(seed), c = await processDocuments(a.documents);
            if (!tally(c)) { expect(c.status, `seed ${seed}`).toBe('QUARANTINED'); continue; }
            const t = holds(c, `seed ${seed}`); ran++; a.states.forEach(s => states.add(s)); currencies.add(c.scope!.currency); if (c.outputs.heldBack.length) held++; if (t.notCompared) apart++; if (t.entries > t.corrected) several++;
        }
        // Or this would prove nothing: every awkward state was there, in several currencies.
        expect([...states].sort()).toEqual([...STATES].sort()); expect(currencies.size).toBeGreaterThan(2); expect(ran).toBeGreaterThan(50);
        for (const [what, n] of Object.entries({ held, apart, several })) expect(n, what).toBeGreaterThan(5);
    }, 60_000);
});

describe('the sentences every place shares', () => {
    it('what is left once the entries are in', async () => {
        const say = async (name: string) => afterEntries(tally(await sample(name))!), of = (x: Partial<Tally>) => afterEntries({ entries: 0, open: 0, notAtBank: 0, months: [], ...x } as Tally);
        expect(await say('year')).toBe('Once you have entered the 17 entries, 1 open record and 2 that are not at the bank yet are left.');
        expect(await say('month')).toBe('Once you have entered the 6 entries, 2 that are not at the bank yet are left.');
        expect(of({ entries: 1 })).toBe('Once you have entered the entry, they agree.'); expect(of({})).toBe('They agree.'); expect(of({ open: 1 })).toBe('What is left: 1 open record.'); expect(of({ entries: 2, notAtBank: 1 })).toBe('Once you have entered the 2 entries, 1 that is not at the bank yet is left.');
        expect([entriesReady(1), entriesReady(17)]).toEqual(['1 entry ready to enter', '17 entries ready to enter']);
    });
    it('never that bank and books agree about a month that was not compared, or where a check of FinGence failed', async () => {
        const noMarch = tally(await sample('quarter', (f, t) => f.includes('ledger') ? t.split('\n').filter(l => !l.includes('2026-03-')).join('\n') : t))!;
        expect([noMarch.entries, noMarch.open, noMarch.notAtBank, noMarch.months.at(-1)!.state]).toEqual([3, 0, 0, 'NOT_COMPARED']); expect(noMarch.notCompared).toBeGreaterThan(30);
        expect(afterEntries(noMarch)).toBe('Once you have entered the 3 entries, the months that were compared agree. March was not compared, because only one document covers it.');
        const m = noMarch.months, set = (states: string[], x: Partial<Tally> = {}) => afterEntries({ ...noMarch, ...x, months: m.map((y, i) => ({ ...y, state: states[i] })) } as Tally);
        expect(set(['AGREES', 'NOT_COMPARED', 'NOT_COMPARED'], { entries: 0 })).toBe('The months that were compared agree. February and March were not compared, because only one document covers each.');
        expect(set(['AGREES', 'WAITS', 'NOT_COMPARED'], { open: 1 })).toBe('Once you have entered the 3 entries, 1 open record is left. March was not compared, because only one document covers it.');
        for (const x of [{}, { entries: 0 }, { open: 2 }]) { const said = set(['AGREES', 'FAILED', 'NOT_COMPARED'], x); expect(said).toBe('A check of FinGence itself did not pass, so no result here is final.'); expect(said).not.toMatch(/agree/); }
    });
    it('names three months and counts the rest, each kind by what it is', async () => {
        const year = tally(await sample('year'))!, say = (states: Record<number, string>) => { const months = year.months.map((m, i) => ({ ...m, look: [], open: states[i] === 'WAITS' ? year.months[9].open : [], state: states[i] ?? 'AGREES' })); return monthsAgree({ ...year, months, agree: months.filter(m => m.state === 'AGREES').length } as Tally)!; };
        const all = (from: number, to: number, state: string) => Object.fromEntries(Array.from({ length: to - from }, (_, i) => [from + i, state]));
        expect(say(all(0, 3, 'WAITS')).detail).toMatch(/ January waits for Kilat Demo Trading\. February waits for Kilat Demo Trading\. March waits for Kilat Demo Trading\.$/);
        expect(say(all(0, 4, 'WAITS')).detail).toMatch(/ March waits for Kilat Demo Trading\. 1 more month waits\.$/); expect(say(all(0, 5, 'WAITS'))).toEqual({ title: '7 of 12 months agree', detail: expect.stringMatching(/ March waits for Kilat Demo Trading\. 2 more months wait\.$/), waits: expect.stringMatching(/^January waits for Kilat Demo Trading\..* 2 more months wait\.$/) });
        // A month whose check failed waits for nobody, and one that was not compared does not either.
        expect(say({ ...all(0, 3, 'WAITS'), 3: 'FAILED' }).detail).toMatch(/ The checks for 1 more month did not all pass\.$/); expect(say({ ...all(0, 3, 'WAITS'), 3: 'FAILED', 4: 'WAITS', 5: 'NOT_COMPARED', 6: 'NOT_COMPARED', 7: 'FAILED' }).detail).toMatch(/ March waits for Kilat Demo Trading\. 1 more month waits\. 2 more months were not compared\. The checks for 2 more months did not all pass\.$/);
    });
    it('which months agree, and never as if nothing were left in one that still needs a look', async () => {
        const say = async (name: string, edit?: (f: string, t: string) => string) => monthsAgree(tally(await sample(name, edit))!);
        expect(await say('month')).toBeNull();
        expect(await say('year')).toEqual({ title: '11 of 12 months agree', detail: 'With the ready entries, bank and books agree in 11 months. October waits for Kilat Demo Trading.', waits: 'October waits for Kilat Demo Trading.' });
        expect(await say('quarter')).toEqual({ title: '2 of 3 months agree', detail: 'With the ready entries, bank and books agree in 2 months. March waits for Lucky Star Trading. February agrees, and its payment to Tiong Flour Mills still needs you.', waits: 'March waits for Lucky Star Trading. February agrees, and its payment to Tiong Flour Mills still needs you.' });
        expect(await say('quarter', (f, t) => f.includes('ledger') ? t.split('\n').filter(l => !l.includes('2026-03-')).join('\n') : t)).toMatchObject({ title: '2 of 3 months agree', detail: expect.stringContaining('March was not compared.') });
        const flat = tally(await sample('quarter'))!; expect(monthsAgree({ ...flat, agree: 3, months: flat.months.map(m => ({ ...m, state: 'AGREES', open: [] })) })).toMatchObject({ title: 'All 3 months agree', detail: expect.stringContaining('still needs you') });
    });
});
it('is null for documents that were never compared, whole or for some months', () => {
    const c = { scope: null, outputs: { bank: null, ledger: null, resolution: null, reconciliation: null, bankRows: [], notReconciled: [] } } as unknown as Parameters<typeof tally>[0];
    expect(tally(c)).toBeNull(); expect(tally(c, ['2026-03'])).toBeNull(); expect(tally(null, ['2026-03'])).toBeNull();
});
