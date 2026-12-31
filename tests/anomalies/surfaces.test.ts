import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { dispositionOf, toCheck } from '../../lib/anomalies/resolve';
import { needsYou } from '../../lib/demo/attention';
import { route } from '../../lib/poc-finance-qa/answer';
import { PATTERNS } from '../../lib/anomalies/patterns';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { processingConfidence } from '../../lib/confidence/index';
import { runFinTool } from '../../lib/fin/tools';
import type { Fact } from '../../lib/grounded-qa/facts';
import { verifyAnswer } from '../../lib/grounded-qa/gates';
import { catalogue, groundingIndex, runQueries, type GroundingIndex } from '../../lib/grounded-qa/tools';
import { endOf } from '../../lib/server/agent/month-end';
import { createManagementReport, type ReadyReportContext } from '../../lib/reporting/management-report';
import { flaggedItems } from '../../lib/processing/job-result';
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
        for (const untrue of ['The payment of {F2.amount} is not in your books.', 'The payment of {F2.amount} is missing from the books.', 'The books do not show the payment of {F2.amount}.', 'The books don\'t record the payment of {F2.amount}.', 'The payment of {F2.amount} was never entered in the ledger.', 'The books hold nothing for the payment of {F2.amount}.', 'There is no entry in the books for the payment of {F2.amount}.', 'The payment of {F2.amount} was flagged for your technical team.', 'The payment of {F2.amount} was confirmed by the books.', 'The payment of {F2.amount} is a known transaction.'])
            expect(failed(untrue), untrue).toEqual(['outcomes']);
        for (const fair of ['The payment of {F2.amount} to {F2.counterparty} is recorded in your books, and it is far above the earlier payments.', 'The payment of {F2.amount} was flagged, and your books hold it too.', 'The payment of {F2.amount} was flagged, and it is not only in the bank but in your books.', 'The payment of {F2.amount} was flagged, though it is not a duplicate in the books.']) expect(failed(fair), fair).toEqual([]);
    });
    it('can be explained by its name', () => {
        for (const [id, { title }] of Object.entries(PATTERNS)) expect(route(`What does "${title}" mean?`), title).toEqual({ kind: 'INTENT', intent: 'ANOMALY_EXPLANATION', ruleId: id });
    });
    it('ends the month-end check with what to compare', () => {
        expect(endOf(index, needsYou(c)[0], [])).toEqual({ kind: 'COMPARE', text: CHECK });
    });
    it('is labeled for Finance in the list the technical team reads', () => {
        expect(flaggedItems(c).map(f => [f.reference, f.reason.split('. ')[0]])).toEqual([['BANK-DEMO-0035', 'For Finance to check, in the books as well']]);
    });
    it('stands in the reports as something for Finance to check, not for a technical team', () => {
        const report = JSON.stringify(createManagementReport(c as ReadyReportContext));
        expect(report).toContain('For Finance to check, in the books as well'); expect(report).toContain('Payment to check'); expect(report).toContain(CHECK);
        expect(report).not.toContain('Open for technical review'); expect(report).not.toContain('Nothing needs your attention');
        expect(report).not.toContain('only what the books cannot confirm is flagged');
    });
    it('may never be said to be with a technical team, a role that is gone, also not when the bank record contradicts itself', () => {
        const a = c.outputs.anomalyResolution!, conflict = { ruleId: 'DIRECTION_CONFLICT' as const, severity: 'HIGH' as const, rationale: 'x' };
        const doubted = groundingIndex({ ...c, outputs: { ...c.outputs, anomalyResolution: { ...a, items: a.items.map(i => (i.row.rowId === 'BANK-DEMO-0035' ? { ...i, findings: [...i.findings, conflict] } : i)) } } })!;
        const check = (x: GroundingIndex, text = 'The payment of {F2.amount} was flagged for your technical team.') => verifyAnswer({ answer: { kind: 'ANSWERED', sentences: [{ text, cites: ['F2'] }], derived: [] } }, runQueries(x, [{ tool: 'anomalies', severity: 'ANY' }]), { question: 'Which payment was flagged?', catalogue: catalogue(x) }).checks.filter(k => !k.passed).map(k => k.id);
        expect(check(doubted)).toEqual(['outcomes']); expect(check(index)).toEqual(['outcomes']); expect(check(doubted, 'The payment of {F2.amount} was flagged for Finance to check.')).toEqual([]);
    });
    it('says what else is open when the bank record contradicts itself, or the books cannot confirm another mark', () => {
        const a = c.outputs.anomalyResolution!, item = a.items.find(i => i.row.rowId === 'BANK-DEMO-0035')!, conflict = { ruleId: 'DIRECTION_CONFLICT' as const, severity: 'HIGH' as const, rationale: 'x' };
        // It is an amount outlier too, which the books do confirm: nothing else is open about that.
        expect(item.findings.map(f => f.ruleId)).toContain('AMOUNT_OUTLIER'); expect(dispositionOf(item)).toBe('For Finance to check, in the books as well');
        const report = (x: typeof item) => JSON.stringify(createManagementReport({ ...c, outputs: { ...c.outputs, anomalyResolution: { ...a, items: [x] } } } as ReadyReportContext));
        for (const [x, besides] of [[{ ...item, findings: [...item.findings, conflict] }, 'the bank record contradicts itself as well'], [{ ...item, booked: null }, 'its other marks are open as well']] as [typeof item, string][]) {
            expect(dispositionOf(x)).toMatch(new RegExp(`^For Finance to check, .*; ${besides}$`));
            expect(report(x)).toMatch(/"Payment to check","[^"]+","Finance",/); expect(report(x)).toContain(`${CHECK} Confirm the transaction with the source owner`);
        }
    });
    it('is gone when the same amount goes to a payee with no usual amount', async () => { expect(needsYou(await run(quiet))).toEqual([]); });
});

