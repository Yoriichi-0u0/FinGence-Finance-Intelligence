import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { unidentifiedItems } from '../../lib/reconciliation/identify';
import { entriesOf, readToday } from '../../lib/today';
import { CONFIDENCE_DEFINITION } from '../../components/demo/confidence';
import { booksStopInFebruary, flagging, run, SAMPLES, settled } from './samples';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const { Band, cardsIn } = await import('../../components/demo/today');
const { MonthsMosaic } = await import('../../components/drawn/mosaic');
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const draw = (c: ProcessingContext) => { if (!isReady(c)) throw Error('no results'); return renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoModule, { view: 'today', context: c }))); };
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const headings = (html: string, level: 1 | 2) => [...html.matchAll(new RegExp(`<h${level}[^>]*>(.*?)</h${level}>`, 'gs'))].map(m => words(m[1]).trim());

/** The colored band under the headline, with what needs a person. */
const bandOf = (page: string) => page.slice(page.indexOf('data-needs-band'), page.indexOf('data-after-band'));

let march: ProcessingContext, quarter: ProcessingContext, year: ProcessingContext, html: string, text: string;
beforeAll(async () => { [march, quarter, year] = await Promise.all([SAMPLES.march, SAMPLES.quarter, SAMPLES.year].map(f => run(f))); html = draw(year); text = words(html); });

