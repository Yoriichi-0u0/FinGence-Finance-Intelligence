import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
import { asksOf, stillToAsk, type TeamAnswer } from '../../lib/fin/asks';
import { AT, roundOf, type Stop } from '../../lib/fin/guide';
import { nextOf, standOf } from '../../lib/fin/round';
import type { ProcessingContext } from '../../lib/demo/pipeline';
import type { Round } from '../../components/fin/round-context';
import { run, SAMPLES } from '../today/samples';
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { AskingShown } = await import('../../components/fin/asking');
const { RoundContext } = await import('../../components/fin/round-context');

/** Fin stands at its own question, and somebody answers or skips the last one: Fin stays and says so, instead of being gone while its round goes on. */
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
let c: ProcessingContext, question: Stop; const answered = (words: string | null): TeamAnswer[] => asksOf(c).map((a, i) => ({ id: `a${i}`, kind: a.kind, direction: a.direction, subject: a.subject, question: a.question, answer: words, by: 'ana@example.invalid', mine: true, open: false, at: '2026-12-29T03:00:00Z' }));
const known = () => ({ period: c.processingId, answers: true, morning: null }), stopsWith = (questions: number) => roundOf({ context: c, work: null, questions, morning: null });
const draw = (answers: TeamAnswer[], round: Partial<Round> | null) => { const value = round && { stops: [], now: { ...question, on: '/' }, over: false, taken: false, next: null, place: { at: 1, of: 1 }, start: () => undefined, goOn: () => undefined, end: () => undefined, ...round }; return renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(RoundContext.Provider, { value }, createElement(AskingShown, { c, answers })))); };
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').replace(/ ([,.:])/g, '$1').trim();
beforeAll(async () => { c = await run(SAMPLES.year); question = stopsWith(asksOf(c).length).find(s => s.kind === 'QUESTION')!; });

describe('Fin at its own question', () => {
    it('stands on the card while it asks', () => { expect(asksOf(c).length).toBeGreaterThan(0); expect(question.at).toBe(AT.question); const html = draw([], {}); expect(html).toContain('data-fin-here'); expect(html).toContain('<form'); expect(words(html)).toContain('I remember the answer for the whole team.'); });
    it.each([['answered', 'New ovens for the kitchen.'], ['skipped', null]] as const)('stays when the last one is %s, says that it is looked after and that it was the last', (_, said) => {
        const answers = answered(said); expect(stillToAsk(asksOf(c), answers)).toEqual([]); expect(standOf(question, stopsWith(0), known())).toBe('OVER');
        const html = draw(answers, { over: true }); expect(html).not.toContain('<textarea'); expect(html.match(/data-fin-here/g)).toHaveLength(1); expect(html).toMatch(/data-mood="happy"/); expect(words(html)).toContain('That one is looked after, and it was the last. Close');
        // Right above the card, as before.
        expect(html.indexOf('data-fin-here')).toBeLessThan(html.indexOf('id="asked"'));
    });
    it('leads on from there when something else still waits', () => {
        const html = draw(answered(null), { over: true, next: { ...question, key: 'record:x', kind: 'RECORD', at: 'bank:x', go: 'Show me' } }); expect(html).toContain('data-fin-here'); expect(words(html)).toContain('That one is looked after. Shall we go on? Next: Show me Stop here');
    });
    it('goes on asking with the next question, and is on the card only while its round stands there', () => {
        const some = answered('Yes.').slice(0, -1); if (some.length) { const html = draw(some, {}); expect(html).toContain('<textarea'); expect(html).toContain('data-fin-here'); }
        for (const round of [null, { now: null }, { now: { ...question, at: 'bank:x', on: '/' } }]) for (const answers of [[], answered(null)]) expect(draw(answers, round)).not.toMatch(/data-fin-here|data-fin-leads/);
    });
    it('is the last stop of the round, unless something is there that nobody was led to yet', () => { const all = stopsWith(1), passed = all.map(s => s.key); expect(all.length).toBeGreaterThan(1); expect(all.at(-1)!.kind).toBe('QUESTION'); expect(nextOf(stopsWith(0), passed)).toBeNull(); expect(nextOf(stopsWith(0), [question.key])!.kind).toBe('RECORD'); });
});
