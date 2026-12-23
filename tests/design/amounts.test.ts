import { readFileSync } from 'node:fs';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const doc = (name: string): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(`public/demo/full-year/${name}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const WHOLE = /<span class="whitespace-nowrap tabular-nums">MYR [\d,]+\.\d{2}<\/span>/;

// On a phone a currency must not part from its figure where the figure is what the line is for.
describe('amounts that stay on one line', () => {
    let c: ProcessingContext;
    beforeAll(async () => { c = await processDocuments(['demo-bank-statement-2025-fy-myr.csv', 'demo-general-ledger-2025-fy-myr.csv', 'demo-bank-history-2024-01-to-2025-12-myr.csv'].map(doc)); });
    const page = (view: 'analytics' | 'reconciliation') => {
        if (!isReady(c)) throw Error('sample did not process');
        return renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoModule, { view, context: c })));
    };

    it('both movements of the reconciliation statement, on each side', () => {
        const html = page('reconciliation');
        for (const label of [/<span>Movement for [^<]+<\/span>/g, /<span>Adjusted movement<\/span>/g]) {
            const rows = [...html.matchAll(label)];
            expect(rows.length).toBeGreaterThanOrEqual(2);
            for (const m of rows) expect(html.slice(m.index + m[0].length)).toMatch(new RegExp(`^${WHOLE.source}`));
        }
    });

    it('both years of a category in "What changed"', () => {
        const html = page('analytics'), list = html.slice(html.indexOf('What changed against 2024'));
        expect(list).toMatch(new RegExp(`(Received|Paid) ${WHOLE.source}, against ${WHOLE.source}`));
    });
});
