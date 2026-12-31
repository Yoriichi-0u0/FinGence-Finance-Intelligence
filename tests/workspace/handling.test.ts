import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ usePathname: () => '/anomalies', useRouter: () => ({}) }));
import { CommentList } from '../../components/comments/comments';
import { unsaid } from '../../components/workspace/handling';
import { howItCloses, whyItStays } from '../../lib/anomalies/explained';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { papersThrough } from '../../lib/inbox/company';
import type { Comment } from '../../lib/workspace/comments';

/** Under a comment Fin says why the payment stays open all the same. Where the page has said that already, right above, Fin does not say it again. */
const said = { id: 'c1', record: {}, title: 'x', said: 'Wrongly flagged.', normal: false, by: 'ana@example.invalid', mine: false, at: '2026-12-28T01:00:00Z', again: null } as unknown as Comment, act = () => undefined;
const under = (stays: string | null) => renderToStaticMarkup(createElement(CommentList, { list: [said], stays, name: 'Fin', admin: false, busy: false, onRemove: act }));
let c: ProcessingContext;
beforeAll(async () => { c = await processDocuments(papersThrough('2027-02-25').map(p => ({ name: p.name, bytes: new TextEncoder().encode(p.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }))); });

describe('what Fin says under a comment', () => {
    it('is left out where the page has just said the very same, and the comment stays', () => {
        const same = needsYou(c).filter(r => whyItStays(c, r) && whyItStays(c, r) === howItCloses(c, r)); expect(same.length).toBeGreaterThan(0);
        for (const r of same) { const html = under(unsaid(whyItStays(c, r), howItCloses(c, r))); expect(html).not.toContain('data-fin-says'); expect(html).toContain('Wrongly flagged.'); }
    });
    it('is said where the page says something else, or nothing, as on Today', () => {
        const other = needsYou(c).filter(r => whyItStays(c, r) && whyItStays(c, r) !== howItCloses(c, r)); expect(other.length).toBeGreaterThan(0);
        for (const r of other) for (const told of [howItCloses(c, r), undefined]) expect(under(unsaid(whyItStays(c, r), told))).toContain('data-fin-says');
        expect(unsaid(null, undefined)).toBeNull(); expect(under(null)).not.toContain('data-fin-says');
    });
    it('goes through this rule on every page', () => { expect(readFileSync('components/workspace/handling.tsx', 'utf8')).toContain('stays={unsaid(comments.stays, told)}'); });
});
