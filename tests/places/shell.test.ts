import { describe, expect, it, vi } from 'vitest';
import { createElement, type ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';

const here = vi.hoisted(() => ({ path: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => here.path, useRouter: () => ({ push: () => undefined }) }));
const { Company, PhoneTabs, PlaceNav, PlaceTabs } = await import('../../components/places');
const { AppShell } = await import('../../components/app-shell');
const { finKey } = await import('../../components/fin/fin');
const { AccountPanel } = await import('../../components/workspace/account-menu');
const { WorkspaceContext } = await import('../../components/workspace/context');
type Role = 'FINANCE' | 'ADMIN' | 'SUPERADMIN';
type Flags = Omit<Parameters<typeof AppShell>[0], 'children'>;

const none = { anomalies: 0, reconciliation: 0, documents: 0, rows: 0 }, some = { anomalies: 1, reconciliation: 3, documents: 0, rows: 0 };
const at = (path: string, child: ReactNode) => { here.path = path; return renderToStaticMarkup(child); };
/** Every link as [address, what a screen reader says, aria-current]. */
const links = (html: string) => [...html.matchAll(/<a ([^>]*)>(.*?)<\/a>/g)].map(([, tag, inside]) => [/href="([^"]*)"/.exec(tag)![1],
    inside.replace(/<svg.*?<\/svg>/g, '').replace(/<span aria-hidden="true"[^>]*>[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '').trim(), /aria-current="([^"]*)"/.exec(tag)?.[1] ?? null]);

describe.each([['the top bar', PlaceNav], ['the phone tabs', PhoneTabs]] as const)('the places in %s', (_, Nav) => {
    it('are five links, each to the first page of its place', () => {
        expect(links(at('/', createElement(Nav, { workspace: true, counts: none })))).toEqual([['/', 'Today', 'page'], ['/data', 'Documents', null], ['/reconciliation', 'Books', null], ['/forecasting', 'Outlook', null], ['/reports', 'Reports', null]]);
    });
    it('mark the place a person is in, also on its other pages, and none outside the five', () => {
        const current = (path: string) => links(at(path, createElement(Nav, { workspace: true, counts: none }))).filter(l => l[2]).map(l => [l[1], l[2]]);
        expect([current('/reconciliation'), current('/transactions'), current('/history'), current('/team')]).toEqual([[['Books', 'page']], [['Books', 'true']], [['Reports', 'true']], []]);
    });
    it('say how many things in a place need a person', () => {
        expect(links(at('/', createElement(Nav, { workspace: true, counts: some }))).map(l => l[1])).toEqual(['Today', 'Documents', 'Books, 3 need you', 'Outlook, 1 needs you', 'Reports']);
    });
});

describe('the pages inside a place', () => {
    const tabs = (path: string, workspace = true, counts = none) => links(at(path, createElement(PlaceTabs, { workspace, counts })));
    it('are a row of links where a place has more than one', () => {
        expect(tabs('/transactions')).toEqual([['/reconciliation', 'Reconciliation', null], ['/transactions', 'Transactions', 'page']]);
        expect(tabs('/forecasting', true, some)).toEqual([['/forecasting', 'Forecasting', 'page'], ['/analytics', 'Analytics', null], ['/anomalies', 'Anomalies, 1 needs you', null]]);
        expect(tabs('/history').map(l => l[1])).toEqual(['Reports', 'History']); expect(tabs('/data').map(l => l[1])).toEqual(['Documents', 'Inbox', 'Use cases']);
    });
    it('make room on a computer while a story is told, and stay on a phone', () => {
        const row = (path: string) => /<nav aria-label="Documents" class="([^"]*)"/.exec(at(path, createElement(PlaceTabs, { workspace: true, counts: none })))![1];
        expect(row('/cases/paid-twice')).toMatch(/\blg:hidden\b/); for (const path of ['/cases', '/data', '/inbox']) expect(row(path), path).not.toMatch(/lg:hidden/); expect(tabs('/cases/paid-twice').map(l => l[1])).toEqual(['Documents', 'Inbox', 'Use cases']);
    });
    it('are not shown for a place with one page, or outside the places', () => {
        for (const path of ['/', '/chatbot', '/team']) expect(at(path, createElement(PlaceTabs, { workspace: true, counts: some })), path).toBe('');
        expect(tabs('/reports', false)).toEqual([]); expect(tabs('/data', false)).toEqual([]);
    });
});

