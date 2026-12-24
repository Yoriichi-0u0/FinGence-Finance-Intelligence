import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { processingConfidence } from '../../lib/confidence/index';
import { runFinTool } from '../../lib/fin/tools';
import type { Fact } from '../../lib/grounded-qa/facts';
import { verifyAnswer } from '../../lib/grounded-qa/gates';
import { catalogue, groundingIndex, runQueries, type GroundingIndex } from '../../lib/grounded-qa/tools';
import { endOf } from '../../lib/server/agent/month-end';
import { createManagementReport, type ReadyReportContext } from '../../lib/reporting/management-report';
import { readToday } from '../../lib/today/index';
import { quiet } from '../fixtures/quiet';

// The March sample holds one payment that is in the books and still needs a look: 7.9 times the most ever paid to that payee.
const read = (name: string) => readFileSync(`public/demo/${name}`, 'utf8'), BANK = read('demo-bank-statement-2026-03.csv'), BOOKS = read('demo-general-ledger-2026-03.csv'), HISTORY = read('demo-bank-history-2025-04-to-2026-03.csv');
const doc = (name: string, text: string): DocumentInput => ({ name, bytes: new TextEncoder().encode(text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const run = (edit: (t: string) => string = t => t) => processDocuments([doc('bank.csv', edit(BANK)), doc('books.csv', edit(BOOKS)), doc('history.csv', edit(HISTORY))]);
const CHECK = 'Check the amount against the invoice from Borneo Fresh Supplies.';

describe('a payment the books hold that still needs a look', () => {
    let c: ProcessingContext, index: GroundingIndex;
    beforeAll(async () => { c = await run(); index = groundingIndex(c)!; });
    it('hangs on Today with why it stands out and what to do', () => {
        const t = readToday(c)!;
        expect(t.open).toHaveLength(1);
        expect(t.open[0]).toMatchObject({ payee: 'Borneo Fresh Supplies', href: '/anomalies', needs: `It is 7.9 times the most FinGence has seen paid to Borneo Fresh Supplies before (MYR 865.11). ${CHECK}` });
    });
    it('does not lower the confidence in the figures: it was read and matched', async () => {
        const [with_, without] = [processingConfidence(c), processingConfidence(await run(quiet))];
        expect(with_).toMatchObject({ status: 'MEASURED', band: 'HIGH' });
        expect((with_ as { percent: number }).percent).toBe((without as { percent: number }).percent);
    });
    it('is told to the assistant as it is: flagged, and in the books', () => {
        const ran = runFinTool(index, { name: 'needs_you', arguments: {} }, []), item = (ran as unknown as { facts: Fact[] }).facts.find(f => f.label === 'Needs a person #1')!, text = (k: string) => (item.fields[k] as { text: string }).text;
        expect(text('needsYouBecause')).toBe('it is 7.9 times the most FinGence has seen paid to Borneo Fresh Supplies before (MYR 865.11)');
        expect(text('outcome')).toBe('Flagged: the books hold it too, which does not settle it');
    });
    it('may be called flagged, but not missing from the books, nor confirmed', () => {
        const facts = runQueries(index, [{ tool: 'anomalies', severity: 'ANY' }]), ctx = { question: 'Which payment was flagged?', catalogue: catalogue(index) };
        const failed = (text: string) => verifyAnswer({ answer: { kind: 'ANSWERED', sentences: [{ text, cites: ['F2'] }], derived: [] } }, facts, ctx).checks.filter(k => !k.passed).map(k => k.id);
        expect(failed('The payment flagged was {F2.amount} to {F2.counterparty} on {F2.date}.')).toEqual([]);
        expect(failed('The books do not confirm the payment of {F2.amount} on {F2.date}.')).toEqual(['outcomes']);
        for (const untrue of ['The payment of {F2.amount} is not in your books.', 'The payment of {F2.amount} is missing from the books.', 'The books do not show the payment of {F2.amount}.', 'The books don\'t record the payment of {F2.amount}.', 'The payment of {F2.amount} was flagged for your technical team.', 'The payment of {F2.amount} was confirmed by the books.', 'The payment of {F2.amount} is a known transaction.'])
            expect(failed(untrue), untrue).toEqual(['outcomes']);
        for (const fair of ['The payment of {F2.amount} to {F2.counterparty} is recorded in your books, and it is far above the earlier payments.', 'The payment of {F2.amount} was flagged, and your books hold it too.']) expect(failed(fair), fair).toEqual([]);
    });
    it('ends the month-end check with what to compare', () => {
        expect(endOf(index, needsYou(c)[0], [])).toEqual({ kind: 'COMPARE', text: CHECK });
    });
    it('stands in the reports as something for Finance to check, not for a technical team', () => {
        const report = JSON.stringify(createManagementReport(c as ReadyReportContext));
        expect(report).toContain('For Finance to check, in the books as well'); expect(report).toContain('Payment to check'); expect(report).toContain(CHECK);
        expect(report).not.toContain('Open for technical review'); expect(report).not.toContain('Nothing needs your attention');
        expect(report).not.toContain('only what the books cannot confirm is flagged');
    });
    it('is gone when the same amount goes to a payee with no usual amount', async () => { expect(needsYou(await run(quiet))).toEqual([]); });
});

describe('an invoice paid twice', () => {
    async function paidAgain(booked: boolean) {
        // One ordinary payment to a supplier again, six days later, with its own reference, in the bank, the books and the history.
        const bank = BANK.trimEnd().split('\n'), head = bank[0].split(','), at = (n: string) => head.indexOf(n), row = bank.find(l => l.startsWith('BANK-DEMO-0022,'))!, cells = row.split(','), ref = cells[at('BankReference')];
        const memo = ' INV829', first = (t: string) => t.split('\n').map(l => l.includes(ref) ? l.replace(/(PACKAGING PURCHASE)/, `$1${memo}`) : l).join('\n');
        const second = (t: string, id: RegExp, newId: string) => { const src = first(t).split('\n').find(l => l.includes(ref))!, day = cells[at('ValueDate')], later = `2026-03-${String(Number(day.slice(8)) + 6).padStart(2, '0')}`; return `${first(t).trimEnd()}\n${src.replace(id, newId).replaceAll(day, later).replace(ref, 'ZZ7766554433')}\n`; };
        return processDocuments([doc('bank.csv', second(BANK, /^[^,]+/, 'BANK-AGAIN')), doc('books.csv', booked ? second(BOOKS, /^[^,]+/, 'GL-AGAIN') : first(BOOKS))]);
    }
    it('and booked twice is raised although both payments are in the books', async () => {
        const c = await paidAgain(true);
        const item = c.outputs.anomalyResolution!.items.find(a => a.row.rowId === 'BANK-AGAIN')!;
        expect(item).toMatchObject({ resolution: 'FLAGGED', severity: 'HIGH', booked: { ledgerRecordIds: ['GL-AGAIN'] } });
        expect(item.summary).toMatch(/the same invoice and amount were already paid on \d+ March 2026\. Compare it with the payment of \d+ March 2026\. If one invoice was paid twice, ask Kuching Packaging Supply to pay it back\. Your books hold it as well \(GL-AGAIN\)\.$/i);
    });
    it('and booked once is never answered with "record it"', async () => {
        const c = await paidAgain(false), r = needsYou(c).find(x => x.bankRecordId === 'BANK-AGAIN')!, open = readToday(c)!.open.find(o => o.payee === 'Kuching Packaging Supply')!;
        expect(r).toMatchObject({ reason: 'FLAGGED', reconciliation: 'UNIDENTIFIED' });
        expect(open.needs).toMatch(/^The same invoice and amount were already paid on 12 March 2026\. Compare it with the payment of 12 March 2026\. .* It is not in your books either: do not record it before you know\.$/);
        expect(endOf(groundingIndex(c)!, r, []).text).toMatch(/^Compare it with the payment of 12 March 2026\./);
    });
});
