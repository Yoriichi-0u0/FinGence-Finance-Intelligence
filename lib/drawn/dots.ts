import { needsYou } from '../demo/attention';
import type { ProcessingContext } from '../demo/pipeline';
import { weave, type StitchKind } from '../woven/stitches';

/** What one payment or receipt is, for a picture that has a square for each. `yes`: on both sides. `entry`: a ready entry corrects it. `later`: not at the bank yet. `note`: unusual, and in the books. */
export type Dot = 'quiet' | 'yes' | 'entry' | 'later' | 'note' | 'need';
const KIND: Record<StitchKind, Dot> = { agrees: 'yes', dates: 'yes', drafted: 'entry', waiting: 'later', loose: 'need', apart: 'quiet' };
const openIds = (c: ProcessingContext) => new Set(needsYou(c).flatMap(r => [...(r.bankRecordId ? [r.bankRecordId] : []), ...r.ledgerRecordIds]));

/** Every payment and receipt once, by day, as the reconciliation left it. The groups are the ones `tally` counts. */
export function sidesDots(c: ProcessingContext): Dot[] {
    const open = openIds(c);
    return weave(c)?.stitches.map(s => (s.bank && open.has(s.bank.id)) || s.books.some(b => open.has(b.id)) ? 'need' : KIND[s.kind]) ?? [];
}
/** Every bank record by day: quiet, except the ones that looked unusual. */
export function unusualDots(c: ProcessingContext): Dot[] {
    const found = new Map(c.outputs.anomalyResolution?.items.map(x => [x.row.rowId, x.resolution === 'FLAGGED' ? 'need' as const : 'note' as const]));
    return [...c.outputs.bankRows].sort((a, b) => a.date.localeCompare(b.date)).map(r => found.get(r.rowId) ?? 'quiet');
}
