import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countAnomalies } from '../../lib/anomalies/resolve';
import { spendingOf, type RisingSpending } from '../../lib/anomalies/spending';
import { besideSpending, spendingBriefly, spendingNamed, spendingSentence, spendingTable } from '../../lib/anomalies/words';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { createManagementReport, type ReadyReportContext } from '../../lib/reporting/management-report';
import { fromCents } from '../../lib/poc-anomalies/source';
import { NOTHING_OPEN } from '../../lib/reconciliation/reconcile';
import { readToday } from '../../lib/today';
import { year } from './dearer';

vi.mock('next/navigation', () => ({ usePathname: () => '/anomalies', useRouter: () => ({ push: () => undefined }) }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const { money } = await import('../../components/demo/shared');

/** "Nothing needs your attention" stood right above "Spending that runs high", which asks for a look (30 December 2026). */
const markup = (c: ProcessingContext, view: 'anomalies' | 'reports' | 'today') => { if (!isReady(c)) throw Error('sample did not process'); return renderToStaticMarkup(createElement(DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode, { enabled: true }, createElement(DemoModule, { view, context: c }))); };
/** What the page shows, with the names of its parts as a screen reader says them in brackets. */
const page = (...of: Parameters<typeof markup>) => markup(...of).replace(/<section aria-label="([^"]*)"[^>]*>/g, ' [$1] ').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
const paper = (c: ProcessingContext) => createManagementReport(c as ReadyReportContext);
const SENTENCE = 'Spending has run high in each of the last three months, to December 2025: Delivery at MYR 4,812.88 a month, 117% more than the usual MYR 2,222.72.', CHECK = 'Check whether a price or the volume went up, or entries went to the wrong account.', BRIEF = 'Spending on Delivery has run high for three months, 117% more than usual.';
let calm: ProcessingContext, high: ProcessingContext, flagged: ProcessingContext;
beforeAll(async () => { [calm, high, flagged] = await Promise.all([year({ quiet: true }), year({ quiet: true, dearer: true }), year({ dearer: true })]); });
it('has the samples it needs', () => expect([calm, high, flagged].map(c => [spendingOf(c.outputs).length, c.outputs.anomalyResolution!.flagged])).toEqual([[0, 0], [1, 0], [1, 1]]));

describe('Anomalies when no record is flagged', () => {
    it('speaks of the records only, once spending runs high below it', () => {
        const said = page(high, 'anomalies');
        expect(said).toContain('[No record flagged]'); expect(said).toContain('3 confirmed as known transactions. No single record needs your attention.');
        expect(said).toContain('Spending that runs high'); expect(said).not.toContain('Nothing needs your attention'); expect(said).not.toContain('Nothing flagged');
        expect(said.indexOf('No single record needs your attention')).toBeLessThan(said.indexOf('Spending that runs high'));
    });
    it('still says that nothing needs attention when nothing does', () => { expect(page(calm, 'anomalies')).toContain('[Nothing flagged]'); expect(page(calm, 'anomalies')).toContain('Nothing needs your attention.'); });
    it('changes nothing about a flagged record', () => { expect(page(flagged, 'anomalies')).toContain('Needs you · 1 flagged'); expect(page(flagged, 'anomalies')).not.toMatch(/No record flagged|No single record/); });
});

describe('the report, on paper and on screen', () => {
    it('never says that nothing needs attention while spending runs high', () => {
        for (const said of [JSON.stringify(paper(high)), page(high, 'reports')]) { expect(said).not.toContain('Nothing needs your attention'); expect(said).toContain('No single record needs your attention.'); }
        // For the unusual records and for the reconciliation, in the summary and in the section of each. This year's books miss a payment that went out twice,
        // so its reconciliation asks to check that entry instead (same-payment.ts).
        for (const said of [/No single record needs your attention\./g, /Check 1 prepared entry before you post it\./g]) expect(JSON.stringify(paper(high)).match(said)).toHaveLength(2);
    });
    it('names the spending in the summary, and asks for a look under the actions without accusing anybody', () => {
        const { sections } = paper(high), of = (title: RegExp) => sections.find(s => title.test(s.title))!;
        expect(of(/^Executive Summary/).paragraphs).toContain(SENTENCE);
        const rows = of(/^Management Action/).tables![0].rows.filter(r => r[1] === 'Spending that runs high');
        expect(rows).toEqual([['Review', 'Spending that runs high', SENTENCE, 'Finance', CHECK]]);
    });
    it('says the same on screen as on paper, with the same table', () => {
        const table = paper(high).sections.flatMap(s => s.tables ?? []).find(t => t.title === 'Spending that runs high (1)')!, said = page(high, 'reports');
        expect(table.rows).toHaveLength(1); expect(said).toContain(SENTENCE); expect(said).toContain(`${table.columns.join(' ')} ${table.rows[0].join(' ')}`);
        expect(markup(high, 'reports')).toContain('Spending that runs high (1)</caption>');
    });
    it('keeps every word when no spending runs high', () => {
        for (const said of [JSON.stringify(paper(calm)), page(calm, 'reports')]) { expect(said).toContain('Nothing needs your attention.'); expect(said).not.toMatch(/runs? high|No single record/); }
    });
});

describe('Today', () => {
    it('has one calm line that leads to Anomalies, and counts nothing as open', () => {
        const t = readToday(high)!; expect(t.spending).toBe(BRIEF); expect(t.open).toEqual([]); expect(t.notes).toEqual([]); expect(t.headline).toBe('Every payment and receipt in 2025 is explained');
        const html = markup(high, 'today'), line = /<a[^>]*href="\/anomalies#spending-high"[^>]*>.*?<\/a>/.exec(html)![0];
        expect(line).toContain(BRIEF); expect(line).not.toMatch(/--need|--warn|--attention|--bad/); expect(html.split(BRIEF)).toHaveLength(2);
        expect(markup(high, 'anomalies')).toContain('id="spending-high"');
    });
    it('says nothing of it otherwise', () => { expect(readToday(calm)!.spending).toBeNull(); expect(markup(calm, 'today')).not.toContain('spending-high'); });
});

describe('the words themselves', () => {
    it('write an amount as the pages do', () => { for (const cents of ['5', '222272', '481288', '123456789012']) { const x = { ...one('Delivery', 40), monthlyCents: cents, usualCents: cents }; expect(spendingTable([x], 'MYR').rows[0].slice(1, 3)).toEqual([money('MYR', fromCents(BigInt(cents))), money('MYR', fromCents(BigInt(cents)))]); } });
    const one = (category: string, percent: number): RisingSpending => ({ category, percent, months: ['2025-10', '2025-11', '2025-12'], monthlyCents: '481288', usualCents: '222272', beforeMonths: 12, seen: [] });
    it('are the same as before without rising spending', () => { for (const held of [0, 2]) expect(besideSpending(countAnomalies([], held).summary, 0)).toBe(countAnomalies([], held).summary); });
    it('speak of single records only, where a reconciliation has nothing open', () => { expect(besideSpending(`All agree. ${NOTHING_OPEN}`, 1)).toBe('All agree. No single record needs your attention.'); expect(besideSpending(`All agree. ${NOTHING_OPEN}`, 0)).toBe(`All agree. ${NOTHING_OPEN}`); });
    it('do not say that no rule found anything, because the spending rule did', () => {
        expect(besideSpending(countAnomalies([], 0).summary, 1)).toBe('No single record looked unusual.');
        expect(besideSpending(countAnomalies([], 1).summary, 1)).toBe('No single record looked unusual. 1 held-back bank line was not checked.');
    });
    it('name several categories, and on Today only two', () => {
        const all = [one('Delivery', 116.5), one('Rent', 40), one('Utilities', 60.2)];
        expect(spendingSentence(all, 'MYR')).toBe('Spending has run high in each of the last three months, to December 2025: Delivery at MYR 4,812.88 a month, 117% more than the usual MYR 2,222.72; Rent at MYR 4,812.88 a month, 40% more than the usual MYR 2,222.72; Utilities at MYR 4,812.88 a month, 60% more than the usual MYR 2,222.72.');
        expect(spendingBriefly(all.slice(0, 2))).toBe('Spending on Delivery and Rent has run high for three months.'); expect(spendingBriefly(all)).toBe('Spending has run high in 3 categories for three months.');
        expect([1, 2, 3].map(n => spendingNamed(all.slice(0, n)))).toEqual(['Spending on Delivery has run high for three months.', 'Spending on Delivery and Rent has run high for three months.', 'Spending has run high in 3 categories for three months.']); expect(spendingNamed([])).toBeNull();
        expect(spendingSentence([], 'MYR')).toBeNull(); expect(spendingBriefly([])).toBeNull();
    });
});
