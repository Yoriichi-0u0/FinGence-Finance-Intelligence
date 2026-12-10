import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkManifest } from '../../exam/render';
import { SET_A } from '../../exam/set-a';
import { SET_B } from '../../exam/set-b';
import type { FieldName } from '../../lib/papers/contract';
import { readSources } from '../../lib/papers/sources';
import { holds } from '../../lib/papers/values';

// What the scanner reads of the drawn papers is what the exam measures, so it is not asserted here. A scanner that reads
// nothing keeps this check to the text layer, and quick.
vi.mock('../../lib/interpretation/ocr', async (original) => ({
    ...await original<typeof import('../../lib/interpretation/ocr')>(),
    ocrWords: async () => ({ words: [], confidence: 0, disputed: 0 }),
}));

// The drawn sets are private and live only on the machine that drew them, so where there are none there is nothing to check.
// A folder named in EXAM_DIR, and the default folder once it exists, must hold both sets: a set that is missing fails
// (EXAM_NOT_DRAWN) instead of being skipped, so a mistyped folder can never pass.
const ROOT = resolve(process.env.EXAM_DIR ?? '.local/exam');
const NONE = process.env.EXAM_DIR === undefined && !existsSync(ROOT);
// A ligature written as a run of its own comes back as a word of its own ("Scienti fi c") unless it is joined again.
const LIGATURE = /(?:^|\s)(?:ffi|ffl|fi|fl|ff)(?:\s|$)/;

describe.each([['a', SET_A], ['b', SET_B]] as const)('set %s as drawn', (folder, world) => {
    const dir = join(ROOT, folder);
    it.skipIf(NONE)('has every key field of a text PDF in its own text layer on its page, and no text layer in a scan or photo', async () => {
        const manifest = await checkManifest(world, dir), faults: string[] = [];
        let pdfs = 0, fields = 0;
        for (const paper of world.papers) {
            const file = manifest.files.find(f => f.paper === paper.id)!, { text } = await readSources(new Uint8Array(readFileSync(join(dir, file.name))));
            if (paper.format !== 'pdf') { if (text !== null) faults.push(`${paper.id}: a ${paper.format} has a text layer`); continue; }
            pdfs++;
            if (!text) { faults.push(`${paper.id}: a pdf has no text layer`); continue; }
            const split = text.flatMap(line => line.cells).filter(cell => LIGATURE.test(cell)).length;
            if (split) faults.push(`${paper.id}: ${split} cell${split === 1 ? '' : 's'} with a ligature as a word of its own`);
            for (const [name, field] of Object.entries(paper.fields) as [FieldName, { value: string; page: number }][]) {
                fields++;
                if (!holds(text.filter(line => line.page === field.page), name, field.value)) faults.push(`${paper.id}: ${name} is not on page ${field.page}`);
            }
        }
        expect(faults).toEqual([]);
        expect(fields).toBeGreaterThan(pdfs);
        console.info(`Set ${world.set}: ${world.papers.length} papers, ${pdfs} text PDFs with ${fields} key fields, all on their pages.`);
    }, 600_000);
});
