/**
 * Every tool call a question could lead to on one period: each tool, over every month, direction, status, item and
 * anomaly the period has. Two runs of the same period are the same to the assistant only if all of these are equal.
 * No test imports here: it also runs in a real browser, for the server-against-browser comparison.
 */
import type { Fact } from '../../lib/grounded-qa/facts';
import { RECONCILIATION_FILTERS } from '../../lib/grounded-qa/contracts';
import { catalogue, type GroundingIndex } from '../../lib/grounded-qa/tools';
import { runFinTool, type ToolResult } from '../../lib/fin/tools';

export function everyToolResult(index: GroundingIndex): { call: string; result: ToolResult }[] {
    const ledger: Fact[] = [], out: { call: string; result: ToolResult }[] = [];
    const run = (name: string, args: unknown) => {
        const result = runFinTool(index, { name, arguments: args }, ledger);
        if (result.ok) ledger.push(...result.facts);
        out.push({ call: `${name} ${JSON.stringify(args)}`, result });
    };
    const names = catalogue(index).counterparties, directions = ['IN', 'OUT', 'ANY'] as const, o = index.context.outputs;
    for (const period of [...index.months, index.scope.period]) run('cash_summary', { period });
    for (const direction of directions) {
        for (const sort of ['LARGEST', 'EARLIEST', 'LATEST'] as const) for (const counterparty of [null, ...names]) run('transactions', { direction, counterparty, sort, limit: 8 });
        run('counterparties', { direction, limit: 10 });
    }
    run('monthly_history', {});
    for (const status of RECONCILIATION_FILTERS) run('reconciliation', { status });
    for (const severity of ['ANY', 'HIGH', 'MEDIUM']) run('anomalies', { severity });
    run('exceptions', {}); run('needs_you', {});
    for (const { id } of o.resolution?.periods.flatMap(p => p.items) ?? []) { run('exception_detail', { id }); run('candidate_matches', { id, limit: 5 }); }
    for (const a of o.anomalies) run('anomaly_detail', { rowId: a.row.rowId });
    run('categories', { limit: 19 }); run('cash_flow_statement', {}); run('biggest_changes', { limit: 6 }); run('high_spending', {}); run('cash_plan', {}); run('budget', {}); run('confidence', {}); run('cash_ratios', {});
    // Every month on its own, through each tool that takes months.
    for (const m of index.statementMonths) {
        const range = { from: m, to: m };
        run('cash_summary', range); run('transactions', { direction: 'ANY', counterparty: null, sort: 'LARGEST', limit: 8, ...range }); run('counterparties', { direction: 'OUT', limit: 10, ...range });
        run('categories', { limit: 19, ...range }); run('reconciliation', { status: 'ALL_EXCEPTIONS', ...range }); run('anomalies', { severity: 'ANY', ...range });
    }
    for (const r of index.rows) run('record_source', { recordId: r.rowId });
    const money = ledger.flatMap(f => Object.entries(f.fields).filter(([, v]) => v.kind === 'MONEY').map(([k]) => `${f.id}.${k}`));
    for (const op of ['sum', 'difference', 'percent_change', 'share']) run('compute', { op, refs: money.slice(0, 2) });
    return out;
}
