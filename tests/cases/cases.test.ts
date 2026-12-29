import { describe, expect, it } from 'vitest';
import { withExplained } from '../../lib/anomalies/explained';
import { CASES, caseOf, storyOf, type Story } from '../../lib/cases';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments } from '../../lib/demo/pipeline';
import { papersThrough, plantedIn, SETTLED_ALONE } from '../../lib/inbox/company';
import { itemOf } from '../../lib/workspace/work';

/** The use cases tell nothing that the checked papers do not show. */
const stories = new Map<string, Promise<Story>>(), of = (kind: Story['kind']) => stories.get(kind) ?? stories.set(kind, storyOf(kind)).get(kind)!;
describe('the use cases', () => {
    it('hold every kind of thing that happens in the company once, each with its own address', () => {
        const kinds = new Set(Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`).flatMap(plantedIn).map(p => p.kind)); expect(new Set(CASES.map(c => c.kind))).toEqual(kinds); expect(CASES).toHaveLength(kinds.size); expect(new Set(CASES.map(c => c.slug)).size).toBe(CASES.length); expect(new Set(CASES.map(c => c.title)).size).toBe(CASES.length);
        for (const c of CASES) { expect(c.slug).toMatch(/^[a-z-]+$/); expect(caseOf(c.slug)).toBe(c); expect(`${c.title} ${c.shows}`).not.toMatch(/—|\bFin\b/); } expect(caseOf('nothing')).toBeNull();
    });
    it.each(CASES.map(c => [c.slug, c.kind] as const))('%s: what is asked, said and ended follows from the papers', async (_, kind) => {
        const s = await of(kind), open = needsYou(s.context).find(r => itemOf(r) === s.item); expect(s.about).toContain('MYR'); expect(s.ending.text.length).toBeGreaterThan(20); expect(s.context.status).not.toBe('QUARANTINED');
        if (SETTLED_ALONE.has(kind)) { expect(open).toBeUndefined(); expect(s).toMatchObject({ asks: null, said: [], ending: { how: 'ALONE' } }); return; }
        expect(open).toBeDefined(); expect(s.asks!.why).toMatch(/\.$/); expect(s.asks!.say).toMatch(/\.$/); expect(s.said.length).toBeGreaterThan(1); for (const x of s.said) expect(x.madeUp).toBeDefined();
    });
    it('end by later papers only where the papers do it', async () => { const how = await Promise.all(CASES.map(async c => [c.kind, (await of(c.kind)).ending.how])); expect(how.filter(([, h]) => h === 'PAPERS').map(([k]) => k)).toEqual(['PAID_BACK', 'BOOKED_LATE']); expect((await of('PAID_BACK')).ending.text).toBe('The same amount came back on 22 January 2027, and the books hold both. Nobody has to do anything.'); });
    it('claim no more for what FinGence works out alone than it does: it prepares entries, and Finance posts them', async () => {
        for (const c of CASES.filter(c => SETTLED_ALONE.has(c.kind))) { const s = await of(c.kind), item = s.context.outputs.resolution!.periods.flatMap(p => p.items).find(i => i.bankRecordId === s.bankId)!, prepared = item.resolution === 'ENTRY_PREPARED'; expect(prepared, c.kind).toBe(c.kind !== 'ONE_FOR_TWO'); expect(/prepare/i.test(c.shows), c.kind).toBe(prepared); expect(c.shows).not.toMatch(/nobody|settles|posts/); }
    });
    it.each(['PAID_TWICE', 'RENT_TWICE', 'SENT_AGAIN'] as const)('%s: the money back ends it only once the books hold both', async kind => {
        const s = await of(kind), papers = papersThrough(s.day), id = s.bankId.slice(2), amount = (s.cents / 100).toFixed(2), row = papers[0].text.split('\n').find(l => l.startsWith(`B-${id},`))!; expect(s.ending.text).toContain('or until the money is back and the books hold both.');
        const day = `${s.day.slice(0, 8)}${String(+s.day.slice(8) + 2).padStart(2, '0')}`, bank = `B-back,DEMO-004,Bayu Demo Catering (Synthetic),****0004,MYR,${day},${day.slice(0, 7)},QWERTYUPA9,[credit] ${s.payee.toUpperCase()} REFUND,Credit,${amount},${amount},${s.payee},back\n`;
        const line = (gid: string, on: string, ref: string, into: boolean) => `${gid},DEMO-004,${on},1000-BANK,MYR,${ref},Refund and payment,${s.payee},${into ? amount : '0.00'},${into ? '0.00' : amount},${into ? '' : '-'}${amount},Entered later\n`, both = line(`G-${id}`, s.day, row.split(',')[7], false) + line('G-back', day, 'QWERTYUPA9', true);
        // The bank's history has to hold the refund as well, or it is rightly not believed.
        const end = papers[2].text.trimEnd().split('\n').at(-1)!.split(','), past = `back,DEMO-004,Bayu Demo Catering (Synthetic),Catering,****0004,MYR,${day},${day.slice(0, 7)},[credit] ${s.payee.toUpperCase()} REFUND,Credit,${amount},${amount},Refund,Refund,Demo Bank CSV,${s.payee},QWERTYUPA9,${(Number(end[17]) + s.cents / 100).toFixed(2)},${end[18]}\n`;
        const still = async (books: string) => { const c = await processDocuments(papers.map((p, i) => ({ name: p.name, bytes: new TextEncoder().encode(p.text + [bank, books, past][i]), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }))); expect(c.status).not.toBe('QUARANTINED'); expect(c.outputs.history.accepted).toBe(true); return needsYou(c).some(r => r.bankRecordId === s.bankId); };
        expect(await still('')).toBe(true); expect(await still(line(`G-${id}`, s.day, row.split(',')[7], false))).toBe(true); expect(await still(both)).toBe(false);
    });
    it.each(CASES.filter(c => !SETTLED_ALONE.has(c.kind) && c.kind !== 'PAID_BACK' && c.kind !== 'BOOKED_LATE').map(c => [c.slug, c.kind] as const))('%s: what a person has to do is what really ends it', async (_, kind) => {
        const s = await of(kind); if (s.ending.how !== 'PERSON') throw Error(s.ending.how); const { books, reason } = s.ending, papers = papersThrough(s.day), id = s.bankId.slice(2), row = papers[0].text.split('\n').find(l => l.startsWith(`B-${id},`)); expect(books || reason).toBe(true);
        // The books put right: the entry as the bank has it, or taken out where the bank has nothing.
        const amount = (s.cents / 100).toFixed(2), line = row && `G-${id},DEMO-004,${s.day},1000-BANK,MYR,${row.split(',')[7]},Entered later,${s.payee},${s.out ? '0.00' : amount},${s.out ? amount : '0.00'},${s.out ? '-' : ''}${amount},Entered later`;
        const right = papers.map((p, i) => i === 1 && books ? { ...p, text: [...p.text.trimEnd().split('\n').filter(l => !l.startsWith(`G-${id},`)), ...(line ? [line] : [])].join('\n') + '\n' } : p), c = await processDocuments(right.map(p => ({ name: p.name, bytes: new TextEncoder().encode(p.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }))), still = (x: typeof c) => needsYou(x).some(r => r.bankRecordId === s.bankId || r.ledgerRecordIds.includes(`G-${id}`));
        expect(c.status).not.toBe('QUARANTINED'); expect(still(c), 'after the books').toBe(reason); expect(still(withExplained(c, new Map([[s.bankId, { by: 'Ana', on: '1 May 2027' }]]))), 'and a reason').toBe(false);
        expect(/\bbooks\b/.test(s.ending.text)).toBe(books); expect(/somebody who knows/.test(s.ending.text)).toBe(reason);
    });
});
