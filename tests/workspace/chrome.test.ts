import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';

vi.mock('next/navigation', () => ({ usePathname: () => '/data', useRouter: () => ({ push: () => undefined }) }));
const { WorkspaceContext } = await import('../../components/workspace/context');
const { SourceStrip } = await import('../../components/demo/shared');
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoBanner } = await import('../../components/demo/banner');
const { default: DemoDataWorkspace } = await import('../../components/demo/data-workspace');
const { AccountMenu } = await import('../../components/workspace/account-menu');
const { AuthLayout, SignIn } = await import('../../components/workspace/access');
type Role = 'FINANCE' | 'ADMIN' | 'SUPERADMIN';

const doc = (name: string): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(join('public/demo', name))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const session = (role: Role) => ({ email: 'pat.lee@saic-test.invalid', role, organization: { name: 'SAIC' }, processing: { paused: false, reason: null, since: null }, ai: { enabled: true } });
/** Renders as a signed-in person, optionally viewing as a lower role. */
function as(role: Role | null, child: ReactNode, viewRole: Role | null = role) {
    const value = { enabled: role !== null, loading: false, session: role ? session(role) : null, viewRole, setViewAs: () => undefined, ended: false, refresh: async () => null, signOut: async () => undefined };
    const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
    return renderToStaticMarkup(createElement(WorkspaceContext.Provider, { value }, createElement(Provider, { enabled: true }, child))).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
}

describe('before anything is processed', async () => {
    const { DemoGate } = await import('../../components/demo/gate');
    const { DemoContext } = await import('../../components/demo/context');
    const empty = { enabled: true, status: 'empty', context: null, savedRun: null, clear: () => undefined, liveStages: [], inputs: [], ai: null, aiWait: null, serverState: null };
    /** The page as it stands once the browser has found no stored run. */
    const idle = (role: Role | null, child: ReactNode, ai = true) => {
        const s = role ? session(role) : null, value = { enabled: role !== null, loading: false, session: s && { ...s, ai: { enabled: ai } }, viewRole: role, setViewAs: () => undefined, ended: false, refresh: async () => null, signOut: async () => undefined };
        return renderToStaticMarkup(createElement(WorkspaceContext.Provider, { value }, createElement(DemoContext.Provider, { value: empty as never }, child))).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    };
    const gate = (view: 'today' | 'reports') => createElement(DemoGate, { view });
    it('does not say where figures are computed: the live site processes on the server', () => {
        for (const role of ['FINANCE', 'SUPERADMIN', null] as const) {
            // Signed in, Today first looks for what the team already did, and shows these words only when there is nothing.
            expect(idle(role, gate('today'))).toContain(role ? 'Looking at the team’s work' : 'This page then shows the checked results.');
            expect(idle(role, gate('reports'))).toContain('This page then shows the checked results.');
            expect(idle(role, gate('today'))).not.toContain('computed in your browser');
        }
    });
    it('offers nobody example figures, signed in or not', () => {
        for (const view of ['today', 'reports'] as const) for (const role of ['FINANCE', 'SUPERADMIN', null] as const) expect(idle(role, gate(view))).not.toMatch(/illustrative|sample figures/i);
    });
    it('in a local mode that has no such page, says so and points to Documents', () => {
        const html = renderToStaticMarkup(createElement(DemoContext.Provider, { value: { ...empty, enabled: false } as never }, gate('reports')));
        expect(html).toContain('Reports is not part of this local mode'); expect(html).toContain('href="/data"');
    });
    // The row over every page said the company, the method and that the AI is off. The company is in the account menu, the method in "Processing details" and under the files (2 January 2027).
    it('has no row over the title, and says that the AI is off where it decides which files are worth choosing', () => {
        for (const role of ['FINANCE', 'ADMIN', null] as const) expect(idle(role, createElement(DemoBanner), false).trim(), `${role}`).toBe('');
        const page = createElement(DemoDataWorkspace), off = 'AI is off. PDFs, scans and unfamiliar layouts will be set aside.';
        for (const role of ['FINANCE', 'ADMIN'] as const) { const said = idle(role, page, false); expect(said.replace(/ +/g, ' '), role).toContain(off); expect(said.indexOf('AI is off')).toBeLessThan(said.indexOf('Choose files')); expect(idle(role, page)).not.toContain('AI is off'); }
        expect(idle(null, page)).toContain('Fixed rules, not live AI');
    });
});

/** The banner as it stands over a run that is open. */
describe('the row over the title of an open run', async () => {
    const { DemoContext } = await import('../../components/demo/context'), context = await processDocuments([doc('demo-bank-statement-2026-03.csv'), doc('demo-general-ledger-2026-03.csv')]);
    it.each(['ADMIN', 'FINANCE', null] as const)('is not there for %s: how the run was made stands at the foot', role => {
        const value = { enabled: role !== null, loading: false, session: role ? session(role) : null, viewRole: role, setViewAs: () => undefined, ended: false, refresh: async () => null, signOut: async () => undefined };
        expect(renderToStaticMarkup(createElement(WorkspaceContext.Provider, { value }, createElement(DemoContext.Provider, { value: { enabled: true, status: 'ready', context, savedRun: null, clear: () => undefined } as never }, createElement(DemoBanner)))).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).toBe('');
    });
});

