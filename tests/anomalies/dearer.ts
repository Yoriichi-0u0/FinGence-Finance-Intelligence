import { readFileSync } from 'node:fs';
import { processDocuments } from '../../lib/demo/pipeline';

/** The full-year sample, `quiet` without its one flagged payment, and `dearer` with deliveries at 1.9 times their cost from October on. In memory only. */
const FILES = ['demo-bank-statement-2025-fy-myr.csv', 'demo-general-ledger-2025-fy-myr.csv', 'demo-bank-history-2024-01-to-2025-12-myr.csv'];
const raised = (line: string) => /Rapid Demo Logistics/i.test(line) && /,2025-1[012]-\d\d,/.test(line) ? line.replace(/([,-])(\d+\.\d\d)(?=,|\r|$)/g, (_, before: string, v: string) => before + (Number(v) * 1.9).toFixed(2)) : line;
export const year = ({ quiet = false, dearer = false }) => processDocuments(FILES.map(name => ({ name, provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const,
    bytes: new TextEncoder().encode(readFileSync(`public/demo/full-year/${name}`, 'utf8').split('\n').filter(l => !quiet || !/Kilat Demo Trading/i.test(l)).map(l => dearer ? raised(l) : l).join('\n')) })));