describe('the page', () => {
    it('reads from the one thing to know to how it was checked', () => {
        expect(headings(html, 1)).toEqual(['One payment has no explanation']);
        // The entries are the second kind of work, so they stand before what FinGence did: a finance person had to find them further down.
        expect(headings(html, 2)).toEqual(['17 entries to enter', 'Cash at the bank, 31 December 2025', 'Where each 100 that came in went', 'In and out', 'The 2025 report', 'All payments and receipts', 'How FinGence checked']);
    });
    it('says whose figures these are, for when, and in what currency', () => { expect(text).toContain('Rimba Demo Furniture (Synthetic) · 2025 · MYR'); });
    it('hangs the open payment as a link to the page that holds it', () => {
        const tag = html.match(/<a [^>]*href="\/anomalies"[^>]*>(?:(?!<\/a>).)*Kilat(?:(?!<\/a>).)*<\/a>/s)![0];
        expect(words(tag)).toMatch(/21 October Kilat Demo Trading MYR −7,450\.00 Not in your books\. Find out what it was for and enter it in your accounting system\. Then upload the new ledger on Documents\. See details/);
    });
    it('gives cash in, cash out, net movement, the balance and the plan', () => {
        expect(text).toContain('MYR 417,143.16'); expect(text).toMatch(/Cash in 1,[\d,]+\.\d\d/); expect(text).toMatch(/Cash out 1,[\d,]+\.\d\d/); expect(text).toContain('Net movement +193,902.90');
        expect(text).toContain('467,257.62'); expect(text).toMatch(/January 2026, planned: 467,257\.62 ± 23,765\.67/);
    });
    it('draws the range for every planned month that has a tested one, also when the history only tests the first few', () => {
        /** The months the shaded range covers: it starts at today's point and has an upper and a lower one for each month. */
        const ranged = (c: ProcessingContext) => { const d = /<path data-range="" d="([^"]+)"/.exec(draw(c))?.[1]; return d ? (d.match(/[ML]/g)!.length - 1) / 2 : 0; };
        const tested = (c: ProcessingContext) => { const plan = c.outputs.cashPlan!; return plan.status === 'AVAILABLE' ? plan.projection.filter(p => p.range !== null).length : 0; };
        expect([march, quarter, year].map(tested)).toEqual([3, 3, 6]); expect([march, quarter, year].map(ranged)).toEqual([3, 3, 6]);
    });
    it('gives how far to trust the figures before the money itself (SAIC, 12 November)', () => { expect(text.indexOf('99.7% confidence')).toBeGreaterThan(0); expect(text.indexOf('99.7% confidence')).toBeLessThan(text.indexOf('Cash in ')); });
    it('links the report and every page its figures come from', () => {
        expect(words(html.match(/<a [^>]*href="\/reports\?print=1"[^>]*>.*?<\/a>/s)![0])).toContain('Download report');
        for (const page of ['/transactions', '/reconciliation', '/analytics', '/forecasting', '/anomalies']) expect(html, page).toMatch(new RegExp(`href="${page}(#[a-z-]+)?"`));
    });
    it('has a place on the page for every link within it', () => {
        for (const c of [march, quarter, year]) { const page = draw(c); for (const [, id] of page.matchAll(/href="#([^"]+)"/g)) expect(page, id).toContain(`id="${id}"`); }
    });
    // The brief, 2 January 2027: figures are the picture. Before, a small tile with a sign stood at each part.
    it('has one circle for each month, one dot for each check, and one cloth', () => {
        for (const c of [march, quarter, year]) { const page = draw(c), t = readToday(c)!; expect(page.match(/data-cloth/g)).toHaveLength(1); expect(page).not.toContain('data-tile'); expect(page.match(/class="half-bank"/g)).toHaveLength(t.circles.length); expect(page.match(/viewBox="0 0 20 20"/g)).toHaveLength(t.checks.total); }
    });
    it('closes the circles of the months that agree and no other, and leaves the half open that has nothing', () => {
        const list = (c: ProcessingContext) => readToday(c)!.circles; expect(list(settled(year)).every(m => m.mark === 'closed' && !m.missing)).toBe(true);
        expect(list(year).filter(m => m.mark !== 'closed').map(m => [m.name, m.missing])).toEqual([['October', 'books']]); const html = draw(year); expect(html.match(/class="half-bank"/g)).toHaveLength(12); expect(html.match(/class="half-books"/g)).toHaveLength(11); expect(html.slice(html.indexOf('The months, bank and books')).match(/stroke-dasharray="7 6"/g)).toHaveLength(1);
    });
    // People who saw the page for the first time took a second button beside the card for the same thing, and the cloth for decoration.
    it('has one thing to press on the band, and a cloth that says what its shapes are', () => {
        const band = bandOf(html); expect(band.match(/See details/g)).toHaveLength(1); expect(html.match(/See details/g)).toHaveLength(1);
        const source = readFileSync('components/demo/today.tsx', 'utf8'); /* One over the sheet where it is narrow, and one in it where there is room; never both in sight. */ expect(source.match(/<FinOffer/g)).toHaveLength(2); expect(source).toMatch(/@\[56rem\]:hidden"><FinOffer/); expect(source).toMatch(/guide=\{offers \? <div className=\{`[^`]*@max-\[56rem\]:hidden/); expect(source.indexOf('<FinOffer')).toBeGreaterThan(source.indexOf('</Band>'));
        expect(text).toContain('A bigger shape is more money.');
    });
    // The owner, 31 December 2026, about the woven picture: "Move it down". Nobody who saw the page for the first time needed it to find the problem.
    it('gives the figures before the picture, and keeps near the top what was compared and Fin\'s offer to lead', () => {
        for (const c of [march, quarter, year, settled(year)]) {
            const page = draw(c), at = (s: string) => { const i = page.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; }, places = [at('data-needs-band'), at('data-after-band'), at('On both sides'), at('id="cash"'), at('data-cloth'), at('How to read the cloth'), at('id="how"')];
            expect(places).toEqual([...places].sort((a, b) => a - b)); expect(bandOf(page)).not.toContain('data-cloth');
        }
        const source = readFileSync('components/demo/today.tsx', 'utf8'); expect(source.indexOf('<FinOffer')).toBeLessThan(source.indexOf('<Counts t'));
    });
    // A finance person who saw the page first took the headline for all there was to do, and found the 17 entries further down.
    // The sentence that named both kinds is gone: the card is the first, and the entries themselves stand right under it as the second.
    it('has the second kind of work, the entries, right under the card, by its number', () => {
        const near = (c: ProcessingContext) => { const page = draw(c); return page.slice(page.indexOf('data-after-band'), page.indexOf('On both sides')); };
        expect(words(near(year))).toMatch(/^[^>]*> 17 entries to enter Check the payment to Selangor Demo Hardware first\. 1 more waits\. Nothing is posted\. /); expect(near(year)).toContain('id="entries"');
        expect(words(near(settled(year)))).toContain(' 18 entries to enter '); expect(words(near(flagging(year, year.outputs.bankRows.slice(0, 5).map(r => r.rowId))))).toContain(' 17 entries to enter ');
        expect(words(near({ ...march, quarantine: [{ kind: 'HISTORY', reference: 'x.csv', status: 'NOT_CONSISTENT', reason: 'x' }] }))).toContain(' 6 entries to enter ');
        const none = { ...march, outputs: { ...march.outputs, resolution: { ...march.outputs.resolution!, entries: [] } } }; expect(words(near(none))).not.toContain('to enter'); expect(headings(draw(none), 1)[0]).toBe('Every payment and receipt is explained');
    });
    // FinGence never sends money, and what the bank had says nothing about the books.
    it('never sounds as if FinGence had sent money, or as if the books were right', () => {
        for (const c of [march, quarter, year]) { const page = draw(c); expect(words(page)).not.toMatch(/on (its|their) way|already right|\b(sent|paid out) by FinGence/i); expect(words(page)).toContain('Not at the bank yet'); expect(page).not.toContain('data-sign="way"'); expect(words(page)).toMatch(/Cash at the bank, \d+ \w+ \d{4} /); }
    });
    it('marks every open payment in the picture, also those the band has no room for', () => {
        const several = flagging(settled(year), year.outputs.bankRows.slice(0, 5).map(r => r.rowId)), picture = (c: ProcessingContext) => { const page = draw(c); return page.slice(page.indexOf('id="cloth"'), page.indexOf('id="how"')); };
        expect(bandOf(draw(several)).match(/See details/g)).toHaveLength(3); expect(picture(several).match(/<circle/g)).toHaveLength(5); expect(picture(year).match(/<circle/g)).toHaveLength(1); expect(picture(year)).toMatch(/bg-\[var\(--need\)\][^"]*">October</); expect(picture(march)).not.toMatch(/<circle|--need\)/);
    });
    it('puts as many cards beside each other as have room to be read, and never more than three', () => {
        expect([288, 326, 358, 398, 611, 612, 736, 880, 924, 1200, 2000].map(cardsIn)).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
        for (let room = 240; room < 1400; room++) { const n = cardsIn(room); expect((room - 12 * (n - 1)) / n, `${room}`).toBeGreaterThanOrEqual(Math.min(room, 300)); expect(n).toBeGreaterThanOrEqual(cardsIn(room - 1)); }
        // The most serious first, as Fin's round has them, and not by date.
        const many = flagging(year, year.outputs.bankRows.slice(0, 24).map(r => r.rowId)), seen = words(bandOf(draw(many))), first = readToday(many)!.open.slice(0, 3).map(o => seen.indexOf(`${o.payee} MYR ${o.amount}`)); expect(Math.min(...first)).toBeGreaterThan(-1); expect(first).toEqual([...first].sort((a, b) => a - b));
        // Never cut by a page break, and as high as each other however long their words are.
        const band = bandOf(draw(flagging(year, year.outputs.bankRows.slice(0, 24).map(r => r.rowId)))); expect(/<ul [^>]*aria-label="Needs you"[^>]*>/.exec(band)![0]).toContain('print:break-inside-avoid'); expect(band.match(/<li [^>]*grid-rows-subgrid/g)).toHaveLength(3);
        expect(band.indexOf('22 more need you')).toBeLessThan(band.indexOf('aria-label="Needs you"'));
    });
    it('gives a phone one payment in a row, with the amount beside the name, and says what to do once where it is the same for all', () => {
        const some = readToday(flagging(settled(year), year.outputs.bankRows.slice(0, 5).map(r => r.rowId)))!.open, at = (open: typeof some, start: number) => words(renderToStaticMarkup(createElement(Band, { open, currency: 'MYR', start, still: true, words: null } as unknown as Parameters<typeof Band>[0], (() => null) as never)));
        const same = some.map(o => ({ ...o, needs: 'Find out what it was for.' })), phone = at(same, 358); for (const o of same.slice(0, 3)) expect(phone).toContain(`${o.payee} MYR ${o.amount} ${o.date} See details`);
        expect(phone.match(/Find out what it was for\./g)).toHaveLength(1); expect(phone).toContain('The first three are here. 2 more need you');
        const own = same.map((o, i) => ({ ...o, needs: `Reason ${i}.` })), each = at(own, 358); for (const o of own.slice(0, 3)) expect(each).toContain(`${o.amount} ${o.date} See details ${o.needs}`);
    });
    it('has an entry waiting only for records that need somebody, one for each, and names the payee only where there is one of both', () => {
        for (const c of [march, quarter, year, settled(year), flagging(year, year.outputs.bankRows.slice(0, 5).map(r => r.rowId))]) {
            const t = readToday(c)!, waits = unidentifiedItems(c.outputs.resolution).map(i => `bank:${i.bankRecordId}`); for (const id of waits) expect(t.open.map(o => o.id)).toContain(id); if (!t.entries) continue;
            expect(t.entries.waiting).toBe(waits.length); expect(entriesOf(c.outputs.resolution, new Map(), [])!.waits, 'nothing open to point at').not.toMatch(/need you|^The entry for/); expect(t.entries.waits === '').toBe(!t.entries.waiting); expect(/^The entry for /.test(t.entries.waits)).toBe(t.open.length === 1 && waits.length === 1);
        }
    });
    it('never speaks of one entry where more of them wait', () => {
        const r = year.outputs.resolution!, draft = r.entries.find(e => /to be identified/i.test(`${e.debit.account} ${e.credit.account}`))!, two = entriesOf({ ...r, entries: [...r.entries, draft] }, new Map(), readToday(year)!.open)!;
        expect(two.waiting).toBe(2); expect(two.waits).toMatch(/^Two more entries wait until you know what they were for/);
    });
    // The entry that waits is always for a record that already needs somebody (unidentifiedItems is a part of needsYou), so it must not look like a second thing.
    it('says that an entry which waits is for the payment at the top, without a second coral', () => {
        const line = (c: ProcessingContext) => { const page = draw(c); return page.slice(page.indexOf('id="entries"'), page.indexOf('See each reason')); };
        expect(line(year)).not.toMatch(/--need\b|flat-coral/); expect(words(line(year))).toContain('The entry for Kilat Demo Trading waits until you know what it was for.'); expect(words(line(year))).not.toMatch(/\bmore entr/);
        // Hidden behind others on the band, it is not said to be there.
        expect(words(line(flagging(year, year.outputs.bankRows.slice(0, 24).map(r => r.rowId))))).toContain('One more entry waits until you know what it was for: it is one of those that need you.');
    });
    // The owner, 30 December 2026: "eye leading on what need helps". One coral block says it, and the rest of the page only points to it.
    it('has coral only for what needs a person: one block for it, and small marks where the same thing comes up again', () => {
        const coral = (page: string) => (page.match(/--need\b(?!-)|flat-coral/g) ?? []).length;
        expect(coral(bandOf(html))).toBeGreaterThan(0); expect(coral(draw(march))).toBe(0); expect(coral(draw(settled(year)))).toBe(0);
        // With something open, no other button on the page is as loud as the one that leads to it.
        expect(html.match(/press-solid/g)).toHaveLength(1); expect(draw(march).match(/press-solid/g)).toHaveLength(1); expect(words(draw(march).slice(draw(march).indexOf('press-solid')))).toMatch(/^[^>]*> ?Download report/);
    });
    it('names each month under its circle, in full to a screen reader, and says in words which one waits', () => {
        const months = html.slice(html.indexOf('The months, bank and books'), html.indexOf('data-needs-band')), names = [...months.matchAll(/<abbr title="([^"]+)"[^>]*>([^<]+)<\/abbr>/g)]; expect(names.map(m => m[2][0]).join('')).toBe('JFMAMJJASOND');
        for (const [, name, short] of names) expect(name.startsWith(short)).toBe(true); expect(words(months)).toContain('Oct Waits'); expect(months).toMatch(/<span class="(?![^"]*sr-only)[^"]*">Waits<\/span>/); expect(months).toMatch(/<span class="sr-only">Agrees<\/span>/);
    });
    it('keeps the months readable for one month, a quarter and more than a year', () => {
        const of = (n: number) => renderToStaticMarkup(createElement(MonthsMosaic, { list: Array.from({ length: n }, (_, i) => ({ ...readToday(year)!.circles[0], period: `20${25 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}` })) }));
        for (const [n, columns, fill] of [[1, 1, 0], [3, 3, 0], [5, 3, 1], [7, 4, 1], [12, 6, 0], [15, 12, 9], [24, 12, 0]]) { const html = of(n); expect(html, `${n}`).toContain(`grid-cols-${columns} `); expect(html.match(/<li aria-hidden/g) ?? [], `${n}`).toHaveLength(fill); }
    });
    it('shows no record identifiers to a Finance user', () => { expect(text).not.toMatch(/\b(BANK|GL)-[A-Z0-9]+-\d|\bCE-\d/); });
});

