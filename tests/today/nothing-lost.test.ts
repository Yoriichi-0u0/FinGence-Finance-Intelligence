import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { traceOf } from '../../lib/fin/narrate';
import { readToday } from '../../lib/today';
import { CONFIDENCE_DEFINITION } from '../../components/demo/confidence';
import { booksStopInFebruary, flagging, run, SAMPLES, settled } from './samples';

/** Today may be put in another order, folded and said in fewer words (2 January 2027), but every fact, count, link and action it had is still on it, whatever the run is like. */
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const draw = (c: ProcessingContext) => { if (!isReady(c)) throw Error('no results'); return renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoModule, { view: 'today', context: c }))); };
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const links = (html: string) => [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].map(m => ({ href: m[1], text: words(m[2]).trim() }));

const held = (text: string, f: string) => f.includes('bank-statement') ? text.split('\n').map(line => line.includes('BANK-DEMO-0057') ? line.replace(/2026-03-\d\d/g, '2026-03-32') : line).join('\n') : text;
let runs: Record<string, ProcessingContext>;
beforeAll(async () => {
    const [march, quarter, year, noPlan, heldBack, february] = await Promise.all([run(SAMPLES.march), run(SAMPLES.quarter), run(SAMPLES.year), run(SAMPLES.march.slice(0, 2)), run(SAMPLES.march, held), booksStopInFebruary()]);
    runs = {
        'one month': march, 'a quarter': quarter, 'a full year': year, 'nothing open': settled(year), 'several open': flagging(year, year.outputs.bankRows.slice(0, 5).map(r => r.rowId)), 'no cash plan': noPlan, 'a row held back': heldBack,
        'a document set aside': { ...march, quarantine: [{ kind: 'HISTORY', reference: 'x.csv', status: 'NOT_CONSISTENT', reason: 'x' }] }, 'a month not compared': february,
        'low confidence': { ...year, documents: year.documents.map(d => d.role === 'GENERAL_LEDGER' ? { ...d, source: { kind: 'OCR', confidence: 60 } as never } : d) },
    };
}, 60_000);

describe.each(['one month', 'a quarter', 'a full year', 'nothing open', 'several open', 'no cash plan', 'a row held back', 'a document set aside', 'a month not compared', 'low confidence'])('Today with %s', name => {
    let html: string, text: string, t: NonNullable<ReturnType<typeof readToday>>, to: ReturnType<typeof links>;
    beforeAll(() => { html = draw(runs[name]); text = words(html); t = readToday(runs[name])!; to = links(html); });
    /** A link to this page that says all of this. */
    const link = (href: string, ...said: string[]) => expect(to.filter(l => l.href === href && said.every(s => l.text.includes(s))), `${href} ${said.join(' ')}`).not.toEqual([]);

    it('says the headline, whose run it is, and how much was compared', () => {
        for (const said of [t.headline, `${t.business} · ${t.period} · ${t.currency}`, `${t.compared.books} entries in your books`]) expect(text).toContain(said);
        link('/transactions', `${t.compared.bank} bank records`); link('/transactions', 'On both sides', `${t.compared.both}`);
    });
    it('shows everything that needs a person, with the way to it', () => {
        const shown = t.open.filter(o => to.some(l => l.href === o.href && [o.date, o.payee, o.amount, o.needs, 'See details'].every(s => l.text.includes(s)))), rest = t.open.length - shown.length;
        if (t.open.length) expect(shown.length).toBeGreaterThan(0); if (rest) expect(text).toContain(`${rest} more need`);
        for (const n of t.notes) link(n.href, n.title, n.detail, n.count ?? '');
    });
    // "Your books could not settle it" claims nothing, so only the claim itself is refused.
    it('never calls settled what is only prepared for Finance to post', () => expect(text).not.toMatch(/\bsettled\b/i));
    it('says what each mark on the cloth means', () => { for (const said of ['Bank and books agree', 'Only the bank has it', 'Only the books have it', ...(t.woven.counts.apart ? ['Not compared'] : [])]) expect(text).toContain(said); });
    it('keeps every count of what was settled, and where each leads', () => {
        // The entries have a line of their own right above, so their count stands there and not a second time.
        for (const s of t.settled) if (s.kind === 'drafted') expect(text).toMatch(new RegExp(`\\b${s.value} entr(y|ies) to enter`)); else link(s.href, s.label, s.value);
        link('#how', 'confidence', t.confidence); expect(text).toContain(`${t.checks.passed} of ${t.checks.total} checks passed`);
    });
    it('keeps the entries: every group with its accounts and amount, what waits, and that nothing is posted', () => {
        if (!t.entries) return;
        for (const said of [t.entries.title, 'Your books miss these or differ from the bank. Nothing is posted.', ...t.entries.groups.flatMap(g => [g.what, g.how, g.amount]), ...(t.entries.waiting ? [t.entries.waits] : [])]) expect(text).toContain(said);
        link('/reconciliation#reconciliation-outcome', 'See each reason'); expect(html).toContain('id="entries"');
    });
    it('keeps the cash: in, out, the net, the balance, the plan with its range, and the line', () => {
        const { cash } = t;
        for (const said of [cash.title, cash.closing?.amount ?? cash.net, cash.cashIn, cash.cashOut, cash.net, ...(cash.closing ? [`${cash.title}, ${cash.closing.date}`] : []), ...(cash.next ? [cash.next.month, cash.next.balance ?? cash.next.net, ...(cash.next.range ? [`± ${cash.next.range}`] : [])] : [cash.noPlan!])]) expect(text).toContain(said);
        expect(html).toMatch(/<svg role="img" aria-label="(Month-end cash|Running net movement)/); link('/analytics', 'Where it went'); if (cash.candles) link('/forecasting#cash-balance', 'Candles and plan'); else link('/forecasting', cash.next ? 'The plan' : 'Forecasting');
    });
    it('keeps every month with how it stands, and both ways to the report', () => {
        // The title says how many agree and, in the same breath, that the ready entries are counted in; what the others wait for follows. A single month is a circle as well.
        if (t.months) for (const said of [`${t.months.title}${t.entries && !t.months.title.startsWith('No month') ? ' with the ready entries' : ''}.`, t.months.waits]) expect(text.replace(/ \./g, '.')).toContain(said);
        expect(t.circles.length).toBeGreaterThan(0); for (const m of t.circles) expect(html, m.period).toMatch(new RegExp(`title="${m.name}"[^>]*>(?:(?!</abbr>).)*${m.name.slice(0, 3)}(?:(?!</li>).)*${m.word}`, 's'));
        expect(text).toContain(`The ${t.period} report`);
        link('/reports?print=1', 'Download report'); link('/reports', 'Open report');
    });
    it('keeps how it was checked: every stage with its checks, what confidence means, and the limits', () => {
        for (const line of traceOf(runs[name].stages, false)) { expect(text).toContain(line.text); if (line.checks?.total) expect(text).toContain(`${line.checks.passed} of ${line.checks.total}`); if (line.state !== 'done' && line.detail) expect(text).toContain(line.detail); }
        for (const said of [`${t.checks.passed} of ${t.checks.total} checks passed`, 'What FinGence cannot explain is flagged, never treated as fact.', t.high ? CONFIDENCE_DEFINITION : 'How is this measured?', 'Bank cash is not revenue, expenses or profit, and an account is named only when your books or the bank’s wording prove it.']) expect(text).toContain(said);
    });
});
