import { readFileSync } from 'node:fs';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { Table } from '../../components/demo/shared';
import { Fold, openFolds } from '../../components/fold';
import { entryGroups } from '../../lib/reconciliation/entry-groups';
import { toCents } from '../../lib/poc-anomalies/source';

/** Short pages: what needs a person and the result stand open, the rest waits behind one line that says what is in it. */
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const { GPTSuggestionsView } = await import('../../components/reconciliation/gpt-suggestions');
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const doc = (name: string): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(`public/demo/full-year/${name}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim();
/** What a person sees before opening anything: closed details keep only their summary. */
function atFirst(html: string): string {
    let out = '', hidden = 0; const shut: boolean[] = [];
    for (const token of html.split(/(<[^>]+>)/)) {
        if (/^<details/.test(token)) { shut.push(!/\sopen(=|>|\s)/.test(token)); if (shut.at(-1)) hidden++; }
        else if (token === '</details>') { if (shut.pop()) hidden--; }
        else if (/^<summary/.test(token)) { if (shut.at(-1)) hidden--; }
        else if (token === '</summary>') { if (shut.at(-1)) hidden++; }
        out += hidden && !token.startsWith('<') ? '' : token;
    }
    return words(out);
}

describe('a fold', () => {
    const html = renderToStaticMarkup(createElement(Fold, { title: 'Every record', say: '608 of 642 matched' } as Parameters<typeof Fold>[0], 'Inside'));
    it('is closed, keeps its heading, and says in its line what waits inside', () => {
        expect(html).toMatch(/^<details(?![^>]*\sopen)/); expect(html).toMatch(/<summary[^>]*>.*<h2[^>]*>Every record<\/h2>.*608 of 642 matched.*<\/summary>/); expect(atFirst(html)).toBe('Every record 608 of 642 matched');
    });
    it('has its heading straight inside the summary, where a screen reader keeps it in the outline', () => { expect(html).toMatch(/<summary[^>]*><h2/); });
    it('is large enough to tap', () => { expect(html).toMatch(/<summary class="[^"]*min-h-1[2-6]/); });
    it('opens for paper and closes again after, but only the ones that were closed', () => {
        const fold = (open: boolean) => ({ open }), all = [fold(false), fold(true), fold(false)], root = { querySelectorAll: (q: string) => { expect(q).toBe('details[data-fold]:not([open])'); return all.filter(f => !f.open); } };
        const close = openFolds(root as never); expect(all.map(f => f.open)).toEqual([true, true, true]); close(); expect(all.map(f => f.open)).toEqual([false, true, false]);
        expect(html).toContain('data-fold'); expect(readFileSync('components/app-shell.tsx', 'utf8')).toContain('<PrintFolds />');
    });
});

describe('a table on a phone', () => {
    const base = { caption: 'Months', columns: ['Month', 'Receipts', 'Cash'], rows: [['Jan', 'MYR 1.00', 'MYR 9.00'], ['Feb', 'MYR 2.00', 'MYR 8.00']] };
    it('may show one line a row, its name and main figure, and the rest when opened', () => {
        const html = renderToStaticMarkup(createElement(Table, { ...base, phone: { title: 0, value: 2 } })), phone = html.slice(html.indexOf('</table>'));
        expect(atFirst(phone)).toBe('Month Cash Jan MYR 9.00 Feb MYR 8.00'); expect(words(phone)).toContain('Receipts MYR 1.00');
    });
    it('keeps its cards where nobody asked for lines', () => { expect(renderToStaticMarkup(createElement(Table, base))).not.toContain('<details'); });
});

describe('the full year', () => {
    let c: ProcessingContext;
    beforeAll(async () => { c = await processDocuments(['demo-bank-statement-2025-fy-myr.csv', 'demo-general-ledger-2025-fy-myr.csv', 'demo-bank-history-2024-01-to-2025-12-myr.csv'].map(doc)); }, 60_000);
    const page = (view: 'reconciliation' | 'forecasting' | 'analytics' | 'reports', context = c) => { if (!isReady(c)) throw Error('sample did not process'); return renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoModule, { view, context } as Parameters<typeof DemoModule>[0]))); };

    it('groups the entries by what they are, with a count and a total that add up', () => {
        const { entries } = c.outputs.resolution!, groups = entryGroups(entries, new Map());
        expect(groups.reduce((n, g) => n + g.entries.length, 0)).toBe(entries.length); expect(groups.length).toBeLessThanOrEqual(5);
        expect(groups.reduce((t, g) => t + g.cents, 0n)).toBe(entries.reduce((t, e) => t + toCents(e.cashEffect), 0n));
        expect(groups.find(g => g.entries.length === 12)).toMatchObject({ what: '12 bank charges', cents: -30000n });
    });
    it('Reconciliation opens on what needs a person, whether the books agree, and the entries by group', () => {
        const first = atFirst(page('reconciliation'));
        for (const said of ['1 bank record with no known purpose', 'MYR 7,450.00 left the bank but was not in your books', 'Bank − ledger difference MYR -9,809.38', c.outputs.resolution!.summary.slice(0, 60), 'Correcting entries (18)', 'Download entries (CSV)', '12 bank charges', 'MYR −300.00', 'Bank reconciliation statement (proposed)', 'Every record, matched']) expect(first).toContain(said);
        for (const waits of ['No safely unique permitted match', 'BANK-FY-0047', '2025-02-28', 'Movement basis']) expect(first).not.toContain(waits);
        expect(first.split(' ').length).toBeLessThan(420);
    });
    it('leaves nothing closed on paper: every part that waits on a shortened page is one that printing opens', () => {
        for (const view of ['reconciliation', 'forecasting', 'analytics', 'reports'] as const) for (const [tag] of page(view).matchAll(/<details[^>]*>/g)) expect(tag, view).toMatch(/data-fold|\sopen=""/);
    });
    it('Reports keeps every heading, verdict and open record in sight, and its long tables one step away', () => {
        const first = atFirst(page('reports'));
        for (const said of ['Report scope and purpose', 'Sources', 'Monthly cash breakdown and period total', 'Show all 12 months', 'Reconciliation statements (proposed)', 'All 12 months are fully explained', 'Open for technical review', 'Verification and processing evidence', 'Limitations']) expect(first).toContain(said);
        for (const waits of ['Reconciliation statement (proposed) · January 2025', 'Checks passed']) expect(first).not.toContain(waits);
    });
    it('Reports never folds a month that no rule fully explains', () => {
        const [one, ...rest] = c.outputs.periods, open = { ...c, outputs: { ...c.outputs, periods: [{ ...one, statement: { ...one.statement, explained: false, unexplained: '12.34' } }, ...rest] } } as typeof c, first = atFirst(page('reports', open));
        expect(first).toContain('Reconciliation statement (proposed) · January 2025 MYR 12.34 of the difference is not explained by any rule.'); expect(first).toContain('The other 11 months are fully explained');
    });
    it('the yellow card leads to the open item itself, which stands open', () => {
        const html = page('reconciliation'), id = /href="#(open-[a-z]+)"/.exec(html)?.[1];
        expect(id).toBe('open-unidentified'); expect(html).toMatch(new RegExp(`<details id="${id}"[^>]*\\sopen=""`));
    });
    it('Reconciliation says on the closed statement how it stands', () => { expect(atFirst(page('reconciliation'))).toMatch(/Bank reconciliation statement \(proposed\) 12 months, every difference explained/); });
    it('Forecasting and Analytics open on their figures and one chart, and name the result on every closed line', () => {
        const forecast = atFirst(page('forecasting')), analytics = atFirst(page('analytics'));
        for (const said of ['Cash balance, and where it is heading', 'Month by month', 'What the plan assumes', 'How well this has worked']) expect(forecast).toContain(said);
        expect(forecast).not.toContain('WAPE'); expect(forecast.split(' ').length).toBeLessThan(420);
        for (const said of ['Where cash went', 'Operating cash, month by month', 'Statement of cash flows', 'MYR 193,902.90', 'Key cash ratios', 'Largest counterparties']) expect(analytics).toContain(said);
        expect(analytics.split(' ').length).toBeLessThan(420);
    });
});

describe('where the figures come from, for Admins', () => {
    const source = readFileSync('components/demo/shared.tsx', 'utf8'), strip = source.slice(source.indexOf('export function SourceStrip'), source.indexOf('/** The one empty state'));
    it('is one line on a phone that opens, so it does not push what needs a person off the first screen', () => {
        expect(strip).toMatch(/<details data-fold=""[^>]*sm:hidden/); expect(strip).toMatch(/<summary[^>]*min-h-11/); expect(strip).toMatch(/max-sm:hidden/);
    });
});

describe('the matching suggestions', () => {
    it.each([['error', 'alert', 'Suggestions could not be loaded.'], ['generating', 'status', 'Generating GPT suggestions...']] as const)('announce %s to a screen reader, outside the line that opens', (status, role, said) => {
        const html = renderToStaticMarkup(createElement(GPTSuggestionsView, { state: { status } })), outside = html.replace(/<details[\s\S]*<\/details>/, '');
        expect(outside).toMatch(new RegExp(`<p role="${role}"[^>]*>${said.replace(/[.]/g, '\\.')}`)); expect(html.replace(outside, '')).not.toMatch(/<summary[\s\S]*role="(alert|status)"[\s\S]*<\/summary>/);
    });
    it('while they are being made, say in sight how long that takes', () => { expect(atFirst(renderToStaticMarkup(createElement(GPTSuggestionsView, { state: { status: 'generating' } })))).toContain('AI matching may take around 90 seconds. Please wait'); });
    it('explain how to read a suggestion before the first one, where a person decides', () => {
        const html = words(renderToStaticMarkup(createElement(GPTSuggestionsView, { state: { status: 'ready', data: { version: 'gpt-finance-view/1', batchId: 'b', runs: [] } as never } })));
        for (const notice of ['VERIFIED:', 'NEEDS REVIEW:', 'NO SUGGESTION:', 'IMPORTANT:']) { expect(html.indexOf(notice), notice).toBeGreaterThan(-1); expect(html.indexOf(notice), notice).toBeLessThan(html.indexOf('Suggested Matches')); }
    });
    it.each(['loading', 'generating', 'empty', 'unavailable', 'error'] as const)('with nothing to decide (%s) are one line that says so', status => {
        // What is on screen: the message before it is only for a screen reader.
        const all = renderToStaticMarkup(createElement(GPTSuggestionsView, { state: { status } })), html = all.slice(all.indexOf('<details')); expect(all.slice(0, all.indexOf('<details'))).toMatch(/^<p [^>]*class="sr-only"[^>]*>[^<]+<\/p>$/);
        expect(atFirst(html)).toMatch(/^GPT Matching Suggestions /); expect(atFirst(html)).not.toContain('NEEDS REVIEW'); expect(words(html)).toContain('NEEDS REVIEW');
    });
});
