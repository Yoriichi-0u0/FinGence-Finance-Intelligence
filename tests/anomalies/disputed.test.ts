import { describe, expect, it } from 'vitest';
import { whyItStays } from '../../lib/anomalies/explained';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments } from '../../lib/demo/pipeline';
import { roundOf } from '../../lib/fin/guide';
import { papersThrough, plantedIn } from '../../lib/inbox/company';

/** An unusual payment whose entry in the books has another amount: a higher rent, and the books still have the old one. */
describe('an unusual payment that the books hold with another amount', () => {
    const rent = plantedIn('2027-02').find(p => p.kind === 'RENT_ROSE')!, entry = rent.bankId.replace('B-', 'G-');
    /** `edit`: what the books hold for it instead, from the one line there is. */
    const read = (edit: (line: string) => string[] = line => [line]) => processDocuments(papersThrough(rent.day).map((p, i) => ({ name: p.name, bytes: new TextEncoder().encode(i === 1 ? p.text.split('\n').flatMap(l => l.startsWith(`${entry},`) ? edit(l) : [l]).join('\n') : p.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const })));
    const seen = async (edit?: (line: string) => string[]) => { const c = await read(edit), r = needsYou(c).find(x => x.bankRecordId === rent.bankId)!; return { a: c.outputs.anomalyResolution!.items.find(x => x.row.rowId === rent.bankId)!, stays: whyItStays(c, r), stop: roundOf({ context: c, work: null, questions: 0, morning: null }).find(s => s.at === rent.item)! }; };
    it('is not said to be missing in the books, by the rule, under a comment or by Fin', async () => {
        const c = await read(), a = c.outputs.anomalyResolution!.items.find(x => x.row.rowId === rent.bankId)!, r = needsYou(c).find(x => x.bankRecordId === rent.bankId)!, stop = roundOf({ context: c, work: null, questions: 0, morning: null }).find(s => s.at === rent.item)!;
        expect(a.resolution).toBe('FLAGGED'); expect(a.disputed).toEqual([rent.bankId.replace('B-', 'G-')]); expect(a.summary).not.toMatch(/do not record it/); expect(a.summary).toContain('your books hold an entry for it that does not agree');
        expect(whyItStays(c, r)).toBe('The bank has MYR 3,520.00 and your books MYR 3,200.00, so it stays open until one of them is corrected.');
        expect(stop).toMatchObject({ say: 'Check which amount is right, then correct the other one.', why: 'The bank has MYR 3,520.00 and your books MYR 3,200.00, so it stays open until one of them is corrected. The payment looks unusual too, so somebody should look before anything is corrected.' });
    });
    it('on the other side: says that, and never two equal amounts', async () => {
        const { a, stays, stop } = await seen(l => [l.replace('0.00,3200.00,-3200.00', '3520.00,0.00,3520.00')]); expect(a.disputed).toEqual([entry]); expect(stays).toBe('The bank has it as money out and your books as money in, so it stays open until that is corrected.'); expect(stop.say).toBe('Compare the bank with your books, then correct your books.'); expect(`${stop.why} ${stop.say}`).not.toMatch(/MYR|amount/);
    });
    it('written down twice: speaks of entries, and of no amount that would be wrong', async () => {
        const { a, stays, stop } = await seen(l => [l, l.replace(`${entry},`, `${entry}-2,`)].map(x => x.replace('3200.00,-3200.00', '3520.00,-3520.00'))); expect(a.disputed).toHaveLength(2); expect(a.summary).toContain('your books hold 2 entries for it that do not agree'); expect(stays).toBe('Your books hold it in a way that does not agree with the bank, so it stays open until that is corrected.'); expect(stop.say).toBe('Compare the bank with your books, then correct your books.');
    });
});
