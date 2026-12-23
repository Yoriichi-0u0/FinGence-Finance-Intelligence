import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { nextMonth } from '../../lib/cash-forecast/next';
import { groupDigits } from '../../lib/poc-anomalies/format';
import { qaFacts } from '../../lib/demo/questions';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { formatValue } from '../../lib/grounded-qa/facts';
import { groundingIndex, runQueries } from '../../lib/grounded-qa/tools';
import { answerQuestion } from '../../lib/poc-finance-qa/answer';
import { createManagementReport, type ReadyReportContext } from '../../lib/reporting/management-report';
import { nextNet, readToday } from '../../lib/today';
import { run, SAMPLES, withOutputs } from '../today/samples';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/reports', useRouter: () => ({ push: () => undefined }), useSearchParams: () => new URLSearchParams() }));
const { DemoModule, isReady } = await import('../../components/demo/modules');
const { DemoProcessingProvider } = await import('../../components/demo/context');

/** Next month's cash, everywhere FinGence states it: one method, so one figure. */
const places = (c: ProcessingContext): Record<string, string> => {
    if (!isReady(c)) throw Error('the sample did not finish');
    const Provider = DemoProcessingProvider as (p: { enabled: boolean; children?: ReactNode }) => ReactNode;
    const page = (view: 'reports' | 'ai-report' | 'today') => renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoModule, { view, context: c }))).replace(/<[^>]+>/g, ' ');
    return {
        'Documents': groupDigits(nextNet(c.outputs)!.net), 'the stored summary': groupDigits((c.outputs.report!.forecast as { net: string }).net),
        'the PDF report': JSON.stringify(createManagementReport(c as ReadyReportContext).sections.find(s => /Outlook/.test(s.title))),
        'Finance Q&A': JSON.stringify(answerQuestion(qaFacts(c)!, 'What is the next-month cash-movement forecast?')).replace(/"(-?\d+\.\d\d)"/g, (_, v: string) => `"${groupDigits(v)}"`),
        'the assistant': runQueries(groundingIndex(c)!, [{ tool: 'forecast' }]).flatMap(f => [f.label, ...Object.values(f.fields).map(formatValue)]).join(' | '),
        // Reports prepare their verified document after client hydration. Their report builders
        // have dedicated coverage; this server-rendered cross-surface check covers synchronous views.
        'Today': JSON.stringify(readToday(c)!.cash) + page('today'),
    };
};

describe.each([['one month', SAMPLES.march], ['a quarter', SAMPLES.quarter], ['a year', SAMPLES.year]])('next month after %s', (_, files) => {
    let c: ProcessingContext, plan: string, average: string;
    beforeAll(async () => {
        c = await run(files);
        const p = c.outputs.cashPlan!, f = c.outputs.forecast!.forecast;
        if (p.status !== 'AVAILABLE' || f.status !== 'AVAILABLE') throw Error('the sample has both');
        plan = groupDigits(p.projection[0].net); average = groupDigits(f.net); expect(plan).not.toBe(average);
    });
    it('is the cash plan\'s figure in every place, and the average in none', () => {
        for (const [place, says] of Object.entries(places(c))) { expect(says, place).toContain(plan); expect(says, place).not.toContain(average); }
    });
    it('is called what it is in the deterministic report summary: a plan, never the baseline', () => {
        expect(places(c)['the PDF report']).toMatch(/cash plan/i); expect(places(c)['the PDF report']).not.toMatch(/next-month baseline/i);
    });
    it('is the average, by name, in every place when there is no plan', () => {
        const without = withOutputs(c, { cashPlan: { version: 'fingence-cash-forecast-v2', status: 'UNAVAILABLE', reason: 'The books name no categories.' } });
        expect(nextMonth(without.outputs)).toMatchObject({ from: 'AVERAGE', range: null });
        without.outputs.report = { ...without.outputs.report!, forecast: { status: 'AVAILABLE', ...summary(without) } };
        const said = places(without);
        for (const place of ['Documents', 'the stored summary', 'the PDF report', 'Finance Q&A', 'the assistant']) { expect(said[place], place).toContain(average); expect(said[place], place).not.toContain(plan); }
    });
});
const summary = (c: ProcessingContext) => { const n = nextMonth(c.outputs)!; return { from: n.from, period: n.period, credits: n.receipts, debits: n.payments, net: n.net, range: n.range }; };
