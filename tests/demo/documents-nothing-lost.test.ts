import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/data', useRouter: () => ({ push: () => undefined }) }));
import { processingConfidence } from '../../lib/confidence';
import { needsYou } from '../../lib/demo/attention';
import { setAside } from '../../lib/document-ingestion/set-aside';
import { closingLine, traceOf } from '../../lib/fin/narrate';
import { settledDifferences } from '../../lib/reconciliation/identify';
import { nextNet } from '../../lib/today';
import { money, periodLabel } from '../../components/demo/shared';
import { drawDocuments, everyKind, KINDS, type Role, type Run } from './documents-page';

/** Documents once a run is done may be put in another order and folded, but every fact, count, check, link and action it had is still on it. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const flat = (s: string) => s.replace(/\s+/g, ' ');
let runs: Record<(typeof KINDS)[number], Run>;
beforeAll(async () => { runs = await everyKind(); }, 60_000);

describe.each(KINDS.flatMap(kind => (['FINANCE', 'ADMIN'] as const).map(role => [kind, role] as const)))('Documents after %s, for %s', (kind, role: Role) => {
    let html: string, text: string, c: Run['context'], links: { href: string; text: string }[];
    beforeAll(() => { c = runs[kind].context; html = drawDocuments(runs[kind], role); text = words(html); links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].map(m => ({ href: m[1], text: words(m[2]).trim() })); });
    const link = (href: string, said = '') => expect(links.some(l => l.href === href && l.text.includes(said)), `${href} ${said}`).toBe(true), has = (...all: string[]) => { for (const s of all) expect(text).toContain(flat(s)); };
    const button = (said: string) => expect([...html.matchAll(/<button[^>]*>(.*?)<\/button>/gs)].some(m => words(m[1]).includes(said)), said).toBe(true);

    it('gives the result: whose it is, how sure, the four figures and every page that shows more', () => {
        const { scope: s, outputs: o } = c;
        if (!s || !o.reconciliation || !o.totals) { if (!o.notJoined) has('No figures are shown, because a document was set aside or the documents do not belong together.'); return; }
        const next = nextNet(o), sure = processingConfidence(c), r = o.reconciliation, open = needsYou(c).filter(x => x.reconciliation).length;
        has(s.businessName, periodLabel(s.period), s.currency, 'Net movement', money(s.currency, o.totals.net), `${o.totals.rows} bank records`, 'Bank − ledger difference', money(s.currency, r.cashMovement.signedDifference), `Ledger ${money(s.currency, r.cashMovement.ledger)}`,
            'Matched automatically', `${r.counts.MATCH_EXACT + r.counts.MATCH_DATE_SHIFT} of ${r.results.length}`, ...(o.resolution ? [`${settledDifferences(o.resolution)} differences resolved · ${open} need${open === 1 ? 's' : ''} you`] : []),
            'Next month, expected net', ...(next ? [money(s.currency, next.net), next.detail] : ['Unavailable', 'Needs 7 consecutive months']), 'Processing confidence', ...(sure.status === 'MEASURED' ? [`${sure.percent}%`] : ['Incomplete', sure.reason]));
        button('How is this measured?'); link('/', open ? 'See what needs you' : 'See the result on Today');
        for (const [href, name] of [['/transactions', 'Transactions'], ['/reconciliation', 'Reconciliation'], ['/analytics', 'Analytics'], ['/anomalies', 'Anomalies'], ['/forecasting', 'Forecasting'], ['/reports', 'Reports'], ['/ask', 'Finance Q&A']]) link(href, name);
    });
    it('tells every step of the run with its checks, how it ended, and offers every check', () => {
        const checks = c.stages.flatMap(s => s.checks), passed = checks.filter(k => k.passed).length;
        for (const line of traceOf(c.stages, false)) { has(line.text); if (line.checks?.total) has(`${line.checks.passed} of ${line.checks.total} ${line.checks.total === 1 ? 'check' : 'checks'}`); if (line.state !== 'done' && line.detail) has(line.detail); }
        has(closingLine(c.stages), `${c.stages.length} of 8 stages`, `${passed} of ${checks.length} checks passed`); button(c.status === 'QUARANTINED' ? 'Hide every check' : 'Show every check'); expect(html).toMatch(/role="progressbar"[^>]*aria-valuenow="\d"/);
        // A run that was set aside shows exactly why, without a click.
        if (c.status === 'QUARANTINED') for (const s of c.stages) { has(s.summary, `Method: ${s.method}`); for (const k of s.checks) has(k.label, k.detail); }
    });
    it('says what was joined, held back or set aside, why, and what to do', () => {
        const { joined, notJoined, heldBack } = c.outputs;
        for (const j of joined) { has(`${j.files.length} ${j.side === 'BANK' ? 'bank statements' : 'ledgers'} joined`, ...j.notes); for (const k of j.checks) has(k.label, k.detail); } if (joined.length) expect(html).toContain('id="joined-files"');
        if (notJoined) has('The months were not joined', notJoined.why, notJoined.next, 'No figures are shown, because a wrong join could hide money or count it twice.');
        if (heldBack.length) { expect(html).toContain('id="held-back"'); has('Row held back', 'Left out of every total', 'then process again'); for (const h of heldBack) has(h.document, String(h.line), h.reason, h.recordId ?? 'Unreadable'); }
        for (const d of c.documents) { const s = setAside(d); if (!s) continue; has(d.name, s.why, s.next); if (s.asks) { has(`Currency of ${d.name}`, 'Choose a currency', 'FinGence records that the currency came from you.'); button('Use this currency and process again'); } }
    });
    it('shows each document beside what was read from it, open at once', () => {
        const read = c.documents.filter(d => d.reading); if (!read.length) return;
        has('What FinGence read', 'Document as supplied', 'Verified records', 'Lines nothing was read from (headings, totals, page text) stay dim.'); for (const d of read) has(d.name); for (const cell of read[0].reading!.rows[1].filter(Boolean)) has(cell);
        const at = html.indexOf('id="document-evidence"'), before = html.slice(0, at); expect(before.match(/<details/g)?.length ?? 0, 'not inside anything folded').toBe(before.match(/<\/details>/g)?.length ?? 0);
    });
    it('still offers new documents: files, samples, what they may be, how they are handled, processing again and clearing', () => {
        has('Choose files', 'CSV, Excel, PDF, or a scan or photo · up to 30 files · no labels needed', 'one file each or one for every month', 'Or try a fictional sample:', 'About the samples and your own files', 'a fictional bank statement and cash-account ledger for March 2026', 'Use only fictional or non-confidential test data.',
            'Test version for SAIC: use the sample documents or test files, not confidential records.', 'The built-in samples are fictional.', 'How your documents are handled', 'Processed in this browser', 'Fixed rules, not live AI', 'Saved to your History', "Every run is saved to your team's History.", 'they are read and processed locally in this browser', 'This is not live AI inference.');
        expect(html).toMatch(/<input[^>]*type="file"[^>]*multiple/); for (const b of ['One month', 'A quarter', 'A full year', 'Process Financial Documents', 'Clear results']) button(b); link('/help#privacy', 'See everything that is kept, for how long, and what AI sees');
    });
    it('has each part its links lead to, once', () => { for (const id of ['choose', 'process', 'results']) expect(html.match(new RegExp(`id="${id}"`, 'g')), id).toHaveLength(1); link('#choose'); link('#process'); link('#results'); });
    it('keeps the technical details for Admins only', () => {
        const technical = ['Technical details', 'Documents identified', `Processing ID ${c.processingId}`, ...c.documents.map(d => d.sha256.slice(0, 16)), ...c.documents.map(d => d.reason)];
        if (role === 'ADMIN') has(...technical); else for (const s of technical.slice(0, 3)) expect(text).not.toContain(s);
    });
    it('says that processing is paused, and by whom to read why', () => { const paused = words(drawDocuments(runs[kind], role, { paused: 'We are checking a scan.' })); expect(paused).toContain('Processing is paused by your administrator.'); expect(paused).toContain('Their note: We are checking a scan.'); });
});
