import { describe, expect, it } from 'vitest';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { alsoIn, bookedBefore, bookedElsewhere, defaultStart, joinWith, joinableRanges } from '../../lib/history/join';
import { earlierWork, namesOf } from '../../lib/history/earlier';
import { sha256Hex } from '../../lib/history/saved-run';
import { teamWork, type TeamRun } from '../../lib/history/team';
import type { Work } from '../../lib/workspace/work';
import { edit, month } from '../document-ingestion/monthly';

/** What History offers to join, which runs are marked as part of a longer one, and which earlier notes belong to an item. */
let n = 0;
const run = (period: string, files: string[] = [`bank ${period}`, `books ${period}`], over: Partial<TeamRun> = {}): TeamRun => {
    const k = ++n;
    return { id: `run-${k}`, at: `2026-12-01T00:${String(k % 60).padStart(2, '0')}:00.000Z`, by: 'ana@example.invalid', mine: false, processingId: `p${k}`, status: 'COMPLETED', businessId: 'B1', businessName: 'Rimba', period, currency: 'MYR',
        documents: files.map(f => ({ name: `${f}.csv`, bytes: 10, stored: true, sha256: f })), confidence: { status: 'MEASURED', percent: 100, band: 'HIGH' }, filesKept: true, ...over };
};
const business = (runs: TeamRun[]) => teamWork(runs).businesses[0];
const periods = (list: { run: TeamRun }[][]) => list.map(l => l.map(p => p.run.period));
const files = (...months: string[]) => months.flatMap(m => [`bank ${m}`, `books ${m}`]);

describe('which months are offered to be joined', () => {
    it('months that follow each other, in date order, across a new year', () => {
        expect(periods(joinableRanges(business([run('2026-01'), run('2025-11'), run('2025-12')])))).toEqual([['2025-11', '2025-12', '2026-01']]);
    });
    it('nothing for one month, or for months already in one run', () => {
        expect(joinableRanges(business([run('2025-01')]))).toEqual([]);
        expect(joinableRanges(business([run('2025-01'), run('2025-02'), run('2025-01/2025-02', files('2025-01', '2025-02'))]))).toEqual([]);
    });
    it('a longer run with the month after it, not every month again', () => {
        expect(periods(joinableRanges(business([run('2025-01'), run('2025-02'), run('2025-01/2025-02', files('2025-01', '2025-02')), run('2025-03')])))).toEqual([['2025-01/2025-02', '2025-03']]);
    });
    it('each unbroken stretch by itself, so a missing month is never joined over', () => {
        expect(periods(joinableRanges(business([run('2025-01'), run('2025-02'), run('2025-04'), run('2025-05')])))).toEqual([['2025-04', '2025-05'], ['2025-01', '2025-02']]);
    });
    it('the newest version of a month, and not a longer run that still holds the old one', () => {
        const feb = run('2025-02'), whole = run('2025-01/2025-02', files('2025-01', '2025-02')), corrected = run('2025-02', ['bank 2025-02', 'books 2025-02 corrected']);
        const [offer] = joinableRanges(business([run('2025-01'), feb, whole, corrected]));
        expect(offer.map(p => p.run.id)).toEqual([expect.any(String), corrected.id]); expect(offer[0].run.period).toBe('2025-01');
    });
    it('never a run whose documents were not kept, and never more documents than one run takes', () => {
        expect(joinableRanges(business([run('2025-01', undefined, { filesKept: false }), run('2025-02')]))).toEqual([]);
        const months = Array.from({ length: 24 }, (_, i) => `${2024 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`);
        const [offer] = joinableRanges(business(months.map(m => run(m))));
        expect(offer).toHaveLength(15); expect(offer.at(-1)!.run.period).toBe('2025-12');
        // Each month may bring its own bank history; only one is used, so they do not count against the offer.
        expect(joinableRanges(business(months.slice(0, 12).map(m => run(m, [...files(m), `history ${m}`]))))[0]).toHaveLength(12);
    });
    it('statements cut in the middle of a month follow each other too', () => {
        expect(periods(joinableRanges(business([run('2025-01/2025-02'), run('2025-02/2025-03')])))).toEqual([['2025-01/2025-02', '2025-02/2025-03']]);
    });
    it('starts in January of the newest year when a month starts there', () => {
        const [offer] = joinableRanges(business([run('2024-12'), run('2025-01'), run('2025-02')]));
        expect(defaultStart(offer)).toBe(1);
        const [turn] = joinableRanges(business([run('2024-12'), run('2025-01')]));
        expect(defaultStart(turn)).toBe(0);
    });
    it('for the run on screen: with its neighbours on both sides, and nothing once a longer run holds it', () => {
        const jan = run('2025-01'), feb = run('2025-02'), mar = run('2025-03');
        expect(joinWith(feb.processingId, [jan, feb, mar])!.map(p => p.run.period)).toEqual(['2025-01', '2025-02', '2025-03']);
        expect(joinWith(feb.processingId, [jan, feb, mar, run('2025-01/2025-03', files('2025-01', '2025-02', '2025-03'))])).toBeNull();
        expect(joinWith('unknown', [jan, feb])).toBeNull();
    });
    it('never another business or currency', () => {
        const a = run('2025-01'), b = run('2025-02', undefined, { businessId: 'B2', businessName: 'Other' }), c = run('2025-02', undefined, { currency: 'SGD' });
        expect(joinWith(a.processingId, [a, b, c])).toBeNull();
    });
});

