import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { AI_FEATURES } from '../../lib/ai-calls/features';

/** This repository is public, so whoever owns a feature stands here under the name they use in public. */
const PUBLIC_NAMES = ['Chia_0u0', 'Celester', 'Frederick', 'Jason'];
it('names each feature’s owner by a public name, in the list and in the guide', () => {
    for (const [slug, { owner }] of Object.entries(AI_FEATURES)) expect(PUBLIC_NAMES, slug).toContain(owner);
    const rows = [...readFileSync('docs/ai-integration/ai-calls.md', 'utf8').matchAll(/^ +\| `[a-z-]+` \|.*\| ([^|]+) \|$/gm)].map(m => m[1]);
    expect(rows.length).toBeGreaterThan(0); for (const owner of rows) expect(PUBLIC_NAMES).toContain(owner);
});
