import { readdirSync, readFileSync } from 'node:fs';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { afterEntries, monthsAgree, standing, tally } from '../../lib/reconciliation/tally';
import { run, SAMPLES } from '../today/samples';
import { atFirst, words } from './at-first';

/**
 * One number for one thing. A finance person who saw the finished pages met 615, 609 and 608 matched, 17 and 18 entries, and 11 and 12
 * months, each right in its own way, and trusted none of them. Every page asks `tally` now, and none counts for itself.
 */
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }), useSearchParams: () => new URLSearchParams() }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const { AiReport } = await import('../../components/ai-report/ai-report');
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const page = (c: ProcessingContext, view: string) => { if (!isReady(c)) throw Error('no results'); return renderToStaticMarkup(createElement(Provider, { enabled: true }, view === 'ai' ? createElement(AiReport as (p: { c: typeof c }) => ReactNode, { c }) : createElement(DemoModule, { view, context: c } as Parameters<typeof DemoModule>[0]))); };
let runs: Record<string, ProcessingContext>;
beforeAll(async () => { runs = Object.fromEntries(await Promise.all((['march', 'quarter', 'year'] as const).map(async k => [k, await run(SAMPLES[k])] as const))); });
const each = (check: (c: ProcessingContext, t: NonNullable<ReturnType<typeof tally>>, name: string) => void) => { for (const [name, c] of Object.entries(runs)) check(c, tally(c)!, name); };

describe('one number', () => {
    it('stands under the drawing on Reconciliation: on both sides, ready to enter, not at the bank yet, and what is left', () => each((c, t, name) => {
        const said = words(page(c, 'reconciliation')).replace(/\s+/g, ' ');
        expect(said, name).toContain(`${t.both} on both sides`); expect(said, name).toContain(`${t.corrected} corrected by a ready entry`); if (t.notAtBank) expect(said, name).toContain(`${t.notAtBank} not at the bank yet`);
        expect(said, name).toContain(afterEntries(t)); expect(said, name).toContain(`Ready to enter (${t.entries})`); expect(said.match(/Its entry waits: debit/g) ?? [], name).toHaveLength(t.drafts);
    }));
    it('is the same for the months on Reconciliation and in the report', () => each((c, t, name) => {
        const months = monthsAgree(t); if (!months) { expect(name).toBe('march'); return; }
        expect(atFirst(page(c, 'reconciliation')), name).toContain(`Reconciliation statement (proposed) ${months.title}`); expect(words(page(c, 'reports')).replace(/\s+/g, ' '), name).toContain(`${months.title}. ${months.detail}`);
    }));
    it('is the same in the AI report', () => each((c, t, name) => {
        const said = words(page(c, 'ai')).replace(/\s+/g, ' '); expect(said, name).toContain(`${standing(t)}.`); expect(said, name).toContain(`${t.both} of ${t.bank} bank records`); expect(said, name).not.toMatch(/exceptions|matched directly|after rules/i);
    }));
    it('leaves no word or number of the first pass in sight, and keeps every one of them where the first pass is shown', () => {
        for (const view of ['reconciliation', 'reports']) { const first = atFirst(page(runs.year, view)); expect(first, view).not.toMatch(/\bexceptions?\b/i); if (view === 'reconciliation') expect(first).not.toMatch(/\b(608|609|642|34)\b/); }
        const all = words(page(runs.year, 'reconciliation')); expect(atFirst(page(runs.year, 'reconciliation'))).toContain('Every record First pass, month by month');
        for (const [label, n] of [['Exact match', 608], ['Bank only', 25], ['Ledger only', 9]] as const) expect(all.replace(/\s+/g, ' ')).toContain(`${label} ${n}`); expect(all).toContain('Not matched in the first pass');
    });
    it('names the first pass where the evidence of the report and the steps on Documents show what a stage counted', () => {
        for (const name of ['march', 'quarter', 'year']) for (const view of ['reports']) { const said = words(page(runs[name], view)); expect(said, name).toMatch(/First pass, month by month: [^.]*outcomes matched automatically/); expect(said.replace(/First pass, month by month: [^.]*?outcomes matched automatically/g, ''), name).not.toContain('outcomes matched automatically'); }
        // Every place in the pages that prints a stage's own words goes through the one function that names them.
        for (const f of ['demo/data-workspace.tsx', 'demo/modules.tsx']) expect(readFileSync(`components/${f}`, 'utf8'), f).not.toMatch(/\bstage\.summary\b/);
    });
    it('and never beside what the rules did afterwards, whose 18 entries are 17 for a reader', () => {
        for (const view of ['reports']) expect(words(page(runs.year, view)).replace(/\s+/g, ' ')).not.toMatch(/exceptions resolved|18 correcting entries prepared/);
    });
    it('comes from one place: no page counts for itself', () => {
        const files = readdirSync('components', { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f) && !/^(poc-|ingestion|ai-ingestion|financial-m3)/.test(f));
        expect(files.filter(f => /counts\.MATCH_|reconciliation\.results\.length|r\.results\.length|\b(withEntries|settledDifferences|waitingEntries)\b|totals\.transactions|totals\.resolutions\.(UNEXPLAINED|TIMING_OPEN)/.test(readFileSync(`components/${f}`, 'utf8')))).toEqual([]);
    });
});

describe('what needs a person on these pages', () => {
    it('is marked in the report as everywhere else, and nothing else is', () => each((c, _t, name) => {
        // The same records stand in a table and, on a phone, in a list instead of it. Each of the two has every mark once.
        const html = page(c, 'reports'), list = /<ul aria-label="Every unusual bank record and its disposition".*?<\/ul>/s, marked = (part: string) => part.match(/<span [^>]*data-needs-mark[^>]*>/g) ?? [], flagged = c.outputs.anomalyResolution!.items.filter(i => i.resolution === 'FLAGGED').length;
        for (const marks of [marked(html.replace(list, '')), marked(html.match(list)?.[0] ?? '')]) { expect(marks, name).toHaveLength(flagged); for (const m of marks) expect(m).toContain('bg-[var(--need)]'); }
    }));
    it('is not said to need no approval: that is only about what FinGence did', () => {
        const open = words(page(runs.year, 'reconciliation')), calm = words(page(runs.march, 'reconciliation'));
        for (const t of [open, calm]) { expect(t).not.toMatch(/no approval|nothing to approve/); expect(t).toContain('Rules and checks'); }
    });
});
