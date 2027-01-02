import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const { default: DemoDataWorkspace } = await import('../../components/demo/data-workspace');
const { WorkspaceContext } = await import('../../components/workspace/context');

const doc = (path: string): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(join('public/demo', path))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const text = (child: ReactNode) => renderToStaticMarkup(createElement(Provider, { enabled: true }, child)).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('results pages share one pattern', () => {
    it('every page names the period and currency above a short title, and uses the same figure names as Today', async () => {
        const c = await processDocuments([doc('demo-bank-statement-2026-03.csv'), doc('demo-general-ledger-2026-03.csv'), doc('demo-bank-history-2025-04-to-2026-03.csv')]);
        if (!isReady(c)) throw Error('sample did not process');
        for (const view of ['transactions', 'reconciliation', 'analytics', 'anomalies', 'forecasting', 'reports', 'ask'] as const) {
            const page = text(createElement(DemoModule, { view, context: c }));
            expect(page, view).toMatch(/^ ?March 2026 · MYR /);
            expect(page, view).not.toMatch(/Results · /);
        }
        for (const view of ['transactions', 'analytics'] as const) {
            const page = text(createElement(DemoModule, { view, context: c }));
            expect(page).toContain('Cash in');
            expect(page).not.toMatch(/Bank cash in \(credits\)|Net signed movement/);
        }
        expect(text(createElement(DemoModule, { view: 'forecasting', context: c }))).toContain('Expected net');
    });
    it('amount columns line up: right-aligned figures of equal width', async () => {
        const c = await processDocuments([doc('demo-bank-statement-2026-03.csv'), doc('demo-general-ledger-2026-03.csv')]);
        if (!isReady(c)) throw Error('sample did not process');
        const html = renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoModule, { view: 'transactions', context: c })));
        expect(html).toMatch(/<th scope="col" class="[^"]*\btext-right tabular-nums whitespace-nowrap">Signed amount<\/th>/); // the class before it also says how the column is ruled
    });
    it('Transactions says what can be searched, and has a place that reads the result aloud', async () => {
        const c = await processDocuments([doc('demo-bank-statement-2026-03.csv'), doc('demo-general-ledger-2026-03.csv')]);
        if (!isReady(c)) throw Error('sample did not process');
        const html = renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoModule, { view: 'transactions', context: c })));
        expect(html).toContain('placeholder="Name, amount, date or reference"');
        expect(html).toContain('<div role="status"></div>');
    });
    it('an empty result says what is missing and offers the one thing to do', async () => {
        const c = await processDocuments([doc('demo-bank-statement-2026-03.csv'), doc('demo-general-ledger-2026-03.csv')]);
        if (!isReady(c)) throw Error('sample did not process');
        const page = text(createElement(DemoModule, { view: 'analytics', context: c }));
        expect(page).toContain('No monthly trend yet');
        expect(page).toContain('Open Documents');
    });
});

describe('Data as three steps', () => {
    it('starts on Choose, keeps the safety line visible and the handling detail one click away', () => {
        const page = text(createElement(DemoDataWorkspace));
        expect(page).toContain('1 Choose (current) 2 Process 3 See results');
        expect(page).toContain('How your documents are handled');
        expect(page).toContain('Choose documents Step 1');
        // Since 20 December 2026 the second step appears once there is something to process, so an empty page asks one thing only.
        expect(page).not.toMatch(/Process and check|Not started|Process Financial Documents/);
        expect(page).toMatch(/Choose files .*Or try a fictional sample: One month : March 2026, MYR A quarter .*A full year/);
        expect(page).not.toContain('Identify documents and roles');
    });
});

describe('Reconciliation: saved GPT matching suggestions (#121)', () => {
    const asRole = (role: 'FINANCE' | 'ADMIN', child: ReactNode) => createElement(WorkspaceContext.Provider, { value: { enabled: true, loading: false, session: { email: 'x@example.invalid', role, organization: { name: 'SAIC' }, processing: { paused: false, reason: null, since: null }, ai: { enabled: true } }, viewRole: role, setViewAs: () => undefined, ended: false, refresh: async () => null, signOut: async () => undefined } }, child);
    it('is shown to Admins only, because it is not switched on for hosted use yet', async () => {
        const c = await processDocuments([doc('demo-bank-statement-2026-03.csv'), doc('demo-general-ledger-2026-03.csv')]);
        if (!isReady(c)) throw Error('sample did not process');
        const finance = text(asRole('FINANCE', createElement(DemoModule, { view: 'reconciliation', context: c })));
        expect(finance).toContain('Every record');
        expect(finance).not.toContain('GPT Matching Suggestions');
        // With nothing saved there is no row for anybody, so who gets one is read from the page's own rule.
        expect(text(asRole('ADMIN', createElement(DemoModule, { view: 'reconciliation', context: c })))).not.toContain('GPT Matching Suggestions');
        expect(readFileSync('components/demo/modules.tsx', 'utf8')).toContain('c.job ? <GPTSuggestions batchId={c.job.id} websiteJob /> : technical ? <GPTSuggestions batchId={c.processingId} /> : null');
    });
});
