import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Papa from 'papaparse';
import { ingestDocuments } from '../../lib/document-ingestion/ingest';

/**
 * A small crafted CSV must not hang the reader (GHSA-2m3w-6mh6-8j3w and the two slow cases papaparse 5.7.2 fixed).
 * Each input is invented and is read at one size and at eight times that size. The test counts the work and not the
 * time, so a busy computer changes nothing: the characters that text searches pass over, the spaces that trimming
 * removes, and the lookups in a set, which is where papaparse 5.7.0 went over the same ground again and again. Reading
 * in a straight line takes about 8 times the work, reading in quadratic time about 64 times. The limit sits between.
 * Work done in any other way is not counted. If the reader stops using these functions, the first check in `growth`
 * fails, so the test cannot pass without measuring anything.
 */
const TIMES_LARGER = 8, GROWTH_LIMIT = 24;

async function work(read: () => unknown) {
    const text = String.prototype, set = Set.prototype, { indexOf, trim, trimStart } = text, { has } = set;
    let steps = 0;
    text.indexOf = function (this: string, search: string, from = 0) {
        const at = indexOf.call(this, search, from);
        steps += Math.max(0, (at < 0 ? this.length : at) - from) + 1;
        return at;
    };
    text.trim = function (this: string) { const out = trim.call(this); steps += this.length - out.length + 1; return out; };
    text.trimStart = function (this: string) { const out = trimStart.call(this); steps += this.length - out.length + 1; return out; };
    set.has = function (this: Set<unknown>, value: unknown) { steps++; return has.call(this, value); };
    try { await read(); } finally { Object.assign(text, { indexOf, trim, trimStart }); set.has = has; }
    return steps;
}
async function growth(size: number, make: (size: number) => string, read: (csv: string) => unknown) {
    const small = make(size), large = make(size * TIMES_LARGER);
    const base = await work(() => read(small));
    expect(base, 'the counted functions still do the reading').toBeGreaterThan(size);
    return await work(() => read(large)) / base;
}

describe('a crafted CSV is read with work that grows with its size', () => {
    beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => undefined); }); // papaparse reports renamed headers there.
    afterEach(() => { vi.restoreAllMocks(); });

    it('quoted rows without a delimiter, after a normal header (the advisory)', async () => {
        const csv = (rows: number) => 'TransactionID,BusinessID\n' + '"a"\n'.repeat(rows);
        const read = (text: string) => Papa.parse(text, { header: true, skipEmptyLines: 'greedy' });
        expect(read(csv(3)).data).toHaveLength(3);
        expect(await growth(1_000, csv, read)).toBeLessThan(GROWTH_LIMIT);
    });

    it('one row of malformed quotes followed by spaces, as an uploaded document', async () => {
        const csv = (quotes: number) => '"' + 'a"b'.repeat(quotes) + ' '.repeat(quotes * 2) + ',x\n';
        const read = (text: string) => ingestDocuments([{ name: 'invented.csv', bytes: new TextEncoder().encode(text), provenance: 'USER_SUPPLIED' }]);
        expect((await read(csv(3))).documents).toHaveLength(1);
        expect(await growth(500, csv, read)).toBeLessThan(GROWTH_LIMIT);
    });

    it('many repeated headers whose new names are already taken', async () => {
        const csv = (names: number) => [...Array.from({ length: names }, (_, i) => `a_${i + 1}`), ...Array<string>(names).fill('a')].join(',') + '\n1\n';
        const read = (text: string) => Papa.parse(text, { header: true });
        expect(new Set(read(csv(3)).meta.fields).size).toBe(6);
        expect(await growth(200, csv, read)).toBeLessThan(GROWTH_LIMIT);
    });
});