describe('the mark on a run that a longer one holds', () => {
    const quarter = () => run('2025-01/2025-03', [...files('2025-01', '2025-02', '2025-03'), 'history']);
    it('names the longest one', () => {
        const jan = run('2025-01'), half = run('2025-01/2025-02', files('2025-01', '2025-02')), q = quarter();
        expect(alsoIn(jan, [jan, half, q])).toEqual({ run: q, without: [] });
        expect(alsoIn(q, [jan, half, q])).toBeNull();
    });
    it('says which file the longer one does not use', () => {
        const jan = run('2025-01', [...files('2025-01'), 'old history']), q = quarter();
        expect(alsoIn(jan, [q])).toEqual({ run: q, without: ['old history.csv'] });
    });
    it('not for two runs that share only a bank history, nor for a run that was set aside', () => {
        const other = run('2025-01', ['bank x', 'books x', 'history']), jan = run('2025-01');
        expect(alsoIn(other, [quarter()])).toBeNull();
        expect(alsoIn(jan, [{ ...quarter(), status: 'QUARANTINED' }])).toBeNull();
    });
});

const saved = async (c: ProcessingContext, docs: { name: string; bytes: Uint8Array }[]): Promise<TeamRun> => run(c.scope!.period, [], { processingId: c.processingId, businessId: c.scope!.businessId, currency: c.scope!.currency, documents: await Promise.all(docs.map(async d => ({ name: d.name, bytes: d.bytes.byteLength, stored: true, sha256: await sha256Hex(d.bytes) }))) });
const work = (processingId: string, item: string, over: Partial<Work> = {}): Work => ({ processingId, item, state: 'DONE', by: 'ana@example.invalid', mine: false, gone: false, note: 'Asked the bank.', at: '2026-12-02T00:00:00.000Z', ...over });

describe('before entries are booked', () => {
    it('warns when a longer run holds the same statement and ledger, and not when it holds another version', async () => {
        const jan = [month('bank', '2025-01'), month('ledger', '2025-01')], both = [...jan, month('bank', '2025-02'), month('ledger', '2025-02')];
        const one = await processDocuments(jan), two = await processDocuments(both), long = await saved(two, both);
        expect(bookedElsewhere(one, [await saved(one, jan), long])?.id).toBe(long.id);
        expect(bookedElsewhere(two, [long])).toBeNull();
        const corrected = [jan[0], edit(jan[1], 'LedgerMemo', v => `${v} corrected`)];
        expect(bookedElsewhere(await processDocuments(corrected), [long])).toBeNull();
    });
});

describe('the shorter periods whose entries may be booked already', () => {
    it('share a bank statement and a ledger with this one, not two files of the same side', async () => {
        const pair = (m: string) => [month('bank', m), month('ledger', m)], whole = await processDocuments([...pair('2025-01'), ...pair('2025-02'), ...pair('2025-03')]);
        const names = async (docs: ReturnType<typeof pair>, period: string) => run(period, await Promise.all(docs.map(d => sha256Hex(d.bytes))), { businessId: whole.scope!.businessId, businessName: whole.scope!.businessName });
        const two = [...pair('2025-01'), ...pair('2025-02')], same = await names(two, '2025-01/2025-02');
        // The ledgers were corrected before the longer run was made, so these entries are not the ones it prepares.
        const corrected = await names(two.map(d => d.name.includes('ledger') ? { ...d, bytes: new Uint8Array([...d.bytes, 10]) } : d), '2025-01/2025-02');
        expect(bookedBefore(whole, [same])).toEqual([same]);
        expect(bookedBefore(whole, [corrected])).toEqual([]);
        // One month still has the ledger used here, so its entries can be booked twice.
        const half = await names(two.map((d, i) => i === 3 ? { ...d, bytes: new Uint8Array([...d.bytes, 10]) } : d), '2025-01/2025-02');
        expect(bookedBefore(whole, [half])).toEqual([half]);
    });
});

