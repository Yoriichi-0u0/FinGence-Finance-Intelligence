import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BANDS } from '../../lib/confidence';
import { AI_SHARING, KNOWN_LIMITATIONS, MEANINGS, STORED } from '../../lib/help/content';
import { buildEvidence } from '../../lib/interpretation/evidence';
import { HISTORY, menuPages, PLACES } from '../../lib/places';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/help', useRouter: () => ({ push: () => undefined }) }));
const { WorkspaceContext } = await import('../../components/workspace/context');
const { HelpPage } = await import('../../components/help/help');
const { GettingStartedCard, stepsDone, storageKey } = await import('../../components/help/getting-started');
const { CONFIDENCE_DEFINITION } = await import('../../components/demo/confidence');
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { default: DemoDataWorkspace } = await import('../../components/demo/data-workspace');

type Role = 'FINANCE' | 'ADMIN' | 'SUPERADMIN';
const html = (role: Role | null, child: ReactNode) => renderToStaticMarkup(createElement(WorkspaceContext.Provider, { value: {
    enabled: role !== null, loading: false, viewRole: role, setViewAs: () => undefined, ended: false, refresh: async () => null, signOut: async () => undefined,
    session: role ? { email: 'pat.lee@saic-test.invalid', role, organization: { name: 'SAIC' }, processing: { paused: false, reason: null, since: null }, ai: { enabled: true } } : null } },
    createElement(DemoProcessingProvider as (p: { enabled: boolean; children?: ReactNode }) => ReactNode, { enabled: true }, child)));
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const sql = (name: string) => readFileSync(`supabase/sql/${name}`, 'utf8');
const row = (what: RegExp) => { const r = STORED.find(x => what.test(x.what)); if (!r) throw Error(`no row for ${what}`); return r; };

describe('the help page (#107)', () => {
    const page = html('FINANCE', createElement(HelpPage)), said = text(page);
    it('is in the account menu for everyone, on a computer and on a phone', () => {
        expect(existsSync('app/help/page.tsx')).toBe(true);
        for (const flags of [{}, { admin: true }]) expect(menuPages(flags)[0]).toEqual({ href: '/help', label: 'Help' });
    });
    it('says what every page is for, with a link to it', () => {
        for (const p of [...PLACES.flatMap(x => x.pages)]) { expect(page, p.href).toContain(`href="${p.href}"`); expect(said).toContain(p.label); }
        // Without sign-in no run is saved, so there is no History to point to.
        expect(html(null, createElement(HelpPage))).not.toContain(`href="${HISTORY.href}"`);
    });
    it('is right before the session check answers: whether people sign in is known from the server', () => {
        const value = { enabled: true, loading: true, session: null, viewRole: null, setViewAs: () => undefined, ended: false, refresh: async () => null, signOut: async () => undefined };
        const early = renderToStaticMarkup(createElement(WorkspaceContext.Provider, { value }, createElement(HelpPage)));
        expect(early).toContain(`href="${HISTORY.href}"`); expect(text(early)).not.toContain('Nobody signs in to this copy');
    });
    it('explains confidence in the card\'s own words and bands', () => {
        expect(said).toContain(CONFIDENCE_DEFINITION);
        expect(said).toContain(`${BANDS.HIGH}% and above`); expect(said).toContain(`below ${BANDS.CHECK}%`);
    });
    it('says what to do about a document set aside, a row held back and a record that needs a person', () => {
        expect(MEANINGS.map(m => m.term)).toEqual(['Set aside', 'Held back', 'Needs you', 'Prepared entry']);
        for (const m of MEANINGS) { expect(said).toContain(m.meaning); expect(said).toContain(m.todo); }
    });
    it('names the three roles and every known limitation', () => {
        for (const r of ['Finance user', 'Admin', 'Superadmin']) expect(said).toContain(r);
        for (const [limit] of KNOWN_LIMITATIONS) expect(said).toContain(limit);
    });
    it('asks for the documents a run can use, monthly files included', () => {
        expect(said).not.toMatch(/up to (six|6) files/i); expect(said).toMatch(/your bank statement and your cash ledger/); expect(said).toMatch(/Separate monthly files are fine/); expect(said).toMatch(/CSV, Excel, PDF, scans and photos all work, up to 30 files, of which at most 8 can be scans or photos/); expect(said).toMatch(/each balance carried over to the next file/);
    });
    it('says what to do about a forgotten password: ask someone above for a code (workspace v15)', () => {
        expect(said).not.toMatch(/cannot be reset in FinGence yet/);
        expect(said).toMatch(/forgotten password.{0,80}ask an Admin for a reset code/i); expect(said).toMatch(/An Admin asks a Superadmin/);
    });
    it('every link inside the page leads to a heading that is there', () => {
        for (const [, id] of page.matchAll(/href="#([^"]+)"/g)) expect(page, id).toContain(`id="${id}"`);
    });
});

