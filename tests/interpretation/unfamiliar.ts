import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DocumentInput, ProcessingContext } from '../../lib/demo/pipeline';
import type { LayoutInterpreter } from '../../lib/interpretation/contracts';
import { CORRECT, wire } from './proposals';

/** What the two files of extraction tests share. They are two so that the slow scans can be read side by side. */
export const DIR = 'public/demo/unfamiliar', BANK_PDF = 'bank-statement-march-2026.pdf', LEDGER_PDF = 'general-ledger-cash-march-2026.pdf', LEDGER_SCAN = 'general-ledger-cash-march-2026-scan.jpg', BANK_SCAN = 'bank-statement-march-2026-scan.pdf';
export const BANK = 'demo-bank-statement-2026-03.csv', LEDGER = 'demo-general-ledger-2026-03.csv', HISTORY = 'demo-bank-history-2025-04-to-2026-03.csv';
export const input = (name: string, bytes: Uint8Array): DocumentInput => ({ name, bytes, provenance: 'USER_SUPPLIED' });
export const file = (dir: string, name: string) => input(name, new Uint8Array(readFileSync(join(dir, name))));
const receipt = { provider: 'GROQ' as const, model: 'recorded-test', requestId: null, latencyMs: 0, inputTokens: null, outputTokens: null, estimatedUsd: null, mode: 'LIVE' as const };
export const recorded: LayoutInterpreter = { async propose(e) { const p = CORRECT[e.fileName]; return { proposal: p ? wire(p) : { layout: { role: 'UNSUPPORTED' }, rationale: '', unresolved: [] }, receipt }; } };
export const figures = (c: ProcessingContext) => ({
    status: c.status, scope: c.scope, counts: c.outputs.reconciliation?.counts, cash: c.outputs.reconciliation?.cashMovement, totals: c.outputs.totals,
    anomalies: c.outputs.anomalies.map(a => [a.row.date, a.row.amount, a.severity]), forecast: c.outputs.forecast?.forecast,
});
