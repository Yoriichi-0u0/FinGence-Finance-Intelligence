import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { attentionCounts } from '../../lib/demo/attention';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { COUNTERPARTY_NOT_STATED, type SourceRow } from '../../lib/poc-anomalies/source';
import { entryGroups } from '../../lib/reconciliation/entry-groups';
import { entriesCsv, type ReconciliationOutcome } from '../../lib/reconciliation/reconcile';
import { SAME_PAYMENT_RULE, noteSamePayments } from '../../lib/reconciliation/same-payment';
import { createManagementReport, type ReadyReportContext } from '../../lib/reporting/management-report';
import { readToday } from '../../lib/today';
import { year } from '../anomalies/dearer';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');

/** The full-year sample pays MYR 1,684.20 to Selangor Demo Hardware on 13 and 14 May 2025, and its books hold it once. */
const FIRST = 'BANK-FY-0229', SECOND = 'BANK-FY-0237', HINT = 'Check before you post: the same amount also went to Selangor Demo Hardware on 13 May 2025, and your books hold that payment.';
const items = (o: ReconciliationOutcome) => o.periods.flatMap(p => p.items), page = (c: ProcessingContext, view: 'today' | 'reconciliation' | 'reports') => { if (!isReady(c)) throw Error('sample did not process'); return renderToStaticMarkup(createElement(DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode, { enabled: true }, createElement(DemoModule, { view, context: c }))).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); };
let c: ProcessingContext, quiet: ProcessingContext, plain: ReconciliationOutcome;
beforeAll(async () => {
    [c, quiet] = await Promise.all([year({}), year({ quiet: true })]);
    const o = c.outputs.resolution!, bare = <T extends { check?: string }>(e: T): T => { const rest = { ...e }; delete rest.check; return rest; };
    plain = { ...o, rules: o.rules.filter(r => r !== SAME_PAYMENT_RULE), entries: o.entries.map(bare), periods: o.periods.map(p => ({ ...p, entries: p.entries.map(bare), items: p.items.map(i => ({ ...i, summary: i.summary.replace(` ${HINT}`, '') })) })) };
});

describe('a payment that the books miss, where they hold the same one from days before', () => {
    it('asks to check before posting, on the item and on its entry, and on no other', () => {
        const o = c.outputs.resolution!, item = items(o).find(i => i.bankRecordId === SECOND)!;
        expect(item.summary).toMatch(/under Materials, like all 37 payments .* that match your books\. /); expect(item.summary.endsWith(HINT)).toBe(true);
        expect(o.entries.filter(e => e.check).map(e => [e.sourceRecordIds[0], e.check])).toEqual([[SECOND, HINT]]);
        expect(items(o).filter(i => i.summary.includes('Check before you post'))).toHaveLength(1); expect(o.rules).toContain(SAME_PAYMENT_RULE);
    });
    it('changes no amount, no account and no count, and opens nothing', () => {
        const o = c.outputs.resolution!; expect(o.totals).toEqual(plain.totals); expect(o.attention).toEqual(plain.attention); expect(o.checks).toEqual(plain.checks);
        expect(o.entries.map(e => ({ ...e, check: undefined }))).toEqual(plain.entries); expect(attentionCounts(c)).toEqual(attentionCounts({ ...c, outputs: { ...c.outputs, resolution: plain } }));
        expect(c.outputs.anomalyResolution!.flagged).toBe(1); expect(readToday(c)!.open).toHaveLength(1);
    });
    it('is seen wherever the entry is seen', () => {
        for (const view of ['today', 'reconciliation', 'reports'] as const) expect(page(c, view), view).toContain(HINT);
        expect(JSON.stringify(createManagementReport(c as ReadyReportContext).sections.find(s => /^Management Action/.test(s.title)))).toContain(HINT);
        expect(entryGroups(c.outputs.resolution!.entries, new Map([[SECOND, 'Selangor Demo Hardware']])).map(g => g.check).filter(Boolean)).toEqual([HINT]);
    });
    it('names its entry on the report, so that two of one amount can be told apart', () => { const e = c.outputs.resolution!.entries.find(x => x.check)!; expect(page(c, 'reports')).toContain(`Prepared entry ${e.id} of 14 May 2025, MYR 1,684.20. ${HINT}`); });
    it('goes into the file people download, whose other columns stay as they are', () => {
        const without = entriesCsv(plain.entries).trimEnd().split('\n'), lines = entriesCsv(c.outputs.resolution!.entries).trimEnd().split('\n');
        expect(without[0]).toBe('Entry,Date,Description,Debit account,Credit account,Amount,Source records'); expect(lines[0]).toBe(`${without[0]},Check before posting`);
        lines.slice(1).forEach((l, n) => expect(l).toBe(`${without[n + 1]},${l.includes(SECOND) ? `"${HINT}"` : ''}`));
    });
    it('does not stand beside "Nothing needs your attention"', () => {
        expect(quiet.outputs.anomalyResolution!.flagged).toBe(0);
        const said = quiet.outputs.resolution!.summary; expect(said).not.toContain('Nothing needs your attention'); expect(said).toMatch(/Check 1 prepared entry before you post it\.$/);
    });
});

