import { MADE_TWICE } from './patterns';
import { ANOMALY_RULES, isPattern, patternsOf, type AnomalyCandidate, type AnomalyRuleId } from './rules';
import { namesCounterparty } from '../poc-anomalies/source';
import type { ReconciliationResult } from '../reconciliation/reconcile';

/**
 * Autonomous anomaly resolution (FinGence processes without human review). A rule finding on a bank record is a
 * reason to look, not a conclusion. The business's own books are the independent witness: when the reconciliation
 * shows the same record booked in the cash-account ledger, with the same signed amount, the transaction is known to
 * the business and the candidate is resolved. Otherwise it is flagged for Finance to check, and the text says what to do.
 *
 * A payment pattern (./patterns) is the exception: an invoice paid twice is booked twice, so the books cannot answer it. It is
 * flagged whatever they say, for Finance to check, and the text says whether the books hold it. One end it has by itself: a payment made twice
 * that came back in full, when the books hold both the payment and the money back.
 */
export const ANOMALY_RESOLUTION_VERSION = 'fingence-anomaly-resolution-v1' as const;
export type AnomalyResolution = 'CORROBORATED_BY_BOOKS' | 'FLAGGED';
export type BookedAs = { ledgerRecordIds: string[]; how: 'MATCHED' | 'MATCHED_LATE' | 'MATCHED_BY_AMOUNT' | 'TIMING_CLEARED' };
export type ResolvedAnomaly = AnomalyCandidate & { resolution: AnomalyResolution; rule: string; summary: string; booked: BookedAs | null; /** Entries the books hold for it with another amount, side or number of copies. */ disputed?: string[]; /** No ledger covers its month, so nobody can say that the books lack it. */ noLedger?: true; /** Someone in the team said why what stands out is normal (./explained). */ explained?: Explained };
export type Explained = { by: string; on: string };
export type AnomalyOutcome = { version: typeof ANOMALY_RESOLUTION_VERSION; items: ResolvedAnomaly[]; corroborated: number; flagged: number; summary: string; rules: string[] };

