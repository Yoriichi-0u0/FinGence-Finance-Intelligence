import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Long lists are laid out only when they come near the screen (Chrome's Modern Web Guidance, defer rendering heavy
 * content). The one long list in the five places is the evidence view on Documents: with the full-year sample it holds
 * the 634 lines of the bank statement and its 633 verified records, below the fold. `content-visibility: auto` skips
 * them until they are close, with a remembered size (`contain-intrinsic-size: auto ...`) so the scrollbar does not jump.
 * It does nothing on table rows (containment does not apply to them), so the table is deferred as a whole block.
 */
const css = readFileSync('app/globals.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const evidence = readFileSync('components/demo/document-evidence.tsx', 'utf8');
const rule = (selector: string) => new RegExp(`\\.${selector}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

describe('long lists', () => {
    it.each(['defer-block', 'defer-row'])('.%s skips layout off screen and keeps a remembered size', name => {
        const body = rule(name);
        expect(body).toMatch(/content-visibility:\s*auto/);
        expect(body).toMatch(/contain-intrinsic-size:\s*auto\s+none\s+auto\s+\S+/);
    });

    it('defers each verified record, and the document and records blocks as a whole', () => {
        expect(evidence).toMatch(/<li key=\{x\.id\}[\s\S]{0,400}?\s+className=\{`defer-row /);
        expect(evidence.match(/<section aria-label="(Document as supplied|What FinGence read)" className=\{`defer-block /g)).toHaveLength(2);
    });

    it('puts no content-visibility on table rows or cells, where it has no effect', () => {
        expect(css).not.toMatch(/\b(tr|td|tbody)\b[^{,]*\{[^}]*content-visibility/);
    });
});
