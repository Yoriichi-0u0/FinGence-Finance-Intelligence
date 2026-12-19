/**
 * Next month's expected cash, the one answer every page, report and assistant gives: the cash plan's first month, or the
 * six-month average when there is no plan. The average stays on Forecasting as a labelled comparison, and nowhere else.
 * Pure.
 */
import type { ProcessingContext } from '../demo/pipeline';

/** `payments` is an amount without a sign. `range` is how far off the plan typically was on months already known. */
export type NextMonth = { from: 'CASH_PLAN' | 'AVERAGE'; period: string; receipts: string; payments: string; net: string; range: string | null };
export function nextMonth(o: Pick<ProcessingContext['outputs'], 'cashPlan' | 'forecast'>): NextMonth | null {
    if (o.cashPlan?.status === 'AVAILABLE') {
        const { period, receipts, payments, net, range } = o.cashPlan.projection[0];
        return { from: 'CASH_PLAN', period, receipts, payments: payments.replace('-', ''), net, range };
    }
    const f = o.forecast?.forecast;
    return f?.status === 'AVAILABLE' ? { from: 'AVERAGE', period: f.period, receipts: f.credits, payments: f.debits, net: f.net, range: null } : null;
}
