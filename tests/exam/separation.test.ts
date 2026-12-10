import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { LABELS, TYPE_LABELS, type Labels } from '../../exam/draw';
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

/** Every label a layout prints, for any type, as written. */
const printed = (layouts: Record<string, Labels>, types: Record<string, Record<string, Labels>>, set: string) => Object.keys(layouts)
    .filter(name => name.startsWith(set))
    .flatMap(name => [layouts[name], ...Object.values(types[name] ?? {})].flatMap(labels => Object.values(labels)));
// "Service Tax {rate}%" is the words "Service Tax": the rate is the supplier's own.
const words = (label: string) => label.replace(/\{rate\}%?/g, ' ').trim();
/** The words of a text in lower case, letters and digits only, one space apart: "Tarikh / Date:" is "tarikh date". */
const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');

/**
 * The labels of two or more words that only set B prints: not a label of set A, and not one half of a set A label that
 * prints two languages ("Tarikh / Date"), compared folded. Each is given as its words.
 */
function onlyInB(layouts: Record<string, Labels>, types: Record<string, Record<string, Labels>>): string[] {
    const a = new Set(printed(layouts, types, 'a-').flatMap(label => [label, ...label.split('/')]).map(label => fold(words(label))));
    return [...new Set(printed(layouts, types, 'b-').map(label => wordsOf(words(label))).filter(label => label.split(' ').length >= 2 && !a.has(fold(label))))];
}
/** How many of those labels the source holds as whole words, in any case and with any punctuation between them. */
const taught = (source: string, labels: string[]) => labels.filter(label => ` ${wordsOf(source)} `.includes(` ${label} `)).length;

describe('the readers were not taught set B', () => {
    it('knows a label only set B prints when it sees one', () => {
        const layouts: Record<string, Labels> = { 'a-made-up': { number: 'Invoice No', date: 'Tarikh / Date' }, 'b-made-up': { number: 'Invoice No.', date: 'Date', total: 'Grand Sum Payable', tax: 'Levy {rate}%', dueDate: 'Pay Before' } };
        const types = { 'b-made-up': { quotation: { total: 'Offer Sum' } } };
        const labels = onlyInB(layouts, types);
        expect(labels.length).toBe(3);
        expect(taught("const TOTAL = ['Grand sum payable'];", labels)).toBe(1);
        expect(taught("const TOTAL = ['Grand-Sum: Payable', 'Offer sum'];", labels)).toBe(2);
        expect(taught("const TOTAL = ['Invoice No.', 'Date', 'Pay Beforehand'];", labels)).toBe(0);
    });
    it('finds none in the readers', () => {
        const labels = onlyInB(LABELS, TYPE_LABELS);
        expect(labels.length).toBeGreaterThan(0);
        const readers = [join('lib', 'papers', 'rules-reader.ts'), join('lib', 'server', 'papers', 'groq-reader.ts')].filter(f => existsSync(f));
        expect(readers).toContain(join('lib', 'papers', 'rules-reader.ts'));
        // Only the file and a count are named, so a failure never shows a label of set B.
        const found = readers.map(f => `${f}: ${taught(readFileSync(f, 'utf8'), labels)}`);
        expect(found).toEqual(readers.map(f => `${f}: 0`));
    });
});
