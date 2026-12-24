import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { months } from '../document-ingestion/monthly';

/** The Documents page drawn for a run that is done, as a person of a role sees it, and one run of every kind it has to serve. */
const { DemoContext } = await import('../../components/demo/context');
const { WorkspaceContext } = await import('../../components/workspace/context');
const { default: DemoDataWorkspace } = await import('../../components/demo/data-workspace');
type Demo = NonNullable<React.ContextType<typeof DemoContext>>;
export type Role = 'FINANCE' | 'ADMIN';
const session = (role: Role, paused: string | null) => ({ email: 'pat.lee@saic-test.invalid', role, organization: { name: 'SAIC' }, processing: { paused: !!paused, reason: paused, since: null }, ai: { enabled: true } });
export function drawDocuments(run: Run | null, role: Role | null, { paused = null, ...more }: Partial<Demo> & { paused?: string | null } = {}): string {
    const demo: Demo = { enabled: true, status: run ? 'ready' : 'empty', context: run?.context ?? null, liveStages: run?.context.stages ?? [], processedAt: run ? '2026-12-24T02:00:00.000Z' : null, persisted: true, error: null, process: async () => null, clear: () => undefined,
        ai: null, aiWait: null, inputs: run?.inputs ?? [], serverJobs: false, serverState: null, savedRun: null, openSaved: async () => true, ...more };
    return renderToStaticMarkup(createElement(WorkspaceContext.Provider, { value: { enabled: role !== null, loading: false, session: role ? session(role, paused) : null, viewRole: role, setViewAs: () => undefined, ended: false, refresh: async () => null, signOut: async () => undefined } },
        createElement(DemoContext.Provider, { value: demo }, createElement(DemoDataWorkspace))));
}

export type Run = { context: ProcessingContext; inputs: DocumentInput[] };
const file = (path: string, change: (t: string) => string = t => t): DocumentInput => ({ name: path.split('/').pop()!, bytes: new TextEncoder().encode(change(readFileSync(`public/demo/${path}`, 'utf8'))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const BANK = 'demo-bank-statement-2026-03.csv', LEDGER = 'demo-general-ledger-2026-03.csv', HISTORY = 'demo-bank-history-2025-04-to-2026-03.csv';
const run = async (inputs: DocumentInput[]): Promise<Run> => ({ inputs, context: await processDocuments(inputs) });
export const KINDS = ['a full year', 'a month without history', 'a row held back', 'a document set aside', 'a currency to choose', 'a run set aside', 'joined files', 'files not joined'] as const;
export async function everyKind(): Promise<Record<(typeof KINDS)[number], Run>> {
    const held = (t: string) => t.split('\n').map(l => (l.includes('BANK-DEMO-0057') ? l.replace(/2026-03-\d\d/g, '2026-03-32') : l)).join('\n'), unknown = (t: string) => t.replace(/^[^\n]+/, h => h.split(',').map((_, i) => `Column ${i}`).join(','));
    const [year, month, row, aside, stopped, joined, apart] = await Promise.all([
        run(['demo-bank-statement-2025-fy-myr.csv', 'demo-general-ledger-2025-fy-myr.csv', 'demo-bank-history-2024-01-to-2025-12-myr.csv'].map(f => file(`full-year/${f}`))),
        run([file(BANK), file(LEDGER)]), run([file(BANK, held), file(LEDGER), file(HISTORY)]), run([file(BANK), file(LEDGER), file(HISTORY, unknown)]),
        run([file(BANK), file(LEDGER, t => t.replaceAll('DEMO-001', 'DEMO-009'))]), run([...months('bank'), ...months('ledger')]), run([...months('bank').filter(d => !d.name.includes('2025-07')), ...months('ledger')]),
    ]);
    const asks: Run = { inputs: aside.inputs, context: { ...aside.context, documents: aside.context.documents.map(d => (d.decision === 'QUARANTINED' ? { ...d, interpretation: { decision: 'QUARANTINED', summary: 'The currency is not stated.', proposal: null, receipt: null, mapping: [], checks: [], disclosures: [], error: null, ...d.interpretation, needs: 'CURRENCY' } as never } : d)) } };
    return { 'a full year': year, 'a month without history': month, 'a row held back': row, 'a document set aside': aside, 'a currency to choose': asks, 'a run set aside': stopped, 'joined files': joined, 'files not joined': apart };
}