describe('notes from the months before they were joined', () => {
    /** Files that number their records from one each month, so joining renames them. */
    const numbered = (side: 'bank' | 'ledger', m: string) => edit(month(side, m), side === 'bank' ? 'BankTransactionID' : 'LedgerEntryID', (_, i) => `T-${i + 1}`);
    it('stand beside the same record of the same file, and never beside its namesake in another month', async () => {
        const jan = [numbered('bank', '2025-01'), numbered('ledger', '2025-01')], feb = [numbered('bank', '2025-02'), numbered('ledger', '2025-02')];
        const c = await processDocuments([...jan, ...feb]), a = await saved(await processDocuments(jan), jan), b = await saved(await processDocuments(feb), feb), runs = [a, b, await saved(c, [...jan, ...feb])];
        const ids = c.outputs.bank!.rows.map(r => r.recordId).filter(id => id.endsWith('.T-3'));
        expect(ids).toHaveLength(2);
        const list = [work(a.processingId, 'bank:T-3', { note: 'January' }), work(b.processingId, 'books:T-3', { note: 'February books' })];
        expect(earlierWork(c, `bank:${ids[0]}`, list, runs).map(e => [e.work.note, e.run.id])).toEqual([['January', a.id]]);
        expect(earlierWork(c, `bank:${ids[1]}`, list, runs)).toEqual([]);
        const books = c.outputs.ledger!.rows.map(r => r.recordId).filter(id => id.endsWith('.T-3'));
        expect(earlierWork(c, `books:${books[1]}`, list, runs).map(e => e.work.note)).toEqual(['February books']);
    });
    it('follow a record that joining settled, once, whichever side it was noted on', async () => {
        const feb = [month('bank', '2025-02'), month('ledger', '2025-02')], mar = [month('bank', '2025-03'), month('ledger', '2025-03')], alone = await processDocuments(mar);
        // March alone cannot explain an entry whose payment left the bank in February; together they settle it.
        const open = alone.outputs.resolution!.attention[0], noted = `books:${open.ledgerRecordIds[0]}`;
        const c = await processDocuments([...feb, ...mar]), a = await saved(alone, mar), runs = [a, await saved(c, [...feb, ...mar])], list = [work(a.processingId, noted, { note: 'Asked the bank.' })];
        expect(c.outputs.resolution!.attention).toEqual([]);
        const shown = c.outputs.resolution!.periods.flatMap(p => p.items), names = namesOf(shown);
        expect(shown.filter(i => earlierWork(c, names.get(i.id)!, list, runs).length)).toHaveLength(1);
        // One line stands for both sides of a late match, so a note on either side is found there.
        expect(namesOf([{ id: 'x', bankRecordId: 'B', ledgerRecordIds: ['L', 'M'] }]).get('x')).toEqual(['bank:B', 'books:L', 'books:M']);
        expect([...namesOf([{ id: 'x', bankRecordId: 'B', ledgerRecordIds: ['L'] }, { id: 'y', bankRecordId: null, ledgerRecordIds: ['L'] }]).values()]).toEqual([['bank:B'], ['books:L']]);
    });
    it('keep their record when its ID did not change, and never come from the run itself or a longer one', async () => {
        const jan = [month('bank', '2025-01'), month('ledger', '2025-01')], feb = [month('bank', '2025-02'), month('ledger', '2025-02')];
        const one = await processDocuments(jan), c = await processDocuments([...jan, ...feb]), a = await saved(one, jan), whole = await saved(c, [...jan, ...feb]);
        const item = `bank:${c.outputs.bank!.rows[0].recordId}`, list = [work(a.processingId, item), work(whole.processingId, item)];
        expect(earlierWork(c, item, list, [a, whole]).map(e => e.run.id)).toEqual([a.id]);
        expect(earlierWork(one, item, list, [a, whole])).toEqual([]);
    });
});
