import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { traceOf } from '../../lib/fin/narrate';
import { readToday } from '../../lib/today';
import { atFirst, words } from '../demo/at-first';
import { booksStopInFebruary, flagging, run, SAMPLES, settled } from './samples';

/** Today opens on the one thing to know and what needs a person. What is settled waits behind a line; what is open never does. */
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const draw = (c: ProcessingContext) => { if (!isReady(c)) throw Error('no results'); return renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoModule, { view: 'today', context: c }))); };

let year: ProcessingContext, all: Record<string, ProcessingContext>;
beforeAll(async () => {
    const [march, quarter, full, february] = await Promise.all([run(SAMPLES.march), run(SAMPLES.quarter), run(SAMPLES.year), booksStopInFebruary()]);
    year = full;
    all = {
        march, quarter, year, settled: settled(year), several: flagging(year, year.outputs.bankRows.slice(0, 24).map(r => r.rowId)), february, aside: { ...march, quarantine: [{ kind: 'HISTORY', reference: 'x.csv', status: 'NOT_CONSISTENT', reason: 'x' }] },
        low: { ...year, documents: year.documents.map(d => d.role === 'GENERAL_LEDGER' ? { ...d, source: { kind: 'OCR', confidence: 60 } as never } : d) },
    };
}, 60_000);

