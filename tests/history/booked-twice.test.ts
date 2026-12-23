import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, useContext, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TeamRun } from '../../lib/history/team';

/** The warning beside prepared entries, on both pages a person can book them from. The team's list is given, not fetched. */
let runs: TeamRun[] = [];
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
vi.mock('@/components/workspace/team-runs', async original => ({
    ...await original<typeof import('../../components/workspace/team-runs')>(),
    useTeamRuns: () => ({ signedIn: true, data: { runs, usage: { filesBytes: 0, rowsBytes: 0, runs: runs.length, filesCap: 1, rowsCap: 1 } }, error: null, reload: async () => undefined }),
}));
const { DemoContext, DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const { processDocuments } = await import('../../lib/demo/pipeline');
const { sha256Hex } = await import('../../lib/history/saved-run');

type Doc = import('../../lib/demo/pipeline').DocumentInput;
type Context = import('../../lib/demo/pipeline').ProcessingContext;
const SIDES = { bank: ['demo-bank-statement-2025-fy-myr.csv', 'ValueDate'], ledger: ['demo-general-ledger-2025-fy-myr.csv', 'PostingDate'] } as const;
function month(side: keyof typeof SIDES, m: string, keep: (row: string) => boolean = () => true): Doc {
    const [head, ...rows] = readFileSync(join('public/demo/full-year', SIDES[side][0]), 'utf8').trimEnd().split('\n'), k = head.split(',').indexOf(SIDES[side][1]);
    return { name: `${side}-${m}.csv`, provenance: 'USER_SUPPLIED', bytes: new TextEncoder().encode([head, ...rows.filter(r => r.split(',')[k].startsWith(m) && keep(r))].join('\n') + '\n') };
}
const saved = async (c: Context, docs: Doc[], at: string): Promise<TeamRun> => ({
    id: c.processingId, processingId: c.processingId, at, mine: true, by: null, businessId: c.scope!.businessId, businessName: c.scope!.businessName, currency: c.scope!.currency, period: c.scope!.period, status: c.status,
    filesKept: true, documents: await Promise.all(docs.map(async d => ({ name: d.name, sha256: await sha256Hex(d.bytes) }))),
} as unknown as TeamRun);

const page = (view: 'reports' | 'reconciliation', c: Context) => {
    if (!isReady(c)) throw Error('did not process');
    const Provider = DemoProcessingProvider as (p: { enabled: boolean }) => ReactNode;
    let value: unknown = null;
    const Read = () => { value = useContext(DemoContext); return null; };
    renderToStaticMarkup(createElement(Provider as never, { enabled: true }, createElement(Read)));
    const shown = createElement(DemoContext.Provider, { value: { ...(value as object), context: c } as never }, createElement(DemoModule, { view, context: c }));
    return renderToStaticMarkup(shown).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
};
const times = (text: string, words: string) => text.split(words).length - 1;

describe('entries that two runs prepare', () => {
    const months = ['2025-01', '2025-02', '2025-03'], pairs = months.map(m => [month('bank', m), month('ledger', m)]);
    let alone: Context[], whole: Context, list: TeamRun[];
    beforeAll(async () => {
        [whole, ...alone] = await Promise.all([processDocuments(pairs.flat()), ...pairs.map(p => processDocuments(p))]);
        list = await Promise.all([...alone.map((c, i) => saved(c, pairs[i], '2026-12-22T01:00:00.000Z')), saved(whole, pairs.flat(), '2026-12-23T01:00:00.000Z')]);
    }, 60_000);

    for (const view of ['reconciliation', 'reports'] as const) {
        it(`on ${view}: a month names the longer period, once`, () => {
            const c = alone.find(x => x.outputs.resolution!.entries.length)!;
            runs = list;
            expect(times(page(view, c), 'January to March 2025 prepares these entries too')).toBe(1);
            runs = list.slice(0, 3);
            expect(page(view, c)).not.toContain('prepares these entries too');
        });
        it(`on ${view}: the longer period names the months processed before it, once`, () => {
            expect(whole.outputs.resolution!.entries.length).toBeGreaterThan(0);
            runs = list;
            expect(times(page(view, whole), 'January 2025, February 2025 and March 2025 were processed before')).toBe(1);
        });
        it(`on ${view}: nothing is said when there is nothing to book`, () => {
            runs = list;
            const none = { ...whole, outputs: { ...whole.outputs, resolution: { ...whole.outputs.resolution!, entries: [] } } } as Context;
            expect(page(view, none)).not.toContain('processed before');
        });
    }
});
