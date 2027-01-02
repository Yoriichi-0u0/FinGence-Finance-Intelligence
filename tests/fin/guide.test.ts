import { beforeAll, describe, expect, it } from 'vitest';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import { AT, roundOf, type GuideInput } from '../../lib/fin/guide';
import { FIN_LINKS } from '../../lib/fin/contracts';
import { needsYou } from '../../lib/demo/attention';
import type { MorningView, Thing } from '../../lib/workspace/inbox';
import { itemOf, type Work } from '../../lib/workspace/work';
import { booksStopInFebruary, flagging, run, SAMPLES, settled } from '../today/samples';
import { processDocuments } from '../../lib/demo/pipeline';
import { papersThrough } from '../../lib/inbox/company';

/** Where Fin takes a person, and in which order. */
let year: ProcessingContext, two: ProcessingContext;
beforeAll(async () => { year = await run(SAMPLES.year); two = flagging(year, year.outputs.bankRows.slice(0, 2).map(r => r.rowId)); }, 60_000);
const round = (more: Partial<GuideInput>) => roundOf({ context: null, work: null, questions: 0, morning: null, ...more }), items = (c: ProcessingContext) => needsYou(c).map(itemOf);
const on = (c: ProcessingContext, item: string, more: Partial<Work>): Work => ({ processingId: c.processingId, item, state: 'TAKEN', by: 'ben@example.invalid', mine: false, gone: false, note: null, at: '', ...more });
const thing = (id: string, more: Partial<Thing> = {}): Thing => ({ id, kind: 'OPEN', content: { title: `MYR 1.00 to ${id}`, sentences: [], by: null, end: { kind: 'ASK', text: 'The invoice for it. Then ask who ordered it.' }, item: `bank:${id}`, asked: null }, settledOn: null, notUseful: false, ...more });

describe('with a period open', () => {
    it('stops at every open record, says how much, whose and what to do, and stands at its card', () => {
        const stops = round({ context: two }); expect(stops.filter(s => s.kind === 'RECORD').map(s => s.at).sort()).toEqual(items(two).sort());
        for (const s of stops) { expect(FIN_LINKS).toContain(s.page); expect(s.about).toMatch(/^MYR [\d,]+\.\d{2} (to|from) .+, .+$/); expect(s.say).toMatch(/^[A-Z].+\.$/); expect(s.say).not.toMatch(/MYR/); expect(s.why).toMatch(/^[A-Z].+[^.]\.$/); }
    });
    it('begins with what this person took, and leaves out what a teammate is on or anyone finished', () => {
        const [a, b, c] = items(two), last = round({ context: two, work: [on(two, c, { mine: true })] }); expect(last[0]).toMatchObject({ at: c }); expect(last[0].why).toBe('You said you would look into it.'); expect(last).toHaveLength(3);
        expect(round({ context: two, work: [on(two, a, {}), on(two, b, { state: 'DONE', mine: true })] }).map(s => s.at)).toEqual([c]);
        expect(round({ context: two, work: [on(two, a, { gone: true })] })).toHaveLength(3); expect(round({ context: two, work: [{ ...on(two, a, {}), processingId: 'another' }] })).toHaveLength(3);
    });
    it('then Fin\'s own questions, and never the report while something is open, also when others are on all of it', () => {
        expect(round({ context: two, questions: 1 }).at(-1)).toMatchObject({ kind: 'QUESTION', at: AT.question, page: '/' }); expect(round({ context: two, work: items(two).map(i => on(two, i, {})) })).toEqual([]);
    });
    it('ends at the report once nothing is left, in the words of Today', () => { const [only, ...rest] = round({ context: settled(year) }); expect(rest).toEqual([]); expect(only).toMatchObject({ kind: 'REPORT', page: '/reports', at: null }); expect(only.say).toMatch(/^Every payment and receipt is explained.*The report is ready\.$/); });
    it('begins with what is not in the figures, because it can be the other half of an open payment', () => {
        const held = { ...two, outputs: { ...two.outputs, heldBack: [{} as never] } }, kinds = round({ context: held, work: [on(two, items(two)[0], { mine: true })] }).map(s => s.kind); expect(kinds).toEqual(['SET_ASIDE', 'RECORD', 'RECORD', 'RECORD']); expect(round({ context: held })[0]).toMatchObject({ at: AT.heldBack, page: '/data' });
    });
    it('keeps the name of a stop, so one that was passed over stays passed over', () => expect(round({ context: two }).map(s => s.key)).toEqual(round({ context: two, questions: 2 }).slice(0, -1).map(s => s.key)));
});
describe('what Fin says', () => {
    it('is short for every sample and the inbox company, and is not the same as why', async () => {
        const inbox = await processDocuments(papersThrough('2026-12-25').map(f => ({ name: f.name, bytes: new TextEncoder().encode(f.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const })));
        for (const c of [two, year, inbox, await run(SAMPLES.march), await run(SAMPLES.quarter), await booksStopInFebruary(), settled(year)]) for (const s of round({ context: c, questions: 2 })) { expect(s.say.length, s.say).toBeLessThanOrEqual(110); expect(s.why!.length, s.why!).toBeLessThanOrEqual(150); expect(s.why).not.toBe(s.say); }
    });
});
describe('without a period', () => {
    const morning = (things: Thing[]) => ({ status: 'FOUND', things }) as unknown as MorningView;
    it('goes through what is new in the inbox and still stands', () => {
        const stops = round({ morning: morning([thing('a'), thing('b', { explainedBy: 'Ben' }), thing('c', { notUseful: true }), thing('d', { settledOn: '2026-12-28' })]) });
        expect(stops).toEqual([{ key: 'morning:a', kind: 'MORNING', page: '/inbox', at: 'bank:a', about: 'MYR 1.00 to a', say: 'Find: The invoice for it.', why: 'It was new in these papers, and nobody has settled it.', go: 'Show me' }]);
    });
    it('says what Fin saw as the reason, when it is one short sentence', () => {
        const saw = (...sentences: Thing['content']['sentences']) => round({ morning: morning([{ ...thing('a'), content: { ...thing('a').content, sentences } }]) })[0].why, value = { value: 'MYR 865.11', ref: 'F1', label: '', sources: [], sourceCount: 0 };
        expect(saw([{ text: 'The most before was ' }, value, { text: '. It is new.' }], [{ text: 'More.' }])).toBe('The most before was MYR 865.11. It is new.'.split(' It')[0]); expect(saw([{ text: `${'word '.repeat(40)}.` }])).toBe('It was new in these papers, and nobody has settled it.'); expect(saw()).toBe('It was new in these papers, and nobody has settled it.');
    });
    it('or shows where to begin', () => { for (const m of [null, morning([])]) expect(round({ morning: m })).toMatchObject([{ kind: 'BEGIN', page: '/data' }]); });
});
