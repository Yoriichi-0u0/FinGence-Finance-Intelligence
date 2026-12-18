import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { readShowcase, SAMPLE_FILES } from '../../lib/showcase';
import { layOut, strandsOf } from '../../lib/woven/layout';
import { sheetsOf } from '../../lib/woven/sheets';

vi.mock('server-only', () => ({}));
let path = '/welcome';
vi.mock('next/navigation', () => ({ usePathname: () => path, useRouter: () => ({ push: () => undefined }) }));
const { proxy } = await import('../../proxy');
const { Welcome } = await import('../../components/showcase/welcome');
const { AppShell } = await import('../../components/app-shell');

const read = (name: string): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(`public/demo/${name}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
const at = (p: string, cookie?: string) => proxy(new NextRequest(`http://localhost:3000${p}`, cookie ? { headers: { cookie } } : {}));
const workspaceOn = () => { vi.stubEnv('FINGENCE_WORKSPACE', '1'); vi.stubEnv('FINGENCE_INGESTION_STORE', '1'); vi.stubEnv('SUPABASE_URL', 'https://example-project.supabase.co'); vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_not_real'); };
afterEach(() => { vi.unstubAllEnvs(); path = '/welcome'; });

describe('who reaches the public page', () => {
    it('sends a visitor at the main address to it, and a signed-in person to Today as before', () => {
        workspaceOn();
        expect([at('/').status, at('/').headers.get('location')]).toEqual([307, 'http://localhost:3000/welcome']);
        expect(at('/', `fingence_session=${'a'.repeat(43)}`).headers.get('x-middleware-next')).toBe('1');
        expect(at('/welcome').headers.get('x-middleware-next')).toBe('1');
    });
    it('opens only the two fictional files it checks; every other page, file and API still needs a session', () => {
        workspaceOn();
        for (const name of SAMPLE_FILES) expect(at(`/demo/${name}`).headers.get('x-middleware-next'), name).toBe('1');
        for (const p of ['/welcome/data', '/data', '/help', '/reports', '/history', '/demo/demo-bank-history-2025-04-to-2026-03.csv', '/demo/manifest.json', '/samples/x.csv', '/demo/', '/'])
            expect(at(p).status, p).toBe(307);
        for (const p of ['/data', '/help', '/demo/manifest.json']) expect(at(p).headers.get('location'), p).toBe('http://localhost:3000/sign-in');
        expect(at('/api/processing/jobs').status).toBe(401);
    });
    it('changes nothing where nobody signs in', () => { vi.stubEnv('FINGENCE_WORKSPACE', ''); expect(at('/').headers.get('x-middleware-next')).toBe('1'); });
});

describe('what the sample check shows', async () => {
    const context = await processDocuments(SAMPLE_FILES.map(read)), s = readShowcase(context)!;
    it('is the real run: 51 on both sides, and 8 differences in the engine\'s own words', () => {
        expect([s.both, s.bankRecords, s.bookEntries, s.entries]).toEqual([51, 57, 57, 6]);
        expect(s.differences.map(d => [d.day, d.who, d.gap, d.title])).toEqual([
            ['3 Mar', 'Kuching Packaging Supply', '3.60', 'The books have the wrong amount'],
            ['5 Mar', 'Hartanah Events Catering', '2,569.94', 'The books have it twice'],
            ['7 Mar', 'Kuching Packaging Supply', '0.90', 'The books have the wrong amount'],
            ['15 Mar', 'Demo Bank Berhad', '7.35', 'The bank took a fee'],
            ['29 Mar', 'Borneo Fresh Supplies', '733.20', 'A cheque has not been cashed'],
            ['30 Mar', 'GrabFood Marketplace Payout', '1,319.77', 'The books missed a receipt'],
            ['31 Mar', 'Demo Bank Berhad', '18.50', 'The bank took a fee'],
            ['31 Mar', 'Cash deposit in transit', '2,145.60', 'A deposit is on its way'],
        ]);
        const items = context.outputs.resolution!.periods.flatMap(p => p.items);
        for (const d of s.differences) expect(items.map(i => i.summary)).toContain(d.reason);
        expect([s.differences[1].bank, s.differences[1].books]).toEqual(['5 Mar, 2,569.94', '5 Mar, 2,569.94, twice']);
        expect([s.differences[4].bank, s.differences[3].books]).toEqual(['Nothing', 'Nothing']);
    });
    it('every figure of the short report is the run\'s own', () => {
        expect(s.report).toEqual({ month: 'March 2026', currency: 'MYR', moneyIn: '68,633.32', moneyOut: '-40,401.31', bank: '28,232.01', books: '30,924.93', difference: '-2,692.92' });
        expect(context.outputs.reconciliation!.cashMovement.signedDifference).toBe('-2692.92');
    });
    it('shows nothing for a run that did not finish', async () => {
        expect(readShowcase(null)).toBeNull();
        expect(readShowcase(await processDocuments([read(SAMPLE_FILES[0])]))).toBeNull();
    });
    it('draws each side with the very threads the finished cloth has', () => {
        const l = layOut(s.woven, 900), settled = l.marks.filter(m => m.stitch.kind === 'agrees' || m.stitch.kind === 'dates');
        const lines = (strands: { thread: number; look: string; d: string }[]) => strands.flatMap(x => x.d.split('M').filter(Boolean).map(d => `${x.thread}:${x.look}:${d}`)).sort();
        expect([...lines(strandsOf(settled, -1)), ...lines(strandsOf(settled, 1))].sort()).toEqual(lines(strandsOf(settled)));
    });
    it('draws what each side holds on its own sheet, and the prepared entries only once they meet', () => {
        const l = layOut(s.woven, 900), sheets = sheetsOf(l), held = (side: -1 | 1) => l.marks.reduce((n, m) => n + m.held.filter(h => h.side === side).length, 0);
        expect([held(-1), held(1)]).toEqual([57, 57]);
        for (const part of [sheets.bank, sheets.books, sheets.replaced, sheets.prepared]) expect(part.length).toBeGreaterThan(0);
        expect(sheets.prepared.every(x => x.look === 'draft')).toBe(true);
        expect([...sheets.bank, ...sheets.books, ...sheets.replaced].some(x => x.look === 'draft')).toBe(false);
    });
});

describe('the page itself', () => {
    const page = (signIn: boolean) => renderToStaticMarkup(createElement(Welcome, { signIn }));
    it('exists, with one way in that fits the deployment', () => {
        expect(existsSync('app/welcome/page.tsx')).toBe(true);
        expect(page(true)).toContain('href="/sign-in"'); expect(page(true)).toContain('Check March');
        expect(page(false)).not.toContain('href="/sign-in"'); expect(page(false)).toContain('href="/"');
    });
    it('waits for the sample before it can be checked, so nobody misses the two sides meeting', () => {
        expect(page(true)).toMatch(/<button[^>]*disabled=""[^>]*>Check March/); expect(text(page(true))).toContain('Reading the sample…');
    });
    it('says the sample is made up, and claims nobody\'s endorsement', () => {
        const said = text(page(true));
        expect(said).toMatch(/made-up restaurant/); expect(said).toMatch(/runs in your browser and saves nothing/);
        expect(said).not.toMatch(/SAIC|Sarawak|Swinburne|trusted by|customers/i);
    });
    it('takes no document and no personal detail, and keeps its promise to save nothing', () => {
        expect(page(true)).not.toMatch(/<input|<form|<textarea/);
        for (const f of ['components/showcase/welcome.tsx', 'lib/showcase/index.ts', 'app/welcome/page.tsx']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/localStorage|sessionStorage|document\.cookie|\/api\/|withAiCall/);
    });
    it('stands alone: no app menu, assistant or session check', () => {
        const shell = renderToStaticMarkup(createElement(AppShell as (p: { workspace: boolean; syntheticDemo: boolean; children?: ReactNode }) => ReactNode, { workspace: true, syntheticDemo: true }, 'PAGE'));
        expect(shell).toBe('PAGE');
    });
});