/** A finding the books cannot settle: the bank record contradicts itself, whatever the ledger says. */
const SELF_CONTRADICTION: AnomalyRuleId[] = ['DIRECTION_CONFLICT'];
export const contradictsItself = (a: AnomalyCandidate) => a.findings.some(f => SELF_CONTRADICTION.includes(f.ruleId));
const HOW: Record<BookedAs['how'], string> = { MATCHED: 'matched', MATCHED_LATE: 'matched days apart or under another reference', MATCHED_BY_AMOUNT: 'matched by amount', TIMING_CLEARED: 'recorded in another month as a timing difference' };
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const amount = (currency: string, signed: string) => `${currency} ${Number(signed.replace('-', '')).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Everything to compare, each thing once. */
const checksOf = (patterns: { check: string }[]) => [...new Set(patterns.map(p => p.check))].join(' ');
/** Where each bank record went in the reconciliation: booked (and how), or not in the books. */
function bookings(layer: ReconciliationResult) {
    const booked = new Map<string, BookedAs>();
    for (const p of layer.periods) {
        for (const r of p.snapshot.results) if (r.bankRecordId && (r.status === 'MATCH_EXACT' || r.status === 'MATCH_DATE_SHIFT')) booked.set(r.bankRecordId, { ledgerRecordIds: r.ledgerRecordIds, how: 'MATCHED' });
        for (const i of p.items) {
            // A ledger item cleared by a bank record in a month only the bank covers carries the link on the ledger side.
            if (!i.bankRecordId) {
                if ((i.resolution === 'TIMING_CLEARED' || i.resolution === 'MATCHED_LATE') && i.link?.side === 'BANK' && i.ledgerRecordIds.length && !booked.has(i.link.recordId))
                    booked.set(i.link.recordId, { ledgerRecordIds: i.ledgerRecordIds, how: i.resolution === 'MATCHED_LATE' ? 'MATCHED_LATE' : 'TIMING_CLEARED' });
                continue;
            }
            if (i.resolution === 'MATCHED_BY_AMOUNT' && i.ledgerRecordIds.length) booked.set(i.bankRecordId, { ledgerRecordIds: i.ledgerRecordIds, how: 'MATCHED_BY_AMOUNT' });
            else if ((i.resolution === 'MATCHED_LATE' || i.resolution === 'TIMING_CLEARED') && i.link?.side === 'LEDGER') booked.set(i.bankRecordId, { ledgerRecordIds: [i.link.recordId], how: i.resolution === 'MATCHED_LATE' ? 'MATCHED_LATE' : 'TIMING_CLEARED' });
        }
    }
    return booked;
}

/** How the summary begins when no rule found a record. words.ts looks for it, so both take it from here. */
export const NONE_FOUND = 'No rule found anything unusual in the bank records.';

/** The counts of a list, and its sentence. `held`: bank lines held back, which were never checked. */
export function countAnomalies(items: ResolvedAnomaly[], held: number): Pick<AnomalyOutcome, 'corroborated' | 'flagged' | 'summary'> {
    const flagged = items.filter(i => i.resolution === 'FLAGGED').length, explained = items.filter(i => i.explained).length, payments = items.filter(i => i.resolution === 'FLAGGED').every(i => patternsOf(i).length), corroborated = items.length - flagged - explained, back = items.filter(paidBack).length, known = corroborated - back;
    const summary = !items.length ? `${NONE_FOUND}${held ? ` ${held} held-back bank line${held === 1 ? ' was' : 's were'} not checked.` : ''}`
        : `${items.length} unusual bank record${items.length === 1 ? '' : 's'} checked against your books: ${known} confirmed as known transaction${known === 1 ? '' : 's'}${back ? `, ${back} paid back in full` : ''}${explained ? `, ${explained} explained by your team` : ''}${flagged ? `, ${flagged} ${payments ? 'payment' : 'record'}${flagged === 1 ? '' : 's'} for you to check` : ''}${flagged || held ? '' : '. Nothing needs your attention'}.${held ? ` ${held} held-back bank line${held === 1 ? ' was' : 's were'} not checked.` : ''}`;
    return { corroborated, flagged, summary };
}

/** `heldBack`: bank lines held back (#191). They were never checked, so the summary does not say nothing needs attention. */
export function resolveAnomalies(candidates: AnomalyCandidate[], layer: ReconciliationResult | null, options: { heldBack?: number } = {}): AnomalyOutcome {
    const booked = layer ? bookings(layer) : new Map<string, BookedAs>();
    const disputed = new Map((layer?.periods ?? []).flatMap(p => p.items).flatMap(i => (i.bankRecordId && i.ledgerRecordIds.length && !booked.has(i.bankRecordId) ? [[i.bankRecordId, i.ledgerRecordIds] as const] : [])));
    const reconciledMonths = new Set(layer?.scope.months ?? []);
    const items = candidates.map((c): ResolvedAnomaly => {
        const r = c.row, what = `${r.direction === 'Credit' ? 'Receipt' : 'Payment'} of ${amount(r.currency, r.signedAmount)} ${namesCounterparty(r) ? `${r.direction === 'Credit' ? 'from' : 'to'} ${r.counterparty}` : 'with no payee stated'} on ${longDate(r.date)}`;
        const why = c.findings.map(f => ANOMALY_RULES[f.ruleId].title.toLowerCase()).join(', ');
        const contradiction = c.findings.find(f => SELF_CONTRADICTION.includes(f.ruleId));
        const b = booked.get(r.rowId) ?? null;
        const patterns = patternsOf(c);
        if (b && c.returned && booked.has(c.returned.rowId) && patterns.length && patterns.every(p => MADE_TWICE.has(p.ruleId)) && !contradiction) return { ...c, resolution: 'CORROBORATED_BY_BOOKS', booked: b, rule: `The same amount came back from the payee (${c.returned.rowId}, ${c.returned.date}), and the books hold both.`, summary: `${what}: ${patterns.map(p => p.saw).join('; and ')}. The same amount came back from ${r.counterparty.trim()} on ${longDate(c.returned.date)}, and your books hold both (${b.ledgerRecordIds.join(', ')}). No action needed.` };
        if (patterns.length) {
            const covered = reconciledMonths.has(r.period), entries = disputed.get(r.rowId), books = b ? `Your books hold it as well (${b.ledgerRecordIds.join(', ')}).` : entries ? `Your books hold an entry for it that does not agree (${entries.join(', ')}).` : covered ? 'Your books do not record it.' : 'No ledger covers that month.';
            return { ...c, resolution: 'FLAGGED', booked: b, ...(entries ? { disputed: entries } : {}), ...(!b && !entries && !covered ? { noLedger: true as const } : {}), rule: 'Compared with what the same payee was paid before. The books cannot settle that: a payment that should not have gone out is often booked as well.', summary: `${what}: ${patterns.map(p => p.saw).join('; and ')}.${contradiction ? ' The bank record also contradicts itself.' : ''} ${checksOf(patterns)} ${books}` };
        }
        if (contradiction) return { ...c, resolution: 'FLAGGED', booked: b, rule: 'The bank record contradicts itself (direction conflict); the books cannot settle that.', summary: `${what}: the bank record contradicts itself (${why}). Check it against the original papers and ask the bank to correct it.` };
        if (b) return { ...c, resolution: 'CORROBORATED_BY_BOOKS', booked: b, rule: b.ledgerRecordIds.length > 1 ? `Recorded in the cash-account ledger as ${b.ledgerRecordIds.length} entries that add up to the same signed amount (${b.ledgerRecordIds.join(', ')}).` : `Recorded in the cash-account ledger with the same signed amount (${HOW[b.how]}: ${b.ledgerRecordIds.join(', ')}).`, summary: `${what} looked unusual (${why}), but your books record it (${b.ledgerRecordIds.join(', ')}), so it is a known transaction. No action needed.` };
        const held = disputed.get(r.rowId);
        if (held) return { ...c, resolution: 'FLAGGED', booked: null, disputed: held, rule: 'The books hold an entry for it that does not agree with the bank, so nothing confirms it.', summary: `${what} looked unusual (${why}), and your books hold ${held.length === 1 ? 'an entry for it that does not agree' : `${held.length} entries for it that do not agree`} (${held.join(', ')}). Compare them with the original papers and correct what is wrong.` };
        const noLedger = !reconciledMonths.has(r.period);
        return { ...c, resolution: 'FLAGGED', booked: null, ...(noLedger ? { noLedger: true as const } : {}), rule: noLedger ? 'No ledger was supplied for this month, so the books cannot confirm the record.' : 'The books do not record this transaction, so nothing confirms it.', summary: `${what} looked unusual (${why}) and ${noLedger ? 'no ledger covers that month. Upload the ledger of that month on Documents.' : 'your books do not record it. Find out what it was for and enter it in your accounting system.'}` };
    });
    const { corroborated, flagged, summary } = countAnomalies(items, options.heldBack ?? 0);
    return {
        version: ANOMALY_RESOLUTION_VERSION, items, corroborated, flagged, summary,
        rules: [
            'Every bank record is screened by transparent rules (duplicate or irregular reference, direction conflict, unusual direction, amount outlier, unverified counterparty, description mismatch). A finding is a reason to look, not a fraud finding.',
            'A finding is resolved when the reconciliation shows the same record in the cash-account ledger with the same signed amount: the business has recorded the transaction.',
            'A record the books do not show, a month without a ledger, or a bank record that contradicts itself is flagged for Finance to check.',
            'Payments are also compared with what the same payee was paid before: the same invoice again, a regular payment twice, the same amount twice where the amounts of that payee hardly repeat, a name close to a known supplier, an amount far above the usual, a first payment that nothing explains, several payments at once. The books cannot settle these, so they are flagged for a person to check whether they are booked or not. A payment made twice is settled once the whole amount came back and the books hold both.',
        ],
    };
}

/** Settled because the money came back, and not only because the books hold it. */
export const paidBack = (a: ResolvedAnomaly) => a.resolution === 'CORROBORATED_BY_BOOKS' && !a.explained && !!a.returned && patternsOf(a).length > 0;
/** A payment pattern beside a mark the books do not answer: a bank record that contradicts itself, or another mark on a record they do not hold. */
export const alsoMarked = (a: ResolvedAnomaly) => a.findings.some(f => SELF_CONTRADICTION.includes(f.ruleId)) || (!a.booked && a.findings.some(f => !isPattern(f)));
/** What is to happen with a record, in the words every report uses. */
export function dispositionOf(a: ResolvedAnomaly): string {
    if (a.explained) return 'Explained by the team, and in the books';
    if (paidBack(a)) return 'Paid back in full, and in the books';
    if (a.resolution === 'CORROBORATED_BY_BOOKS') return 'Confirmed by books';
    const books = a.booked ? 'in the books as well' : a.disputed ? 'the entry in the books does not agree' : a.noLedger ? 'no ledger covers that month' : 'not in the books';
    return `For Finance to check, ${patternsOf(a).length ? `${books}${besides(a)}` : contradictsItself(a) ? 'the bank record contradicts itself' : books}`;
}
/** What else is open about a payment that already stands out by its pattern. */
const besides = (a: ResolvedAnomaly) => !alsoMarked(a) ? '' : contradictsItself(a) ? '; the bank record contradicts itself as well' : '; its other marks are open as well';
/** How a flagged record stands, for the assistant and its checks. It always starts with "Flagged". */
export const flaggedOutcome = (a: ResolvedAnomaly) => `${a.booked ? 'Flagged: the books hold it too, which does not settle it' : patternsOf(a).length ? 'Flagged for Finance to check: the books do not confirm it' : 'Flagged: the books do not confirm it'}${patternsOf(a).length ? besides(a) : ''}`;
/** What a person does about a payment pattern, in full sentences without a record ID; null for any other record. */
export function toCheck(o: AnomalyOutcome | null, bankRecordId: string | null): { saw: string; check: string } | null {
    const found = o?.items.find(a => a.row.rowId === bankRecordId && a.resolution === 'FLAGGED'), all = found ? patternsOf(found) : [];
    return all.length ? { saw: all.map(p => p.saw).join('; and '), check: checksOf(all) } : null;
}
/** Whether a flag puts the record itself in doubt. A payment the books hold, flagged only for its pattern, is read and matched: the payment needs a look, not the figure. */
export const doubtsTheRecord = (a: ResolvedAnomaly) => a.resolution === 'FLAGGED' && (!a.booked || a.findings.some(f => SELF_CONTRADICTION.includes(f.ruleId)));
