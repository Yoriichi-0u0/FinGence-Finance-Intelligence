import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NeedsYou, RoutineLine, type NeedsItem } from '../../components/demo/signal';

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('Signal ledger: three levels of loudness', () => {
    it('draws nothing when nothing needs a person', () => {
        expect(renderToStaticMarkup(createElement(NeedsYou, { items: [] }))).toBe('');
    });

    it('puts the most serious items first, each with its count, a verb and where to go', () => {
        const items: NeedsItem[] = [
            { level: 'caution', count: '2', title: 'reconciliation items not explained', detail: 'MYR 1,240.50 in total.', href: '/reconciliation', verb: 'Review' },
            { level: 'attention', count: '3', title: 'unusual bank records flagged', detail: 'Your books could not settle them.', href: '/anomalies', verb: 'Review' },
        ];
        const html = renderToStaticMarkup(createElement(NeedsYou, { items })), page = text(html);
        // Each card has its own number, and the heading has none that could differ from them.
        expect(page).toMatch(/^Needs you 3 /);
        expect(page.indexOf('3 unusual bank records flagged')).toBeLessThan(page.indexOf('2 reconciliation items not explained'));
        expect(html).toContain('href="/anomalies"');
        expect(html).toContain('bg-[var(--attention)]');
        expect(html).toContain('bg-[var(--need)]');
        // Paper has no red or black ground, so what is white on a screen is dark there.
        for (const [part] of html.matchAll(/class="[^"]*text-\[var\(--on-solid\)\][^"]*"/g)) expect(part).toMatch(/print:(?:text-\[var\(--ink\)\]|hidden)/);
    });

    it('keeps routine information to one quiet line with a tick each', () => {
        const page = text(renderToStaticMarkup(createElement(RoutineLine, { label: 'All clear', items: ['28 of 28 checks passed', 'No documents set aside'] })));
        expect(page).toBe('28 of 28 checks passed No documents set aside');
    });
});
