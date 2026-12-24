import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/data', useRouter: () => ({ push: () => undefined }) }));
import { setAside } from '../../lib/document-ingestion/set-aside';
import { readToday } from '../../lib/today';
import { atFirst } from './at-first';
import { drawDocuments, everyKind, KINDS, type Run } from './documents-page';

/** Documents once a run is done: it opens on how it went and the way on. The finished steps are a line each; what needs a person never is. */
let runs: Record<(typeof KINDS)[number], Run>;
beforeAll(async () => { runs = await everyKind(); }, 60_000);
const inOrder = (html: string, ...marks: string[]) => { const at = marks.map(m => html.indexOf(m)); at.forEach((n, i) => expect(n, marks[i]).toBeGreaterThan(-1)); expect(at).toEqual([...at].sort((a, b) => a - b)); };

describe('a run that is done', () => {
    it('opens on the headline Today has, and the one button that leads on, then the figures, the documents and the finished steps', () => {
        const html = drawDocuments(runs['a full year'], 'FINANCE');
        expect(html.match(/<h1[^>]*>([^<]+)<\/h1>/)?.[1]).toBe(readToday(runs['a full year'].context)!.headline);
        inOrder(html, 'id="results"', '<h1', 'See what needs you', 'Choose new files', 'Processing confidence', 'Net movement', 'id="document-evidence"', 'id="process"', 'id="choose"');
    });
    it('keeps the finished steps to a line each that says their result', () => {
        const first = atFirst(drawDocuments(runs['a full year'], 'FINANCE'));
        for (const said of ['Process and check 8 of 8 stages, 72 of 72 checks passed', 'Choose new files', 'Sample or test files only', 'What FinGence read', 'Document as supplied']) expect(first).toContain(said);
        for (const waits of ['Identified the documents', 'Or try a fictional sample', 'Getting started']) expect(first).not.toContain(waits);
        expect(atFirst(drawDocuments(runs['a month without history'], 'FINANCE'))).toContain('24 of 25 checks passed, 1 step not run');
        expect(atFirst(drawDocuments(runs['joined files'], 'FINANCE'))).toMatch(/Files joined into one period 12 bank statements and 12 ledgers, \d things? not checked/);
    });
    it('says what files may be chosen wherever a person can choose them', () => {
        const html = drawDocuments(runs['a full year'], 'FINANCE'), chooser = html.slice(html.indexOf('id="choose"')); expect(chooser.indexOf('not confidential records')).toBeGreaterThan(-1); expect(chooser.indexOf('not confidential records')).toBeLessThan(chooser.indexOf('type="file"'));
        expect(atFirst(drawDocuments(null, 'FINANCE'))).toContain('not confidential records'); expect(atFirst(drawDocuments(runs['a run set aside'], 'FINANCE'))).toContain('not confidential records');
    });
    it('leaves nothing of it closed on paper', () => { for (const kind of KINDS) for (const [tag] of drawDocuments(runs[kind], 'FINANCE').matchAll(/<details[^>]*id="[^"]+"[^>]*>/g)) expect(tag, kind).toMatch(/data-fold/); });
});

describe('what needs a person stands open', () => {
    it('a document set aside with what to do, the currency question and a row held back, before the figures', () => {
        for (const kind of ['a document set aside', 'a currency to choose', 'a row held back'] as const) for (const role of ['FINANCE', 'ADMIN'] as const) {
            const { context: c } = runs[kind], html = drawDocuments(runs[kind], role), first = atFirst(html);
            for (const d of c.documents) { const s = setAside(d); if (s) { expect(first, kind).toContain(s.why); expect(first).toContain(s.next); if (s.asks) expect(first).toContain('Use this currency and process again'); } }
            for (const h of c.outputs.heldBack) expect(first, kind).toContain(h.reason);
            inOrder(html, '<h1', c.outputs.heldBack.length ? 'id="held-back"' : 'id="set-aside"', 'Net movement');
        }
    });
    it('a run set aside: why, every check, and the chooser to try again', () => {
        for (const kind of ['a run set aside', 'files not joined'] as const) {
            const { context: c } = runs[kind], html = drawDocuments(runs[kind], 'FINANCE'), first = atFirst(html);
            expect(html).toMatch(/<h1[^>]*>No result from these files<\/h1>/); expect(first).toContain('Or try a fictional sample'); expect(first).toContain('Hide every check');
            if (c.outputs.notJoined) { expect(first).toContain(c.outputs.notJoined.why); expect(first).toContain(c.outputs.notJoined.next); }
            for (const s of c.stages) expect(first).toContain(s.summary.replace(/\s+/g, ' '));
        }
    });
    it('the steps, when a check failed in one that ran, also when the figures are shown', () => {
        const { context: c, inputs } = runs['a full year'], stages = c.stages.map(s => (s.id === 'ANALYZE' ? { ...s, checks: s.checks.map((k, i) => (i ? k : { ...k, passed: false })) } : s)), html = drawDocuments({ inputs, context: { ...c, stages } }, 'FINANCE');
        expect(atFirst(html)).toContain('Identified the documents'); inOrder(html, 'Net movement', 'id="process"', 'id="document-evidence"');
    });
    it('that processing is paused', () => { expect(atFirst(drawDocuments(runs['a full year'], 'FINANCE', { paused: 'We are checking a scan.' }))).toContain('Their note: We are checking a scan.'); });
});

describe('the page before and while a run is processed stays as it was', () => {
    it('asks one thing first, then shows both steps side by side, in the same order', () => {
        const before = drawDocuments(null, 'FINANCE'); inOrder(before, 'Process documents', 'aria-label="Steps"', 'not confidential records', 'id="choose"'); expect(before).not.toContain('id="process"');
        const during = drawDocuments(null, 'FINANCE', { status: 'processing', liveStages: runs['a full year'].context.stages.slice(0, 2) }); inOrder(during, 'Process documents', 'aria-label="Steps"', 'id="choose"', 'id="process"'); expect(during).toContain('Stage 3 of 8');
        expect(during).not.toContain('data-fold');
    });
    it('keeps a failed run where it happened, with why', () => { const html = drawDocuments(null, 'FINANCE', { status: 'failed', error: 'Processing stopped unexpectedly.' }); inOrder(html, 'id="choose"', 'id="process"', 'Processing stopped unexpectedly.'); });
    it('changes only when no finger is on it, takes no tap for a moment after, and starts the person at the top', () => {
        const source = readFileSync('components/demo/data-workspace.tsx', 'utf8');
        expect(source).toMatch(/arriveAt\('\/data'\)/); expect(source).toContain('useTurn('); expect(source).toMatch(/settling \? 'pointer-events-none'/); expect(source).not.toContain('scrollBehavior');
    });
});