describe('the privacy notice says what the code does (#110)', () => {
    it('saved documents and runs are open to the whole team, and stay until the person or an Admin deletes them', () => {
        const v6 = sql('workspace-v6-saved-runs.sql');
        expect(v6).toMatch(/r\.member_id is distinct from a\.member_id and fingence_workspace\.rank\(a\.role\) < 2/);
        expect(v6).not.toMatch(/interval '/);
        for (const r of [row(/documents/i), row(/saved run/i)]) { expect(r.kept).toMatch(/until you or an Admin delete/i); expect(r.who).toMatch(/Everyone signed in to your organization\. Only you, or an Admin, can delete it/); }
        // Who may read was opened in v13 (the owner, 20 December 2026); who may delete was not.
        const v13 = sql('workspace-v13-team.sql');
        expect(v13).toMatch(/function public\.fingence_workspace_saved_run/); expect(v13).not.toMatch(/fingence_workspace\.rank|function public\.fingence_workspace_delete_run/);
    });
    it('deleting a run leaves the verified records and results, and the notice says so', () => {
        const everything = ['workspace-v6-saved-runs.sql', 'ingestion-layer-v1.sql', 'processing-jobs-v1.sql', 'workspace-v3-log.sql'].map(sql).join('\n');
        expect(everything).not.toMatch(/delete from fingence_(ingestion|processing)/i);
        const r = row(/verified records/i);
        expect(r.kept).toMatch(/stay after you delete the run/i); expect(r.kept).toMatch(/no automatic deletion/i);
        for (const field of ['dates', 'amounts', 'references', 'descriptions', 'payees', 'file name']) expect(r.what).toContain(field);
        // Admins get the stored document row (name, checks) with a record count, never the records.
        expect(sql('workspace-v2-saic.sql')).toMatch(/to_jsonb\(d\) - 'run_id'\) \|\| jsonb_build_object\('record_count'/); expect(r.who).toMatch(/file name, its checks and how many records/);
    });
    it('AI-call records are kept 90 days and hold no content', () => {
        expect(sql('workspace-v3-log.sql')).toMatch(/delete from fingence_workspace\.ai_calls where occurred_at < now\(\) - interval '90 days'/);
        // Nothing runs on a timer: old rows go when the next call is recorded.
        // Everyone sees the work (workspace v19), and a teammate's questions only an Admin.
        expect(sql('workspace-v19-fin-work.sql')).toMatch(/rank\(a\.role\) >= 2 or c\.member_id = a\.member_id or c\.feature not in \('fin-assistant', 'finance-qa', 'finance-chat'\)/); expect(row(/AI call/i).who).toMatch(/Everyone signed in.*question is only for you, Admins/);
        for (const kept of ['the run it was about', 'whether someone clicked']) expect(row(/AI call/i).what).toContain(kept);
        const morning = AI_SHARING.find(a => /morning check/.test(a.feature))!.sent; expect(morning).toMatch(/at most three new.*starts by itself every morning, unless your team paused.*without anything new sends nothing/); expect(row(/each morning/).kept).toMatch(/only an Admin can delete/);
        for (const own of [/own review/, /^The month-end check/, /Matching/]) expect(AI_SHARING.find(a => own.test(a.feature))!.sent).toMatch(/starts by itself after a run.*unless your team paused/);
        expect(row(/AI call/i).kept).toMatch(/90 days.*next AI call/); expect(row(/AI call/i).what).toMatch(/never the question, the answer or an amount/);
    });
    it('tells how much of an unfamiliar document the AI sees, and never less than it does', () => {
        const longest = Math.max(...[0, 5, 14, 40].map(header => { const rows = [...Array.from({ length: header }, (_, i) => [`Letterhead ${i}`, '']), ['Date', 'Amount'], ...Array.from({ length: 200 }, (_, i) => [`2026-03-${String(i % 28 + 1).padStart(2, '0')}`, `${i}.00`])], e = buildEvidence({ rows, delimiter: ',' }, 'a'.repeat(64), 'x.csv'); return e.head.length + e.tail.length; }));
        expect(longest).toBe(25);
        expect(AI_SHARING.find(a => /layout/i.test(a.feature))!.sent).toMatch(/up to 25 lines/);
        expect(AI_SHARING.find(a => /layout/i.test(a.feature))!.sent).toMatch(/five examples from each column/);
        // A short document fits in that window, so the notice may not promise that a file is never sent whole.
        const short = buildEvidence({ rows: [['Date', 'Amount'], ...Array.from({ length: 11 }, (_, i) => [`2026-03-${10 + i}`, `${i}.00`])], delimiter: ',' }, 'a'.repeat(64), 'x.csv');
        expect(short.head.length + short.tail.length).toBe(12);
        expect(AI_SHARING.find(a => /layout/i.test(a.feature))!.sent).toMatch(/short document can be sent whole/);
        expect(text(html('FINANCE', createElement(HelpPage)))).not.toMatch(/never the whole file/i);
        expect(readFileSync('components/demo/data-workspace.tsx', 'utf8')).not.toMatch(/never the whole file/i);
    });
    it('names every stored matching suggestion, which nothing deletes', () => {
        expect(sql('ai06-website-gpt-storage-review.sql')).toMatch(/BEFORE UPDATE OR DELETE OR TRUNCATE ON fingence_gpt_website\.evidence/);
        expect(row(/Matching suggestions/).kept).toMatch(/stay after you delete the run.*no automatic deletion/i);
    });
    it('no page shows stored results to other people, and the experiments that also call AI never run on the hosted app', async () => {
        vi.stubEnv('FINGENCE_WORKSPACE', '1'); vi.stubEnv('FINGENCE_MANAGEMENT_CONSOLE', '1'); vi.stubEnv('FINGENCE_AI_LOCAL', '1');
        const { managementEnabled } = await import('../../lib/server/processing/store');
        const { localAccessAllowed } = await import('../../lib/server/ai-ingestion/service');
        expect(managementEnabled()).toBe(false);
        vi.stubEnv('VERCEL', '1');
        expect(localAccessAllowed(new Request('http://localhost:3000/', { headers: { host: 'localhost:3000', origin: 'http://localhost:3000' } }))).toBe(false);
        vi.unstubAllEnvs();
    });
    it('names who holds the data and in which country', () => {
        for (const r of STORED.filter(x => !/browser tab/.test(x.where))) expect(r.where).toMatch(/Supabase, Singapore/);
    });
    it('says what matching sends: date, amount and reference, not the payee or the description', () => {
        const row = /const row=\(r:[^)]*\)=>\(\{([^}]*)\}\)/.exec(readFileSync('lib/server/reconciliation/website-job-gpt.ts', 'utf8'))![1];
        expect(row.split(',').map(x => x.split(':')[0])).toEqual(['id', 'date', 'currency', 'signedCents', 'reference']);
        expect(AI_SHARING.find(a => /Matching/.test(a.feature))!.sent).toMatch(/date, amount and reference/);
    });
    it('is shown on Help in full, and on Documents in short with a link to it', () => {
        const help = html('FINANCE', createElement(HelpPage)), said = text(help);
        expect(help).toContain('id="privacy"');
        for (const r of STORED) for (const part of [r.what, r.kept, r.who]) expect(said).toContain(part);
        for (const a of AI_SHARING) expect(said).toContain(a.sent);
        const documents = html('FINANCE', createElement(DemoDataWorkspace));
        expect(documents).toContain('href="/help#privacy"');
        expect(text(documents)).toMatch(/until you delete it on History/);
        expect(text(documents)).toMatch(/verified records .{0,80}stay after you delete the run/i);
        expect(text(documents)).not.toMatch(/a few sample lines/);
        // Signed in, the run goes to History with its files, so "not uploaded" is only true without sign-in.
        expect(text(documents)).not.toMatch(/not uploaded/);
        expect(text(html(null, createElement(DemoDataWorkspace)))).toMatch(/not uploaded to a server/);
    });
    it('without sign-in, says saving or server processing stores the records, never the files', () => {
        const said = text(html(null, createElement(HelpPage)));
        expect(said).toMatch(/Save verified records, the records, file names and checks are stored in the FinGence database, never the files/);
        expect(said).toMatch(/files are sent there for that job and not stored, but the records and results are/);
        expect(said).not.toMatch(/unless you choose Save verified records/);
    });
    it('asks for fictional or anonymised documents until SAIC approves real ones', () => {
        expect(text(html('FINANCE', createElement(HelpPage)))).toMatch(/fictional or anonymised documents only/i);
    });
});

