import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ usePathname: () => '/cases', useRouter: () => ({ push: () => undefined, prefetch: () => undefined }) }));
import { differ } from '../../components/cases/both-sides';
import { CasesPage } from '../../components/cases/overview';
import { StoryPage, StoryShown } from '../../components/cases/story';
import { CASES, storyOf, type Story } from '../../lib/cases';
import { lettersOf, longestOf, pairsOf } from '../../lib/cases/drawn';
import { countOf, GLANCE } from '../../lib/cases/glance';
import { OWN_KEYS, stepKey } from '../../lib/cases/keys';
import { dayOfComment, lastDayOf, stepsOf } from '../../lib/cases/steps';
import { pastOf } from '../../lib/drawn/flows';
import { toCents } from '../../lib/poc-anomalies/source';

const stories = new Map<string, Promise<Story>>(), of = (kind: Story['kind']) => stories.get(kind) ?? stories.set(kind, storyOf(kind)).get(kind)!;
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '’').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').replace(/ ([,.])/g, '$1').trim();
const shown = (s: Story, today = '2026-12-29', step = 1) => renderToStaticMarkup(createElement(StoryShown, { story: s, today, step, next: CASES[1] }));
const bare = (pairs: ReturnType<typeof pairsOf>) => pairs.map(p => [p.bank, p.books].map(side => side.map(x => [x.cents, x.in, x.as])));

describe('the overview of the use cases', () => {
    const page = (today: string) => renderToStaticMarkup(createElement(CasesPage, { today }));
    it.each(CASES.map(c => [c.slug, c.kind] as const))('%s: its card says what its story says', async (_, kind) => {
        const s = await of(kind), g = GLANCE[kind]; expect([g.how, g.day, g.last]).toEqual([s.ending.how, s.day, lastDayOf(s)]);
        expect(bare(g.pairs as ReturnType<typeof pairsOf>)).toEqual(bare(pairsOf(s, s.ending.how === 'ALONE' ? 'end' : 'seen')));
        const l = lettersOf(s); expect(!!g.letters).toBe(!!l); if (l) expect([l.known, l.now].map((x, i) => x.endsWith(g.letters![i]))).toEqual([true, true]);
        if (g.before) expect(g.before).toEqual(pastOf(s.context, s.bankId)!.before.slice(-g.before.length).map(b => Number(b.cents)));
    });
    it('says first that four are worked out alone and twelve reach a person, two of which the papers end', () => {
        expect([countOf('ALONE'), countOf('PAPERS'), countOf('PERSON')]).toEqual([4, 2, 10]); const html = page('2026-12-29'), t = text(html);
        expect(t).toContain('FinGence works out four alone. Twelve reach a person.'); expect(t).toContain('No question is asked. Entries are prepared, and Finance posts them.'); expect(t).not.toMatch(/settles|nobody is asked/i); expect(t).toContain('Two of them end by themselves, once later papers come in.');
        for (const c of CASES) expect(html.match(new RegExp(`href="/cases/${c.slug}"`, 'g')), c.slug).toHaveLength(1); expect(html.match(/data-case="PERSON"/g)).toHaveLength(10);
    });
    it('is honest about the days: made up, and still to come only while some are', () => { expect(text(page('2027-04-12'))).toContain('Bayu Demo Catering is made up, and its days go on by themselves, so some of these days are still to come.'); expect(text(page('2027-04-13'))).not.toContain('still to come'); expect(text(page('2027-04-13'))).toContain('is made up'); });
    it('says so in a story too for as long as one of its days lies ahead, not only its first', async () => { const s = await of('PAID_TWICE'); expect([s.day, lastDayOf(s)]).toEqual(['2027-02-08', '2027-02-15']); for (const day of ['2027-02-08', '2027-02-10', '2027-02-15']) expect(text(shown(s, day)), day).toContain('still to come'); expect(text(shown(s, '2027-02-16'))).not.toContain('still to come'); });
});

