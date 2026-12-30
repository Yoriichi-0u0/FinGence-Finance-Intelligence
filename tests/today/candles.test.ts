import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, expect, it, vi } from 'vitest';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { readToday } from '../../lib/today';
import { year } from '../anomalies/dearer';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');

/** The owner had to ask where the candles are (30 December 2026): Today drew the same cash and led to them without a word. */
const page = (c: ProcessingContext, view: 'today' | 'forecasting') => { if (!isReady(c)) throw Error('sample did not process'); return renderToStaticMarkup(createElement(DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode, { enabled: true }, createElement(DemoModule, { view, context: c }))); };
const button = (html: string) => /<a[^>]*href="(\/forecasting[^"]*)"[^>]*>([^<]*(?:candles|plan|Forecasting)[^<]*)<\/a>/.exec(html)!.slice(1);
let c: ProcessingContext;
beforeAll(async () => { c = await year({}); });

it('names the candles on Today and leads straight to them', () => {
    expect(readToday(c)!.cash.candles).toBe(true); expect(button(page(c, 'today'))).toEqual(['/forecasting#cash-balance', 'See the candles and the plan']);
    const there = page(c, 'forecasting'); expect(there).toContain('id="cash-balance"'); expect(there).toContain('How to read a candle');
});
it('promises none where Forecasting draws a line', () => {
    // One balance that the records do not lead to, so nothing is proven any more.
    const plan = c.outputs.cashPlan!; if (plan.status !== 'AVAILABLE') throw Error('no plan');
    const off = { ...c, outputs: { ...c.outputs, cashPlan: { ...plan, history: plan.history.map((h, n) => n === 3 ? { ...h, balance: '1.00' } : h) } } } as ProcessingContext;
    expect(page(off, 'forecasting')).not.toContain('How to read a candle'); expect(readToday(off)!.cash.candles).toBe(false); expect(button(page(off, 'today'))).toEqual(['/forecasting', 'See the plan']);
});
it('says neither where there is no plan', () => {
    const none = { ...c, outputs: { ...c.outputs, cashPlan: { status: 'UNAVAILABLE', reason: 'This run has no cash plan.' } } } as ProcessingContext;
    expect(readToday(none)!.cash.candles).toBe(false); expect(button(page(none, 'today'))).toEqual(['/forecasting', 'Open Forecasting']);
});
