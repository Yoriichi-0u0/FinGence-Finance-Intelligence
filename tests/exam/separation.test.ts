import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Layout } from '../../exam/draw';
import { LAYOUTS_A } from '../../exam/layouts-a';
import { LAYOUTS_B } from '../../exam/layouts-b';
import { PAPER_TYPES } from '../../lib/papers/contract';
import { fold } from '../../lib/papers/values';

/** The exam holds the answers, so the application must never be able to load it. */
const IMPORTS_EXAM = /from ['"][^'"]*\/exam\/|import\(['"][^'"]*\/exam\/|require\(['"][^'"]*\/exam\//;
const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx|js|mjs|cjs)$/.test(name) ? [path] : [];
});

describe('the application never sees the exam', () => {
    it('knows an import of the exam when it sees one', () => {
        expect("import x from '../exam/set-a'").toMatch(IMPORTS_EXAM);
        expect("await import('../exam/set-a')").toMatch(IMPORTS_EXAM);
        expect("const x = require('../exam/set-a')").toMatch(IMPORTS_EXAM);
    });
    it('finds none in the application', () => {
        const application = ['lib', 'app', 'components'].flatMap(files);
        expect(application).toContain(join('lib', 'papers', 'contract.ts'));
        expect(application.filter(f => IMPORTS_EXAM.test(readFileSync(f, 'utf8')))).toEqual([]);
    });
});

/** What a layout prints that names something: its labels for every type, and its titles. */
type Printing = Pick<Layout, 'labels' | 'typeLabels' | 'titles' | 'untaxedTitles'>;
const printed = (layouts: Record<string, Printing>, set: string) => Object.entries(layouts).filter(([name]) => name.startsWith(set)).flatMap(([, l]) => [
    ...[l.labels, ...Object.values(l.typeLabels ?? {})].flatMap(labels => Object.values(labels ?? {})),
    ...Object.values(l.titles), ...Object.values(l.untaxedTitles ?? {}),
]).filter((text): text is string => !!text);
// "Service Tax {rate}%" is the words "Service Tax": the rate is the supplier's own.
const words = (label: string) => label.replace(/\{rate\}%?/g, ' ').trim();
/** A text, or each half of one that prints two languages ("Tarikh / Date"). */
const withHalves = (text: string) => [text, ...text.includes('/') ? text.split('/') : []];
/** The words of a source in lower case: split at anything but a letter or digit, and where camelCase starts a word. */
const wordsOf = (text: string) => text.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** The contract's type names as words ("project-plan" is "project plan"), folded: every reader is told them by the answer shape. */
const TYPE_NAMES = PAPER_TYPES.map(type => fold(type.replace(/-/g, ' ')));
/**
 * The labels and titles of two or more words that only set B prints, folded: not printed by set A, not one half of a set A
 * text that prints two languages, and not exactly a type name of the contract. A set B text in two languages counts whole
 * and by its halves.
 */
function onlyInB(layouts: Record<string, Printing>): string[] {
    const a = new Set([...printed(layouts, 'a-').flatMap(withHalves).map(text => fold(words(text))), ...TYPE_NAMES]);
    const b = printed(layouts, 'b-').flatMap(withHalves).map(words).filter(text => wordsOf(text).length >= 2);
    return [...new Set(b.map(fold).filter(key => key && !a.has(key)))];
}
/** How many of those the source holds as a run of whole words, joined and folded, as `holds` reads a name: "GrandSum payable" holds "grand sum payable". */
function taught(source: string, labels: string[]): number {
    const all = wordsOf(source);
    return labels.filter(label => all.some((_, from) => {
        let joined = '';
        for (let to = from; to < all.length && label.startsWith(joined + all[to]); to++) if ((joined += all[to]) === label) return true;
        return false;
    })).length;
}

describe('the readers were not taught set B', () => {
    it('knows a label or title only set B prints when it sees one, however it is written', () => {
        const layouts: Record<string, Printing> = {
            'a-made-up': { labels: { number: 'Invoice No', date: 'Tarikh / Date' }, titles: { receipt: 'Cash Slip' } },
            'b-made-up': {
                labels: { number: 'Invoice No.', date: 'Date', total: 'Grand Sum Payable', tax: 'Levy {rate}%', dueDate: 'Pay Before' },
                typeLabels: { quotation: { total: 'Offer Sum' } },
                // A title that is exactly a type name is known; one that only holds a type name is not.
                titles: { receipt: 'CASH SLIP', 'supplier-invoice': 'Bill Sheet', budget: 'Plan', 'purchase-order': 'PURCHASE ORDER', 'credit-note': 'Credit Note Advice' },
            },
        };
        const labels = onlyInB(layouts);
        expect(labels.length).toBe(5);
        expect(taught("const TOTAL = ['Grand sum payable'];", labels)).toBe(1);
        expect(taught('const grandSumPayable = 1; // GRANDSUM payable, Offer-Sum', labels)).toBe(2);
        expect(taught("const TITLE = 'BillSheet', AFTER = 'pay before';", labels)).toBe(2);
        expect(taught("const TOTAL = ['Invoice No.', 'Date', 'Cash slip', 'Pay Beforehand', 'grandsumpayables'];", labels)).toBe(0);
        expect(taught("const TYPES = ['purchase-order', 'credit-note']; // a Purchase Order", labels)).toBe(0);
        expect(taught("const TITLE = 'Credit note advice';", labels)).toBe(1);
    });
    it('finds none in the readers', () => {
        const labels = onlyInB({ ...LAYOUTS_A, ...LAYOUTS_B });
        expect(labels.length).toBeGreaterThan(0);
        const readers = [join('lib', 'papers', 'rules-reader.ts'), join('lib', 'server', 'papers', 'groq-reader.ts')].filter(f => existsSync(f));
        expect(readers).toContain(join('lib', 'papers', 'rules-reader.ts'));
        // Only the file and a count are named, so a failure never shows a label of set B.
        const found = readers.map(f => `${f}: ${taught(readFileSync(f, 'utf8'), labels)}`);
        expect(found).toEqual(readers.map(f => `${f}: 0`));
    });
});
