import { readFileSync } from 'node:fs';
import type { DocumentInput, ProcessingContext } from '../../lib/demo/pipeline';

/** The public full-year sample, and the same year as twelve monthly files a side, split in memory (the published files stay as they are). */
const read = (name: string) => readFileSync(`public/demo/full-year/${name}`, 'utf8').trimEnd();
export const YEAR = { bank: read('demo-bank-statement-2025-fy-myr.csv'), ledger: read('demo-general-ledger-2025-fy-myr.csv'), history: read('demo-bank-history-2024-01-to-2025-12-myr.csv') };
export const MONTHS = Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`);
export const doc = (name: string, text: string): DocumentInput => ({ name, bytes: new TextEncoder().encode(`${text}\n`), provenance: 'USER_SUPPLIED' });
const DATE = { bank: 'ValueDate', ledger: 'PostingDate' } as const;
export type Side = keyof typeof DATE;
/** The rows of one side dated from `from` up to and including `to` (any prefix of a date), under its header. */
export function part(side: Side, from: string, to = from) {
    const [head, ...rows] = YEAR[side].split('\n'), k = head.split(',').indexOf(DATE[side]);
    return [head, ...rows.filter(r => { const d = r.split(',')[k]; return d >= from && d.slice(0, to.length) <= to; })].join('\n');
}
export const month = (side: Side, m: string) => doc(`${side}-${m}.csv`, part(side, m));
export const months = (side: Side, list = MONTHS) => list.map(m => month(side, m));
/** Changes one column of every row. */
export function edit(d: DocumentInput, column: string, value: string | ((v: string, row: number) => string)): DocumentInput {
    const [head, ...rows] = new TextDecoder().decode(d.bytes).trimEnd().split('\n'), k = head.split(',').indexOf(column);
    return doc(d.name, [head, ...rows.map((r, i) => { const c = r.split(','); c[k] = typeof value === 'string' ? value : value(c[k], i); return c.join(','); })].join('\n'));
}
/** Files in no particular order, the same every time. */
export const shuffled = <T,>(list: T[]) => list.map((x, i) => ({ x, k: (i * 7 + 3) % list.length + i / 1000 })).sort((a, b) => a.k - b.k).map(y => y.x);
/** Every figure and conclusion of a run. What differs by nature is left out: fingerprints, file names and the line in the file. */
export const figures = (c: ProcessingContext) => JSON.parse(JSON.stringify({ status: c.status, scope: c.scope, quarantine: c.quarantine, outputs: { ...c.outputs, joined: null, notJoined: null } }, (k, v: unknown) => typeof v === 'bigint' ? `${v}n`
    : ['sha256', 'sourceId', 'filename', 'evidence', 'evidenceIds', 'bankEvidenceIds', 'ledgerEvidenceIds', 'row', 'processingId', 'sources'].includes(k) && typeof v !== 'object' || ['evidence', 'evidenceIds', 'bankEvidenceIds', 'ledgerEvidenceIds', 'sources'].includes(k) ? undefined : v));
