import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import type { Told } from '../../lib/workspace/told';
import { addDays, addMonths, MORE_FROM, papersThrough, plantedIn, SETTLED_ALONE, windowOf, workingDay } from '../../lib/inbox/company';
import { MOST, newsOf, openKey, type News, type Said } from '../../lib/inbox/news';

/** The made-up company, and what a morning says about its papers. The checks are the app's own: nothing here tells them what was planted. */
const read = (through: string) => processDocuments(papersThrough(through).map(p => ({ name: p.name, bytes: new TextEncoder().encode(p.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const })));
const ids = (text: string, column = 0) => text.trimEnd().split('\n').slice(1).map(l => l.split(',')[column]);
const said = (things: News[]): Said[] => things.map(t => ({ key: t.key, kind: t.kind, day: t.day, settled: false }));

describe('the papers of the made-up company', () => {
    it('are the same whenever they are asked for, and tomorrow only adds to today', () => {
        const a = papersThrough('2027-02-10'), later = papersThrough('2027-02-11'); expect(papersThrough('2027-02-10')).toEqual(a);
        for (const n of [0, 2]) expect(later[n].text.startsWith(a[n].text)).toBe(true);
        const books = new Set(ids(later[1].text)); expect(ids(a[1].text).every(id => books.has(id))).toBe(true);
    });
    it('hold nothing of a day that has not come, and nothing of a weekend', () => {
        const [bank, books] = papersThrough('2027-02-10'), days = [...ids(bank.text, 5), ...ids(books.text, 2)];
        expect(days.every(d => d <= '2027-02-10' && workingDay(d) === d)).toBe(true); expect([workingDay('2027-02-13'), workingDay('2027-02-14'), workingDay('2027-02-15')]).toEqual(['2027-02-12', '2027-02-12', '2027-02-15']);
    });
    it('say in every name and file that they are made up', () => { for (const p of papersThrough('2027-02-10')) { expect(p.name).toMatch(/^bayu-/); expect(ids(p.text, 1).every(b => b === 'DEMO-004')).toBe(true); } expect(papersThrough('2027-02-10')[0].text).toContain('(Synthetic)'); });
    it('stay small enough to keep, and pass every check on the first day of a month as on the last', async () => {
        for (const day of ['2026-12-31', '2027-01-01', '2027-03-01', '2028-02-29']) { expect(papersThrough(day).reduce((n, p) => n + p.text.length, 0)).toBeLessThan(400_000); const c = await read(day); expect(c.status).not.toBe('QUARANTINED'); expect(c.outputs.history.accepted).toBe(true); expect(c.outputs.heldBack).toEqual([]); expect(c.scope!.months).toEqual(windowOf(day)); }
    });
});

describe('two years of mornings', () => {
    /** Every working day of a year: what was said, and what was settled since. */
    async function yearOf(year: number) {
        const planted = Array.from({ length: 13 }, (_, i) => addMonths(`${year - 1}-12`, i)).flatMap(plantedIn), first = workingDay(`${year}-01-05`), last = `${year}-12-31`, when = new Map<string, string>(), gone = new Map<string, string>(), alone: string[] = [];
        let known: Said[] = [], before = addDays(first, -7), quiet = 0, busy = 0;
        for (let day = first; day <= last; day = addDays(day, 1)) {
            if (workingDay(day) !== day) continue;
            const c = await read(day), n = newsOf(c, known, [], before); expect(n.things.length).toBeLessThanOrEqual(MOST); expect(c.outputs.resolution!.status, day).not.toBe('CHECKS_FAILED');
            if (n.things.length) busy++; else quiet++;
            for (const t of n.things) { expect(when.has(t.key)).toBe(false); when.set(t.key, day); }
            for (const k of n.settled) { expect(gone.has(k)).toBe(false); gone.set(k, day); }
            for (const p of planted) if (p.day === day && SETTLED_ALONE.has(p.kind)) { const i = c.outputs.resolution!.periods.flatMap(x => x.items).find(x => x.bankRecordId === p.bankId); alone.push(`${p.kind} ${i?.resolution}`); }
            known = [...known.map(s => n.settled.includes(s.key) ? { ...s, settled: true } : s), ...said(n.things)]; before = day;
        }
        return { planted, first, last, when, gone, alone, share: quiet / (quiet + busy) };
    }
    it.each([2027, 2028])('%i: asks about each planted thing once, on its own day, settles the others alone, and is quiet otherwise', async year => {
        const { planted, first, last, when, gone, alone, share } = await yearOf(year), key = (item: string) => openKey('DEMO-004', item), due = planted.filter(p => p.day > first && p.day <= last), asked = due.filter(p => !SETTLED_ALONE.has(p.kind)); expect(asked.length).toBeGreaterThan(40); expect(gone.size).toBeGreaterThan(5);
        for (const p of asked) expect(`${p.kind} ${p.day} ${when.get(key(p.item))}`).toBe(`${p.kind} ${p.day} ${p.day}`);
        for (const p of due.filter(p => SETTLED_ALONE.has(p.kind))) expect(when.has(key(p.item)), `${p.kind} ${p.day}`).toBe(false);
        expect(new Set(alone)).toEqual(new Set(['WRONG_AMOUNT ENTRY_PREPARED', 'BOOKED_TWICE ENTRY_PREPARED', 'ONE_FOR_TWO MATCHED_BY_AMOUNT', 'FORGOTTEN ENTRY_PREPARED']));
        const all = new Set(planted.map(p => key(p.item))), other = [...when.keys()].filter(k => !all.has(k)); expect(other.length).toBeLessThanOrEqual(1); expect(share).toBeGreaterThan(.75);
        // What came later settles it on that day: the books caught up, unless the payment itself is what stands out, or the money came back. A higher rent is usual once it has come again.
        const ends = new Map(planted.flatMap(p => p.ends ? [[key(p.item), p.ends]] : [])), rent = new Set(planted.filter(p => p.kind === 'RENT_ROSE').map(p => key(p.item)));
        for (const [k, day] of gone) if (rent.has(k)) expect(day.slice(0, 7)).toBe('2027-03'); else expect(day).toBe(ends.get(k));
        const paidBack = asked.filter(p => p.kind === 'PAID_BACK' && p.ends! <= last); expect(paidBack.length).toBeGreaterThan(4); for (const p of paidBack) expect(gone.get(key(p.item)), p.day).toBe(p.ends);
    }, 60_000);
    it('hold every kind of case, and any two months that follow each other hold at least ten of them', () => {
        const months = Array.from({ length: 24 }, (_, i) => addMonths('2027-01', i)), kinds = (list: string[]) => new Set(list.flatMap(plantedIn).map(p => p.kind)); expect(kinds(months).size).toBe(16);
        for (const m of months.slice(0, -1)) expect(kinds([m, addMonths(m, 1)]).size, m).toBeGreaterThanOrEqual(10);
    });
    it('plant a wrong amount only where the books really differ from the bank', () => {
        for (const m of Array.from({ length: 72 }, (_, i) => addMonths('2027-01', i))) for (const p of plantedIn(m).filter(p => p.kind === 'WRONG_AMOUNT')) { const [, books] = papersThrough(p.day), line = books.text.split('\n').find(l => l.startsWith(`${p.item.replace('bank:B-', 'G-')},`))!; expect(line, m).toBeDefined(); expect(line.includes(`-${Math.floor(p.cents / 100)}.${String(p.cents % 100).padStart(2, '0')},`), m).toBe(false); }
    });
    it('tell one story about a record: what is paid a second time is itself in the books once, with its own amount', () => {
        for (const m of Array.from({ length: 72 }, (_, i) => addMonths('2027-01', i))) for (const p of plantedIn(m).filter(p => p.kind === 'PAID_TWICE' || p.kind === 'PAID_BACK')) {
            const [bank, books] = papersThrough(p.day), amount = `${Math.floor(p.cents / 100)}.${String(p.cents % 100).padStart(2, '0')}`, line = bank.text.split('\n').find(l => l.startsWith(`${p.item.replace('bank:', '')},`))!, invoice = line.match(/INV\d+/)![0];
            // Two suppliers may well use the same number: a record is an invoice of a payee.
            const held = books.text.split('\n').filter(l => l.includes(`${invoice},${p.payee},`)); expect(held, `${m} ${p.kind}`).toHaveLength(1); expect(held[0], `${m} ${p.kind}`).toContain(`,-${amount},`);
        }
    });
    it('never change what a month held that Fin has spoken about: the papers of December 2026 are what they were', () => {
        const print = (day: string) => createHash('sha256').update(papersThrough(day).map(p => p.name + p.text).join()).digest('hex').slice(0, 16);
        expect(['2026-12-25', '2026-12-28', '2026-12-31'].map(print)).toEqual(['87d304f4204289e4', '71a9004015114ee9', '4e07ad8b5392ab21']); expect(MORE_FROM).toBe('2027-01');
    });
});

describe('what is news', () => {
    const rule = (more: object): Told => ({ id: 'r1', kind: 'RULE', said: 'Tell me', rule: more as Told['rule'], by: 'ana@example.invalid', mine: false, at: '2027-01-01T00:00:00Z' });
    const quietDay = async () => { for (let d = '2027-02-08'; ; d = addDays(d, 1)) if (workingDay(d) === d) { const c = await read(d), n = newsOf(c, needsYou(c).map(r => ({ key: openKey('DEMO-004', `bank:${r.bankRecordId}`), kind: 'OPEN' as const, day: d, settled: false })), [], d); if (!n.things.length) return { c, d }; } };
    const open = (c: ProcessingContext) => needsYou(c).map((r): Said => ({ key: openKey('DEMO-004', `bank:${r.bankRecordId}`), kind: 'OPEN', day: c.outputs.bankRows.find(b => b.rowId === r.bankRecordId)!.date, settled: false }));
    it('more than three wait for the next papers, the newest first and then what leaves the papers soonest', async () => {
        const c = await read('2026-12-31'), all = newsOf(c, [], [], '2026-12-20'); expect(all.stillOpen).toBeGreaterThan(MOST); expect(all).toMatchObject({ more: all.stillOpen - MOST }); expect(all.things[0].day! > '2026-12-20').toBe(true);
        const next = newsOf(c, said(all.things), [], '2026-12-31'); expect(next.things).toHaveLength(Math.min(MOST, all.more)); expect(next.things.some(t => all.things.some(x => x.key === t.key))).toBe(false);
        const older = all.things.filter(t => t.day! <= '2026-12-20').map(t => t.day!.slice(0, 7)); expect(older).toEqual([...older].sort());
    });
    it('a find of a rule that did not fit is said with the next papers, and one that was said is not said again', async () => {
        const rules = [rule({ kind: 'PAYMENT', who: { by: 'ANYONE' }, direction: 'OUT', side: 'ABOVE', amount: '10000.00' }), { ...rule({ kind: 'PAYMENT', who: { by: 'CATEGORY', name: 'Ingredients' }, direction: 'OUT', side: 'ABOVE', amount: '100.00' }), id: 'r2' }];
        let known: Said[] = [], since = '2026-12-24', day = '2026-12-31'; const lines: string[] = [];
        for (let i = 0; i < 5; i++) { const n = newsOf(await read(day), known, rules, since); for (const t of n.things) if (t.kind === 'WATCH') lines.push(`${t.told} ${t.text}`); if (i === 0) expect(n).toMatchObject({ watchSince: since }); known = [...known, ...said(n.things)]; since = n.watchSince; do day = addDays(day, 1); while (workingDay(day) !== day); }
        expect(lines.filter(l => l.startsWith('r1'))).toHaveLength(1); expect(lines.find(l => l.startsWith('r1'))).toMatch(/Staff Payroll on 30 December 2026/); const twice = lines.filter(l => l.startsWith('r2')).flatMap(l => l.match(/MYR [\d,.]+\d to [^,]+ on \d+ \w+ \d+/g) ?? []); expect(new Set(twice).size).toBe(twice.length);
    });
    it('a rule of the team speaks only about what came since, in one line however many there are', async () => {
        const { c, d } = await quietDay(), since = addDays(d, -7), r = rule({ kind: 'PAYMENT', who: { by: 'ANYONE' }, direction: 'OUT', side: 'ABOVE', amount: '100.00' }), n = newsOf(c, open(c), [r], since);
        expect(n.things).toHaveLength(1); expect(n.things[0]).toMatchObject({ kind: 'WATCH', told: 'r1', title: 'Any payment is above MYR 100.00', text: expect.stringMatching(/^MYR [\d,.]+ to .+ on \d+ February 2027, and MYR .+, and \d+ more\.$/) });
        expect(newsOf(c, open(c), [r], d).things).toEqual([]); expect(newsOf(c, [...open(c), ...said(n.things)], [r], since).things).toEqual([]);
    });
    it('a month that is still going on is not called too low, and one that is over is', async () => {
        const r = rule({ kind: 'MONTH_TOTAL', who: { by: 'CATEGORY', name: 'Ingredients' }, direction: 'OUT', side: 'BELOW', amount: '900000.00' }), going = await read('2027-02-10');
        expect(newsOf(going, open(going), [r], '2027-02-09').things).toEqual([]);
        const after = await read('2027-03-01'), n = newsOf(after, open(after), [r], '2027-02-26'); expect(n.things).toMatchObject([{ kind: 'WATCH', key: 'watch:r1:2027-02', text: expect.stringMatching(/^February 2027 has MYR [\d,.]+\.$/) }]);
        expect(newsOf(after, [...open(after), ...said(n.things)], [r], '2027-02-26').things).toEqual([]);
    });
    it('a payment that did not come by its day is said once, the morning after the day', async () => {
        const r = rule({ kind: 'MISSING', who: { by: 'PAYEE', name: 'Nobody Demo Rent' }, direction: 'OUT', byDay: 5 }), told = async (d: string, before: Said[] = []) => { const c = await read(d); return newsOf(c, [...open(c), ...before], [r], addDays(d, -1)).things; };
        expect(await told('2027-02-04')).toEqual([]); const now = await told('2027-02-05'); expect(now).toMatchObject([{ key: 'watch:r1:2027-02', text: expect.stringMatching(/^Nothing like it in February 2027 so far, up to 5 February 2027\.$/) }]); expect(await told('2027-02-08', said(now))).toEqual([]);
    });
    it('a month that is over is not said to be "so far"', async () => { const c = await read('2027-03-01'), n = newsOf(c, open(c), [rule({ kind: 'MISSING', who: { by: 'PAYEE', name: 'Nobody Demo Rent' }, direction: 'OUT', byDay: null })], '2027-02-26'); expect(n.things).toMatchObject([{ text: 'Nothing like it in February 2027.' }]); });
    it('the same payment is not said as an open record and as a find of a rule', async () => {
        const p = plantedIn('2027-02').find(x => x.kind === 'STRANGER')!, c = await read(p.day), n = newsOf(c, open(c).filter(s => s.day !== p.day), [rule({ kind: 'NEW_PAYEE', direction: 'OUT', over: null })], addDays(p.day, -1));
        expect(n.things).toHaveLength(1); expect(n.things[0]).toMatchObject({ kind: 'OPEN' });
    });
    it('what left the months of the papers is not called settled', async () => {
        const old: Said = { key: openKey('DEMO-004', 'bank:B-BAYU-202611-0001'), kind: 'OPEN', day: '2026-11-02', settled: false }, c = await read('2027-02-10'); expect(newsOf(c, [old], [], '2027-02-09').settled).toEqual([]);
        expect(newsOf(c, [{ ...old, key: openKey('DEMO-004', 'bank:B-BAYU-202701-0001'), day: '2027-01-04' }], [], '2027-02-09').settled).toHaveLength(1);
    });
});
