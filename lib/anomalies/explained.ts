import type { ProcessingContext } from '../demo/pipeline';
import { formatValue, money } from '../grounded-qa/facts';
import { MADE_TWICE } from './patterns';
import { contradictsItself, countAnomalies, type Explained, type ResolvedAnomaly } from './resolve';
import { patternsOf } from './rules';

/**
 * What a person's reason may settle. "This looks unusual" is a judgement, so someone who knows the payment can answer it, by name. A
 * difference between the bank and the books is a fact, and no comment removes it: a colleague once called a payment wrongly flagged whose
 * amount had two digits swapped in the books.
 */
export const explainable = (a: ResolvedAnomaly) => a.resolution === 'FLAGGED' && !!a.booked && !a.disputed && !contradictsItself(a);
/** Whether this open bank record waits only for a reason. */
export const waitsForAReason = (c: ProcessingContext, bankRecordId: string | null) => { const a = c.outputs.anomalyResolution?.items.find(x => x.row.rowId === bankRecordId); return !!a && explainable(a); };

/**
 * The same period with what the team explained: those records need nobody any more, on every page, in every count and for Fin. The processing
 * itself and what is saved of it stay as they were, so taking the reason back brings the record back. Nothing explained gives the same object.
 */
export function withExplained(c: ProcessingContext, said: ReadonlyMap<string, Explained>): ProcessingContext {
    const before = c.outputs.anomalyResolution;
    if (!before || !said.size) return c;
    const now = new Set(before.items.filter(a => said.has(a.row.rowId) && explainable(a)).map(a => a.row.rowId));
    if (!now.size) return c;
    const items = before.items.map((a): ResolvedAnomaly => {
        if (!now.has(a.row.rowId)) return a;
        const explained = said.get(a.row.rowId)!;
        return { ...a, resolution: 'CORROBORATED_BY_BOOKS', explained, rule: `Your books hold it with the same amount, and ${explained.by} explained what stands out on ${explained.on}.`, summary: `${a.summary} ${explained.by} explained it on ${explained.on}, so it needs nobody.` };
    });
    const counts = countAnomalies(items, c.outputs.heldBack.filter(h => h.side === 'BANK').length), report = c.outputs.report && { ...c.outputs.report, anomaliesFlagged: counts.flagged };
    return { ...c, quarantine: c.quarantine.filter(q => q.kind !== 'ANOMALY_CANDIDATE' || !now.has(q.reference)), outputs: { ...c.outputs, report, anomalyResolution: { ...before, items, ...counts } } };
}

/** The one entry that the books hold for this bank record on the same side, with another amount. Null where that is not the only thing that differs. */
export function otherAmount(c: ProcessingContext, bankRecordId: string | null): { bank: bigint; books: bigint } | null {
    const o = c.outputs, held = o.anomalyResolution?.items.find(a => a.row.rowId === bankRecordId)?.disputed, bank = o.reconciliation?.rows.bank.find(b => b.recordId === bankRecordId), entry = held?.length === 1 ? o.reconciliation?.rows.ledger.find(l => l.recordId === held[0]) : undefined;
    if (!bank || !entry) return null;
    const at = BigInt(bank.signedCents), here = BigInt(entry.signedCents);
    return at !== here && at < 0n === here < 0n ? { bank: at, books: here } : null;
}
/** Why an open record stays open whatever is said about it, in one sentence from the records; null when a reason is all it waits for. */
export function whyItStays(c: ProcessingContext, r: { bankRecordId: string | null; ledgerRecordIds: string[] }): string | null {
    const o = c.outputs, currency = c.scope!.currency, amount = (cents: bigint) => formatValue(money(cents < 0n ? -cents : cents, currency));
    if (!r.bankRecordId) return 'Only your books hold it, so it stays open until the bank shows it or the entry is corrected.';
    if (waitsForAReason(c, r.bankRecordId)) return null;
    const flagged = o.anomalyResolution?.items.find(a => a.row.rowId === r.bankRecordId);
    if (flagged && contradictsItself(flagged)) return 'The bank record contradicts itself, so it stays open until the bank corrects it.';
    const ledger = o.reconciliation?.rows.ledger ?? [], entries = (r.ledgerRecordIds.length ? r.ledgerRecordIds : flagged?.disputed ?? []).flatMap(id => ledger.find(l => l.recordId === id) ?? []), bank = o.reconciliation?.rows.bank.find(b => b.recordId === r.bankRecordId);
    if (bank && entries.length === 1 && BigInt(entries[0].signedCents) < 0n !== BigInt(bank.signedCents) < 0n) { const way = (cents: string) => BigInt(cents) < 0n ? 'out' : 'in'; return `The bank has it as money ${way(bank.signedCents)} and your books as money ${way(entries[0].signedCents)}, so it stays open until that is corrected.`; }
    if (bank && entries.length === 1 && entries[0].signedCents !== bank.signedCents) return `The bank has ${amount(BigInt(bank.signedCents))} and your books ${amount(BigInt(entries[0].signedCents))}, so it stays open until one of them is corrected.`;
    return entries.length ? 'Your books hold it in a way that does not agree with the bank, so it stays open until that is corrected.' : 'Your books do not hold it, so it stays open until it is entered there.';
}

/** An open record, as `needsYou` and the reconciliation give it. */
type OpenRecord = { bankRecordId: string | null; ledgerRecordIds: string[] };
const anomalyOf = (c: ProcessingContext, r: OpenRecord) => c.outputs.anomalyResolution?.items.find(a => a.row.rowId === r.bankRecordId);
/** The bank shows it and the books have nothing for it, not even an entry that does not agree. */
const isMissing = (r: OpenRecord, a?: ResolvedAnomaly) => !!r.bankRecordId && !r.ledgerRecordIds.length && !a?.booked && !a?.disputed;
/** What ends an open record. `books`: bank or books have to change. `reason`: somebody who knows the payment has to say that it is right. */
export function whatEndsIt(c: ProcessingContext, r: OpenRecord): { books: boolean; reason: boolean; text: string } {
    const a = anomalyOf(c, r), patterns = a ? patternsOf(a) : [], books = !a?.booked, reason = patterns.length > 0;
    // Where the two sides differ, or the bank contradicts itself, its own sentence says more than the general one below.
    const own = (books && !isMissing(r, a)) || (a && contradictsItself(a)) ? whyItStays(c, r) : null;
    if (own) return { books, reason, text: own };
    const until = [...(books ? ['the books hold it'] : []), ...(reason ? ['somebody who knows says that it is right'] : [])].join(' and ');
    return { books, reason, text: `It stays open until ${until}${patterns.some(p => MADE_TWICE.has(p.ruleId)) ? ', or until the money is back and the books hold both' : ''}.` };
}
/** Whether uploading a corrected ledger is what a person can do next: the books have to change, and the bank record itself is sound. */
export const nextIsLedger = (c: ProcessingContext, r: OpenRecord) => { const a = anomalyOf(c, r); return !!r.bankRecordId && whatEndsIt(c, r).books && !(a && contradictsItself(a)); };
/** The same for the person who has to act: where an entry in the books is all it takes, nobody has to mark anything as done. */
export function howItCloses(c: ProcessingContext, r: OpenRecord): string {
    const a = anomalyOf(c, r), { reason, text } = whatEndsIt(c, r);
    return isMissing(r, a) && !reason && !(a && contradictsItself(a)) ? 'It closes by itself once the new ledger holds it.' : text;
}
