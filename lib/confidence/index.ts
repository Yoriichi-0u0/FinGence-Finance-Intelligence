import { doubtsTheRecord } from '../anomalies/resolve';
import { toCents } from '../poc-anomalies/source';
import type { ProcessedDocument, ProcessingContext } from '../demo/pipeline';

/**
 * Processing confidence: how much of this period's bank movement, by value, FinGence read reliably, checked and
 * explained. It is NOT a probability of being right; it is the share of the money FinGence can fully account for.
 *
 *   Read reliably  the record comes from a document read by a known layout, by an AI-proposed layout that passed every
 *                  gate, or by OCR at a mean confidence of at least 90% with its amounts confirmed by the arithmetic anchor.
 *                  OCR below 90%, with nothing else wrong, counts in part: at the confidence it was read with. A ledger read
 *                  that way lowers what it explains in the same proportion. Anything else wrong counts as nothing.
 *   Checked        every stage that produces or checks the bank figures was verified (identify, extract, interpret,
 *                  verify, reconcile, analyse). If any was not, there is no percentage: the result is incomplete. The
 *                  forecast and report stages do not count: a forecast is legitimately unavailable without enough history.
 *   Explained      the record is matched to the books or resolved by a stated rule, against a ledger that was itself
 *                  read reliably, and it is not an unusual record the books could not settle.
 *
 *   Held back      a row of the statement or ledger that a reader could not accept (#191) is in no total. A held bank
 *                  row counts as money not read: its amount when that was readable, and always as a record. A held
 *                  ledger row is named among what the books could not explain. While any row is held back the band is
 *                  at most Check advised, because part of the period's money is not known.
 *
 * Bands: 98% and above High, 90% to 98% Check advised, below 90% Low. The thresholds are calibrated on the evaluation
 * corpus (docs/evaluation) and kept here, in one place.
 */
export const OCR_MIN_CONFIDENCE = 90;
export const BANDS = { HIGH: 98, CHECK: 90 } as const;
export type Band = 'HIGH' | 'CHECK' | 'LOW';
export type Shortfall = { cents: string; records: number; reasons: string[] };
export type Confidence =
    | { status: 'MEASURED'; percent: number; band: Band; currency: string; totalCents: string; countedCents: string; records: number; counted: number;
        read: Shortfall; explained: Shortfall; checks: { passed: number; total: number } }
    | { status: 'INCOMPLETE'; reason: string; checks: { passed: number; total: number } };
export type ConfidenceCheck = { id: 'ocr-bar'; label: string; passed: boolean; detail: string };

/** The stages that produce or check the bank figures; a forecast that cannot be made (too little history) is not a doubt about them. */
export const FIGURE_STAGES = new Set(['IDENTIFY', 'EXTRACT', 'INTERPRET', 'VERIFY', 'RECONCILE', 'ANALYZE']);
export const bandOf = (percent: number): Band => percent >= BANDS.HIGH ? 'HIGH' : percent >= BANDS.CHECK ? 'CHECK' : 'LOW';
const abs = (v: bigint) => v < 0n ? -v : v;
const money = (currency: string, cents: bigint) => `${currency} ${(Number(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Why a document's reading is not reliable, or null when it is. */
export function readingConcern(d: ProcessedDocument): string | null {
    if (d.decision !== 'AUTO_ACCEPTED') return `${d.name} was set aside`;
    if (d.interpretation && d.interpretation.decision !== 'AUTO_ACCEPTED') return `the AI's reading of ${d.name} did not pass its checks`;
    const s = d.source;
    if (s && s.kind === 'OCR') {
        if ((s.confidence ?? 0) < OCR_MIN_CONFIDENCE) return `${d.name} was read by OCR at ${s.confidence ?? 0}% confidence (below ${OCR_MIN_CONFIDENCE}%)`;
        const anchor = d.interpretation?.checks.find(c => c.id === 'anchor');
        if (d.interpretation && !anchor?.passed) return `the amounts read from ${d.name} by OCR could not be confirmed by its own arithmetic`;
    }
    return null;
}