describe('it stays silent', () => {
    const note = (change: (r: SourceRow) => Partial<SourceRow>, { books = (id: string) => id !== SECOND, flagged = [] as string[], memos = {} as Record<string, string> } = {}) => {
        const rows = c.outputs.bankRows.map(r => ({ ...r, ...change(r) }));
        return items(noteSamePayments(plain, rows, new Map(rows.filter(r => books(r.rowId)).map(r => [r.rowId, memos[r.rowId] ?? ''])), new Set(flagged))).filter(i => i.summary.includes('Check before you post')).map(i => i.bankRecordId);
    };
    const on = (id: string, more: Partial<SourceRow>) => (r: SourceRow) => r.rowId === id ? more : {}, both = (a: string, b: string) => (r: SourceRow) => r.rowId === FIRST ? { description: a } : r.rowId === SECOND ? { description: b } : {};
    it('or speaks, by the days between them', () => {
        expect(note(() => ({}))).toEqual([SECOND]); expect(note(on(FIRST, { date: '2025-05-08' }))).toEqual([SECOND]); expect(note(on(FIRST, { date: '2025-05-20' }))).toEqual([SECOND]);
        // A payment that goes out every week is no repeat.
        expect(note(on(FIRST, { date: '2025-05-07' }))).toEqual([]); expect(note(on(FIRST, { date: '2025-05-21' }))).toEqual([]);
    });
    it('for another amount, another payee, or a payee the bank does not state', () => {
        expect(note(on(FIRST, { signedAmount: '-1684.21' }))).toEqual([]); expect(note(on(FIRST, { counterparty: 'Johor Demo Hardware' }))).toEqual([]);
        expect(note(r => [FIRST, SECOND].includes(r.rowId) ? { counterparty: COUNTERPARTY_NOT_STATED } : {})).toEqual([]);
    });
    it('for a name that stands for many payees', () => { for (const counterparty of ['Various', 'Sundry', 'N/A']) expect(note(r => [FIRST, SECOND].includes(r.rowId) ? { counterparty } : {}), counterparty).toEqual([]); });
    it('where the item has no entry: there is nothing to post', () => {
        const none = { ...plain, periods: plain.periods.map(p => ({ ...p, items: p.items.map(i => i.bankRecordId === SECOND ? { ...i, entryIds: [] } : i) })) };
        expect(noteSamePayments(none, c.outputs.bankRows, new Map([[FIRST, '']]), new Set())).toEqual(none);
    });
    it('speaks of money that came back in between as well: both payments did go out', () => {
        const back = { ...c.outputs.bankRows.find(r => r.rowId === FIRST)!, rowId: 'BACK', signedAmount: '1684.20' }, said = noteSamePayments(plain, [...c.outputs.bankRows, back], new Map([['BACK', '']]), new Set());
        // A receipt alone is no earlier payment.
        expect(said).toEqual(plain); expect(noteSamePayments(plain, [...c.outputs.bankRows, back], new Map([['BACK', ''], [FIRST, '']]), new Set()).entries.filter(e => e.check)).toHaveLength(1);
    });
    it('and then names no rule either', () => { expect(noteSamePayments(plain, c.outputs.bankRows, new Map(), new Set())).toEqual(plain); });
    it('where the books do not hold the other one either: both may be missing for the same reason', () => { expect(note(() => ({}), { books: id => id !== SECOND && id !== FIRST })).toEqual([]); });
    it('where the two name different invoices, at the bank or in the books', () => {
        expect(note(both('SELANGOR DEMO HARDWARE INV-1041', 'SELANGOR DEMO HARDWARE INV-1042'))).toEqual([]); expect(note(both('SELANGOR DEMO HARDWARE INV-1041', 'SELANGOR DEMO HARDWARE INV-1041'))).toEqual([SECOND]);
        expect(note(on(SECOND, { description: 'SELANGOR DEMO HARDWARE INV-1042' }), { memos: { [FIRST]: 'Materials INV-1041' } })).toEqual([]);
        expect(note(on(SECOND, { description: 'SELANGOR DEMO HARDWARE JUNE SUPPLIES' }), { memos: { [FIRST]: 'Supplies for May' } })).toEqual([]); expect(note(on(SECOND, { description: 'SELANGOR DEMO HARDWARE MAY SUPPLIES' }), { memos: { [FIRST]: 'Supplies for May' } })).toEqual([SECOND]);
    });
    it('for a payment that is flagged: that one already asks for more', () => { expect(note(() => ({}), { flagged: [SECOND] })).toEqual([]); });
});
