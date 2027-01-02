import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { createManagementReport, type ReadyReportContext } from '../../lib/reporting/management-report';
import { forVisitor, readShowcase, SAMPLE_FILES } from '../../lib/showcase';
import { layOut, strandsOf } from '../../lib/woven/layout';
import { sheetsOf } from '../../lib/woven/sheets';

vi.mock('server-only', () => ({}));
let path = '/welcome';
vi.mock('next/navigation', () => ({ usePathname: () => path, useRouter: () => ({ push: () => undefined }) }));
const { proxy } = await import('../../proxy');
const { Welcome } = await import('../../components/showcase/welcome');
const { Journey } = await import('../../components/showcase/journey');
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
    it('opens only the three fictional files it checks; every other page, file and API still needs a session', () => {
        workspaceOn();
        for (const name of SAMPLE_FILES) expect(at(`/demo/${name}`).headers.get('x-middleware-next'), name).toBe('1');
        for (const p of ['/welcome/data', '/data', '/help', '/reports', '/history', '/demo/quarter/', '/demo/unfamiliar/penyata-bank-mac-2026.csv', '/demo/manifest.json', '/samples/x.csv', '/demo/', '/'])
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
            ['31 Mar', 'Cash deposit in transit', '2,145.60', 'A deposit is not at the bank yet'],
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
    it('follows the whole path, from the files to the report, with the run\'s own results', () => {
        expect(s.files).toEqual([{ name: 'demo-bank-statement-2026-03.csv', as: 'Bank statement' }, { name: 'demo-general-ledger-2026-03.csv', as: 'Cash ledger' }, { name: 'demo-bank-history-2025-04-to-2026-03.csv', as: 'Bank history' }]);
        // The same checks and confidence the report states, so the page and the PDF never disagree.
        expect(s.read).toEqual({ bank: 57, books: 57, history: 618, months: 12, checks: { passed: 26, total: 26 }, confidence: '100%, High' });
        const pdf = JSON.stringify(createManagementReport(context as ReadyReportContext)); expect(pdf).toContain('26 of 26 figure-producing checks');
        // The page's plan and the PDF a visitor takes away give one figure for April.
        expect(pdf).toContain('35,230.80'); expect(pdf).not.toContain('35,446.45');
        expect([s.unusual.total, s.unusual.explained, s.unusual.items[0]]).toEqual([6, 5, { id: 'BANK-DEMO-0013', day: '7 Mar', who: 'Staff Payroll', amount: '9,405.37', explained: true }]);
        expect(s.spending.map(x => [x.name, x.amount, x.share])).toEqual([['Payroll', '18,548.18', 100], ['Ingredients', '15,379.61', 82], ['Rent', '4,200.00', 22], ['Packaging', '1,547.37', 8], ['Utilities', '700.30', 3]]);
        expect(s.plan).toMatchObject({ month: 'April 2026', net: '+35,230.80', range: '3,788.68' }); expect(s.plan!.line.observed).toHaveLength(12); expect(s.plan!.line.planned).toHaveLength(6);
    });
    it('answers by fixed rules, refuses what a bank statement cannot say, and names the month, not a code', () => {
        expect(s.answers.map(a => [a.question, a.answered])).toEqual([['Which transactions require review?', true], ['What is net profit?', false], ['How much cash movement was recorded?', true]]);
        expect(s.answers[2].headline).toContain('MYR 28,232.01'); expect(s.answers[0].headline).toBe('1 record needs you in March 2026.');
        expect(JSON.stringify(s.answers)).not.toMatch(/DEMO-001|2026-03|SHA|upload/i); expect(s.answers[1].headline).toBe('Not answerable from the bank statement.');
    });
    it('the report a visitor takes away says what is true here: nothing is uploaded or kept', () => {
        const said = createManagementReport(forVisitor(context) as ReadyReportContext), was = JSON.stringify(createManagementReport(context as ReadyReportContext));
        expect(was).toMatch(/sessionStorage/); expect(JSON.stringify(said)).not.toMatch(/sessionStorage|SAIC/); expect(JSON.stringify(said)).toContain('Processed in the browser of the person who downloaded it. Nothing was uploaded or kept.');
        expect(context.outputs.report!.limitations.join()).toMatch(/sessionStorage/);
    });
    it('without the history there is no plan, and it does not pretend otherwise', async () => {
        const short = readShowcase(await processDocuments(SAMPLE_FILES.slice(0, 2).map(read)))!;
        expect([short.plan, short.read.history, short.both]).toEqual([null, 0, 51]);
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
    // The owner, 30 December 2026: "Background color and section shouldn't be the same color." This page was missed at first: everything on it lay straight on the page.
    it('has a band with the one thing to press, and a section for the sheets, for every step and for what follows', () => {
        for (const signIn of [true, false]) {
            const html = page(signIn), band = html.slice(html.indexOf('<header'), html.indexOf('</header>')); expect(html.match(/<h1/g)).toHaveLength(1); expect(band).toContain('<h1'); expect(band).toContain('Check March'); expect(band).toMatch(/class="[^"]*\bdyed\b/);
            const steps = html.slice(html.indexOf('<ol'), html.indexOf('</ol>')).split('<li ').slice(1); expect(steps).toHaveLength(8); for (const step of steps) expect(step).toMatch(/^[^>]*class="[^"]*border-\[3px\][^"]*bg-\[var\(--tone-section\)\]/);
            const cloth = html.indexOf('id="cloth"'); expect(html.slice(html.indexOf('</header>'), cloth)).toMatch(/class="sheet"/);
            // Nothing on the page chooses a tone by itself, apart from the white of a step.
            expect(html).not.toMatch(/bg-\[var\(--(canvas|tone-(part|deep)|band\)|surface-subtle)/);
        }
    });
    it('shows a result in an inset of its step, and says in words and yellow only which payment needs a person', async () => {
        const context = await processDocuments(SAMPLE_FILES.map(read)), s = readShowcase(context)!;
        const html = renderToStaticMarkup(createElement(Journey, { sample: s, context, meet: () => undefined })), rows = html.split('<li ').filter(x => x.includes('--need')); expect(rows).toHaveLength(1);
        const open = s.unusual.items.filter(x => !x.explained); expect(open).toHaveLength(1); expect(text(`<li ${rows[0]}`)).toContain(open[0].who); expect(text(`<li ${rows[0]}`)).toContain('Needs a person');
        // The number that stands at the top of the page, not split into those of the same day and the others.
        const sides = text(html.slice(html.indexOf('How the two sides compare'), html.indexOf('See it in the cloth'))); expect(sides).toMatch(/On both sides, 4 of them on different dates\s+51/); expect(sides).toMatch(/Entry prepared\s+6/); expect(sides).not.toMatch(/Agrees|\b47\b/);
        expect(html.match(/data-result=""/g)).toHaveLength(8); expect(page(true)).not.toContain('--need');
    });
    it('waits for the sample before it can be checked, so nobody misses the two sides meeting', () => {
        expect(page(true)).toMatch(/<button[^>]*disabled=""[^>]*>Check March/); expect(text(page(true))).toContain('Reading the sample…');
    });
    it('says the sample is made up, and claims nobody\'s endorsement', () => {
        const said = text(page(true));
        expect(said).toMatch(/made-up restaurant/); expect(said).toMatch(/runs in your browser and saves nothing/);
        expect(said).not.toMatch(/SAIC|Sarawak|Swinburne|trusted by|customers/i);
    });
    it('introduces every step from choosing documents to the report, and what comes with an account', () => {
        const said = text(page(true)), steps = ['Choose your documents', 'Every record is read and checked', 'The two sides are compared', 'Unusual payments are looked into', 'See where the money went', 'Plan the months ahead', 'Ask about the figures', 'Take away the report'];
        expect(steps.map(x => said.indexOf(x)).every((x, i, l) => x > 0 && (!i || x > l[i - 1]))).toBe(true);
        for (const feature of ['History', 'Roles', 'AI report', 'Your data']) expect(said).toContain(feature);
        expect(said).not.toMatch(/six-month average/);
        expect(page(true)).toMatch(/<button[^>]*disabled=""[^>]*>[^<]*(<[^>]*>)*[^<]*Download the sample report/);
    });
    it('promises only the files a run can use, and a History that has its limit', async () => {
        // The same statement twice is never joined, so the run is set aside. Monthly files are (tests/document-ingestion/join.test.ts), and the page says so.
        expect((await processDocuments([...SAMPLE_FILES.map(read), { ...read(SAMPLE_FILES[0]), name: 'another-statement.csv' }])).status).toBe('QUARANTINED');
        const said = text(page(true));
        expect(said).not.toMatch(/up to (six|6) files/i); expect(said).toMatch(/one file or one for every month/i);
        expect(readFileSync('supabase/sql/workspace-v6-saved-runs.sql', 'utf8')).toMatch(/files_kept/);
        expect(said).toMatch(/When storage is full, a run is kept without its documents and can’t be opened again/);
    });
    it('takes no document and no personal detail, and keeps its promise to save nothing', () => {
        expect(page(true)).not.toMatch(/<input|<form|<textarea/);
        for (const f of ['components/showcase/welcome.tsx', 'components/showcase/journey.tsx', 'lib/showcase/index.ts', 'app/welcome/page.tsx']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/localStorage|sessionStorage|document\.cookie|\/api\/|withAiCall/);
    });
    it('stands alone: no app menu, assistant or session check', () => {
        const shell = renderToStaticMarkup(createElement(AppShell as (p: { workspace: boolean; syntheticDemo: boolean; children?: ReactNode }) => ReactNode, { workspace: true, syntheticDemo: true }, 'PAGE'));
        expect(shell).toBe('PAGE');
    });
});
