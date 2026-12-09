import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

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
