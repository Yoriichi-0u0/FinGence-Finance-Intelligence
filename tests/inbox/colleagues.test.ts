import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { needsYou } from '../../lib/demo/attention';
import { processDocuments } from '../../lib/demo/pipeline';
import { groundingIndex } from '../../lib/grounded-qa/tools';
import { COLLEAGUES, COLLEAGUES_FROM, colleaguesSay, withColleagues } from '../../lib/inbox/colleagues';
import { addDays, addMonths, COMPANY, papersThrough, plantedIn, SETTLED_ALONE, workingDay } from '../../lib/inbox/company';
import { aboutOf, titleOf } from '../../lib/server/agent/month-end';
import { recordNames, settles, type Comment } from '../../lib/workspace/comments';
import { itemOf } from '../../lib/workspace/work';

/** The made-up colleagues of the made-up company: who says what beside a payment, and when. */
const at = (day: string, time = '23:59') => Date.parse(`${day}T${time}:00+08:00`), dayOf = (iso: string) => new Date(Date.parse(iso) + 8 * 3_600_000).toISOString().slice(0, 10);
const real = (more: Partial<Comment>): Comment => ({ id: 'r', record: 'x', title: 'x', said: 'I called them.', normal: false, by: 'ana@example.invalid', mine: false, at: '', again: null, ...more });
const months = Array.from({ length: 24 }, (_, i) => addMonths('2027-01', i)), all = months.flatMap(m => colleaguesSay(at(`${addMonths(m, 1)}-28`)).filter(x => plantedIn(m).some(p => x.id.startsWith(`made-up:${p.bankId}:`))));

