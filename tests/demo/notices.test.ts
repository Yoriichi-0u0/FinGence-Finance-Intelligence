import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';

vi.mock('next/navigation', () => ({ usePathname: () => '/data' }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoBanner } = await import('../../components/demo/banner');
const { default: DemoDataWorkspace } = await import('../../components/demo/data-workspace');
const { usesOwnDocuments } = await import('../../components/demo/shared');
const { atFirst } = await import('./at-first');

const BANK = 'demo-bank-statement-2026-03.csv', LEDGER = 'demo-general-ledger-2026-03.csv';
const doc = (name: string, provenance: DocumentInput['provenance']): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(join('public/demo', name))), provenance });
// children are passed positionally, as the app does with JSX.
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const page = (child: ReactNode) => renderToStaticMarkup(createElement(Provider, { enabled: true }, child)).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('public demo notices', () => {
    it('warns against confidential documents and explains local processing and sessionStorage on Data', () => {
        const text = page(createElement(DemoDataWorkspace));
        expect(text).toContain('Public prototype: do not submit confidential or real financial documents.');
        expect(text).toContain('The built-in sample documents are fictional.');
        expect(text).toContain('processed locally in this browser and are not uploaded to a server');
        expect(text).toContain("kept temporarily in this tab's sessionStorage");
        expect(text).toContain('This is not live AI inference.');
        expect(text).not.toMatch(/fictional data(?! only)/i);
    });
    it('links to a step only when that part of the page is there', () => {
        const html = renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoDataWorkspace)));
        const links = [...html.matchAll(/href="#([a-z-]+)"/g)].map(m => m[1]);
        expect(links).toContain('choose');
        for (const id of links) expect(html, id).toContain(`id="${id}"`);
        // The three steps are still named, so a person sees what comes next.
        expect(page(createElement(DemoDataWorkspace))).toMatch(/Choose.*Process.*See results/);
    });
    // It stood on every page, also where nobody can hand in a document (taken off on 2 January 2027). It counts before the choice, so its place is held here.
    it('has the warning in sight before the files are chosen, outside anything that opens, and nothing on the other pages', () => {
        const html = renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoDataWorkspace))), at = html.indexOf('do not submit confidential or real financial documents');
        expect(at).toBeGreaterThan(-1); expect(at).toBeLessThan(html.indexOf('type="file"')); expect(atFirst(html)).toContain('do not submit confidential or real financial documents');
        expect(page(createElement(DemoBanner)).trim()).toBe('');
    });
    it('has it on the public page too, beside the way in', () => {
        const source = readFileSync('components/showcase/welcome.tsx', 'utf8'); expect(source).toMatch(/use test files only, never confidential or real financial documents\.<\/p>\s*<a href=\{way\.href\}/);
    });
    it('distinguishes the built-in samples from the visitor’s own files without changing the processing', async () => {
        const sample = await processDocuments([doc(BANK, 'PUBLIC_SYNTHETIC_SAMPLE'), doc(LEDGER, 'PUBLIC_SYNTHETIC_SAMPLE')]);
        const own = await processDocuments([doc(BANK, 'USER_SUPPLIED'), doc(LEDGER, 'PUBLIC_SYNTHETIC_SAMPLE')]);
        expect(usesOwnDocuments(sample)).toBe(false);
        expect(usesOwnDocuments(own)).toBe(true);
        expect(own.processingId).toBe(sample.processingId);
        expect(own.outputs.reconciliation!.cashMovement.signedDifference).toBe('-2692.92');
        const limitations = sample.outputs.report!.limitations.join(' ');
        expect(limitations).toContain('sessionStorage');
        expect(limitations).not.toMatch(/persisted/);
    });
});
