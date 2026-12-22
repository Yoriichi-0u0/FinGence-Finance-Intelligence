import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Papa from 'papaparse';
import { ingestDocuments } from '../../lib/document-ingestion/ingest';

/**
 * A small crafted CSV must not hang the reader (GHSA-2m3w-6mh6-8j3w and the two slow cases papaparse 5.7.2 fixed).
 * Each input is invented and is read at one size and at eight times that size. Reading in a straight line takes about
 * 8 times as long, reading in quadratic time about 64 times. The limit sits between the two, so the result depends on
 * how the time grows and not on how fast the computer is. A busy computer can make a reading too high by chance, so
 * a high reading is measured again and the lowest counts; quadratic time stays above the limit every time.
 */
const TIMES_LARGER = 8, GROWTH_LIMIT = 24, ATTEMPTS = 4;

async function best(runs: number, read: () => unknown) {
    let ms = Infinity;
    for (let i = 0; i < runs; i++) { const start = performance.now(); await read(); ms = Math.min(ms, performance.now() - start); }
    return ms;
}
async function growth(size: number, make: (size: number) => string, read: (csv: string) => unknown) {
    const small = make(size), large = make(size * TIMES_LARGER);
    await best(3, () => read(small)); // Warm-up, so the small size is not timed on cold code.
    let lowest = Infinity;
    for (let i = 0; i < ATTEMPTS && lowest >= GROWTH_LIMIT; i++) {
        const base = await best(7, () => read(small));
        lowest = Math.min(lowest, await best(3, () => read(large)) / base);
    }
    return lowest;
}

describe('a crafted CSV is read in time that grows with its size', () => {
    beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => undefined); }); // papaparse reports renamed headers there.
    afterEach(() => { vi.restoreAllMocks(); });

    it('quoted rows without a delimiter, after a normal header (the advisory)', async () => {
        const csv = (rows: number) => 'TransactionID,BusinessID\n' + '"a"\n'.repeat(rows);
        expect(Papa.parse(csv(3), { skipEmptyLines: 'greedy' }).data).toHaveLength(4);
        expect(await growth(20_000, csv, text => Papa.parse(text, { skipEmptyLines: 'greedy' }))).toBeLessThan(GROWTH_LIMIT);
    }, 60_000);

    it('one row of malformed quotes followed by spaces, as an uploaded document', async () => {
        const csv = (quotes: number) => '"' + 'a"b'.repeat(quotes) + ' '.repeat(quotes * 2) + ',x\n';
        const read = (text: string) => ingestDocuments([{ name: 'invented.csv', bytes: new TextEncoder().encode(text), provenance: 'USER_SUPPLIED' }]);
        expect((await read(csv(3))).documents[0]).toMatchObject({ decision: 'QUARANTINED', role: null });
        expect(await growth(2_000, csv, read)).toBeLessThan(GROWTH_LIMIT);
    }, 60_000);

    it('many repeated headers whose new names are already taken', async () => {
        const csv = (names: number) => [...Array.from({ length: names }, (_, i) => `a_${i + 1}`), ...Array<string>(names).fill('a')].join(',') + '\n1\n';
        expect(new Set(Papa.parse(csv(3), { header: true }).meta.fields).size).toBe(6);
        expect(await growth(700, csv, text => Papa.parse(text, { header: true }))).toBeLessThan(GROWTH_LIMIT);
    }, 60_000);
});