describe('page chrome by role', async () => {
    const context: ProcessingContext = await processDocuments([doc('demo-bank-statement-2026-03.csv'), doc('demo-general-ledger-2026-03.csv')]);
    const fingerprint = context.documents[0].sha256.slice(0, 12);

    it('a Finance user gets no source strip: the status chips already name the business and period', () => {
        expect(as('FINANCE', createElement(SourceStrip, { context })).trim()).toBe('');
    });
    it('Admins, Superadmins and deployments without sign-in see them', () => {
        for (const role of ['ADMIN', 'SUPERADMIN', null] as const) {
            const text = as(role, createElement(SourceStrip, { context }));
            expect(text).toContain(context.processingId);
            expect(text).toContain(fingerprint);
            // How the figures were made stands here, once, and no longer in the row above the title.
            expect(text).toMatch(/Sample documents, rule-based processing/);
        }
    });
    it('the report lists its sources by name, with fingerprints for Admins only', async () => {
        const { DemoModule, isReady } = await import('../../components/demo/modules');
        if (!isReady(context)) throw Error('sample did not process');
        const report = (role: Role) => as(role, createElement(DemoModule, { view: 'reports', context }));
        expect(report('FINANCE')).toContain('demo-bank-statement-2026-03.csv');
        expect(report('FINANCE')).not.toContain('SHA-256');
        expect(report('ADMIN')).toContain(`SHA-256 ${context.documents[0].sha256}`);
    });
    it('an Admin viewing as a Finance user sees what a Finance user sees', () => {
        expect(as('ADMIN', createElement(SourceStrip, { context }), 'FINANCE')).not.toContain(context.processingId);
    });
    it('signed in, there is no banner with nothing to act on, and Data names the test version', () => {
        // Farish (15 Nov): for a Finance user the chips are noise, so with nothing to act on there is no banner at all. Since 2 January 2027 for nobody.
        expect(as('ADMIN', createElement(DemoBanner)).trim()).toBe(''); expect(as('ADMIN', createElement(AccountMenu))).toContain('SAIC');
        expect(as('FINANCE', createElement(DemoBanner)).trim()).toBe('');
        expect(as('ADMIN', createElement(DemoBanner), 'FINANCE').trim()).toBe('');
        const data = as('FINANCE', createElement(DemoDataWorkspace));
        expect(data).toContain('Test version for SAIC: use the sample documents or test files, not confidential records.');
        expect(data).not.toMatch(/Public prototype|Synthetic sample/);
    });
    it('while a signed-in session is still loading, nothing claims a public demo (UAT finding, 19 Nov)', () => {
        const value = { enabled: true, loading: true, session: null, viewRole: null, setViewAs: () => undefined, ended: false, refresh: async () => null, signOut: async () => undefined };
        const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
        const render = (child: ReactNode) => renderToStaticMarkup(createElement(WorkspaceContext.Provider, { value }, createElement(Provider, { enabled: true }, child))).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
        expect(render(createElement(DemoBanner)).trim()).toBe('');
        const data = render(createElement(DemoDataWorkspace));
        expect(data).toContain('Test version: use the sample documents or test files, not confidential records.');
        expect(data).not.toMatch(/Public prototype|public demo/i);
    });
    it('the account menu shows who is signed in and opens on demand', () => {
        const menu = as('ADMIN', createElement(AccountMenu));
        expect(menu).toContain('pat.lee@saic-test.invalid');
        expect(menu).toContain('Admin · SAIC');
        expect(menu).not.toContain('Sign out');
        expect(as('ADMIN', createElement(AccountMenu), 'FINANCE')).toContain('Viewing as Finance user');
        expect(as(null, createElement(AccountMenu))).toBe('');
    });
    it('on a phone the band of the sign-in page stays at the top, and never over the box that takes the focus', () => {
        const page = renderToStaticMarkup(createElement(AuthLayout, null, 'form')).replaceAll('&amp;', '&');
        expect(page).toMatch(/<div class="[^"]*\bsticky top-0 [^"]*\blg:hidden/); expect(page).toContain('max-lg:[&_:is(input,button,a)]:scroll-mt-32');
    });
    it('the sign-in page is branded and makes no claim the system cannot keep', () => {
        const page = as(null, createElement(AuthLayout, null, createElement(SignIn)));
        expect(page).toContain('FinGence');
        expect(page).toContain('For SAIC users · by invitation only');
        expect(page).toContain('It never supplies an amount.');
        expect(page).toContain('I have a code');
    });
});
