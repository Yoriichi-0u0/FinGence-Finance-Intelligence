import { readFileSync } from 'node:fs';
import { interpretationsOf } from '../../lib/document-ingestion/ingest';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { groundingIndex } from '../../lib/grounded-qa/tools';
import { savedRunPayload } from '../../lib/history/saved-run';
import { jobResult } from '../../lib/processing/job-result';
import { contentOf } from '../../lib/server/agent/kept';
import type { Call } from '../../lib/server/agent/loop';
import { runAgentTool, type AgentEnv } from '../../lib/server/agent/tools';
import type { Fact } from '../../lib/grounded-qa/facts';

/**
 * Runs as they were saved on 31 December 2026 by the code of b3e4dcd8, when open records were still "flagged for your technical team":
 * what History and a server job stored, and what Fin had kept. `saved-before.json` was written by that code and is never written again.
 */
const MARCH = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'], QUARTER = ['quarter/demo-bank-statement-2026-q1-sgd.csv', 'quarter/demo-general-ledger-2026-q1-sgd.csv', 'quarter/demo-bank-history-2025-04-to-2026-03-sgd.csv'];
const docs = (names: string[], edit: (name: string, text: string) => string = (_, t) => t): DocumentInput[] => names.map(n => ({ name: n.split('/').at(-1)!, bytes: new TextEncoder().encode(edit(n, readFileSync(`public/demo/${n}`, 'utf8'))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }));
export const RUNS: Record<string, () => DocumentInput[]> = {
    /** One amount in the books that no rule explains. */
    unexplained: () => docs(MARCH, (n, t) => n.includes('ledger') ? t.replace('GrabFood Marketplace Payout,1567.26,0.00,1567.26', 'GrabFood Marketplace Payout,1500.00,0.00,1500.00') : t),
    /** A payment the books do not hold, and one they hold that stands out. */
    missing: () => docs(QUARTER),
    /** A bank record that contradicts itself. */
    contradicts: () => docs(MARCH, (n, t) => n.includes('statement') ? t.replace(/(\[credit\] HARTANAH[^\n]*?),Credit,2569\.94,2569\.94/, '$1,Debit,2569.94,-2569.94') : t),
};
export const envOf = (c: ProcessingContext): AgentEnv => ({ index: groundingIndex(c)!, instructions: null, opened: new Set(), otherRuns: async () => [], openRun: async () => { throw Error('none'); } });
/** The lookups that Fin's review and month-end check make about what is open. */
async function lookups(c: ProcessingContext): Promise<Call[]> {
    const ledger: Fact[] = [], calls: Call[] = [], item = c.outputs.resolution?.attention[0]?.id, flagged = c.outputs.anomalyResolution?.items.find(a => a.resolution === 'FLAGGED')?.row.rowId;
    for (const [name, args] of [['needs_you', {}], ['reconciliation', { status: 'ALL_EXCEPTIONS' }], ['anomalies', { severity: 'ANY' }], ['exceptions', {}], ...(item ? [['exception_detail', { id: item }]] : []), ...(flagged ? [['anomaly_detail', { rowId: flagged }]] : [])] as [string, object][]) {
        const r = await runAgentTool(envOf(c), { name, arguments: args }, ledger); if (!r.ok) throw Error(`${name}: ${r.error}`);
        ledger.push(...r.facts); calls.push({ name, arguments: args, facts: r.facts } as Call);
    }
    return calls;
}
const said = (value: string) => ({ status: 'REVIEWED', findings: [{ sentences: [[{ text: 'Still waiting for a person: ' }, { value, ref: 'F1.needYou', label: '', sources: [], sourceCount: 0 }, { text: '.' }]] }], partial: false });
export async function save(documents: DocumentInput[]) {
    const c = await processDocuments(documents), calls = await lookups(c), wrote = c.outputs.resolution?.attention[0]?.summary ?? c.outputs.anomalyResolution!.items.find(a => a.resolution === 'FLAGGED' && !/check/i.test(a.summary))?.summary ?? c.outputs.anomalyResolution!.summary;
    return {
        saved: { ...await savedRunPayload(c, documents, { interpretations: interpretationsOf(c.documents) }, '2026-12-31T02:00:00.000Z'), report: null }, job: jobResult(c),
        /** `quotes`: the finding holds one of the sentences itself. */
        kept: contentOf(said('1'), calls, ['F1']), quotes: contentOf(said(wrote), calls, ['F1']),
    };
}
