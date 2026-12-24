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
import { isMonthlyFigures, readFigures, variance } from '../../lib/monthly-figures';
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
        expect([bad('March,Power,Debit,1'), bad('2026-13,Power,Debit,1'), bad('2026-03,,Debit,1'), bad('2026-03,Power,Sideways,1'), bad('2026-03,Power,Debit,"1,200"'), bad('2026-03,Power,Debit,-5'), bad('2026-03,Power,Debit,'), bad('2026-03,rent,Debit,2')]).toEqual([
            'Line 3: the month must be written like 2026-03.', 'Line 3: the month must be written like 2026-03.', 'Line 3: no category.', 'Line 3: the direction must be Credit or Debit.', ...Array(2).fill('Line 3: an amount must be a plain number such as 1200.50, without a sign or commas.'), 'Line 3: no amount.', 'Lines 2 and 3 are both for rent in 2026-03.']);
        expect(read('Month,Category,Budget\n')).toEqual({ problem: 'It has no rows.' });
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
        expect(f.totals.map(t => t.actualCents)).toEqual([both.outputs.totals!.credits, both.outputs.totals!.debits].map(x => x.replace('.', '').replace('-', '')));
        expect(f.months).toHaveLength(12);
    });
    it('find what does not match in the management report: two slips, and two payments that the books never had', () => {
        const f = both.outputs.figures!, off = f.lines.filter(l => l.reportedCents !== null && l.reportedCents !== l.actualCents), missing = f.lines.find(l => l.category === 'Not in your books')!;
        expect(off.map(l => [l.category, BigInt(l.reportedCents!) - BigInt(l.actualCents)])).toEqual([['Materials', BigInt(missing.actualCents) - 120000n], ['Utilities', 35000n]]);
    });
    it('stand on the page, in the PDF and in what Fin can look up', () => {
        const page = renderToStaticMarkup(createElement(FiguresView, { f: both.outputs.figures!, currency: 'MYR' })).replace(/<[^>]+>/g, ' ');
        for (const said of ['Budget against actual', 'All money in', 'All money out', 'Management report against verified cash', 'too much reported', 'The report leaves out Not in your books']) expect(page).toContain(said);
        const report = createManagementReport(both as ReadyReportContext), section = report.sections.find(s => s.title === 'Budget and Reported Figures Against Verified Cash')!;
        expect(section.tables!.map(t => t.title)).toEqual(['Budget against actual, January 2025 to December 2025', 'Management report against verified cash, January 2025 to December 2025']);
        expect(createManagementReport(plain as ReadyReportContext).sections.map(s => s.title)).not.toContain(section.title);
        const look = (c: ProcessingContext) => runFinTool(groundingIndex(c)!, { name: 'budget', arguments: {} }, []);
        expect(JSON.stringify(look(both), (_, v) => typeof v === 'bigint' ? v.toString() : v)).toMatch(/Budget against actual: all categories, money out.*Not in the budget at all: Equipment, money out/s);
        expect(JSON.stringify(look(plain), (_, v) => typeof v === 'bigint' ? v.toString() : v)).toMatch(/No budget or reported figures were given/);
    });
    it('open the questions that they answer to Fin, and no others', () => {
        const ask = (q: string) => openCheck(q, ['Tenaga'], ['Utilities', 'Payroll']);
        for (const q of ['How did we do against the budget?', 'Did we overspend on utilities compared with budget?', 'Were we over budget in May?', 'What revenue do you expect next month?', 'How much do you expect customers to pay us next month?', 'Does the management report match the bank?']) expect(ask(q), q).toBeNull();
        expect([ask('Should we cut the budget?'), ask('How should we invest our budget?'), ask('What was our revenue?'), ask('What is our profit margin against the budget?')]).toEqual(['ADVICE', 'ADVICE', 'UNSUPPORTED_MEASURE', 'UNSUPPORTED_MEASURE']);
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
        expect((await why(csv('Month,Category,Budget\n2025-03,Training,900\n')))[0][1]).toMatch(/cannot tell whether Training is money in or out/);
        expect((await why(csv('Month,Category,Budget\n2025-03,Rent,9500\n', 'a.csv'), csv('Month,Category,Budget\n2025-03,Rent,9000\n', 'b.csv'))).map(x => x[1])).toEqual(['These monthly figures were not used, because b.csv could not be.', 'These monthly figures were not used. Two files state Rent for 2025-03.']);
    });
    it('compare only the months they cover', async () => {
        const f = (await run(csv('Month,Category,Budget\n2025-03,Rent,9000\n2025-04,Rent,9000\n'))).outputs.figures!;
        expect(f.months).toEqual(['2025-03', '2025-04']);
        expect(f.lines.find(l => l.category === 'Rent')).toMatchObject({ direction: 'OUT', budgetCents: '1800000', actualCents: '1900000' });
        expect(f.lines.find(l => l.category === 'Payroll')).toMatchObject({ budgetCents: null });
    });
});