describe('a story', () => {
    it.each(CASES.map(c => [c.slug, c.kind] as const))('%s: its steps go forward in time, from the papers to the end, and say everything once', async (_, kind) => {
        const s = await of(kind), steps = stepsOf(s); expect([steps[0].who, steps[1].who, steps.at(-1)!.who]).toEqual(['PAPERS', s.asks ? 'FIN' : 'BOOKS', 'END']); expect(steps.map(x => x.day)).toEqual(steps.map(x => x.day).sort());
        const end = steps.at(-1)!, told = steps.flatMap(x => x.who === 'COLLEAGUE' ? [x.comment] : []); expect(end.who === 'END' && [...told, ...end.later]).toEqual(s.said); if (end.who === 'END') for (const c of end.later) expect(dayOfComment(c) >= end.day).toBe(true);
        // Word for word, as they come from the check.
        const html = shown(s), t = text(html); for (const words of [s.asks?.why, s.asks?.say, s.ending.text, ...s.said.map(c => `“${c.said}”`)]) if (words) expect(t).toContain(words); expect(t).toContain('is made up');
        expect(html.match(/data-step=/g)).toHaveLength(steps.length); expect(html.match(/data-step="[A-Z]+" class="[^"]*\bhidden\b/g)).toHaveLength(steps.length - 1); expect((t.match(/made up/g) ?? []).length).toBe(s.said.length + 1);
    });
    it.each(CASES.map(c => [c.slug, c.kind] as const))('%s: draws only records that the checked papers hold, at their amounts', async (_, kind) => {
        const s = await of(kind);
        for (const [stage, c] of [['first', s.context], ['seen', s.context], ['end', s.after ?? s.context]] as const) for (const p of pairsOf(s, stage)) {
            for (const x of p.bank) { const row = c.outputs.bankRows.find(r => r.rowId === x.id)!, cents = toCents(row.signedAmount); expect([p.date, x.cents, x.in]).toEqual([row.date, Math.abs(Number(cents)), cents > 0n]); }
            const ledger = c.outputs.reconciliation!.rows.ledger, by = new Map<string, number>(); for (const x of p.books) if (x.as !== 'made') by.set(x.id.replace(/:extra$/, ''), (by.get(x.id.replace(/:extra$/, '')) ?? 0) + x.cents);
            for (const [id, cents] of by) expect(cents).toBe(Math.abs(Number(ledger.find(l => l.recordId === id)!.signedCents)));
            const all = [p.bank, p.books].map(side => side.reduce((n, x) => n + x.cents, 0)); expect(Math.max(...all)).toBeLessThanOrEqual(longestOf(s));
            // What FinGence worked out alone comes out even with what it prepared; before that, or while it waits, it says how it stands.
            if (stage === 'end' && s.ending.how !== 'PERSON') expect(p.books.filter(x => x.as !== 'extra').reduce((n, x) => n + x.cents, 0)).toBe(all[0]);
        }
        expect(pairsOf(s, 'seen').flatMap(p => [...p.bank, ...p.books]).filter(x => x.as === 'this')).toHaveLength(1);
    });
    it.each([['WRONG_AMOUNT', '450.50', '−45.00'], ['BOOKED_TWICE', '2 × 268.08', '−268.08'], ['FORGOTTEN', null, '+2,346.63']] as const)('%s: what is only prepared never looks as if the books held it', async (kind, holds, prepared) => {
        const s = await of(kind), end = shown(s).split('data-step="END"')[1].split('data-bar')[0], sides = end.split('<figcaption')[0], t = text(sides);
        expect(t).toContain('FinGence works it out alone'); expect(t).toContain('Prepared, not posted yet'); expect(sides).toContain('data-pair="PREPARED"'); expect(sides).not.toMatch(/lucide-check|data-pair="AGREE"/); expect(t).toContain(prepared); if (holds) expect(t).toContain(holds);
        // An outline with lines through it, where whole cloth is what the books hold.
        for (const x of sides.matchAll(/data-piece="(\w+)".*?<rect x="1"[^>]*fill="([^"]+)"/g)) expect(x[2].startsWith('url(#'), x[1]).toBe(x[1] === 'made' || x[1] === 'extra');
        // What has to go is still there; what has to come is not.
        expect(sides.includes('data-still')).toBe(kind !== 'FORGOTTEN');
        expect(text(end)).toMatch(/is prepared, and not posted yet/); for (const step of ['PAPERS', 'BOOKS']) expect(text(shown(s).split(`data-step="${step}"`)[1].split('data-step')[0])).not.toMatch(/prepared|posted/i);
    });
    it('ticks what is matched for good, with nothing left to post', async () => { const end = shown(await of('ONE_FOR_TWO')).split('data-step="END"')[1].split('data-bar')[0]; expect(end).toContain('data-pair="AGREE"'); expect(text(end)).not.toMatch(/prepared|posted/i); });
    it('says of letters and digits what Fin says', async () => { expect(differ(lettersOf(await of('LOOKALIKE'))!)).toBe('Two letters are swapped.'); expect((await of('LOOKALIKE')).asks!.why).toMatch(/^Two letters are swapped/); expect(differ(lettersOf(await of('WRONG_AMOUNT'))!)).toBe('Two digits are swapped.'); expect(differ({ known: 'Laut', now: 'Laot', differs: [false, false, true, false] })).toBe('1 letter differs.'); });
    it('is yellow only while it needs a person', async () => {
        const mark = (html: string, who: string) => html.split('data-step="').find(x => x.startsWith(who))!;
        const open = shown(await of('PAID_TWICE')), later = shown(await of('PAID_BACK')), alone = shown(await of('BOOKED_TWICE'));
        expect(mark(open, 'PAPERS')).not.toContain('--need)'); for (const who of ['FIN', 'END']) expect(mark(open, who)).toContain('var(--need)'); expect(mark(later, 'FIN')).toContain('var(--need)'); expect(mark(later, 'END').split('sticky')[0]).not.toContain('--need)'); for (const who of ['PAPERS', 'BOOKS', 'END']) expect(mark(alone, who).split('sticky')[0]).not.toContain('--need)');
    });
    it('shows Claude’s own words with the model and the day once they are recorded, and no hole before', async () => {
        const s = await of('PAID_TWICE'); expect(text(shown({ ...s, claude: null }))).not.toContain('Written by');
        const t = text(shown({ ...s, claude: { by: 'Claude Opus 5.5', on: '2026-12-29', sentences: ['It went out twice.', 'Ask for it back.'] } })); expect(t).toContain('“It went out twice. Ask for it back.”'); expect(t.indexOf(s.asks!.why)).toBeLessThan(t.indexOf('It went out twice.')); expect(t.indexOf(s.asks!.say)).toBeLessThan(t.indexOf('It went out twice.')); expect(t).toMatch(/Written by Claude Opus 5\.5 on Tuesday,? 29 December 2026, checked by FinGence\./); expect(t).toContain(s.asks!.say);
    });
    it('puts Claude’s words once, on the side that has the room for them', async () => {
        for (const c of CASES) { const s = await of(c.kind); if (!s.claude) continue; const fin = shown(s).split('data-step="FIN"')[1].split('data-step')[0], words = fin.indexOf('data-claude'), drawing = fin.indexOf('<figure class="m-0'); expect(fin.match(/data-claude/g), c.slug).toHaveLength(1); expect(words < drawing, c.slug).toBe(pairsOf(s, 'seen').length > 2); }
    });
    it('leads to the Inbox once Fin’s morning has come, and not before', async () => { const s = await of('PAID_TWICE'); expect(shown(s, '2027-02-08')).not.toContain('href="/inbox"'); expect(shown(s, '2027-02-09')).toContain('href="/inbox"'); });
    it('begins where the address says, and never past its end', async () => { const s = await of('PAID_TWICE'), at = (step: number) => /data-step="([A-Z]+)" class="(?![^"]*\bhidden\b)/.exec(shown(s, '2026-12-29', step))![1]; expect([at(1), at(2), at(99), at(0)]).toEqual(['PAPERS', 'FIN', 'END', 'PAPERS']); });
});