describe('what it must say', () => {
    it('keeps the confidence figure by name, with what it means', () => {
        expect(text).toContain('Processing confidence 99.7%'); expect(text).toContain(CONFIDENCE_DEFINITION);
        expect(text).toContain('What FinGence cannot explain is flagged, never treated as fact.');
    });
    it('keeps the limits of bank cash, and that entries are not posted', () => {
        expect(text).toContain('Bank cash is not revenue, expenses or profit, and an account is named only when your books or the bank’s wording prove it.');
        expect(text).toContain('Your books miss these or differ from the bank. Nothing is posted.'); expect(text).toContain('The entry for Kilat Demo Trading waits until you know what it was for.');
    });
    it('lists every stage with its own checks', () => {
        const how = words(html.slice(html.indexOf('id="how"')));
        for (const s of year.stages.filter(x => x.checks.length)) expect(how, s.id).toContain(`${s.checks.filter(k => k.passed).length} of ${s.checks.length}`);
    });
    it('explains in full when confidence is not high, where the page sends you for it', () => {
        expect(html).not.toContain('aria-label="Processing confidence"');
        const low = draw({ ...year, documents: year.documents.map(d => d.role === 'GENERAL_LEDGER' ? { ...d, source: { kind: 'OCR', confidence: 60 } as never } : d) });
        expect(headings(low, 1)).toEqual(['Do not rely on the figures for 2025 yet']);
        expect(low.slice(low.indexOf('id="how"'))).toContain('aria-label="Processing confidence"'); expect(words(low)).toContain('Check first · 1');
    });
    it('names a month that was never compared and draws it as such', async () => {
        const page = words(draw(settled(await booksStopInFebruary())));
        expect(page).not.toMatch(/Every payment|Nothing is open|\. Left for you/); expect(page).toContain('1 month not compared March 2026: only the bank statement covers it.'); expect(page).toContain('March Not compared');
    });
});

