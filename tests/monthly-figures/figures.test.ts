import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => '/analytics' }));
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FiguresView } from '../../components/demo/figures';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { runPayload, runPayloadSchema } from '../../lib/document-ingestion/run-payload';
import { groundingIndex } from '../../lib/grounded-qa/tools';
import { openCheck } from '../../lib/fin/question-filter';
import { runFinTool } from '../../lib/fin/tools';
import { setAside } from '../../lib/document-ingestion/set-aside';
import { isMonthlyFigures, monthsWords, readFigures, variance } from '../../lib/monthly-figures';
import { createManagementReport, type ReadyReportContext } from '../../lib/reporting/management-report';

const doc = (name: string): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(join('public/demo/full-year', name))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const csv = (text: string, name = 'budget.csv'): DocumentInput => ({ name, bytes: new TextEncoder().encode(text), provenance: 'USER_SUPPLIED' });
const YEAR = ['demo-bank-statement-2025-fy-myr.csv', 'demo-general-ledger-2025-fy-myr.csv', 'demo-bank-history-2024-01-to-2025-12-myr.csv'], BUDGET = 'demo-budget-2025-fy-myr.csv', REPORT = 'demo-management-report-2025-fy-myr.csv';
const run = (...more: DocumentInput[]) => processDocuments([...YEAR.map(doc), ...more]);

describe('reading monthly figures', () => {
    const read = (t: string) => readFigures(new TextEncoder().encode(t));
    it('knows the table by its headings, and nothing else', () => {
        for (const h of [['Month', 'Category', 'Budget'], ['BusinessID', 'Currency', 'BudgetMonth', 'CategoryLabel', 'Direction', 'BudgetMYR'], ['Month', 'Category', 'Direction', 'Budget', 'Reported']]) expect(isMonthlyFigures(h)).toBe(true);
        for (const h of [null, ['Month', 'Budget'], ['Month', 'Category', 'Amount'], ['Month', 'Category', 'Budget', 'Supplier']]) expect(isMonthlyFigures(h)).toBe(false);
    });
    it('reads exact cents, and sets the whole file aside for one bad row', () => {
        expect(read('Month,Category,Direction,Budget,Reported\n2026-03,Rent,Debit,1200.5,\n2026-03,Sales,Credit,,30\n')).toEqual({ rows: [
            { line: 2, period: '2026-03', category: 'Rent', direction: 'OUT', budget: 120050n, reported: null, currency: null, businessId: null }, { line: 3, period: '2026-03', category: 'Sales', direction: 'IN', budget: null, reported: 3000n, currency: null, businessId: null }] });
        const bad = (row: string) => (read(`Month,Category,Direction,Budget\n2026-03,Rent,Debit,1\n${row}\n`) as { problem?: string }).problem;
        expect([bad('March,Power,Debit,1'), bad('2026-13,Power,Debit,1'), bad('2026-03,,Debit,1'), bad('2026-03,Power,Sideways,1'), bad('2026-03,Power,Debit,"12,00"'), bad('2026-03,Power,Debit,-5'), bad('2026-03,Power,Debit,'), bad('2026-03,rent,Debit,2')]).toEqual([
            'Line 3: the month must be written like 2026-03.', 'Line 3: the month must be written like 2026-03.', 'Line 3: no category.', 'Line 3: the direction must be Credit or Debit.', ...Array(2).fill('Line 3: an amount must be a plain number such as 1200.50, without a sign.'), 'Line 3: no amount.', 'Lines 2 and 3 are both for rent in 2026-03.']);
        expect(read('Month,Category,Budget\n')).toEqual({ problem: 'It has no rows.' });
        expect(bad('2026-031,Power,Debit,1')).toMatch(/must be written like 2026-03/);
        for (const total of ['Total', 'TOTAL PAYMENTS', 'Grand total', 'Subtotal', 'Total money out']) expect(bad(`2026-03,${total},Debit,1`), total).toBe('Line 3 is a total. Leave totals out: FinGence adds the categories up itself.');
        for (const real of ['Total Energies', 'Totally Fresh', 'Total quality training']) expect(bad(`2026-03,${real},Debit,1`), real).toBeUndefined();
        // As a spreadsheet writes it: a mark at the start, its own line ends, thousands and a lower-case currency.
        expect((read('\uFEFFMonth,Category,Currency,Budget\r\n2026-03,Rent,myr,"1,234,567.80"\r\n') as { rows: { budget: bigint; currency: string }[] }).rows).toMatchObject([{ budget: 123456780n, currency: 'MYR' }]);
    });
    it('says what a difference means for cash', () => {
        const v = (direction: 'IN' | 'OUT', actual: string, base: string | null) => { const x = variance({ direction, actualCents: actual }, base); return x && [x.cents, x.percent, x.favorable]; };
        expect([v('OUT', '11000', '10000'), v('OUT', '9000', '10000'), v('IN', '11000', '10000'), v('IN', '10000', '10000'), v('OUT', '500', '0'), v('OUT', '500', null)]).toEqual([[1000n, 10, false], [-1000n, -10, true], [1000n, 10, true], [0n, 0, null], [500n, null, false], null]);
    });
});