describe('the keys of a presenter', () => {
    const key = (k: string, over: Partial<Parameters<typeof stepKey>[0]> = {}) => ({ key: k, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...over }), free = { typing: false, above: false, below: false };
    it('step with the arrows, and with a remote’s page keys where nothing is left to scroll to', () => {
        expect(['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'a', 'ArrowDown', ' '].map(k => stepKey(key(k), free))).toEqual([1, -1, 1, -1, 0, 0, 0]);
        expect([stepKey(key('PageDown'), { ...free, below: true }), stepKey(key('PageUp'), { ...free, above: true }), stepKey(key('ArrowRight'), { ...free, below: true })]).toEqual([0, 0, 1]);
    });
    it('never take a key from somebody who writes, or the browser’s own way back', () => { expect(stepKey(key('ArrowRight'), { ...free, typing: true })).toBe(0); for (const over of [{ altKey: true }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { defaultPrevented: true }]) expect(stepKey(key('ArrowLeft', over), free)).toBe(0); });
});
it('leaves the arrows to every control that moves with them, and loads nothing of the overview with a story', () => {
    for (const own of ['input', 'dialog', '[role=tablist]', '[role=slider]', '[role=radiogroup]', '[role=menu]', '[role=listbox]']) expect(OWN_KEYS.split(',')).toContain(own);
    const source = readFileSync('components/cases/story.tsx', 'utf8'); expect(source).toContain('closest?.(OWN_KEYS)'); expect(source).not.toMatch(/from '\.\/overview'|cases\/glance'/);
});
it('begins anew with each story, so none is ever seen under the title of another', () => { const at = (slug: string) => StoryPage({ slug, today: '2026-12-29', step: 1 }) as { key: string | null }; expect(at('split').key).toBe('split'); expect(at('paid-back').key).toBe('paid-back'); });
it('leads back over the first step to the end of the story before, and stops only at the very first', () => {
    const source = readFileSync('components/cases/story.tsx', 'utf8'); expect(source).toContain('router.push(`/cases/${before.slug}?step=99`)');
});
it('has Back at the first step only where a story comes before', async () => { const s = await of('PAID_BACK'), first = (before?: typeof CASES[number]) => />?<button type="button"[^>]*>(?=(?:<svg[\s\S]*?<\/svg>)Back)/.exec(renderToStaticMarkup(createElement(StoryShown, { story: s, today: '2026-12-29', step: 1, before, next: CASES[2] })))![0]; expect(first()).toContain('disabled'); expect(first(CASES[0])).not.toContain('disabled=""'); });
it('works the drawing of a story out once, however often it is shown', async () => { const s = await of('SPLIT'); for (const stage of ['first', 'seen', 'end'] as const) expect(pairsOf(s, stage)).toBe(pairsOf(s, stage)); expect(pairsOf({ ...s }, 'seen')).toEqual(pairsOf(s, 'seen')); expect(pairsOf({ ...s }, 'seen')).not.toBe(pairsOf(s, 'seen')); });
