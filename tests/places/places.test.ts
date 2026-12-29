import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIN_LINKS } from '../../lib/fin/contracts';
import { attentionCounts, needsYou } from '../../lib/demo/attention';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { menuPages, needsAt, PLACES, placeOf, placesFor } from '../../lib/places';

/** Five places, and every page that had its own line in the old menu. */
describe('the five places', () => {
    const pages = PLACES.flatMap(p => p.pages.map(x => x.href));
    it('are Today, Documents, Books, Outlook and Reports, in that order', () => {
        expect(PLACES.map(p => p.label)).toEqual(['Today', 'Documents', 'Books', 'Outlook', 'Reports']);
        expect(Object.fromEntries(PLACES.map(p => [p.label, p.pages.map(x => x.href)]))).toEqual({
            Today: ['/'], Documents: ['/data', '/inbox', '/cases'], Books: ['/reconciliation', '/transactions'],
            Outlook: ['/forecasting', '/analytics', '/anomalies'], Reports: ['/reports', '/history'],
        });
    });
    it('leave no page of the old menu without a way in', () => {
        const everything = [...pages, ...menuPages({ admin: true }).map(p => p.href)];
        for (const href of ['/', '/data', '/history', '/transactions', '/reconciliation', '/analytics', '/forecasting', '/anomalies', '/reports', '/team', '/log', '/operations']) expect(everything.filter(h => h === href), href).toHaveLength(1);
    });
    it('hold every page Fin links to, apart from its own page and the account page', () => {
        const everything = [...pages, ...menuPages({ admin: true }).map(p => p.href)];
        expect(FIN_LINKS.filter(h => !everything.includes(h))).toEqual(['/chatbot', '/account']);
    });
    it('are all known to Fin, whose words the Help page gives each of them', () => { for (const href of pages) expect(FIN_LINKS, href).toContain(href); });
    it('know where a person is, pages below a page included', () => {
        const at = (path: string) => placeOf(path)?.label ?? null;
        expect([at('/'), at('/data'), at('/data/c1'), at('/transactions'), at('/anomalies'), at('/history')]).toEqual(['Today', 'Documents', 'Documents', 'Books', 'Outlook', 'Reports']);
        expect([at('/chatbot'), at('/team'), at('/database'), at('/reports-old')]).toEqual([null, null, null, null]);
    });
    it('offer History only where runs are saved, so Reports is one page without sign-in', () => {
        const reports = (workspace: boolean) => placesFor(workspace).find(p => p.label === 'Reports')!.pages.map(p => p.label);
        expect([reports(true), reports(false)]).toEqual([['Reports', 'History'], ['Reports']]);
    });
    it('offer the Inbox and the use cases only to people who sign in, and a story belongs to Documents', () => {
        const documents = (workspace: boolean) => placesFor(workspace).find(p => p.label === 'Documents')!.pages.map(p => p.label);
        expect([documents(true), documents(false)]).toEqual([['Documents', 'Inbox', 'Use cases'], ['Documents']]); expect(placeOf('/cases/paid-twice')?.label).toBe('Documents');
    });
});

describe('the account menu', () => {
    const labels = (flags: Parameters<typeof menuPages>[0]) => menuPages(flags).map(p => p.label);
    it('gives everyone Help, and Admins the three pages they run FinGence from', () => {
        expect(labels({})).toEqual(['Help']);
        expect(labels({ admin: true })).toEqual(['Help', 'Team', 'Operations', 'Technical log']);
        // What Fin did needs a sign-in, because the list belongs to a team.
        expect(labels({ signedIn: true })).toEqual(['Help', 'What Fin did']); expect(labels({ signedIn: true, admin: true })).toEqual(['Help', 'What Fin did', 'Team', 'Operations', 'Technical log']);
    });
    it('has the two local pages only where the server enables them', () => {
        expect(labels({})).toEqual(['Help']);
        expect(labels({ administration: true, management: true })).toEqual(['Help', 'Administration', 'Management']);
    });
});

describe('the counts beside the places', () => {
    const doc = (path: string): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: new Uint8Array(readFileSync(join('public/demo', path))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
    it('add up to what Today shows as open', async () => {
        const c = await processDocuments(['demo-bank-statement-2026-q1-sgd.csv', 'demo-general-ledger-2026-q1-sgd.csv'].map(n => doc(`quarter/${n}`)));
        const counts = attentionCounts(c), records = needsYou(c).length;
        expect(records).toBeGreaterThan(0);
        expect(PLACES.flatMap(p => p.pages).reduce((n, p) => n + needsAt(p.href, counts), 0)).toBe(records + counts.documents + counts.rows);
    });
    it('sit on the page that settles them', () => {
        const counts = { anomalies: 2, reconciliation: 3, documents: 1, rows: 0 };
        expect(PLACES.flatMap(p => p.pages).map(p => [p.href, needsAt(p.href, counts)]).filter(([, n]) => n)).toEqual([['/data', 1], ['/reconciliation', 3], ['/anomalies', 2]]);
    });
});

describe('the name of a place', () => {
    it('is the same on every page as in the menu: Documents, no longer Data', () => {
        const files = [...['components', 'components/demo', 'components/workspace', 'lib/today'].flatMap(d => readdirSync(d).filter(f => /\.tsx?$/.test(f)).map(f => `${d}/${f}`)), 'lib/fin/mood.ts', 'lib/fin/contracts.ts', 'lib/server/ai/fin.ts', 'components/fin/fin.tsx', 'components/management/console.tsx'];
        expect(files.length).toBeGreaterThan(30);
        const old = files.flatMap(f => readFileSync(f, 'utf8').split('\n').flatMap((line, i) => /\b(?:[Oo]pen|[Oo]n|the|The|to|eyebrow=") ?\**Data\b(?! API)/.test(line) ? [`${f}:${i + 1}`] : []));
        expect(old).toEqual([]);
    });
});
