import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { FilesDrawn } from '../../components/drawn/files';
import { PastDrawn } from '../../components/drawn/past';
import { FinDays } from '../../components/fin/days';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { filesOf, flowOf, pastOf } from '../../lib/drawn/flows';
import { stateOf, weeksOf } from '../../lib/drawn/mornings';
import { daysOf } from '../../lib/drawn/days';
import { besides, Mornings } from '../../components/inbox/calendar';
import { toCents } from '../../lib/poc-anomalies/source';
import type { Work } from '../../lib/workspace/fin-work';
import type { InboxView, MorningView, Thing } from '../../lib/workspace/inbox';

/** A drawing shows the verified figures and nothing else: these hold each one to the records it is made of. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
let c: ProcessingContext;
beforeAll(async () => { c = await processDocuments(['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'].map(name => ({ name, bytes: new Uint8Array(readFileSync(`public/demo/${name}`)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }))); });

describe('the files of a run', () => {
    it('hold every record and add up to the money in and out', () => {
        const [bank, books, history] = filesOf(c), rows = c.outputs.bankRows.map(r => Number(toCents(r.signedAmount)));
        expect([bank.role, books.role, history.role]).toEqual(['BANK', 'BOOKS', 'HISTORY']); expect([bank.flow.records, books.flow.records, history.flow.records]).toEqual([c.outputs.bankRows.length, c.outputs.reconciliation!.rows.ledger.length, c.outputs.history.rows.length]);
        expect(sum(bank.flow.steps.map(s => s.in))).toBe(sum(rows.filter(v => v > 0))); expect(sum(bank.flow.steps.map(s => s.out))).toBe(-sum(rows.filter(v => v < 0)));
        expect([bank.flow.by, history.flow.by, history.flow.steps.length]).toEqual(['day', 'month', 12]);
    });
    it('keep a day without records as a gap, and draw nothing for no records', () => { const f = flowOf([{ date: '2026-03-01', cents: 5n }, { date: '2026-03-04', cents: -7n }])!; expect(f.steps.map(s => [s.in, s.out])).toEqual([[5, 0], [0, 0], [0, 0], [0, 7]]); expect(flowOf([])).toBeNull(); });
    it('are said in words too', () => { const html = words(renderToStaticMarkup(createElement(FilesDrawn, { context: c }))); expect(html).toMatch(/Bank statement 57 records.*General ledger 57 records.*Bank history \d+ records/); expect(html).toContain('money in and money out by day'); });
});
describe('a payment beside what its payee was paid before', () => {
    it('has every earlier payment once, and the most of them is the one the finding names', () => {
        const p = pastOf(c, 'BANK-DEMO-0035')!, html = words(renderToStaticMarkup(createElement(PastDrawn, { past: p, currency: 'MYR' })));
        expect(p.now.cents).toBe(685_000n); expect(p.most.cents).toBe(86_511n); expect(c.outputs.anomalyResolution!.items.find(a => a.row.rowId === 'BANK-DEMO-0035')!.summary).toContain('MYR 865.11');
        expect(p.before.every((b, i) => b.day <= p.now.day && (!i || b.day >= p.before[i - 1].day))).toBe(true); expect(html).toContain(`was paid ${p.before.length} times before, never more than MYR 865.11`); expect(html).toContain('This payment is MYR 6,850.00');
        const march = c.outputs.bankRows.filter(r => r.counterparty === c.outputs.bankRows.find(x => x.rowId === 'BANK-DEMO-0035')!.counterparty && r.date.startsWith('2026-03') && (r.date < '2026-03-18' || (r.date === '2026-03-18' && r.rowId < 'BANK-DEMO-0035'))).length;
        expect(p.before.filter(b => b.date.startsWith('2026-03'))).toHaveLength(march);
        // Another one on the same day comes after it, as in the rule: it is not among those before, and this one is before that.
        const next = c.outputs.bankRows.find(r => r.rowId === 'BANK-DEMO-0036')!; expect(next.date).toBe('2026-03-18'); expect(p.before.some(b => b.day === p.now.day)).toBe(false); expect(pastOf(c, 'BANK-DEMO-0036')!.before.at(-1)).toMatchObject({ day: p.now.day, cents: 685_000n });
    });
    it('is not drawn for money that came in, for a record that is not there, or without enough before it', () => { const receipt = c.outputs.bankRows.find(r => toCents(r.signedAmount) > 0n)!; expect(pastOf(c, receipt.rowId)).toBeNull(); expect(pastOf(c, 'x')).toBeNull(); expect(pastOf({ ...c, outputs: { ...c.outputs, history: { ...c.outputs.history, accepted: false }, bankRows: c.outputs.bankRows.filter(r => r.rowId === 'BANK-DEMO-0035') } }, 'BANK-DEMO-0035')).toBeNull(); });
});
describe('the mornings', () => {
    const thing = (more: object = {}) => ({ id: 't', kind: 'OPEN', settledOn: null, notUseful: false, content: {}, ...more }) as Thing, m = (day: string, status: string, things: Thing[] = []) => ({ id: day, day, status, things }) as unknown as MorningView;
    const view = (today: string, ...mornings: MorningView[]) => ({ inbox: null, today, due: today, mornings }) as InboxView;
    it('need somebody only while something said still stands: not once it is settled, put away or explained, and never for news', () => {
        expect(stateOf(m('2026-12-28', 'FOUND', [thing()]))).toBe('need'); for (const over of [{ settledOn: '2026-12-29' }, { notUseful: true }, { explainedBy: 'Ana' }, { kind: 'WATCH' }]) expect(stateOf(m('2026-12-28', 'FOUND', [thing(over)])), JSON.stringify(over)).toBe('found');
        expect([stateOf(m('x', 'QUIET')), stateOf(m('x', 'FAILED')), stateOf(m('x', 'RUNNING'))]).toEqual(['quiet', 'failed', 'running']);
    });
    it('stand on their own weekday, across a year, with nothing for a day still to come', () => {
        const { days, weeks } = weeksOf(view('2026-12-30', m('2026-12-30', 'QUIET'), m('2026-12-18', 'FAILED'))); expect(days).toBe(5); expect(weeks).toHaveLength(3); expect(weeks[0].map(d => d?.date.slice(8) ?? null)).toEqual(['28', '29', '30', null, null]); expect(weeks[2][4]).toMatchObject({ date: '2026-12-18', state: 'failed' }); expect(weeks[0][0]!.state).toBe('none');
        expect(weeksOf(view('2027-01-04', m('2027-01-02', 'QUIET'))).days).toBe(7); expect(weeksOf(view('2026-12-30')).weeks).toEqual([]);
    });
});
it('a day that was looked at twice can be opened for the morning that is not on the page, and a day that is on it whole cannot', () => {
    const at = (id: string, day: string) => ({ id, day, status: 'QUIET', things: [] }) as unknown as MorningView, [a, b, c1] = [at('a', '2026-12-30'), at('b', '2026-12-30'), at('c', '2026-12-29')], draw = (...mornings: MorningView[]) => renderToStaticMarkup(createElement(Mornings, { data: { inbox: null, today: '2026-12-30', due: '2026-12-29', mornings } as InboxView, shown: a } as never, (() => null) as never));
    expect(draw(a, b, c1).match(/<button/g)).toHaveLength(2); expect(draw(a, c1).match(/<button/g)).toHaveLength(1); expect(besides({ date: '2026-12-30', state: 'quiet', mornings: [a, b] }, a)).toEqual([b]);
});
it('no morning is out of reach: one from months ago has its week, the empty weeks before it are left out, and so has one the clock calls tomorrow', () => {
    const at = (day: string) => ({ id: day, day, status: 'QUIET', things: [] }) as unknown as MorningView, days = ['2026-12-31', '2026-12-28', '2026-09-02', '2026-06-10'], { weeks } = weeksOf({ inbox: null, today: '2026-12-30', due: '2026-12-29', mornings: days.map(at) } as InboxView);
    expect(weeks.flat().flatMap(d => d?.mornings.map(m => m.day) ?? []).sort()).toEqual([...days].sort()); expect(weeks).toHaveLength(9); expect(weeks[7].some(d => d?.mornings.length)).toBe(true); expect(weeks[0].map(d => d?.date.slice(8) ?? null)).toEqual(['28', '29', '30', '31', null]);
});
it('Fin\'s days are days of the calendar, each once, also where the clock changes', () => {
    for (const [zone, since] of [['America/New_York', '2026-10-10T03:30:00Z'], ['Europe/Berlin', '2026-10-01T22:30:00Z'], ['Asia/Kuching', '2026-11-28T16:30:00Z']]) {
        const works = [{ id: 'w', at: '2026-10-25T01:30:00Z', byItself: true } as Work, { id: 'x', at: '2026-11-01T06:30:00Z', byItself: false } as Work], days = daysOf(works, since, false, zone).map(d => d.day); expect(days).toHaveLength(31); expect(new Set(days).size).toBe(31); expect(days.every((d, i) => !i || Date.parse(d) - Date.parse(days[i - 1]) === 86_400_000), zone).toBe(true);
    }
    expect(daysOf([{ id: 'x', at: '2026-11-01T06:30:00Z', byItself: false } as Work], '2026-10-10T03:30:00Z', false, 'America/New_York').filter(d => d.works.length).map(d => d.day)).toEqual(['2026-11-01']);
});
it('Fin\'s days have a pixel for each piece of work, and say when the list does not reach back', () => {
    const w = (at: string, byItself: boolean, i: number) => ({ id: `w${i}`, at, byItself }) as Work, draw = (cut: boolean) => renderToStaticMarkup(createElement(FinDays, { works: [w('2026-12-20T03:00:00Z', true, 1), w('2026-12-20T04:00:00Z', false, 2), w('2026-12-22T04:00:00Z', true, 3)], since: '2026-11-28T04:00:00Z', cut, name: 'Mira' }));
    expect(draw(false).match(/aspect-square/g)).toHaveLength(3); expect(words(draw(false))).toContain('Mira worked on 2 days between 28 Nov and 28 Dec'); expect(words(draw(false))).toContain('most on 20 Dec: 2 times.'); expect(draw(true)).toContain('border-dotted'); expect(draw(false)).not.toContain('border-dotted');
    expect(words(renderToStaticMarkup(createElement(FinDays, { works: [w('2026-12-20T03:00:00Z', true, 1)], since: '2026-11-28T04:00:00Z', cut: false, name: 'Mira' })))).toContain('most on 20 Dec: 1 time.');
});
