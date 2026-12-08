import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { COUNTERPARTY_NOT_STATED } from '../../lib/interpretation/gates';
import type { CashClassification } from '../../lib/cash-classification/classify';
import { identifyEntries, unidentifiedItems } from '../../lib/reconciliation/identify';
import { entriesCsv, outcomeOf, reconcile, type ReconciliationOutcome } from '../../lib/reconciliation/reconcile';

const doc = (path: string): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(join('public/demo', path))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const MARCH = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv'];
const QUARTER = ['quarter/demo-bank-statement-2026-q1-sgd.csv', 'quarter/demo-general-ledger-2026-q1-sgd.csv'];
const YEAR = ['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'];

/** The entries for money the books do not show: the bank's wording and the account opposite the cash account. */
const named = (o: ReconciliationOutcome) => o.entries.filter(e => e.category === 'RECEIPT_NOT_IN_LEDGER' || e.category === 'PAYMENT_NOT_IN_LEDGER')
    .map(e => [e.description.split('] ')[1], (e.category === 'RECEIPT_NOT_IN_LEDGER' ? e.credit : e.debit).account]);
const before = (c: ProcessingContext) => outcomeOf(reconcile(c.outputs.bank!, c.outputs.ledger!, { organizationId: c.scope!.organizationId }));