/** OCR below the bar with nothing else wrong: the confidence it was read with, which is how much of it counts. */
function partlyRead(d: ProcessedDocument): number | null {
    const s = d.source;
    if (d.decision !== 'AUTO_ACCEPTED' || (d.interpretation && d.interpretation.decision !== 'AUTO_ACCEPTED') || s?.kind !== 'OCR') return null;
    const read = s.confidence ?? 0, anchor = d.interpretation?.checks.find(c => c.id === 'anchor');
    return read < OCR_MIN_CONFIDENCE && (!d.interpretation || anchor?.passed) ? read : null;
}
/** How much of a document's money counts, in thousandths: all of it, its OCR confidence, or none. */
const weightOf = (d: ProcessedDocument | undefined): bigint => { if (!d) return 0n; if (!readingConcern(d)) return 1000n; const read = partlyRead(d); return read === null ? 0n : BigInt(Math.round(read * 10)); };

/** The 90% bar for each document read by OCR, as a check of its own: shown in every count of checks, so it is never hidden. */
export function ocrChecks(c: ProcessingContext): ConfidenceCheck[] {
    return c.documents.flatMap(d => d.source?.kind !== 'OCR' ? [] : [{ id: 'ocr-bar' as const, label: `${d.name} read clearly enough to count in full`, passed: (d.source.confidence ?? 0) >= OCR_MIN_CONFIDENCE, detail: `Read by OCR at ${d.source.confidence ?? 0}% confidence; the bar is ${OCR_MIN_CONFIDENCE}%.` }]);
}

