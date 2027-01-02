import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { run, SAMPLES } from '../today/samples';
import { atFirst } from './at-first';

/**
 * How many words a page has before anything is opened, in the full year. The owner, 2 January 2027, on wordy interfaces: every word has to tell something new, and a
 * thing is said once. Each limit is what the page had that day and a little room, so a new sentence has to take the place of an old one. Counted are also the words
 * that only a screen reader or paper gets, and not the rows of a table, nor the list a phone has in its place, because those are the person's own records.
 */
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }), useSearchParams: () => new URLSearchParams() }));
const { DemoProcessingProvider, DemoContext } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const { default: Documents } = await import('../../components/demo/data-workspace');
const { HelpPage } = await import('../../components/help/help');
const { Welcome } = await import('../../components/showcase/welcome');
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const count = (html: string) => atFirst(html.replace(/<svg role="img".*?<\/svg>/gs, '').replace(/<tbody.*?<\/tbody>/gs, '').replace(/<ul aria-label="(?:Bank statement records|Every unusual bank record and its disposition|Equal-length previous-period comparison)".*?<\/ul>/gs, '')).split(' ').filter(w => /[\p{L}\p{N}]/u.test(w)).length;
const LIMITS = { today: 325, reconciliation: 255, transactions: 70, forecasting: 305, analytics: 215, anomalies: 90, reports: 520, ask: 90 } as const;

describe('the words in sight', () => {
    let c: ProcessingContext;
    beforeAll(async () => { c = await run(SAMPLES.year); }, 60_000);
    const page = (child: ReactNode) => renderToStaticMarkup(createElement(Provider, { enabled: true }, child));
    it.each(Object.entries(LIMITS))('of %s are at most %i', (view, most) => {
        if (!isReady(c)) throw Error('no results');
        const n = count(page(createElement(DemoModule, { view, context: c } as Parameters<typeof DemoModule>[0]))); expect(n).toBeLessThanOrEqual(most);
        // A limit far above the page holds nothing.
        expect(n).toBeGreaterThan(most * 0.8);
    });
    it('of Documents, before a file is chosen, of Help and of the public page are few enough as well', () => {
        const empty = { enabled: true, status: 'empty', context: null, savedRun: null, clear: () => undefined, liveStages: [], inputs: [], ai: null, aiWait: null, serverState: null };
        const sizes = { documents: count(renderToStaticMarkup(createElement(DemoContext.Provider, { value: empty as never }, createElement(Documents)))), help: count(page(createElement(HelpPage))), welcome: count(renderToStaticMarkup(createElement(Welcome, { signIn: true }))) };
        expect(sizes.documents).toBeLessThanOrEqual(110); expect(sizes.help).toBeLessThanOrEqual(1900); expect(sizes.welcome).toBeLessThanOrEqual(610);
    });
});