describe('the Getting started card', () => {
    const card = (over: Partial<Parameters<typeof GettingStartedCard>[0]> = {}) => renderToStaticMarkup(createElement(GettingStartedCard, { signedIn: true, sampleDone: false, ownDone: false, onHide: () => undefined, ...over }));
    it('has the three first steps, the guide and a way to hide it', () => {
        const said = text(card());
        for (const step of ['Process a sample', 'Try your own documents', 'Find it again in History']) expect(said).toContain(step);
        expect(card()).toContain('href="/help"'); expect(card()).toContain('href="/history"'); expect(said).toContain('Hide');
        expect(text(card({ signedIn: false }))).not.toContain('History');
    });
    it('ticks what has been done', () => {
        expect(text(card()).match(/\(done\)/g)).toBeNull();
        expect(text(card({ sampleDone: true })).match(/\(done\)/g)).toHaveLength(1);
        expect(text(card({ sampleDone: true, ownDone: true })).match(/\(done\)/g)).toHaveLength(2);
    });
    it('ticks a step only for a run that finished, not one that was set aside', async () => {
        const doc = (name: string, provenance: DocumentInput['provenance']): DocumentInput => ({ name, bytes: new Uint8Array(readFileSync(`public/demo/${name}`)), provenance });
        const bank = 'demo-bank-statement-2026-03.csv', ledger = 'demo-general-ledger-2026-03.csv';
        const run = (...d: DocumentInput[]) => processDocuments(d).then(stepsDone);
        expect(stepsDone(null)).toEqual({ sample: false, own: false });
        expect(await run(doc(bank, 'PUBLIC_SYNTHETIC_SAMPLE'))).toEqual({ sample: false, own: false });
        expect(await run(doc(bank, 'PUBLIC_SYNTHETIC_SAMPLE'), doc(ledger, 'PUBLIC_SYNTHETIC_SAMPLE'))).toEqual({ sample: true, own: false });
        expect(await run(doc(bank, 'USER_SUPPLIED'), doc(ledger, 'USER_SUPPLIED'))).toEqual({ sample: false, own: true });
    });
    it('is remembered for each person in this browser, without keeping their email there', () => {
        const a = storageKey('pat.lee@saic-test.invalid'), b = storageKey('kim@saic-test.invalid');
        expect(a).not.toBe(b); expect(a).toBe(storageKey('PAT.LEE@saic-test.invalid'));
        expect(a).not.toMatch(/pat|lee|saic|@/i);
    });
});