export function processingConfidence(c: ProcessingContext): Confidence {
    const figureStages = c.stages.filter(s => FIGURE_STAGES.has(s.id)), stageChecks = [...figureStages.flatMap(s => s.checks), ...ocrChecks(c)], checks = { passed: stageChecks.filter(k => k.passed).length, total: stageChecks.length };
    if (!c.scope || !c.outputs.reconciliation || c.status === 'QUARANTINED') return { status: 'INCOMPLETE', reason: 'The documents were set aside, so there are no figures to measure.', checks };
    const failedStage = figureStages.find(s => s.decision !== 'AUTO_ACCEPTED');
    if (failedStage) return { status: 'INCOMPLETE', reason: `The stage "${failedStage.title}" did not pass all its checks, so FinGence gives no confidence figure.`, checks };

    const o = c.outputs, reconciliation = o.reconciliation, currency = c.scope.currency, rows = o.bankRows;
    if (!rows.length) return { status: 'INCOMPLETE', reason: 'There are no bank records to measure.', checks };

    // Which document each bank record was read from (one statement in the usual case).
    const statements = c.documents.filter(d => d.role === 'BANK_STATEMENT'), ledgers = c.documents.filter(d => d.role === 'GENERAL_LEDGER');
    const docOf = new Map<string, ProcessedDocument>();
    for (const d of statements) for (const r of d.reading?.records ?? []) docOf.set(r.id, d);
    const statementOf = (rowId: string) => docOf.get(rowId) ?? (statements.length === 1 ? statements[0] : undefined);
    // A ledger read partly lowers what it explains in proportion; one wrong in any other way explains nothing.
    const ledgerWeight = ledgers.reduce((w, d) => { const x = weightOf(d); return x < w ? x : w; }, 1000n);
    const ledgerConcerns = ledgers.flatMap(d => { const concern = readingConcern(d), read = partlyRead(d); return !concern ? [] : read === null ? [`the ledger is not reliable: ${concern}`] : [`the ledger was read by OCR at ${read}% confidence (below ${OCR_MIN_CONFIDENCE}%), so what it explains counts at ${read}%`]; });

    // Every bank record's reconciliation outcome, across all months.
    const results = o.periods.length ? o.periods.flatMap(p => p.snapshot.results) : reconciliation?.results ?? [];
    const matched = new Set(results.filter(r => r.bankRecordId && (r.status === 'MATCH_EXACT' || r.status === 'MATCH_DATE_SHIFT')).map(r => r.bankRecordId!));
    const resolved = new Set<string>(), unexplained = new Set<string>();
    for (const p of o.resolution?.periods ?? []) for (const i of p.items) {
        if (i.bankRecordId) (i.resolution === 'UNEXPLAINED' ? unexplained : resolved).add(i.bankRecordId);
        // A ledger item cleared by a bank record in a month only the bank covers carries that record on its link
        // (as lib/anomalies/resolve.ts reads it): the bank record is explained too.
        if (i.resolution !== 'UNEXPLAINED' && i.link?.side === 'BANK') resolved.add(i.link.recordId);
    }
    const flagged = new Set((o.anomalyResolution?.items ?? []).filter(doubtsTheRecord).map(a => a.row.rowId));

    let total = 0n, counted = 0n, readShort = 0n, explainShort = 0n, readRecords = 0, explainRecords = 0, countedRecords = 0, notMatched = 0n, notMatchedRecords = 0, flaggedCents = 0n;
    const readReasons = new Set<string>();
    for (const row of rows) {
        const cents = abs(toCents(row.signedAmount)); total += cents;
        const doc = statementOf(row.rowId), concern = doc ? readingConcern(doc) : 'a bank record could not be traced to its document', read = doc && concern ? partlyRead(doc) : null;
        // In millionths of a cent, so a share of many records is rounded once, at the end.
        const readWeight = weightOf(doc);
        if (concern) { readShort += cents * (1000n - readWeight) * 1000n; readRecords++; readReasons.add(read === null ? concern : `${concern}, so its money counts at ${read}%`); }
        const settled = (matched.has(row.rowId) || resolved.has(row.rowId)) && !unexplained.has(row.rowId);
        const isFlagged = flagged.has(row.rowId), explained = settled && !isFlagged, explainedWeight = explained ? ledgerWeight : 0n;
        if (explainedWeight < 1000n) { explainShort += cents * (1000n - explainedWeight) * 1000n; explainRecords++; }
        if (!settled) { notMatched += cents; notMatchedRecords++; }
        if (isFlagged) flaggedCents += cents;
        counted += cents * readWeight * explainedWeight;
        if (readWeight === 1000n && explainedWeight === 1000n) countedRecords++;
    }
    // Held-back rows (#191): a bank row's known amount is money not read; every held row is named, per document.
    const held = o.heldBack, heldBank = held.filter(h => h.side === 'BANK');
    for (const h of heldBank) { const cents = h.signedAmount === null ? 0n : abs(toCents(h.signedAmount)); total += cents; readShort += cents * 1000n * 1000n; readRecords++; }
    const heldReasons = (side: 'BANK' | 'LEDGER') => [...new Set(held.filter(h => h.side === side).map(h => h.document))].map(document => {
        const rows = held.filter(h => h.side === side && h.document === document), shown = rows.slice(0, 3).map(h => `line ${h.line}: ${h.reason}${h.signedAmount === null ? '; amount unknown' : ''}`);
        return `${rows.length} row${rows.length === 1 ? '' : 's'} of ${document} ${rows.length === 1 ? 'was' : 'were'} held back and ${rows.length === 1 ? 'is' : 'are'} in no total (${shown.join(', ')}${rows.length > 3 ? `, and ${rows.length - 3} more` : ''})`;
    });
    for (const reason of heldReasons('BANK')) readReasons.add(reason);
    if (total === 0n) return { status: 'INCOMPLETE', reason: 'The bank records add up to no movement, so there is nothing to measure.', checks };

    const explainReasons = [
        ...(notMatchedRecords ? [`${money(currency, notMatched)} across ${notMatchedRecords} record${notMatchedRecords === 1 ? '' : 's'} not matched or explained by the books`] : []),
        ...(flagged.size ? [`${flagged.size} unusual record${flagged.size === 1 ? '' : 's'} (${money(currency, flaggedCents)}) the books could not settle`] : []),
        ...ledgerConcerns,
        ...heldReasons('LEDGER'),
    ];
    // Rounded down to one decimal, so 99.96% never shows as 100%. The shortfalls are rounded up, so each adds up with what counted.
    const percent = Math.floor(Number(counted / (total * 1000n))) / 10, up = (millionths: bigint) => (millionths + 999_999n) / 1_000_000n;
    counted /= 1_000_000n; readShort = up(readShort); explainShort = up(explainShort);
    const band = held.length && bandOf(percent) === 'HIGH' ? 'CHECK' : bandOf(percent);
    return {
        status: 'MEASURED', percent, band, currency, totalCents: total.toString(), countedCents: counted.toString(), records: rows.length + heldBank.length, counted: countedRecords,
        read: { cents: readShort.toString(), records: readRecords, reasons: [...readReasons] },
        explained: { cents: explainShort.toString(), records: explainRecords, reasons: explainReasons },
        checks,
    };
}
