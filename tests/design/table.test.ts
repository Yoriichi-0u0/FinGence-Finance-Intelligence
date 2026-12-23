import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Table } from '../../components/demo/shared';

describe('the shared table', () => {
    const html = renderToStaticMarkup(createElement(Table, { caption: 'Records', columns: ['Date', 'Description'], rows: [['2025-01-02', 'Card settlement, paid 2025-01-02 by card']] }));
    it('keeps a date on one line, in the table and in the phone card', () => {
        expect(html.match(/<span class="whitespace-nowrap">2025-01-02<\/span>/g)).toHaveLength(2);
    });
    // Paper cannot scroll sideways, so a table that keeps its screen width there loses its last columns.
    it('fits itself to the paper when printed', () => {
        const [wrapper, table] = [/<div class="([^"]*overflow-x-auto[^"]*)"/, /<table class="([^"]*)"/].map(r => r.exec(html)![1].split(' '));
        expect(wrapper).toContain('print:overflow-visible');
        expect(table).toContain('print:min-w-0');
        expect(table).toContain('print:[&amp;_:is(th,td)]:px-1.5');
    });
    it('still lets a description wrap', () => {
        expect(html).toContain('>Card settlement, paid 2025-01-02 by card<');
    });
});

it('leaves the space around a section label to the page that uses it', () => {
    const rule = /\.level-label\s*\{([^}]*)\}/.exec(readFileSync('app/globals.css', 'utf8'))![1];
    expect(rule).not.toContain('margin');
});