describe('the order', () => {
    it('is the headline, what to check first, the open payments, then the figures, and the cloth after them', () => {
        const html = draw(all.february), at = (s: string) => { const i = html.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
        const places = [at('<h1'), at('Check first'), at('aria-label="Needs you"'), at('On both sides'), at('data-cloth'), at('How to read the cloth')];
        expect(places).toEqual([...places].sort((a, b) => a - b));
    });
    it('puts Fin’s cards after the open payments, so an offer never pushes them off a phone', () => {
        const source = readFileSync('components/demo/today.tsx', 'utf8');
        for (const card of ['<Asking', '<FinReview', '<MonthEndCheck', '<Watching']) { expect(source.indexOf(card), card).toBeGreaterThan(source.indexOf('</Band>'));
            // The entries are the second kind of work, so nothing that Fin offers stands between them and the first.
            expect(source.indexOf('<Counts t'), 'the entries').toBeGreaterThan(-1); expect(source.indexOf(card), card).toBeGreaterThan(source.indexOf('<Counts t')); expect(source.indexOf(card), card).toBeLessThan(source.indexOf('id="cash"')); }
    });
});

describe('what stands open', () => {
    it('is everything that needs a person, in every kind of run', () => {
        for (const [name, c] of Object.entries(all)) {
            const first = atFirst(draw(c)), t = readToday(c)!, shown = t.open.filter(o => first.includes(`${o.payee} ${t.currency} ${o.amount} ${o.needs}`));
            if (t.open.length) expect(shown.length, name).toBeGreaterThan(0); if (t.open.length > shown.length) expect(first, name).toContain(`${t.open.length - shown.length} more need`);
            for (const n of t.notes) expect(first, name).toContain(`${n.title} ${n.detail}`);
            // How many wait stands on the closed line of the entries; for whom, and until when, is inside it.
            if (t.entries?.waiting) { expect(first, name).toMatch(new RegExp(`entr(y|ies) to enter (Check the [^.]+ first\\. |\\d+ to check first\\. )?${t.entries.waiting} more waits?\\.`)); expect(words(draw(c)), name).toContain(t.entries.waits); }
            for (const m of t.months?.list ?? []) if (m.state !== 'agrees') expect(first, `${name} ${m.period}`).toMatch(new RegExp(`(${m.name.slice(0, 3)}|${m.name}) ${m.word}`));
            // Seen, not only read out: on a phone and on paper, where the word under a small month would have no room.
            const seen = atFirst(draw(c).replace(/<(p|span) class="[^"]*\bsr-only\b[^"]*"[^>]*>.*?<\/\1>/gs, ''));
            for (const m of t.months?.list ?? []) if (m.state !== 'agrees') expect(seen, `${name} ${m.period}, in sight`).toMatch(new RegExp(`(${m.name.slice(0, 3)}|${m.name}) ${m.word}`));
            if (t.months) { expect(first, name).toContain(t.months.title); expect(first, name).toContain(t.months.waits); }
        }
    });
    it('is every step of the check when one of them fell short, where "See why" leads', () => {
        const first = atFirst(draw(all.low)), html = draw(all.low), how = html.slice(html.indexOf('id="how"'), html.indexOf('<footer'));
        expect(how).not.toContain('data-fold'); for (const line of traceOf(all.low.stages, false)) expect(first).toContain(line.text);
        expect(atFirst(draw(year))).not.toContain('Identified the documents');
    });
    it('is not the check of a run where nothing is wrong and one step only had too little to go on', async () => {
        const c = await run(SAMPLES.march.slice(0, 2)), html = draw(c), first = atFirst(html);
        expect(readToday(c)).toMatchObject({ high: true, notes: [], checks: { passed: 24, total: 25 } });
        expect(first).toContain('24 of 25 checks passed, 1 step not run'); expect(first).not.toContain('Identified the documents');
        // Why it could not run is still said, behind the line, and why there is no plan stands beside the cash.
        expect(words(html)).toContain('at least 7 are required'); expect(first).toContain(readToday(c)!.cash.noPlan!);
    });
    it('is the check when one failed in a step that did run, also beside one that could not', async () => {
        const failing = (c: ProcessingContext): ProcessingContext => ({ ...c, stages: c.stages.map(s => s.id === 'ANALYZE' ? { ...s, checks: s.checks.map((k, i) => (i ? k : { ...k, passed: false })) } : s) });
        for (const c of [failing(year), failing(await run(SAMPLES.march.slice(0, 2)))]) { expect(readToday(c)!.high).toBe(true); expect(atFirst(draw(c))).toContain('Identified the documents'); }
    });
    it('keeps each result in sight on the line that folds it', () => {
        const first = atFirst(draw(year));
        for (const said of ['17 entries to enter Check the payment to Selangor Demo Hardware first. 1 more waits. Nothing is posted.', 'MYR 417,143.16', '11 of 12 months agree', 'How FinGence checked', '72 of 72 checks passed', '99.7% confidence']) expect(first).toContain(said);
        for (const waits of ['Debit Bank charges, credit Cash at bank', 'Identified the documents']) { expect(first).not.toContain(waits); expect(words(draw(year))).toContain(waits); }
    });
    // "Done without you" over "Entries prepared 17", and "Nothing is posted" below: were they done, or was that work for the reader? People who saw it first asked. The heading claims nothing, and the line says whose part is left.
    it('says on the closed line that entering the prepared entries is the reader\'s part, and that nothing is posted', () => {
        for (const c of [all.march, year, all.settled]) { const first = atFirst(draw(c)); expect(first).toMatch(/\d+ entries to enter/); expect(first).toContain('Nothing is posted.'); expect(first.replaceAll('Nothing is posted.', '')).not.toMatch(/\b(settled|booked|posted|done)\b/i); expect(words(draw(c))).toContain('Your books miss these or differ from the bank. Nothing is posted.'); }
    });
    // Counted with the words only a screen reader or paper gets. It was 561, then under 420, and since 2 January 2027 a thing is said once.
    it('is little enough to take in, by the limit the other results pages keep', () => { expect(atFirst(draw(year).replace(/<svg role="img".*?<\/svg>/gs, '')).split(' ').length).toBeLessThan(345); });
    it('leaves nothing closed on paper', () => { for (const c of Object.values(all)) for (const [tag] of draw(c).matchAll(/<details[^>]*>/g)) expect(tag).toMatch(/data-fold|\sopen=""/); });
});
