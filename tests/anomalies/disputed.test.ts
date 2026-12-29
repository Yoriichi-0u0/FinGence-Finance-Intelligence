import { describe, expect, it } from 'vitest';
import { whyItStays } from '../../lib/anomalies/explained';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments } from '../../lib/demo/pipeline';
import { roundOf } from '../../lib/fin/guide';
import { papersThrough, plantedIn } from '../../lib/inbox/company';

/** An unusual payment whose entry in the books has another amount: a higher rent, and the books still have the old one. */
describe('an unusual payment that the books hold with another amount', () => {
    const rent = plantedIn('2027-02').find(p => p.kind === 'RENT_ROSE')!, read = () => processDocuments(papersThrough(rent.day).map(p => ({ name: p.name, bytes: new TextEncoder().encode(p.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const })));
    it('is never said to be missing in the books, wherever a person reads about it', async () => {
        const c = await read(), a = c.outputs.anomalyResolution!.items.find(x => x.row.rowId === rent.bankId)!, r = needsYou(c).find(x => x.bankRecordId === rent.bankId)!, stop = roundOf({ context: c, work: null, questions: 0, morning: null }).find(s => s.at === rent.item)!;
        expect(a.resolution).toBe('FLAGGED'); expect(a.disputed).toEqual([rent.bankId.replace('B-', 'G-')]); expect(a.summary).not.toMatch(/do not record it/); expect(a.summary).toContain('your books hold an entry for it that does not agree');
        expect(whyItStays(c, r)).toBe('The bank has MYR 3,520.00 and your books MYR 3,200.00, so it stays open until one of them is corrected.');
        expect(stop).toMatchObject({ say: 'Check which amount is right, then correct the other one.', why: 'The bank has MYR 3,520.00 and your books MYR 3,200.00, so it stays open until one of them is corrected.' });
    });
});
