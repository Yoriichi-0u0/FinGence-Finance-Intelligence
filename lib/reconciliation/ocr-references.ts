/**
 * OCR reference readings chosen by the other document, before matching.
 *
 * A scan is read twice (`lib/interpretation/ocr.ts`). Where the two passes read a word differently, the more confident
 * reading is used and the other is kept as an alternative. For figures, the document's own arithmetic may choose among
 * them (`verifyWithDisputes`). A reference code has no arithmetic, so a single misread character ("9" read as "O")
 * leaves a transaction unpaired. The bank payment then looks missing from the books, and the ledger entry looks
 * unexplained.
 *
 * Here the other document is the independent check. A record's other reading is taken only when all of these hold:
 * - the record was read by OCR, and its chosen reading has no partner in the other document;
 * - exactly one of its other readings is a reference in the other document, carried there by exactly one record
 *   dated within the matcher's two-day window;
 * - no record of its own document already carries that reference, and no other record wants it;
 * - the other document does not want this record's reference in return (a swap is no choice);
 * - the matcher pairs neither record as read. A record it already pairs by amount and date keeps its reading: the
 *   other document's reference may itself be misread, and nothing is left open that would need it.
 *
 * Only references change. Amounts and dates never change. Every choice is returned so the run can disclose it.
 * Pure and deterministic: every candidate is found before any is taken, so the order of records cannot decide.
 */
import type { ProcessedDocument } from '../document-ingestion/ingest';
import type { CashSourceRow } from '../poc-reconciliation/contracts';

/** The matcher pairs a unique reference automatically within two posting days (`lib/poc-reconciliation/engine.ts`). */
export const REFERENCE_DAYS = 2;
/**
 * `paired`: the IDs of the records the matcher pairs with the references as read. `documentOf`: the file each record is in,
 * where a side was joined from several; otherwise all are in `document`.
 */
export type ReferenceSide = { document: string; documentOf?: ReadonlyMap<string, string>; rows: CashSourceRow[]; alternatives: ReadonlyMap<string, string[]>; paired: ReadonlySet<string> };
export type ReferenceChoice = { side: 'BANK' | 'LEDGER'; document: string; recordId: string; read: string; chosen: string; partner: string };

/** The other OCR readings of each record's reference, by record ID: none for a document not read by OCR. */
export function ocrReferenceAlternatives(doc: ProcessedDocument): Map<string, string[]> {
    const out = new Map<string, string[]>(), source = doc.source, reading = doc.reading;
    if (source?.kind !== 'OCR' || !reading) return out;
    const column = reading.columns.find(c => c.field === 'reference')?.column;
    if (column === undefined) return out;
    for (const r of reading.records) {
        const readings = source.disputes.filter(d => d.line === r.line && d.column === column).flatMap(d => d.readings.map(x => x.trim()).filter(Boolean));
        if (readings.length) out.set(r.id, [...new Set(readings)]);
    }
    return out;
}

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86400000;
type Candidate = { side: ReferenceChoice['side']; document: string; row: CashSourceRow; chosen: string; partner: CashSourceRow };

function candidates(own: ReferenceSide, other: ReferenceSide, label: ReferenceChoice['side']): Candidate[] {
    const count = (rows: CashSourceRow[]) => rows.reduce((m, r) => r.reference.trim() ? m.set(r.reference, (m.get(r.reference) ?? 0) + 1) : m, new Map<string, number>());
    const mine = count(own.rows), theirs = count(other.rows);
    return own.rows.flatMap((row): Candidate[] => {
        const alternatives = (own.alternatives.get(row.recordId) ?? []).filter(a => a && a !== row.reference);
        if (!alternatives.length || theirs.has(row.reference)) return [];
        const found = alternatives.filter(a => theirs.has(a));
        if (found.length !== 1 || mine.has(found[0]) || theirs.get(found[0]) !== 1) return [];
        const partner = other.rows.find(r => r.reference === found[0])!;
        return Math.abs(day(row.date) - day(partner.date)) <= REFERENCE_DAYS ? [{ side: label, document: own.documentOf?.get(row.recordId) ?? own.document, row, chosen: found[0], partner }] : [];
    });
}

export function chooseOcrReferences(bank: ReferenceSide, ledger: ReferenceSide): { bank: CashSourceRow[]; ledger: CashSourceRow[]; choices: ReferenceChoice[] } {
    const all = [...candidates(bank, ledger, 'BANK'), ...candidates(ledger, bank, 'LEDGER')];
    const open = (c: Candidate) => { const [own, other] = c.side === 'BANK' ? [bank, ledger] : [ledger, bank]; return !own.paired.has(c.row.recordId) && !other.paired.has(c.partner.recordId); };
    const taken = all.filter(c => open(c) && all.every(o => o === c || (o.side !== c.side ? o.row !== c.partner && o.partner !== c.row : o.chosen !== c.chosen)));
    const apply = (rows: CashSourceRow[], side: ReferenceChoice['side']) => rows.map(r => {
        const c = taken.find(t => t.side === side && t.row === r);
        return c ? { ...r, reference: c.chosen } : r;
    });
    return {
        bank: apply(bank.rows, 'BANK'), ledger: apply(ledger.rows, 'LEDGER'),
        choices: taken.map(c => ({ side: c.side, document: c.document, recordId: c.row.recordId, read: c.row.reference, chosen: c.chosen, partner: c.partner.recordId })),
    };
}
