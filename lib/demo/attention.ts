import { fromCents, toCents } from '../poc-anomalies/source';
import { unidentifiedItems } from '../reconciliation/identify';
import type { ProcessingContext } from './pipeline';

/**
 * What in one processing needs a person, decided here so that the results pages, the navigation badges, the assistant's
 * status and its rule-based answers agree. A record is counted once, under its most serious reason:
 * - FLAGGED: it looks unusual and the books could not settle it;
 * - UNEXPLAINED: no stated rule explains the difference;
 * - UNIDENTIFIED: the books do not show it and nothing says what it was for.
 * Documents that were set aside are counted beside the records. A processing without results has nothing to count.
 */
export type NeedsYouRecord = {
    reason: 'FLAGGED' | 'UNEXPLAINED' | 'UNIDENTIFIED';
    bankRecordId: string | null; ledgerRecordIds: string[];
    /** The money it is about, without a sign. */
    cents: bigint;
    /** What the reconciliation left open about it, whatever its main reason; null when the books hold the record. */
    reconciliation: 'UNEXPLAINED' | 'UNIDENTIFIED' | null;
};
const hasResults = (c: ProcessingContext | null): c is ProcessingContext => !!c?.scope && !!c.outputs.reconciliation;
const size = (amount: string) => { const v = toCents(amount); return v < 0n ? -v : v; };

export function needsYou(c: ProcessingContext | null): NeedsYouRecord[] {
    if (!hasResults(c)) return [];
    const o = c.outputs, unidentified = unidentifiedItems(o.resolution), unexplained = o.resolution?.attention ?? [];
    const open = new Map([...unidentified.map(i => [i.bankRecordId, 'UNIDENTIFIED'] as const), ...unexplained.map(i => [i.bankRecordId, 'UNEXPLAINED'] as const)]);
    const flagged = (o.anomalyResolution ? o.anomalyResolution.items.filter(a => a.resolution === 'FLAGGED') : o.anomalies)
        .map((a): NeedsYouRecord => ({ reason: 'FLAGGED', bankRecordId: a.row.rowId, ledgerRecordIds: [], cents: size(a.row.signedAmount), reconciliation: open.get(a.row.rowId) ?? null }));
    const counted = new Set(flagged.map(r => r.bankRecordId));
    const rest = (items: typeof unexplained, reason: 'UNEXPLAINED' | 'UNIDENTIFIED') => items.filter(i => !i.bankRecordId || !counted.has(i.bankRecordId))
        .map((i): NeedsYouRecord => ({ reason, bankRecordId: i.bankRecordId, ledgerRecordIds: i.ledgerRecordIds, cents: size(i.effect), reconciliation: reason }));
    return [...flagged, ...rest(unexplained, 'UNEXPLAINED'), ...rest(unidentified, 'UNIDENTIFIED')];
}

/**
 * The same records as one number for each page that settles them; together they are everything Today shows as open.
 * `rows`: rows held back from the bank statement or ledger (#191), listed on Documents beside the documents set aside.
 */
export function attentionCounts(c: ProcessingContext | null): { anomalies: number; reconciliation: number; documents: number; rows: number } {
    const records = needsYou(c), anomalies = records.filter(r => r.reason === 'FLAGGED').length;
    return { anomalies, reconciliation: records.length - anomalies, documents: hasResults(c) ? c.quarantine.filter(q => q.kind === 'DOCUMENT' || q.kind === 'HISTORY').length : 0, rows: hasResults(c) ? c.outputs.heldBack.length : 0 };
}

/** What one page still has to say about records the reconciliation left open: how many, and how much money in all. */
export function openTotal(records: NeedsYouRecord[]): { count: number; amount: string } {
    return { count: records.length, amount: fromCents(records.reduce((t, r) => t + r.cents, 0n)) };
}