describe('monthly figures in a run', () => {
    let plain: ProcessingContext, both: ProcessingContext;
    beforeAll(async () => { plain = await run(); both = await run(doc(BUDGET), doc(REPORT)); });

    it('change no other figure', () => {
        const { figures, report, ...rest } = both.outputs, { figures: none, report: other, ...was } = plain.outputs;
        expect(none).toBeNull(); expect(figures).not.toBeNull(); expect(rest).toEqual(was);
        expect({ ...report, processingId: '', sources: [] }).toEqual({ ...other, processingId: '', sources: [] });
        expect(both.status).toBe(plain.status); expect(both.processingId).not.toBe(plain.processingId);
    });
    it('hold every category against the statement, added up here from the bank records', () => {
        const f = both.outputs.figures!, rows = both.outputs.classification!.rows;
        for (const l of f.lines) expect(l.actualCents, l.category).toBe(rows.filter(r => r.category === l.category && (BigInt(r.signedCents) < 0n) === (l.direction === 'OUT')).reduce((t, r) => { const v = BigInt(r.signedCents); return t + (v < 0n ? -v : v); }, 0n).toString());
        const budget = readFileSync(join('public/demo/full-year', BUDGET), 'utf8').split('\n').filter(x => x.includes(',Payroll,')).reduce((t, x) => t + Math.round(Number(x.split(',')[3]) * 100), 0);
        expect(f.lines.find(l => l.category === 'Payroll')!.budgetCents).toBe(String(budget));
        // The total is held to what was budgeted; what was not stands beside it, and the two are all of the cash.
        const all = [both.outputs.totals!.credits, both.outputs.totals!.debits].map(x => BigInt(x.replace('.', '').replace('-', '')));
        expect(f.totals.map(t => BigInt(t.actualCents) + BigInt(t.unbudgetedCents))).toEqual(all);
        for (const t of f.totals) expect(BigInt(t.unbudgetedCents)).toBe(f.lines.filter(l => l.direction === t.direction && l.budgetCents === null).reduce((n, l) => n + BigInt(l.actualCents), 0n));
        expect(f.months).toHaveLength(12);
    });
    it('find what does not match in the management report: two slips, and two payments that the books never had', () => {
        const f = both.outputs.figures!, off = f.lines.filter(l => l.reportedCents !== null && l.reportedCents !== l.actualCents), missing = f.lines.find(l => l.category === 'Not in your books')!;
        expect(off.map(l => [l.category, BigInt(l.reportedCents!) - BigInt(l.actualCents)])).toEqual([['Materials', BigInt(missing.actualCents) - 120000n], ['Utilities', 35000n]]);
    });
    it('stand on the page, in the PDF and in what Fin can look up', () => {
        const page = renderToStaticMarkup(createElement(FiguresView, { f: both.outputs.figures!, currency: 'MYR' })).replace(/<[^>]+>/g, ' ');
        for (const said of ['Budget against actual', 'All that was budgeted, money in', 'Not in the budget, money out', 'Management report against verified cash', 'too much reported', 'The report leaves out Not in your books']) expect(page).toContain(said);
        const report = createManagementReport(both as ReadyReportContext), section = report.sections.find(s => s.title === 'Budget and Reported Figures Against Verified Cash')!;
        expect(section.tables!.map(t => t.title)).toEqual(['Budget against actual, January 2025 to December 2025', 'Management report against verified cash, January 2025 to December 2025']);
        expect(createManagementReport(plain as ReadyReportContext).sections.map(s => s.title)).not.toContain(section.title);
        const look = (c: ProcessingContext) => runFinTool(groundingIndex(c)!, { name: 'budget', arguments: {} }, []);
        expect(JSON.stringify(look(both), (_, v) => typeof v === 'bigint' ? v.toString() : v)).toMatch(/All that was budgeted, money out.*Not in the budget at all, money out.*Equipment/s);
        expect(JSON.stringify(look(plain), (_, v) => typeof v === 'bigint' ? v.toString() : v)).toMatch(/No budget or reported figures were given/);
    });
    it('open the questions that they answer to Fin, and no others', () => {
        const ask = (q: string) => openCheck(q, ['Tenaga'], ['Utilities', 'Payroll']);
        for (const q of ['How did we do against the budget?', 'Did we overspend on utilities compared with budget?', 'Were we over budget in May?', 'What revenue do you expect next month?', 'How much do you expect customers to pay us next month?', 'Does the management report match the bank?']) expect(ask(q), q).toBeNull();
        expect([ask('Should we cut the budget?'), ask('How should we invest our budget?'), ask('What was our revenue?'), ask('What was our revenue compared with the plan?'), ask('What was our revenue last month?'), ask('What is our profit margin against the budget?')]).toEqual(['ADVICE', 'ADVICE', 'UNSUPPORTED_MEASURE', 'UNSUPPORTED_MEASURE', 'UNSUPPORTED_MEASURE', 'UNSUPPORTED_MEASURE']);
        expect(ask('Who is our biggest customer next to Tenaga?')).toBe(ask('Who is our biggest customer beside Tenaga?'));
    });
    it('are stored without a role, which the database would refuse', () => {
        const stored = runPayloadSchema.parse(runPayload(both));
        expect(stored.documents.map(d => [d.name, d.role, d.decision, d.method, d.records.length > 0])).toEqual([...YEAR.map((n, i) => [n, ['BANK_STATEMENT', 'GENERAL_LEDGER', 'BANK_HISTORY'][i], 'AUTO_ACCEPTED', 'EXACT_SIGNATURE', true]), [BUDGET, null, 'AUTO_ACCEPTED', 'EXACT_SIGNATURE', false], [REPORT, null, 'AUTO_ACCEPTED', 'EXACT_SIGNATURE', false]]);
    });
    it('are set aside with a reason when they do not fit, and the run goes on', async () => {
        const why = async (...d: DocumentInput[]) => { const c = await run(...d); expect(c.outputs.figures).toBeNull(); expect(c.outputs.totals).toEqual(plain.outputs.totals); return c.documents.filter(x => x.role === 'MONTHLY_FIGURES').map(x => [x.decision, x.reason]); };
        expect(await why(csv('Month,Category,Budget\n2024-03,Rent,9500\n'))).toEqual([['QUARANTINED', 'These monthly figures were not used. It covers none of the months of these documents (2025-01 to 2025-12).']]);
        expect((await why(csv('Month,Category,Currency,Budget\n2025-03,Rent,SGD,9500\n')))[0][1]).toMatch(/It is in SGD, and these documents are in MYR/);
        expect((await why(csv('Month,Category,BusinessID,Budget\n2025-03,Rent,OTHER,9500\n')))[0][1]).toMatch(/It is for OTHER/);
        expect((await why(csv('Month,Category,Direction,Budget\n2025-03,Rent,Credit,9500\n')))[0][1]).toMatch(/Line 2: Rent is money out in your books, and the file says money in/);
        expect((await why(csv('Month,Category,Budget\n2025-01,Rent,9500\n2025-12,Rent,9500\n2025-01,Payroll,43000\n')))[0][1]).toMatch(/It states no budget for Payroll in December 2025, and there was money that month. Give every month a row, 0.00 where there is nothing/);
        expect((await why(csv('Month,Category,Budget\n2025-03,Rent,9500\n', 'a.csv'), csv('Month,Category,Budget\n2024-03,Rent,9000\n', 'b.csv'))).map(x => x[1])).toContain('These monthly figures were not used. It covers none of the months of these documents (2025-01 to 2025-12).');
        expect((await why(csv('Month,Category,Budget\n2025-03,Training,900\n')))[0][1]).toMatch(/cannot tell whether Training is money in or out/);
        expect((await why(csv('Month,Category,Budget\n2025-03,Rent,9500\n', 'a.csv'), csv('Month,Category,Budget\n2025-03,Rent,9000\n', 'b.csv'))).map(x => x[1])).toEqual(['These monthly figures were not used, because b.csv could not be.', 'These monthly figures were not used. Two files state Rent for 2025-03.']);
    });
    it('tell the person the line and the reason, never to ask for AI', async () => {
        const c = await run(csv('Month,Category,Budget\n2025-3,Rent,9500\n')), said = setAside(c.documents.find(d => d.role === 'MONTHLY_FIGURES')!)!;
        expect(said.why).toBe('These monthly figures were not used. Line 2: the month must be written like 2026-03.'); expect(`${said.why} ${said.next}`).not.toMatch(/AI|layout|Admin/);
    });
    it('are not used when the books name no categories, or everything would look unspent', async () => {
        const [head, ...lines] = readFileSync(join('public/demo/full-year', YEAR[1]), 'utf8').trimEnd().split('\n'), bare = csv([head, ...lines.map(l => l.replace(/,[^,]*$/, ','))].join('\n'), YEAR[1]);
        const c = await processDocuments([doc(YEAR[0]), bare, doc(YEAR[2]), csv('Month,Category,Direction,Budget\n2025-03,Payroll,Debit,40000\n')]);
        expect(c.outputs.figures).toBeNull(); expect(c.documents.at(-1)!.reason).toMatch(/Your books name no categories/);
    });
    it('call nothing a saving that the books do not name', async () => {
        const f = (await run(csv('Month,Category,Direction,Budget\n2025-03,Utility,Debit,2200\n2025-03,Rent,Debit,9500\n'))).outputs.figures!, page = renderToStaticMarkup(createElement(FiguresView, { f, currency: 'MYR' })).replace(/<[^>]+>/g, ' ');
        expect(f.lines.find(l => l.category === 'Utility')).toMatchObject({ named: false, actualCents: '0' });
        expect(page).toContain('No such category in your books'); expect(page).not.toMatch(/-100\.0%/);
        // Nor does the total: rent alone was as planned, and the other name stands on its own.
        expect(f.totals.find(t => t.direction === 'OUT')).toMatchObject({ budgetCents: '950000', actualCents: '950000', unknownCents: '220000' });
        expect(page).toContain('Budgeted under names your books do not use, money out');
    });
    it('do not say how far a reported figure is off when the books have no such category', async () => {
        const c = await run(csv('Month,Category,Direction,Reported\n2025-03,Utility,Debit,2200\n2025-03,Rent,Debit,9000\n', 'report.csv')), f = c.outputs.figures!;
        const page = renderToStaticMarkup(createElement(FiguresView, { f, currency: 'MYR' })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
        expect(page).toMatch(/Utility, money out MYR 2,200.00 — No such category in your books/); expect(page).toMatch(/MYR 500.00 too little reported/); expect(page).not.toContain('too much reported');
        const table = createManagementReport(c as ReadyReportContext).sections.find(s => s.title.startsWith('Budget and Reported'))!.tables![0].rows;
        expect(table.find(r => r[0] === 'Utility')).toEqual(['Utility', 'Money out', 'MYR 2,200.00', 'Not known', 'No such category in the books']);
    });
    it('name the months they really compare', () => {
        expect(monthsWords(['2025-01', '2025-02', '2025-03'])).toBe('January 2025 to March 2025'); expect(monthsWords(['2025-01'])).toBe('January 2025');
        expect(monthsWords(['2025-01', '2025-12'])).toBe('January 2025 and December 2025'); expect(monthsWords(['2025-01', '2025-03', '2025-12'])).toBe('January 2025, March 2025 and December 2025');
    });
    it('compare only the months they cover', async () => {
        const f = (await run(csv('Month,Category,Budget\n2025-03,Rent,9000\n2025-04,Rent,9000\n'))).outputs.figures!;
        expect(f.months).toEqual(['2025-03', '2025-04']);
        expect(f.lines.find(l => l.category === 'Rent')).toMatchObject({ direction: 'OUT', budgetCents: '1800000', actualCents: '1900000' });
        expect(f.lines.find(l => l.category === 'Payroll')).toMatchObject({ budgetCents: null });
        expect(f.totals.find(t => t.direction === 'OUT')).toMatchObject({ budgetCents: '1800000', actualCents: '1900000' });
    });
});
