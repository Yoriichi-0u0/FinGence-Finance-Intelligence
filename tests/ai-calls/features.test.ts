import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { AI_FEATURES, type AiFeature } from '../../lib/ai-calls/features';

/** This repository is public, so whoever owns a feature stands here under the name they use in public. */
const PUBLIC_NAMES = ['Chia_0u0', 'Celester', 'Frederick', 'Jason'];
it('names each feature’s owner by a public name, in the list and in the guide', () => {
    for (const [slug, { owner }] of Object.entries(AI_FEATURES)) expect(PUBLIC_NAMES, slug).toContain(owner);
    // Each row of the guide that starts with a feature ends with its owner, as the list has it. A row that moves or grows is read too.
    const rows = readFileSync('docs/ai-integration/ai-calls.md', 'utf8').split('\n').map(l => l.trim().split('|').slice(1, -1).map(c => c.trim())).filter(c => c.length > 1 && c[0].replaceAll('`', '') in AI_FEATURES);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) { const slug = row[0].replaceAll('`', '') as AiFeature; expect(row.at(-1), slug).toBe(AI_FEATURES[slug].owner); }
});