describe('an invoice paid twice', () => {
    async function paidAgain(booked: boolean | 'WRONG_AMOUNT') {
        // One ordinary payment to a supplier again, six days later, with its own reference, in the bank, the books and the history.
        const bank = BANK.trimEnd().split('\n'), head = bank[0].split(','), at = (n: string) => head.indexOf(n), row = bank.find(l => l.startsWith('BANK-DEMO-0022,'))!, cells = row.split(','), ref = cells[at('BankReference')];
        const memo = ' INV829', first = (t: string) => t.split('\n').map(l => l.includes(ref) ? l.replace(/(PACKAGING PURCHASE)/, `$1${memo}`) : l).join('\n');
        const second = (t: string, id: RegExp, newId: string) => { const src = first(t).split('\n').find(l => l.includes(ref))!, day = cells[at('ValueDate')], later = `2026-03-${String(Number(day.slice(8)) + 6).padStart(2, '0')}`; return `${first(t).trimEnd()}\n${src.replace(id, newId).replaceAll(day, later).replace(ref, 'ZZ7766554433')}\n`; };
        return processDocuments([doc('bank.csv', second(BANK, /^[^,]+/, 'BANK-AGAIN')), doc('books.csv', booked ? second(BOOKS, /^[^,]+/, 'GL-AGAIN').replace(/^GL-AGAIN.*$/m, l => (booked === 'WRONG_AMOUNT' ? l.replaceAll('264.50', '246.50') : l)) : first(BOOKS))]);
    }
    it('and booked twice is raised although both payments are in the books', async () => {
        const c = await paidAgain(true);
        const item = c.outputs.anomalyResolution!.items.find(a => a.row.rowId === 'BANK-AGAIN')!;
        expect(item).toMatchObject({ resolution: 'FLAGGED', severity: 'HIGH', booked: { ledgerRecordIds: ['GL-AGAIN'] } });
        expect(item.summary).toMatch(/the same invoice and amount were already paid on \d+ March 2026\. Compare it with the payment of \d+ March 2026\. If one invoice was paid twice, ask Kuching Packaging Supply to pay it back\. Your books hold it as well \(GL-AGAIN\)\.$/i);
    });
    it('and booked with another amount is not said to be missing from the books', async () => {
        const c = await paidAgain('WRONG_AMOUNT'), item = c.outputs.anomalyResolution!.items.find(a => a.row.rowId === 'BANK-AGAIN')!;
        expect(item.summary).toMatch(/Your books hold an entry for it that does not agree \(GL-AGAIN\)\.$/);
        expect(dispositionOf(item)).toBe('For Finance to check, the entry in the books does not agree');
        // Should no rule explain the difference, the card says so, and still not that the books lack it.
        const r = c.outputs.resolution!, open = { ...r.periods[0].items.find(i => i.bankRecordId === 'BANK-AGAIN')!, resolution: 'UNEXPLAINED' as const };
        const needs = readToday({ ...c, outputs: { ...c.outputs, resolution: { ...r, attention: [open] } } })!.open.find(o => o.payee === 'Kuching Packaging Supply')!.needs;
        expect(needs).toMatch(/ The entry in your books does not agree with it: compare the two as well\.$/); expect(needs).not.toMatch(/not in your books/);
    });
    it('says everything there is to compare when a payment stands out twice', async () => {
        const c = await run(), a = c.outputs.anomalyResolution!, item = a.items.find(i => i.row.rowId === 'BANK-DEMO-0035')!, other = { ...item.findings[0], ruleId: 'SAME_INVOICE_AGAIN' as const, saw: 'x', check: 'Compare it with the payment of 2 March 2026.' } as typeof item.findings[number];
        expect(toCheck({ ...a, items: [{ ...item, findings: [other, ...item.findings, other] }] }, 'BANK-DEMO-0035')!.check).toBe(`Compare it with the payment of 2 March 2026. ${CHECK}`);
    });
    it('and booked once is never answered with "record it"', async () => {
        const c = await paidAgain(false), r = needsYou(c).find(x => x.bankRecordId === 'BANK-AGAIN')!, open = readToday(c)!.open.find(o => o.payee === 'Kuching Packaging Supply')!;
        expect(r).toMatchObject({ reason: 'FLAGGED', reconciliation: 'UNIDENTIFIED' });
        const index = groundingIndex(c)!, facts = runQueries(index, [{ tool: 'anomalies', severity: 'ANY' }]), fact = facts.find(f => (f.fields.id as { text?: string } | undefined)?.text === 'BANK-AGAIN')!, check = (text: string) => verifyAnswer({ answer: { kind: 'ANSWERED', sentences: [{ text, cites: [fact.id] }], derived: [] } }, facts, { question: 'Which payment was flagged?', catalogue: catalogue(index) }).checks.filter(k => !k.passed).map(k => k.id);
        expect(check(`The payment of {${fact.id}.amount} was flagged for your technical team.`)).toEqual(['outcomes']);
        expect(check(`The payment of {${fact.id}.amount} was flagged, and the books do not confirm it.`)).toEqual([]);
        expect(open.needs).toMatch(/^The same invoice and amount were already paid on 12 March 2026\. Compare it with the payment of 12 March 2026\. .* It is not in your books either: do not record it before you know\.$/);
        expect(endOf(groundingIndex(c)!, r, []).text).toMatch(/^Compare it with the payment of 12 March 2026\./);
    });
});
