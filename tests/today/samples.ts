import { readFileSync } from 'node:fs';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { quiet } from '../fixtures/quiet';

export const SAMPLES = {
    march: ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'],
    quarter: ['quarter/demo-bank-statement-2026-q1-sgd.csv', 'quarter/demo-general-ledger-2026-q1-sgd.csv', 'quarter/demo-bank-history-2025-04-to-2026-03-sgd.csv'],
    year: ['full-year/demo-bank-statement-2025-fy-myr.csv', 'full-year/demo-general-ledger-2025-fy-myr.csv', 'full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'],
};
/** Process sample files, without the payments that are far too large (../fixtures/quiet), optionally changing their text first, as if they had arrived that way. */
export const run = (files: string[], change: (text: string, file: string) => string = t => t) => processDocuments(files.map(f => ({ name: f.split('/').pop()!, bytes: new TextEncoder().encode(change(quiet(readFileSync(`public/demo/${f}`, 'utf8')), f)), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const })));
/** The quarter when the books stop at the end of February. */
export const booksStopInFebruary = () => run(SAMPLES.quarter, (text, f) => f.includes('ledger') ? text.split('\n').filter(line => !line.includes('2026-03-')).join('\n') : text);

type Outputs = ProcessingContext['outputs'];
export const withOutputs = (c: ProcessingContext, outputs: Partial<Outputs>): ProcessingContext => ({ ...c, outputs: { ...c.outputs, ...outputs } });
/** The same run with these bank records flagged as unusual, not confirmed by the books, and nothing else. */
export const flagging = (c: ProcessingContext, ids: string[]) => {
    const a = c.outputs.anomalyResolution!, like = a.items[0], rows = new Map(c.outputs.bankRows.map(r => [r.rowId, r]));
    return withOutputs(c, { anomalyResolution: { ...a, flagged: ids.length, corroborated: 0, items: ids.map(id => ({ ...like, findings: like?.findings ?? [], booked: null, row: rows.get(id)!, resolution: 'FLAGGED' as const })) } });
};
/** The same run with nothing left open: its one unnamed payment has an account after all. */
export const settled = (c: ProcessingContext) => {
    const r = c.outputs.resolution!, name = (x: { account: string; amount: string }) => (/to be identified$/.test(x.account) ? { ...x, account: 'Materials' } : x);
    return withOutputs(flagging(c, []), { resolution: { ...r, entries: r.entries.map(e => ({ ...e, debit: name(e.debit), credit: name(e.credit) })) } });
};