describe('naming the account of money the books do not show', () => {
    let march: ProcessingContext, quarter: ProcessingContext, year: ProcessingContext;
    beforeAll(async () => { [march, quarter, year] = await Promise.all([MARCH, QUARTER, YEAR].map(files => processDocuments(files.map(doc)))); });

    it('uses the account the books always use for that payee, and the bank\'s own word for interest', () => {
        expect(named(march.outputs.resolution!)).toEqual([['GRABFOOD MARKETPLACE PAYOUT', 'Sales receipts']]);
        expect(named(year.outputs.resolution!).sort()).toEqual([
            ['DEMO BANK MALAYSIA INTEREST CREDITED', 'Interest received'], ['DEMO BANK MALAYSIA INTEREST CREDITED', 'Interest received'],
            ['DEMO BANK MALAYSIA INTEREST CREDITED', 'Interest received'], ['DEMO BANK MALAYSIA INTEREST CREDITED', 'Interest received'],
            ['NEW UNVERIFIED VENDOR KILAT DEMO TRADING', 'Payments to be identified'], ['SELANGOR DEMO HARDWARE FITTINGS AND HARDWARE', 'Materials'],
        ]);
    });
    it('leaves a payee the books have never recorded "to be identified"', () => {
        expect(named(quarter.outputs.resolution!)).toEqual([['NEW UNVERIFIED VENDOR LUCKY STAR TRADING', 'Payments to be identified']]);
        expect(unidentifiedItems(quarter.outputs.resolution).map(i => i.bankRecordId)).toEqual(['BANK-Q1-0101']);
        expect(unidentifiedItems(year.outputs.resolution).map(i => i.bankRecordId)).toEqual(['BANK-FY-0496']);
        expect(unidentifiedItems(march.outputs.resolution)).toEqual([]);
    });
    it('says how it knows, in the item and in the entry', () => {
        const item = (c: ProcessingContext, part: string) => c.outputs.resolution!.periods.flatMap(p => p.items).find(i => i.resolution === 'ENTRY_PREPARED' && i.description.includes(part))!;
        const selangor = item(year, 'SELANGOR'), entry = year.outputs.resolution!.entries.find(e => selangor.entryIds.includes(e.id))!;
        expect(selangor.summary).toBe('MYR 1,684.20 left the bank but was not in your books. FinGence prepared the entry to add it under Materials, where your books put Selangor Demo Hardware 37 of 37 times.');
        expect(selangor.rule).toContain('37 of 37');
        expect(entry.rule).toContain('37 of 37');
        expect(item(year, 'INTEREST').summary).toContain('under Interest received, because the bank describes it as interest.');
    });
    it('says who was paid and when for what is still open, so a person can look for the paper', () => {
        expect(unidentifiedItems(year.outputs.resolution)[0].summary).toBe('MYR 7,450.00 left the bank but was not in your books. FinGence prepared the entry to add it, marked "to be identified". The bank shows it to Kilat Demo Trading on 21 October 2025.');
        const k = march.outputs.classification!, receipt = (counterparty: string) => unidentifiedItems(identifyEntries(before(march), { ...k, rows: k.rows.filter(r => r.basis !== 'BOOKS').map(r => ({ ...r, counterparty })) }, new Set()))[0].summary;
        expect(receipt('GrabFood')).toMatch(/The bank shows it from GrabFood on \d+ March 2026\.$/);
        expect(receipt(COUNTERPARTY_NOT_STATED)).toMatch(/The bank shows it on \d+ March 2026 without a name\.$/);
    });
    it('changes an account name and its explanation, never an amount, a date, a record or a count', () => {
        for (const c of [march, quarter, year]) {
            const plain = (o: ReconciliationOutcome) => ({
                status: o.status, totals: o.totals, checks: o.checks, attention: o.attention,
                entries: o.entries.map(e => ({ ...e, rule: '', debit: e.debit.amount, credit: e.credit.amount })),
                periods: o.periods.map(p => ({ ...p, items: p.items.map(i => ({ ...i, summary: '', rule: '' })), entries: p.entries.map(e => e.id) })),
            });
            expect(plain(c.outputs.resolution!)).toEqual(plain(before(c)));
            expect(c.outputs.resolution!.periods.flatMap(p => p.entries)).toEqual(c.outputs.resolution!.entries);
        }
    });
    it('puts the name in the file people download', () => {
        const line = entriesCsv(year.outputs.resolution!.entries).split('\n').find(l => l.includes('SELANGOR'))!;
        expect(line).toContain(',Materials,Cash at bank (1000-BANK),1684.20,');
    });

    describe('when the books do not prove it', () => {
        const PAYEE = 'Selangor Demo Hardware';
        const flaggedIds = () => new Set(year.outputs.anomalyResolution!.items.filter(a => a.resolution === 'FLAGGED').map(a => a.row.rowId));
        const selangor = (change: (rows: CashClassification['rows']) => CashClassification['rows'], flagged = flaggedIds(), checks?: CashClassification['checks']) => {
            const k = year.outputs.classification!;
            return named(identifyEntries(before(year), { ...k, rows: change(k.rows), checks: checks ?? k.checks }, flagged)).find(([what]) => what.includes('SELANGOR'))![1];
        };
        const open = 'Payments to be identified', missing = () => unidentifiedItems(before(year)).find(i => i.description.includes('SELANGOR'))!.bankRecordId!;

        it('names it when nothing is changed, so the cases below test what they say', () => { expect(selangor(rows => rows)).toBe('Materials'); });
        it('does not choose between two accounts', () => {
            let first = true;
            expect(selangor(rows => rows.map(r => r.counterparty === PAYEE && r.basis === 'BOOKS' && first ? (first = false, { ...r, category: 'Equipment' }) : r))).toBe(open);
        });
        it('does not call one earlier record a habit', () => {
            let kept = 0;
            const only = (n: number) => (rows: CashClassification['rows']) => { kept = 0; return rows.filter(r => r.counterparty !== PAYEE || r.basis !== 'BOOKS' || ++kept <= n); };
            expect(selangor(only(1))).toBe(open);
            expect(selangor(only(2))).toBe('Materials');
        });
        it('counts an entry in the books once, however many bank records were settled against it', () => {
            const shared = (entries: number) => (rows: CashClassification['rows']) => { let n = 0; return rows.map(r => r.counterparty === PAYEE && r.basis === 'BOOKS' ? { ...r, ledgerRecordId: `LEDGER-${n++ % entries}` } : r); };
            expect(selangor(shared(1))).toBe(open);
            expect(selangor(shared(2))).toBe('Materials');
            const k = year.outputs.classification!, item = identifyEntries(before(year), { ...k, rows: shared(2)(k.rows) }, flaggedIds()).periods.flatMap(p => p.items).find(i => i.bankRecordId === missing())!;
            expect(item.summary).toContain('2 of 2 times');
        });
        it('does not use money that went the other way, such as a refund', () => {
            expect(selangor(rows => rows.map(r => r.counterparty === PAYEE && r.basis === 'BOOKS' ? { ...r, signedCents: r.signedCents.replace('-', '') } : r))).toBe(open);
        });
        it('does not treat every record without a payee as one payee', () => {
            for (const blank of [COUNTERPARTY_NOT_STATED, '', '  ']) expect(selangor(rows => rows.map(r => r.counterparty === PAYEE ? { ...r, counterparty: blank } : r)), JSON.stringify(blank)).toBe(open);
        });
        it('never names a record that is flagged as unusual', () => { expect(selangor(rows => rows, new Set([...flaggedIds(), missing()]))).toBe(open); });
        it('names nothing when the classification failed its own checks', () => {
            expect(selangor(rows => rows, flaggedIds(), [{ id: 'each-once', label: 'x', passed: false, detail: 'x' }])).toBe(open);
        });
    });

    it('reads interest from the record itself, whatever else that bank paid in', () => {
        const k = year.outputs.classification!, bank = k.rows.find(r => r.category === 'Interest received')!;
        const booked = (category: string) => [1, 2, 3].map(n => ({ ...bank, rowId: `X${n}`, category, basis: 'BOOKS' as const, ledgerRecordId: `L${n}` }));
        const interest = (category: string) => new Set(named(identifyEntries(before(year), { ...k, rows: [...k.rows, ...booked(category)] }, new Set())).filter(([what]) => what.includes('INTEREST')).map(([, account]) => account));
        expect(interest('Loan drawdown')).toEqual(new Set(['Interest received']));
        // Statements often name no payee for interest; the bank's wording is about the record itself, so it needs none.
        const nameless = named(identifyEntries(before(year), { ...k, rows: k.rows.map(r => r.category === 'Interest received' ? { ...r, counterparty: COUNTERPARTY_NOT_STATED } : r) }, new Set()));
        expect(new Set(nameless.filter(([what]) => what.includes('INTEREST')).map(([, account]) => account))).toEqual(new Set(['Interest received']));
        // The books' own name for interest is kept.
        expect(interest('Interest income')).toEqual(new Set(['Interest income']));
    });

    it('tells the reader what is still open instead of "nothing needs your attention"', () => {
        expect(march.outputs.resolution!.summary).toMatch(/With these entries your books agree with the bank\. Nothing needs your attention\.$/);
        expect(quarter.outputs.resolution!.summary).toMatch(/With these entries your books agree with the bank\. 1 payment of SGD 1,299\.00 still needs you: nothing in your books says what it was for\.$/);
        expect(year.outputs.resolution!.summary).toMatch(/1 payment of MYR 7,450\.00 still needs you: nothing in your books says what it was for\.$/);
        expect(year.outputs.resolution!.summary).not.toContain('Nothing needs your attention');
        const all = identifyEntries(before(year), { ...year.outputs.classification!, rows: [] }, new Set());
        expect(all.summary).toMatch(/6 payments and receipts \(MYR 9,698\.82 in total\) still need you: nothing in your books says what they were for\.$/);
    });
});