describe('what it must never offer', () => {
    it('has no approval, signature or undo: nothing on this page can be changed', () => {
        for (const c of [march, quarter, year]) { const page = draw(c); expect(words(page)).not.toMatch(/\b(approve|reject|undo|sign|signed|confirm)\b/i); expect(page).not.toMatch(/<(button|textarea|select)/); }
    });
    it('does not say that AI made what plain rules made', () => { expect(text).toContain('rule-based processing in your browser, not live AI'); expect(text.replaceAll('not live AI', '')).not.toMatch(/\bAI\b|\bFin (checked|prepared|drafted|matched)/); });
});

describe('a month that agrees and still holds something to look at', () => {
    it('carries a small coral count, says so in words, and stays a month that agrees', () => {
        const c = flagging(settled(year), year.outputs.bankRows.slice(0, 5).map(r => r.rowId)), held = readToday(c)!.circles.filter(m => m.look && m.state === 'agrees'), months = (x: ProcessingContext) => { const page = draw(x); return page.slice(page.indexOf('The months, bank and books'), page.indexOf('data-needs-band')); };
        expect(held.length).toBeGreaterThan(0); for (const m of held) expect(words(months(c))).toMatch(new RegExp(`${m.name.slice(0, 3)} Agrees , ${m.look} ${m.look === 1 ? 'needs' : 'need'} you ${m.look} `));
        expect(words(draw(c))).toContain(readToday(c)!.months!.waits); expect(words(months(settled(year)))).not.toMatch(/needs? you/);
    });
});