describe('the company in the top bar', () => {
    const scope = { businessName: 'Example Furniture', currency: 'MYR', months: Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`) };
    it('names the business, the period as a person says it and the currency', () => {
        const html = at('/', createElement(Company, { scope, runs: false }));
        expect(html).toContain('>Example Furniture<'); expect(html.replace(/<!-- -->/g, '')).toContain('>2025, MYR<'); expect(links(html)).toEqual([]);
    });
    it('leads to the saved runs where there are any, and is not there before something is processed', () => {
        expect(links(at('/', createElement(Company, { scope, runs: true })))).toEqual([['/history', 'Example Furniture2025, MYR. Open another run', null]]);
        expect(at('/', createElement(Company, { scope: null, runs: true }))).toBe('');
    });
});

describe('the account menu', () => {
    const session = (role: Role) => ({ email: 'pat.lee@saic-test.invalid', role, organization: { name: 'SAIC' }, processing: { paused: false, reason: null, since: null }, ai: { enabled: true } });
    const panel = (role: Role | null, viewRole: Role | null = role, props: Parameters<typeof AccountPanel>[0] = {}) => {
        const value = { enabled: role !== null, loading: false, session: role ? session(role) : null, viewRole, setViewAs: () => undefined, ended: false, refresh: async () => null, signOut: async () => undefined };
        return at('/', createElement(WorkspaceContext.Provider, { value }, createElement(AccountPanel, props)));
    };
    it('holds the pages that left the menu, by the role being viewed', () => {
        const pages = (html: string) => links(html).map(l => l[0]);
        expect(pages(panel('FINANCE'))).toEqual(['/help', '/fin', '/account']);
        expect(pages(panel('ADMIN'))).toEqual(['/help', '/fin', '/team', '/operations', '/log', '/account']);
        expect(pages(panel('SUPERADMIN'))).toEqual(['/help', '/fin', '/team', '/operations', '/log', '/account']);
        expect(pages(panel('ADMIN', 'FINANCE'))).toEqual(['/help', '/fin', '/account']);
    });
    it('without sign-in still holds the theme, the local pages and what this copy of FinGence is', () => {
        const html = panel(null, null, { administration: true, management: true, about: ['Synthetic demo', 'No sign-in · browser only', 'Use fictional data only'] });
        expect(links(html).map(l => l[0])).toEqual(['/help', '/admin', '/management']);
        expect(html).toContain('aria-label="Colour theme"');
        expect(html).toContain('Use fictional data only');
        expect(html).not.toContain('Sign out');
    });
});

describe('the shell', () => {
    const shell = (path: string, flags: Flags = {}) => at(path, createElement(AppShell, { ...flags, children: createElement('p', null, 'The page') } as Parameters<typeof AppShell>[0]));
    it('has no sidebar, and one way to Fin on every page but its own', () => {
        const html = shell('/', { syntheticDemo: true });
        expect(html).not.toContain('sidebar');
        expect(html.match(/id="ask-fin"/g)).toHaveLength(1);
        expect(shell('/chatbot', { syntheticDemo: true })).not.toContain('id="ask-fin"');
    });
    it('links to the question page where Fin itself is not running, and nowhere else', () => {
        expect(links(shell('/', { localReconciliation: true })).filter(l => l[0] === '/chatbot')).toEqual([['/chatbot', 'Ask Fin', null]]);
        expect(shell('/')).not.toContain('/chatbot');
    });
    // Where files are chosen and on the public page it stays: tests/demo/notices.test.ts.
    it('does not repeat the warning about confidential documents on pages that take none', () => {
        for (const path of ['/', '/transactions', '/reports']) expect(shell(path, { syntheticDemo: true }), path).not.toContain('confidential');
    });
    it('has no example pages left to warn about', () => {
        for (const path of ['/forecasting', '/transactions', '/anomalies', '/reports']) expect(shell(path), path).not.toContain('Illustrative prototype page.');
    });
    it('leaves signing in on its own page, without the menu', () => {
        for (const path of ['/sign-in', '/join', '/reset-password']) {
            const html = shell(path, { workspace: true });
            expect(html, path).toContain('The page');
            expect(html, path).not.toContain('aria-label="Places"');
        }
    });
});

describe("Fin's keys", () => {
    const k = { key: 'k', metaKey: false, ctrlKey: true }, esc = { key: 'Escape', metaKey: false, ctrlKey: false };
    it('open and close Fin with Ctrl or ⌘ K where Fin can open beside the page', () => {
        expect(finKey(k, { panel: true, focusOutside: true })).toBe('toggle');
        expect(finKey({ key: 'K', metaKey: true, ctrlKey: false }, { panel: true, focusOutside: false })).toBe('toggle');
    });
    it('do nothing where this server has no Fin beside the page, so nothing is held back for a panel that is not there', () => {
        expect(finKey(k, { panel: false, focusOutside: true })).toBeNull();
        expect(finKey(esc, { panel: false, focusOutside: false })).toBeNull();
    });
    it('close Fin with Escape, unless it was meant for something else on the page', () => {
        expect(finKey(esc, { panel: true, focusOutside: false })).toBe('close');
        expect(finKey(esc, { panel: true, focusOutside: true })).toBeNull();
        expect(finKey({ key: 'j', metaKey: false, ctrlKey: true }, { panel: true, focusOutside: false })).toBeNull();
    });
});

/** Overlays the browser draws itself (Chrome's Modern Web Guidance: popover, dialog, top-layer animation). */
describe('the account menu and Fin as the browser\'s own overlays', () => {
    const shell = (path: string, flags: Flags = {}) => at(path, createElement(AppShell, { ...flags, children: createElement('p', null, 'The page') } as Parameters<typeof AppShell>[0]));
    const source = (f: string) => readFileSync(f, 'utf8').replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, '');
    it('opens the account menu as a popover, so the browser closes it on Esc or a tap elsewhere and returns focus', () => {
        const html = shell('/', { syntheticDemo: true });
        const panel = /<div [^>]*popover="auto"[^>]*>/.exec(html)?.[0] ?? '', id = /id="([^"]+)"/.exec(panel)?.[1];
        expect(id).toBeTruthy();
        expect(html).toMatch(new RegExp(`<button [^>]*popovertarget="${id}"`, 'i'));
        expect(source('components/workspace/account-menu.tsx')).not.toMatch(/pointerdown|addEventListener\(\s*['"]keydown/);
    });
    it('shows Fin in a dialog: over the whole page on a phone, beside it on a wide screen', () => {
        const fin = source('components/fin/fin.tsx');
        expect(fin).toMatch(/<dialog\b/);
        expect(fin).toMatch(/\.showModal\(\)/);
        expect(fin).toMatch(/\.show\(\)/);
        expect(fin).not.toMatch(/role="dialog"|aria-modal/);
    });
    it('leaves keeping the page out of reach to the dialog, not to inert set by hand', () => {
        expect(source('components/app-shell.tsx')).not.toMatch(/inert=\{fin\.covers\}/);
    });
    it('animates the menu in and out in CSS, briefly, and not at all for people who ask for less motion', () => {
        const css = readFileSync('app/globals.css', 'utf8');
        expect(css).toMatch(/@starting-style/);
        expect(css).toMatch(/\[popover\][^{]*\{[^}]*transition:[^;]*overlay[^;]*allow-discrete/);
        expect(css).toMatch(/\[popover\][^{]*\{[^}]*transition:[^;]*display/);
    });
    it('styles only its own popover: a password manager adds one too, and closes it when the page makes it see-through', () => {
        // Apple's iCloud Passwords extension checks its list's opacity all the time and takes it away below 1, even during a fade.
        const css = readFileSync('app/globals.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        const selectors = [...css.matchAll(/([^{};]+)\{/g)].flatMap(m => m[1].split(',')).map(x => x.trim()).filter(x => /\[popover|:popover-open/.test(x));
        expect(selectors.length).toBeGreaterThan(0);
        expect(selectors.filter(x => !x.startsWith('.account-pop'))).toEqual([]);
    });
    it('keeps Fin off a printed page even while it is open', () => {
        // `open:flex` is more specific than `print:hidden`, so the hiding rule lives outside the layers, where it wins.
        const css = readFileSync('app/globals.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        const print = /@media print\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
        expect(print).toMatch(/dialog\[data-fin\][^{]*\{[^}]*display:\s*none/);
        const at = css.indexOf('@media print'), before = css.slice(0, at);
        expect(before.split('{').length - before.split('}').length, 'the print rule is inside a layer').toBe(0);
    });
});

