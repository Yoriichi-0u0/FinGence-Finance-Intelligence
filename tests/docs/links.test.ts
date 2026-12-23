import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The documents on the first two shelves (docs/README.md). The archive is history: its links were repaired once and are not held to this. */
const documents = ['README.md', 'CLAUDE.md', 'CONTRIBUTING.md', 'CHANGELOG.md', ...readdirSync('docs', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.md')).map(f => join('docs', f))].filter(f => !f.startsWith(join('docs', 'archive')) || f === join('docs', 'archive', 'README.md'));
/** Relative links and pictures outside code, in Markdown or HTML, as paths from the root of the repository. */
const links = (file: string) => [...readFileSync(file, 'utf8').replace(/```[\s\S]*?```|`[^`\n]*`/g, '').matchAll(/(?:\]\(<?|\b(?:src|href)=")(?![a-z][a-z0-9+.-]*:|#)([^)#\s">]+)/g)].map(([, to]) => normalize(join(dirname(file), to)));

describe('the documents', () => {
    it('link only to files that exist', () => {
        for (const file of documents) for (const to of links(file)) expect(existsSync(to), `${file} links to ${to}`).toBe(true);
    });
    it('can all be reached from the README, so none is forgotten', () => {
        const reached = new Set<string>(), next = ['README.md'];
        while (next.length) {
            const file = next.pop()!;
            if (reached.has(file) || !documents.includes(file)) continue;
            reached.add(file); next.push(...links(file));
        }
        expect(documents.filter(f => !reached.has(f))).toEqual([]);
    });
});