describe('Anomalies', () => {
    const anomalies = (c: ProcessingContext) => { if (!isReady(c)) throw Error('no results'); return renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoModule, { view: 'anomalies', context: c }))); }, band = (h: string) => h.slice(h.indexOf('selvedge'), h.indexOf('aria-label="Already settled"'));
    it('shows what is flagged on the band, with the one next step, as Today does', () => {
        const h = band(anomalies(year)); expect(h).toContain('1 needs you'); expect(h).toContain('need-box'); expect(h).toMatch(/<a [^>]*href="\/data"[^>]*>Upload new ledger/); expect(h.match(/Upload new ledger/g)).toHaveLength(1);
    });
    it('keeps a long list off the band after the first three, and loses none of it', () => {
        const flagged = year.outputs.anomalyResolution!.items.find(x => x.resolution === 'FLAGGED')!, more = Array.from({ length: 5 }, (_, i) => ({ ...flagged, row: { ...flagged.row, rowId: `${flagged.row.rowId}-${i}` } }));
        const h = anomalies({ ...year, outputs: { ...year.outputs, anomalyResolution: { ...year.outputs.anomalyResolution!, items: [...more, ...year.outputs.anomalyResolution!.items.filter(x => x !== flagged)] } } });
        const [first, rest] = h.split('<ol start="4"'); expect(first.match(/class="need-box/g)).toHaveLength(3); expect(rest.match(/class="need-box/g)).toHaveLength(2);
    });
});

