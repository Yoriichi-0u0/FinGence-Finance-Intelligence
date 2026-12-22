import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { INGESTION_SCOPE } from '../../lib/document-ingestion/ingest';
import { readTable } from '../../lib/interpretation/evidence';
import { verifyProposal } from '../../lib/interpretation/gates';
import { reuseProposal } from '../../lib/interpretation/reuse';

/**
 * The layouts a real model proposed for the public samples (the recorded answers of the November 2026 evaluation), tried on
 * the same document one month later. No model is called.
 */
const SAMPLES = 'public/demo/unfamiliar', ANSWERS = 'docs/archive/research/fingence2-ai-m1-eval';
const files = readdirSync(SAMPLES).filter(n => n.endsWith('.csv'));
/** March 2026 becomes April 2026, in every way these samples write it; the 31st becomes the 30th. */
const april = (v: string) => v.replace(/\b31(?=[/. -](?:03|Mar))/g, '30').replace(/(2026-03-|202603)31/g, '$130').replace(/([/.-])03(?=[/.-]2026)/g, '$104').replace(/2026-03/g, '2026-04').replace(/202603(?=\d\d\b)/g, '202604').replace(/\b(March|Mac|Mar)(?=[ -]2026)/g, m => m === 'Mar' ? 'Apr' : 'April');
type Answer = { layout?: { scope: unknown }; scope?: unknown };
const answers = readdirSync(ANSWERS).filter(n => n.endsWith('.json')).flatMap(n => (JSON.parse(readFileSync(`${ANSWERS}/${n}`, 'utf8')) as { rows: { proposal: Answer | null }[] }).rows.flatMap(r => r.proposal ? [r.proposal] : []));

describe('a layout a real model proposed, tried on the next month', () => {
    it.each(files)('%s', name => {
        const table = readTable(new Uint8Array(readFileSync(`${SAMPLES}/${name}`)))!, next = { ...table, rows: table.rows.map(r => r.map(april)) }, options = { scope: INGESTION_SCOPE };
        const accepted = [...new Map(answers.filter(a => verifyProposal(table, a, options).decision === 'AUTO_ACCEPTED').map(a => [JSON.stringify((a.layout ?? a).scope), a])).values()];
        expect(accepted.length).toBeGreaterThan(0);
        for (const a of accepted) {
            const reused = reuseProposal(table, a, next);
            expect(reused).not.toBeNull();
            const v = verifyProposal(next, reused, options);
            expect(v.summary).toMatch(/2026-04 · MYR/); expect(v.decision).toBe('AUTO_ACCEPTED');
            // Another business in the same place is not taken for this one.
            expect(reuseProposal(table, a, { ...next, rows: next.rows.map(r => r.map(c => c.replace('DEMO-001', 'DEMO-0012'))) })).toBeNull();
        }
    });
});