const ever = colleaguesSay(at('2029-02-28'));
describe('the made-up colleagues', () => {
    it('are marked in their name wherever it stands, are nobody of the team, and never settle anything', () => {
        expect(all.length).toBeGreaterThan(200); expect(new Set(all.map(x => x.madeUp))).toEqual(new Set(COLLEAGUES));
        for (const x of all) { expect(x.by).toBe(`${x.madeUp} (made up)`); expect(x.by).not.toContain('@'); expect(x).toMatchObject({ mine: false, normal: false, again: null }); expect(settles(x)).toBe(false); }
        // Words that a person could take for the end of it.
        for (const x of all) { expect(x.said, x.said).not.toMatch(/\bnormal\b|—|MYR|\d/); expect(x.said.length).toBeLessThanOrEqual(160); }
    });
    it('speak about every payment that needs somebody and about nothing that settles alone, at most three times each', () => {
        for (const m of months) for (const p of plantedIn(m)) { const said = all.filter(x => x.id.startsWith(`made-up:${p.bankId}:`)); if (SETTLED_ALONE.has(p.kind)) expect(said, p.kind).toEqual([]); else { expect(said.length, p.kind).toBeGreaterThanOrEqual(2); expect(said.length, p.kind).toBeLessThanOrEqual(3); expect(new Set(said.map(x => x.said)).size).toBe(said.length); } }
    });
    it('speak only after Fin could have said it, in office hours of a working day, one after the other', () => {
        for (const m of months) for (const p of plantedIn(m)) { const said = all.filter(x => x.id.startsWith(`made-up:${p.bankId}:`)); said.forEach((x, i) => {
            const day = dayOf(x.at), hour = new Date(Date.parse(x.at) + 8 * 3_600_000).getUTCHours(); expect(day > p.day, `${p.kind} ${day}`).toBe(true); expect(workingDay(day)).toBe(day); expect(day.slice(5)).not.toBe('01-01'); expect(hour).toBeGreaterThanOrEqual(9); expect(hour).toBeLessThan(17); if (i) expect(x.at > said[i - 1].at).toBe(true); }); }
    });
    it('say that something is in the books or back at the bank only once the papers of that morning hold it', () => {
        let seen = 0; for (const m of ['2026-11', '2026-12', ...months]) for (const p of plantedIn(m)) for (const x of ever.filter(x => x.id.startsWith(`made-up:${p.bankId}:`))) if (/in the books now|is back/.test(x.said)) {
            // Fin reads in the morning what came in up to the working day before.
            const [bank, books] = papersThrough(workingDay(addDays(dayOf(x.at), -1))); seen++; expect(books.text, `${p.kind} ${x.at}`).toContain(`G-${p.bankId.slice(2)},`); if (/is back/.test(x.said)) expect(bank.text).toMatch(new RegExp(`${p.payee.toUpperCase()} REFUND `));
        }
        expect(seen).toBeGreaterThan(15);
    });
    it('are the same whenever they are asked, and later ones only join', () => {
        let before: string[] = []; for (let d = '2026-12-29'; d < '2028-12-31'; d = addDays(d, 3)) { const now = colleaguesSay(at(d)).map(x => JSON.stringify(x)); expect(now.slice(0, before.length), d).toEqual(before); before = now; } expect(before.length).toBeGreaterThan(240);
        expect(colleaguesSay(at('2027-01-20', '10:00')).every(x => Date.parse(x.at) <= at('2027-01-20', '10:00'))).toBe(true);
    });
    it('begin on their first day with what still stands in the papers, and not all at once', () => {
        expect(colleaguesSay(at(addDays(COLLEAGUES_FROM, -1)))).toEqual([]); const soon = colleaguesSay(at(addDays(COLLEAGUES_FROM, 7))); expect(soon.length).toBeGreaterThan(5); expect(Math.min(...soon.map(x => Date.parse(x.at)))).toBeGreaterThan(at(COLLEAGUES_FROM, '08:59')); expect(new Set(soon.map(x => dayOf(x.at))).size).toBeGreaterThan(2);
        // One after the other, as they are numbered, also for what was found before their first day.
        for (const p of ['2026-11', '2026-12', ...months].flatMap(plantedIn)) { const mine = ever.filter(x => x.id.startsWith(`made-up:${p.bankId}:`)); expect(mine.map(x => x.id.split(':')[2])).toEqual(mine.map((_, i) => `${i + 1}`)); if (!SETTLED_ALONE.has(p.kind)) expect(mine.length, `${p.kind} ${p.day}`).toBeGreaterThan(1); }
    });
    it('know what they talk about: the kitchen never stocks up on deliveries', () => { for (const x of ever.filter(x => x.madeUp === 'Kitchen manager' && x.title.includes('Couriers'))) expect(x.said).not.toMatch(/stocked|order more/); expect(ever.some(x => x.madeUp === 'Kitchen manager' && x.title.includes('Couriers'))).toBe(true); });
    it('stand beside the right payment: the name and the words are those of the open item in the papers', async () => {
        let checked = 0; for (const day of ['2026-12-31', '2027-01-29', '2027-03-31', '2027-04-30', '2027-06-30']) {
            const c = await processDocuments(papersThrough(workingDay(day)).map(p => ({ name: p.name, bytes: new TextEncoder().encode(p.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }))), names = recordNames(c), index = groundingIndex(c)!, said = colleaguesSay(at(addDays(day, 20)));
            for (const p of [addMonths(day.slice(0, 7), -1), day.slice(0, 7)].flatMap(plantedIn)) { if (SETTLED_ALONE.has(p.kind)) continue; const mine = said.filter(x => x.id.startsWith(`made-up:${p.bankId}:`)), open = needsYou(c).find(r => itemOf(r) === p.item);
                if (p.day <= workingDay(day)) expect(mine[0].record, `${p.kind} ${p.day}`).toBe(names.get(p.item)); if (open) { checked++; expect(mine[0].title).toBe(titleOf(aboutOf(index, open), open)); } }
        }
        expect(checked).toBeGreaterThan(15);
    });
});
describe('beside what real people say', () => {
    const now = at('2027-02-26'), made = colleaguesSay(now), one = made.find(x => made.filter(y => y.record === x.record).length === 3)!, three = made.filter(x => x.record === one.record);
    it('they stand in one list, only for their own company, and leave the words of people as they are', () => {
        expect(withColleagues('DEMO-001', [real({})], now)).toEqual([real({})]); const list = withColleagues(COMPANY.id, [real({ record: 'other', normal: true, at: '2027-01-02T01:00:00Z' })], now); expect(list).toHaveLength(made.length + 1); expect(list[0]).toEqual(real({ record: 'other', normal: true, at: '2027-01-02T01:00:00Z' }));
    });
    it('they say nothing more about a payment once a person has written about it, and what they said before stays', () => {
        const said = real({ record: one.record, at: new Date(Date.parse(three[0].at) + 60_000).toISOString() }); expect(withColleagues(COMPANY.id, [said], now).filter(x => x.record === one.record).map(x => x.id)).toEqual(['r', three[0].id]);
        expect(withColleagues(COMPANY.id, [said], now).filter(x => x.madeUp)).toHaveLength(made.length - 2);
    });
});