describe('runs of other shapes', () => {
    it('ends a single month with its report instead of a grid of one', () => {
        const page = draw(march);
        expect(headings(page, 2)).toEqual(['6 entries to enter', 'Cash at the bank, 31 March 2026', 'Where each 100 that came in went', 'In and out', 'The March 2026 report', 'All payments and receipts', 'How FinGence checked']);
    });
    it('hangs the first few and says where the rest are', () => {
        const page = words(draw(flagging(year, year.outputs.bankRows.slice(0, 24).map(r => r.rowId))));
        expect(page.match(/See details/g)).toHaveLength(3); expect(page).toMatch(/22 more need you: 21 on Anomalies and 1 on Reconciliation/);
        expect(page).toMatch(/The first three are here\..* 17 entries to enter /);
    });
    it('names the page once when the rest are all on it', () => {
        const page = words(draw(flagging(settled(year), year.outputs.bankRows.slice(0, 5).map(r => r.rowId))));
        expect(page).toMatch(/2 more need you, on Anomalies/); expect(page).toMatch(/The first three are here\..* 1[78] entries to enter /);
    });
    it('shows the change in cash, and why there is no plan, without a bank history', async () => {
        const page = draw(await run(SAMPLES.march.slice(0, 2)));
        expect(headings(page, 2)).toContain('What your cash did'); expect(words(page)).toContain('MYR +28,232.01'); expect(words(page)).not.toContain('Planned for');
    });
});
