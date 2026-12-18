import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { UAT_TASKS } from '../../lib/uat/tasks';

const read = (name: string) => readFileSync(`docs/product/${name}`, 'utf8');
const uat = (id: number) => `UAT-${String(id).padStart(2, '0')}`;
/** The requirement rows of the PRD: | FR-01 | Requirement | Done when | Proved by | */
const requirements = () => read('PRD.md').split('\n').filter(l => /^\| [FN]R-\d\d \|/.test(l)).map(l => { const c = l.split('|').map(x => x.trim()); return { id: c[1], requirement: c[2], acceptance: c[3], proof: c[4] }; });

describe('the product documents (#109)', () => {
    it('trace every acceptance-testing task to a requirement, and name only tasks that exist', () => {
        const named = new Set(requirements().flatMap(r => r.proof.match(/UAT-\d\d/g) ?? []));
        expect([...named].sort()).toEqual(UAT_TASKS.map(t => uat(t.id)).sort());
    });
    it('give every requirement its own ID, an acceptance criterion and a proof', () => {
        const all = requirements();
        expect(new Set(all.map(r => r.id)).size).toBe(all.length);
        for (const r of all) expect([r.requirement, r.acceptance, r.proof].every(Boolean), r.id).toBe(true);
    });
    it('name only files that exist', () => {
        for (const doc of ['VISION.md', 'PRD.md', 'RELEASE.md']) for (const [, path] of read(doc).matchAll(/`((?:lib|tests|docs|supabase|scripts|components|app)\/[\w./-]+)`/g)) expect(existsSync(path), `${doc}: ${path}`).toBe(true);
        for (const doc of ['VISION.md', 'PRD.md', 'RELEASE.md']) for (const [, path] of read(doc).matchAll(/\]\((?!https?:|#)([^)#]+)/g)) expect(existsSync(`docs/product/${path}`), `${doc}: ${path}`).toBe(true);
    });
    it('list every workspace, ingestion and processing migration in the release guide', () => {
        const release = read('RELEASE.md');
        for (const f of readdirSync('supabase/sql').filter(n => /^(workspace|ingestion-layer|processing-jobs)-v\d+/.test(n))) expect(release, f).toContain(`\`${f}\``);
    });
});
