import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PLACES } from '../../lib/places';

const seen = vi.hoisted(() => ({ links: [] as [string, unknown][], path: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => seen.path }));
vi.mock('next/link', () => ({ default: ({ href, prefetch, children }: { href: string; prefetch?: unknown; children: ReactNode }) => { seen.links.push([href, prefetch]); return children; } }));
const { PhoneTabs, PlaceNav, PlaceTabs } = await import('../../components/places');

const none = { anomalies: 0, reconciliation: 0, documents: 0, rows: 0 };
const linksOf = (path: string, Nav: typeof PlaceNav | typeof PlaceTabs) => { seen.links = []; seen.path = path; renderToStaticMarkup(createElement(Nav, { workspace: true, counts: none })); return Object.fromEntries(seen.links); };

/**
 * Every page is made by the server for each request, because the security policy needs a fresh nonce. Next.js fetches such
 * a page ahead only when the link says so; otherwise each tap waits for the server, and the first one for it to wake up.
 */
describe('pages are fetched ahead, so a tap does not wait for the server', () => {
    it.each([['the top bar', PlaceNav], ['the phone tabs', PhoneTabs]] as const)('for the five places in %s', (_, Nav) => {
        expect(linksOf('/', Nav)).toEqual({ '/': true, '/data': true, '/reconciliation': true, '/forecasting': true, '/reports': true });
    });
    it('for the other pages of the place a person is in', () => {
        expect(linksOf('/forecasting', PlaceTabs)).toEqual({ '/forecasting': true, '/analytics': true, '/anomalies': true });
    });
    it('but not History, where the server checks the person\'s role each time', () => {
        expect(linksOf('/reports', PlaceTabs)).toEqual({ '/reports': true, '/history': undefined });
    });
    it('and no page that takes more from the server than which mode it runs in: a kept copy would show old data, or skip a check of who is asking', () => {
        const MODES = ['demo/mode', 'financial-m3/runtime', 'poc-reconciliation/runtime', 'tenant-admin-m5/flags'];
        const more = (href: string) => [...readFileSync(`app${href === '/' ? '' : href}/page.tsx`, 'utf8').matchAll(/['"][^'"]*lib\/server\/([^'"]+)['"]|(\bfetch\()/g)].map(m => m[1] ?? 'fetch').filter(x => !MODES.includes(x));
        const kept = PLACES.flatMap(p => p.pages.map(x => x.href)).filter(href => linksOf(href, PlaceNav)[href] || linksOf(href, PlaceTabs)[href]);
        expect(kept).toContain('/reports'); expect(kept.flatMap(more)).toEqual([]); expect(more('/history')).toEqual(['workspace/session', 'workspace/store']);
    });
});
