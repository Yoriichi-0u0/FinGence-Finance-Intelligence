/**
 * FinGence reconciliation layer v1: verified bank and cash-ledger records in, a fully resolved reconciliation out.
 *
 * It runs autonomously. There is no review or approval queue. Every exception the deterministic matcher leaves open
 * gets exactly one resolution from a stated rule:
 * - matched late or by amount;
 * - a timing item, cleared by an identified record in a later day or month, or still open;
 * - a correcting entry FinGence prepares for the books;
 * - unexplained, which is the only outcome that Finance has to look into.
 *
 * Exact cents throughout. Pure: no I/O, model inference or Node-only APIs, so the browser runner and a backend job run
 * the same rules.
 *
 * Built on, and never changing, the shared matcher (`reconcileCashSources`) and the statement identities
 * (`assembleStatement`). Each calendar month is reconciled by the unchanged matcher. The layer then links exceptions
 * that are one transaction recorded on different days or in different months. A single month with no links gives
 * exactly the Phase 1 statement.
 */
import { formatCents, periodRange, reconcileCashSources, type CashSourceScope } from '../poc-reconciliation/engine';
import type { CashSource, CashSourceRow, FinancePoCReconciliationV1 } from '../poc-reconciliation/contracts';
import { assembleStatement, buildStatement, duplicateChoice, money, signed, type ItemCategory, type ReconciliationStatement, type StatementCheck, type StatementItem } from '../poc-reconciliation/statement';
import type { HeldLine } from '../held-back/rows';
import { CLEARING_DAYS, COMBINED, couldPartner, dayOf as day, linkRecords, SAME_PAYEE_DAYS, SAME_REFERENCE_DAYS, sameReference, type Open, type Payees } from './links';

export { CLEARING_DAYS } from './links';

export const RECONCILIATION_LAYER_VERSION = 'fingence-reconciliation-layer-v1' as const;
/** What the layer accepts: several months and any one currency per business. */
export const RECONCILIATION_SCOPE: CashSourceScope = { months: 'MANY', currencies: 'ANY' };
export const CASH_ACCOUNT = 'Cash at bank (1000-BANK)';
/** Where money the books do not show is entered until something says what it was for (lib/reconciliation/identify.ts). */
export const TO_BE_IDENTIFIED = { receipt: 'Receipts to be identified', payment: 'Payments to be identified' } as const;
/** How a summary ends when the reconciliation leaves nothing open. */
export const NOTHING_OPEN = 'Nothing needs your attention.';

export const RESOLUTIONS = ['MATCHED_LATE', 'MATCHED_BY_AMOUNT', 'TIMING_CLEARED', 'TIMING_OPEN', 'ENTRY_PREPARED', 'UNEXPLAINED'] as const;
export type Resolution = typeof RESOLUTIONS[number];
export const RESOLUTION_LABEL: Record<Resolution, string> = {
    MATCHED_LATE: 'Matched (recorded days apart or under another reference)', MATCHED_BY_AMOUNT: 'Matched by amount', TIMING_CLEARED: 'Timing difference, cleared',
    TIMING_OPEN: 'Timing difference, expected next statement', ENTRY_PREPARED: 'Correcting entry prepared', UNEXPLAINED: 'Unexplained, flagged',
};

export type LinkedRecord = { period: string; side: 'BANK' | 'LEDGER'; recordId: string; date: string };
export type ResolvedItem = StatementItem & {
    id: string; period: string; resolution: Resolution;
    /** One plain sentence for a Finance user; no accounting or technical terms. */
    summary: string;
    /** The record on the other side that settles this item, when one does. */
    link: LinkedRecord | null;
    entryIds: string[];
};
export type EntryLine = { account: string; amount: string };
export type CorrectingEntry = {
    id: string; period: string; date: string; category: ItemCategory; description: string;
    debit: EntryLine; credit: EntryLine;
    /** Signed cents the entry adds to the ledger's cash account. */
    cashEffect: string;
    sourceRecordIds: string[]; rule: string;
    /** What to look at before somebody posts it (same-payment.ts). Absent on nearly every entry. */
    check?: string;
};
export type PeriodStatus = 'BALANCED' | 'BALANCED_AFTER_ENTRIES' | 'UNEXPLAINED_DIFFERENCE' | 'CHECKS_FAILED';
export type PeriodReconciliation = {
    period: string; status: PeriodStatus;
    /** The unchanged matcher snapshot for this month (Phase 1 contract). */
    snapshot: FinancePoCReconciliationV1;
    /** The statement with linked items reclassified; equal to buildStatement(snapshot) when nothing links. */
    statement: ReconciliationStatement;
    matched: number; items: ResolvedItem[]; entries: CorrectingEntry[]; checks: StatementCheck[];
};
export type ReconciliationResult = {
    version: typeof RECONCILIATION_LAYER_VERSION; origin: 'DETERMINISTIC_RULES';
    scope: { organizationId: string; businessId: string; currency: string; periods: string; months: string[] };
    sources: { bank: { sha256: string; period: string; rows: number }; ledger: { sha256: string; period: string; rows: number } };
    status: PeriodStatus;
    periods: PeriodReconciliation[];
    /** Records in months only one side covers; they are reported, never reconciled against nothing. */
    notReconciled: { side: 'BANK' | 'LEDGER'; period: string; records: number; clearing: number }[];
    /** `resolutions` counts items (a cross-month timing difference is an item in each month); `transactions` and `timing` count transactions. */
    totals: { records: number; matched: number; transactions: number; timing: number; resolutions: Record<Resolution, number>; entries: number; unexplained: string };
    entries: CorrectingEntry[];
    /** Unexplained items: the only outcome that is for Finance to check. */
    attention: ResolvedItem[];
    checks: StatementCheck[];
    /** Plain-language outcome for a Finance user. */
    summary: string;
    rules: string[];
    /** Lines held back, which are in no figure here. Absent when there are none. */
    held?: number;
};

const MONTH = /^\d{4}-\d{2}$/;
const lastDate = (period: string) => { const [y, m] = period.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const monthName = (period: string) => new Date(`${period}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const longDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const cents = (value: string) => BigInt(value.replace('.', ''));
const abs = (c: bigint) => (c < 0n ? -c : c);
const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n);
const check = (id: string, label: string, passed: boolean, detail: string): StatementCheck => ({ id, label, passed, detail });
const CHEQUE = /\b(cheques?|chq|checks?|cek)\b/i;

function inPeriod(source: CashSource, period: string): CashSource {
    const rows = source.rows.filter(r => r.date.slice(0, 7) === period), ids = new Set(rows.map(r => r.recordId));
    return { ...source, period, rows, evidence: Object.fromEntries(Object.entries(source.evidence).filter(([, e]) => ids.has(e.recordId))) };
}

/** What a person does about a difference that no rule explains, in the words that Today uses. */
const COMPARE = 'Compare it with the original papers and correct your books.';
/** FinGence's own checks failed. Nothing in the books can mend that, so it is no job for Finance. */
export const stopped = (span: string) => `FinGence stopped: its own checks on the ${span} reconciliation did not agree, so no result is shown as final. The fault is in FinGence and not in your books. Tell an Admin.`;
const lineList = (held: HeldLine[]) => {
    const shown = held.slice(0, 3).map(h => `line ${h.line} of ${h.document}`);
    return held.length > 3 ? `${shown.join(', ')} and ${held.length - 3} more held-back lines` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0];
};

/**
 * `payees`: who each record names, where the documents say. It links records whose references differ, never a record on its own.
 * `heldBack`: lines the readers held back (#191). A resolution that says a record has no partner on the other side
 * (in transit, a cheque not yet presented, a correcting entry) is not given when a held-back line of the other
 * document could be that partner: the item is unexplained instead. Pairings found among accepted records stand.
 */
export function reconcile(bank: CashSource, ledger: CashSource, options: { organizationId: string; scope?: CashSourceScope; heldBack?: HeldLine[]; payees?: Payees }): ReconciliationResult {
    const scope = options.scope ?? RECONCILIATION_SCOPE, heldBack = options.heldBack ?? [];
    if (bank.kind !== 'bank' || ledger.kind !== 'ledger') throw Error('SOURCE_KIND_MISMATCH');
    if (bank.businessId !== ledger.businessId) throw Error('BUSINESS_MISMATCH');
    if (bank.currency !== ledger.currency) throw Error('CURRENCY_MISMATCH');
    if (scope.currencies === 'MYR' && bank.currency !== 'MYR') throw Error('UNSUPPORTED_CURRENCY_BASIS');
    const monthsOf = (s: CashSource) => [...new Set(s.rows.map(r => r.date.slice(0, 7)))].sort();
    const bankMonths = monthsOf(bank), ledgerMonths = monthsOf(ledger);
    if (scope.months === 'ONE' && (bankMonths.length !== 1 || ledgerMonths.length !== 1)) throw Error('MIXED_SOURCE_SCOPE');
    const months = bankMonths.filter(m => ledgerMonths.includes(m) && MONTH.test(m));
    if (!months.length) throw Error('NO_COMMON_PERIOD');

    // 1. Each month through the unchanged matcher and statement rules.
    const base = months.map(period => {
        const snapshot = reconcileCashSources(options.organizationId, inPeriod(bank, period), inPeriod(ledger, period));
        return { period, snapshot, statement: buildStatement(snapshot) };
    });

    // 2. Link single unmatched records across days and months. Every candidate pair is found before any is used,
    //    and only a pair in which each record has exactly one candidate links, so order cannot create a link.
    const open: Open[] = base.flatMap(({ period, snapshot, statement }) => {
        const bankRows = new Map(snapshot.rows.bank.map(r => [r.recordId, r])), ledgerRows = new Map(snapshot.rows.ledger.map(r => [r.recordId, r]));
        return [...statement.bank.items, ...statement.ledger.items, ...statement.other].flatMap((item, index): Open[] => {
            if (item.status === 'BANK_ONLY' && item.bankRecordId) return [{ period, index, row: bankRows.get(item.bankRecordId)!, side: 'BANK' }];
            if (item.status === 'LEDGER_ONLY' && item.ledgerRecordIds.length === 1) return [{ period, index, row: ledgerRows.get(item.ledgerRecordIds[0])!, side: 'LEDGER' }];
            return [];
        });
    });
    // Records in later months only one side covers can show that an item cleared, e.g. next month's bank statement.
    const last = months.at(-1)!, later = (s: CashSource, side: Open['side']): Open[] => s.rows.filter(r => r.date.slice(0, 7) > last).map(row => ({ period: row.date.slice(0, 7), index: -1, row, side }));
    const evidence = [...later(bank, 'BANK'), ...later(ledger, 'LEDGER')];
    const { payees } = options, { partner, covers } = linkRecords(open, evidence, payees, heldBack), covered = new Set([...covers.values()].flat());
    const openAt = new Map(open.map(o => [`${o.period}:${o.index}`, o]));

    // An item expected at the bank is overdue only when the bank statements supplied run past its clearing window.
    const coverageEnd = lastDate(bankMonths.at(-1)!);
    const periods: PeriodReconciliation[] = base.map(({ period, snapshot, statement }) => {
        const { currency } = snapshot.scope;
        const bankRows = new Map(snapshot.rows.bank.map(r => [r.recordId, r])), ledgerRows = new Map(snapshot.rows.ledger.map(r => [r.recordId, r]));
        const listed = [...statement.bank.items, ...statement.ledger.items, ...statement.other];
        const entries: CorrectingEntry[] = [];
        const items: ResolvedItem[] = listed.flatMap((listedItem, index): ResolvedItem[] => {
            const self = openAt.get(`${period}:${index}`), several = self && covers.get(self);
            // Its bank record's item lists it.
            if (self && covered.has(self)) return [];
            const item: StatementItem = !several ? listedItem : { ...listedItem, category: 'ENTRIES_ADD_UP', side: 'NONE', adjustment: '0.00', effect: '0.00', ledgerRecordIds: several.map(l => l.row.recordId), note: null, rule: `One bank record and ${several.length} ledger entries of its payee within ${SAME_PAYEE_DAYS} days, the only set of up to ${COMBINED.most} that adds up to it exactly.` };
            return [resolve(item, self, several)];
        });
        function resolve(item: StatementItem, self: Open | undefined, several: Open[] | undefined): ResolvedItem {
            const other = self ? partner.get(self) : undefined;
            const id = `${period}:${[item.bankRecordId, ...item.ledgerRecordIds].filter(Boolean).join('+')}`;
            const resolved = (change: Partial<StatementItem>, resolution: Resolution, summary: string, link: LinkedRecord | null = null, entryIds: string[] = []): ResolvedItem =>
                ({ ...item, ...change, id, period, resolution, summary, link, entryIds });
            const amount = money(abs(cents(item.effect)), currency);
            // Held-back lines of the other document that could be this item's missing partner.
            const records: [CashSourceRow, 'BANK' | 'LEDGER'][] = [...(item.bankRecordId ? [[bankRows.get(item.bankRecordId)!, 'BANK'] as [CashSourceRow, 'BANK']] : []), ...item.ledgerRecordIds.map(id => [ledgerRows.get(id)!, 'LEDGER'] as [CashSourceRow, 'LEDGER'])];
            const held = heldBack.filter(h => records.some(([row, side]) => couldPartner(row, side, h)));
            const was = held.length === 1 ? 'was' : 'were';
            const notAssumed = (what = amount) => resolved({ category: 'UNEXPLAINED', side: 'NONE', adjustment: '0.00', rule: `${item.rule} Not assumed: ${lineList(held)} ${was} held back and could be the other side of it.`, note: null },
                'UNEXPLAINED', `${what} could not be settled: ${lineList(held)} ${was} held back and may be the other side of it. Correct ${held.length === 1 ? 'that line' : 'those lines'} in the original file and upload it again on Documents.`);
            if (self && other) {
                const link: LinkedRecord = { period: other.period, side: other.side, recordId: other.row.recordId, date: other.row.date };
                const v = BigInt(self.row.signedCents), receipt = v > 0n, word = receipt ? 'money in' : 'payment', byReference = sameReference(self, other);
                const same = byReference ? 'the same reference and amount' : 'the same payee and amount, under another reference,', apart = Math.abs(day(other.row.date) - day(self.row.date)), differs = byReference ? '' : ' The payee and the amount are the same, under another reference.';
                const on = (self.side === 'BANK' ? [self, other] : [other, self]).map(o => longDate(o.row.date));
                if (other.period === period) return resolved({ category: 'LATE_MATCH', side: 'NONE', adjustment: '0.00', rule: byReference ? `Same reference and amount on both sides, recorded ${apart} days apart (beyond the matcher's two-day window).` : `Same payee and amount on both sides under different references, recorded ${apart} day${apart === 1 ? '' : 's'} apart (within ${SAME_PAYEE_DAYS}), and neither has another candidate.`, note: null },
                    'MATCHED_LATE', `Found in both the bank statement and your books, recorded on ${[...new Set(on)].join(' and ')}.${differs}`, link);
                const selfFirst = other.period > period;
                if (selfFirst && self.side === 'LEDGER') {
                    const category: ItemCategory = receipt ? 'DEPOSIT_IN_TRANSIT' : CHEQUE.test(`${self.row.description} ${self.row.reference}`) ? 'UNPRESENTED_CHEQUE' : 'PAYMENT_IN_TRANSIT';
                    return resolved({ category, side: 'BANK', adjustment: signed(v), rule: `Ledger ${receipt ? 'receipt' : 'payment'} with ${same} on the bank statement of ${other.period} (${other.row.recordId}, ${other.row.date}): added to the bank side for ${period}.`, note: null },
                        'TIMING_CLEARED', receipt ? `${amount} you recorded on ${longDate(self.row.date)} reached the bank on ${longDate(other.row.date)}.${differs}` : `A ${word} of ${amount} you recorded on ${longDate(self.row.date)} left the bank on ${longDate(other.row.date)}.${differs}`, link);
                }
                if (selfFirst) return resolved({ category: 'LEDGER_POSTED_LATE', side: 'LEDGER', adjustment: signed(v), rule: `Bank record with ${same} booked in the ledger in ${other.period} (${other.row.recordId}, ${other.row.date}): the ledger side for ${period} includes it.`, note: null },
                    'TIMING_CLEARED', `The bank showed ${amount} on ${longDate(self.row.date)}; your books recorded it on ${longDate(other.row.date)}.${differs}`, link);
                return resolved({ category: 'CLEARED_PRIOR_PERIOD_ITEM', side: self.side === 'BANK' ? 'LEDGER' : 'BANK', adjustment: signed(v), rule: `Settles ${other.row.recordId} (${other.side === 'LEDGER' ? 'ledger' : 'bank'}, ${other.row.date}), listed in ${other.period}.`, note: null },
                    'TIMING_CLEARED', `Completes ${amount} from ${monthName(other.period)}, which was recorded on the other side on ${longDate(other.row.date)}.${differs}`, link);
            }
            switch (item.category) {
                case 'DEPOSIT_IN_TRANSIT': case 'UNPRESENTED_CHEQUE': {
                    const row = ledgerRows.get(item.ledgerRecordIds[0])!, window = item.category === 'DEPOSIT_IN_TRANSIT' ? CLEARING_DAYS.receipt : CLEARING_DAYS.payment;
                    const due = new Date((day(row.date) + window) * 86400000).toISOString().slice(0, 10);
                    if (due <= coverageEnd) return resolved({ category: 'UNEXPLAINED', side: 'NONE', adjustment: '0.00', rule: `${item.rule} Expected on the bank statement by ${due}; the statements to ${coverageEnd} do not show it.` },
                        'UNEXPLAINED', `${amount} recorded on ${longDate(row.date)} should have appeared at the bank by ${longDate(due)} but did not. ${COMPARE}`);
                    if (held.length) return notAssumed();
                    return resolved({}, 'TIMING_OPEN', item.category === 'DEPOSIT_IN_TRANSIT' ? `${amount} you recorded on ${longDate(row.date)} had not reached the bank by the end of ${monthName(period)}. FinGence expects it on the next statement.` : `A cheque of ${amount} you recorded on ${longDate(row.date)} had not been cashed by the end of ${monthName(period)}. FinGence expects it on a coming statement.`);
                }
                case 'REFERENCE_ONLY': return resolved({}, 'MATCHED_BY_AMOUNT', `The same amount, ${money(abs(cents(bankRows.get(item.bankRecordId!)!.signedCents)), currency)}, was recorded on the same day on both sides; only the reference differs.`);
                case 'ENTRIES_ADD_UP': {
                    const whole = money(abs(cents(bankRows.get(item.bankRecordId!)!.signedCents)), currency);
                    // A line nobody could read may be the whole payment in the books, or one of its parts at the bank.
                    if (held.length) return notAssumed(whole);
                    return resolved({}, 'MATCHED_BY_AMOUNT', `One amount at the bank, ${whole}, covers ${item.ledgerRecordIds.length} entries in your books ${several ? 'for the same payee' : 'under the same reference'}. Together they are exactly that amount.`);
                }
                case 'DUPLICATE_BANK_MATCHED': return resolved({}, 'MATCHED_BY_AMOUNT', `Found in both the bank statement and your books (${money(abs(cents(bankRows.get(item.bankRecordId!)!.signedCents)), currency)}). The bank shows it more than once; the repeat is listed separately.`);
                case 'UNEXPLAINED': return resolved({}, 'UNEXPLAINED', `FinGence could not explain ${amount} here. ${COMPARE}`);
                default: {
                    if (held.length) return notAssumed();
                    // A duplicate bank record's entry names the bank copy that matches the books, and that ledger entry.
                    const original = item.category === 'DUPLICATE_BANK_PAYMENT' || item.category === 'DUPLICATE_BANK_RECEIPT'
                        ? listed.find(o => o.category === 'DUPLICATE_BANK_MATCHED' && o.reference === item.reference && bankRows.get(o.bankRecordId!)?.signedCents === bankRows.get(item.bankRecordId!)?.signedCents) : undefined;
                    const made = correctingEntries(item, period, currency, bankRows, ledgerRows, entries.length, original ? [original.bankRecordId!, ...original.ledgerRecordIds] : []);
                    entries.push(...made);
                    const plain: Partial<Record<ItemCategory, string>> = {
                        BANK_CHARGE_NOT_IN_LEDGER: `The bank charged a fee of ${amount} that was not in your books. FinGence prepared the entry to add it.`,
                        RECEIPT_NOT_IN_LEDGER: `${amount} arrived at the bank but was not in your books. FinGence prepared the entry to add it, marked "to be identified".`,
                        PAYMENT_NOT_IN_LEDGER: `${amount} left the bank but was not in your books. FinGence prepared the entry to add it, marked "to be identified".`,
                        LEDGER_AMOUNT_ERROR: `Your books show a different amount from the bank. FinGence prepared a correction of ${amount} to match the bank.`,
                        DUPLICATE_LEDGER_POSTING: `This was recorded more than once in your books. FinGence prepared the entry to remove the extra copy.`,
                        DUPLICATE_BANK_PAYMENT: `${amount} left the bank a second time under the same reference; your books record the payment once. FinGence prepared the entry for the second payment, marked "to be recovered".`,
                        DUPLICATE_BANK_RECEIPT: `${amount} arrived at the bank a second time under the same reference; your books record it once. FinGence prepared the entry for the second receipt, marked "to be refunded".`,
                    };
                    return resolved({}, 'ENTRY_PREPARED', plain[item.category] ?? `FinGence prepared a correcting entry of ${amount}.`, null, made.map(e => e.id));
                }
            }
        }
        // The statement keeps the Phase 1 item shape; the layer's own fields live on `items`.
        const restated = assembleStatement(snapshot, items.map(statementItem));
        const preparedCash = sum(entries.map(e => cents(e.cashEffect))), preparedItems = sum(items.filter(i => i.resolution === 'ENTRY_PREPARED').map(i => cents(i.adjustment)));
        const checks = [...restated.checks, check('entries', 'Correcting entries carry exactly the ledger corrections', preparedCash === preparedItems && entries.every(e => e.debit.amount === e.credit.amount), `entries ${money(preparedCash, currency)}; corrections ${money(preparedItems, currency)}`)];
        const unexplained = items.some(i => i.resolution === 'UNEXPLAINED');
        const status: PeriodStatus = !checks.every(c => c.passed) ? 'CHECKS_FAILED' : unexplained ? 'UNEXPLAINED_DIFFERENCE' : entries.length ? 'BALANCED_AFTER_ENTRIES' : 'BALANCED';
        const matched = snapshot.counts.MATCH_EXACT + snapshot.counts.MATCH_DATE_SHIFT;
        return { period, status, snapshot, statement: restated, matched, items, entries, checks };
    });

    // 3. Whole-run identities: links are symmetric, every record is accounted for once, totals add up.
    const allItems = periods.flatMap(p => p.items), entries = periods.flatMap(p => p.entries);
    const symmetric = allItems.filter(i => i.link).every(i => {
        if (!months.includes(i.link!.period)) {
            const row = (i.link!.side === 'BANK' ? bank : ledger).rows.find(r => r.recordId === i.link!.recordId);
            // The linked record carries the item's own signed amount: a bank item's effect is +amount, a ledger item's −amount.
            return !!row && i.link!.side !== (i.bankRecordId ? 'BANK' : 'LEDGER') && BigInt(row.signedCents) === (i.bankRecordId ? cents(i.effect) : -cents(i.effect));
        }
        const back = allItems.find(o => o.period === i.link!.period && (i.link!.side === 'BANK' ? o.bankRecordId === i.link!.recordId : o.ledgerRecordIds.includes(i.link!.recordId)));
        return !!back?.link && cents(back.effect) === -cents(i.effect) && [i.bankRecordId, ...i.ledgerRecordIds].includes(back.link.recordId);
    });
    const matchedRecords = periods.flatMap(p => p.snapshot.results.filter(r => r.status === 'MATCH_EXACT' || r.status === 'MATCH_DATE_SHIFT').flatMap(r => [`B:${r.bankRecordId}`, ...r.ledgerRecordIds.map(id => `L:${id}`)]));
    const itemRecords = allItems.flatMap(i => [...(i.bankRecordId ? [`B:${i.bankRecordId}`] : []), ...i.ledgerRecordIds.map(id => `L:${id}`)]);
    const accounted = new Set([...matchedRecords, ...itemRecords]);
    const inScope = [...bank.rows.filter(r => months.includes(r.date.slice(0, 7))).map(r => `B:${r.recordId}`), ...ledger.rows.filter(r => months.includes(r.date.slice(0, 7))).map(r => `L:${r.recordId}`)];
    const notReconciled = [
        ...bankMonths.filter(m => !months.includes(m)).map(period => ({ side: 'BANK' as const, period, records: bank.rows.filter(r => r.date.startsWith(period)).length, clearing: allItems.filter(i => i.link?.side === 'BANK' && i.link.period === period).length })),
        ...ledgerMonths.filter(m => !months.includes(m)).map(period => ({ side: 'LEDGER' as const, period, records: ledger.rows.filter(r => r.date.startsWith(period)).length, clearing: allItems.filter(i => i.link?.side === 'LEDGER' && i.link.period === period).length })),
    ];
    const unexplained = sum(allItems.filter(i => i.resolution === 'UNEXPLAINED').map(i => cents(i.effect)));
    const checks = [
        check('periods', 'Every month passes its own identities', periods.every(p => p.checks.every(c => c.passed)), periods.map(p => `${p.period} ${p.checks.every(c => c.passed) ? 'passed' : 'failed'}`).join('; ')),
        check('links', 'Every link pairs two opposite records of equal amount', symmetric, `${allItems.filter(i => i.link).length} linked items`),
        check('accounted', 'Every record in a reconciled month is matched or resolved exactly once', accounted.size === matchedRecords.length + itemRecords.length && inScope.length === accounted.size && inScope.every(r => accounted.has(r)), `${accounted.size} of ${inScope.length} records`),
        check('resolved', 'Every exception has exactly one resolution', allItems.every(i => RESOLUTIONS.includes(i.resolution)), `${allItems.length} exceptions`),
    ];
    const resolutions = Object.fromEntries(RESOLUTIONS.map(r => [r, allItems.filter(i => i.resolution === r).length])) as Record<Resolution, number>;
    const matched = periods.reduce((n, p) => n + p.matched, 0), attention = allItems.filter(i => i.resolution === 'UNEXPLAINED');
    const status: PeriodStatus = !checks.every(c => c.passed) ? 'CHECKS_FAILED' : attention.length ? 'UNEXPLAINED_DIFFERENCE' : entries.length ? 'BALANCED_AFTER_ENTRIES' : 'BALANCED';
    const timing = allItems.filter(i => (i.resolution === 'TIMING_CLEARED' || i.resolution === 'TIMING_OPEN') && i.category !== 'CLEARED_PRIOR_PERIOD_ITEM').length;
    const transactions = matched + allItems.filter(i => i.resolution === 'MATCHED_LATE' && i.bankRecordId).length + resolutions.MATCHED_BY_AMOUNT;
    const result: Omit<ReconciliationResult, 'summary'> = {
        version: RECONCILIATION_LAYER_VERSION, origin: 'DETERMINISTIC_RULES',
        scope: { organizationId: options.organizationId, businessId: bank.businessId, currency: bank.currency, periods: periodRange(months), months },
        sources: { bank: { sha256: bank.sha256, period: bank.period, rows: bank.rows.length }, ledger: { sha256: ledger.sha256, period: ledger.period, rows: ledger.rows.length } },
        status, periods, notReconciled,
        totals: { records: inScope.length, matched, transactions, timing, resolutions, entries: entries.length, unexplained: formatCents(unexplained) },
        entries, attention, checks, ...(heldBack.length ? { held: heldBack.length } : {}),
        rules: [
            'Each calendar month is matched by the unchanged deterministic matcher: a unique reference, currency and signed amount within two days.',
            `An unmatched record is linked to one on the other side with the same reference and amount when each is the other's only candidate: receipts up to ${SAME_REFERENCE_DAYS.receipt} days and payments up to ${SAME_REFERENCE_DAYS.payment} days after they were booked, and late ledger bookings within ${CLEARING_DAYS.ledgerLate} days.`,
            ...(payees ? [`What is still open is then linked by the same payee and amount, within ${SAME_PAYEE_DAYS} days, when both documents name the payee, they do not name two different document numbers of one series (INV829, INV830), no held-back line could be the partner, and each record is the other's only candidate: a bank often prints a reference of its own.`] : []),
            `Several ledger entries under the reference of one bank record are settled together when they add up to it exactly, all in its direction.${payees ? ` So are up to ${COMBINED.most} entries of its payee within ${SAME_PAYEE_DAYS} days in the same month, when no single open entry of that payee has the amount and no other set of up to ${COMBINED.most} adds up to it.` : ''}`,
            'An item that should have cleared within its window on the statements supplied, and did not, is unexplained.',
            'A reference the bank shows more than once with identical amounts, recorded once in the ledger, is matched to the bank copy closest to the ledger date; each other copy is a duplicate payment or receipt.',
            'Correcting entries are prepared automatically: bank charges, receipts and payments missing from the ledger, ledger amount errors, duplicate postings and duplicate bank payments or receipts. Unidentified receipts and payments go to a "to be identified" account. They are prepared for the books, not posted to any accounting system.',
            'Months that only one side covers are reported and not reconciled.',
            ...(heldBack.length ? [`${heldBack.length} line${heldBack.length === 1 ? ' was' : 's were'} held back because a reader could not accept ${heldBack.length === 1 ? 'it' : 'them'}. A record such a line could be the other side of, by amount and within the clearing windows, is never assumed in transit or missing from the books: it is unexplained.`] : []),
        ],
    };
    return { ...result, summary: summarize(result) };
}

// ---- What the outcome says in words ------------------------------------------------------------------------------------
const MARKS: ReadonlySet<string> = new Set(Object.values(TO_BE_IDENTIFIED));
/** An entry whose account nobody knows yet. */
export const isUnidentified = (e: CorrectingEntry) => MARKS.has(e.debit.account) || MARKS.has(e.credit.account);
/** How much is on both sides, ready to enter and not at the bank yet. Every page and report says it in these words, and `tally()` (tally.ts) has the numbers. */
export function standing({ both, entries, notAtBank }: { both: number; entries: number; notAtBank: number }): string {
    const parts = [`${both} ${both === 1 ? 'payment or receipt is' : 'payments and receipts are'} on both sides`, ...(entries ? [`${entries} ${entries === 1 ? 'entry is' : 'entries are'} ready to enter`] : []), ...(notAtBank ? [`${notAtBank} ${notAtBank === 1 ? 'is' : 'are'} not at the bank yet`] : [])];
    return parts.length < 3 ? parts.join(', and ') : `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}`;
}
type Told = Pick<ReconciliationResult, 'scope' | 'status' | 'totals' | 'entries' | 'attention' | 'held'> & { periods: { items: ResolvedItem[] }[] };
/** The outcome in a few sentences. Written again once accounts are named (identify.ts), because only then is it known which entries are ready. */
export function summarize(o: Told): string {
    const { months, currency } = o.scope, span = months.length > 1 ? `${monthName(months[0])} to ${monthName(months.at(-1)!)}` : monthName(months[0]);
    if (o.status === 'CHECKS_FAILED') return stopped(span);
    const drafts = new Set(o.entries.filter(isUnidentified).map(e => e.id)), unnamed = o.periods.flatMap(p => p.items).filter(i => i.entryIds.some(id => drafts.has(id))), { attention } = o, ready = o.entries.length - drafts.size;
    const receipts = unnamed.filter(i => i.category === 'RECEIPT_NOT_IN_LEDGER').length, what = receipts === 0 ? 'payment' : receipts === unnamed.length ? 'receipt' : null, total = money(sum(unnamed.map(i => abs(cents(i.effect)))), currency);
    return [
        // A timing item that cleared is one payment with a record on both sides, in two months.
        `${span}: ${standing({ both: o.totals.transactions + o.totals.timing - o.totals.resolutions.TIMING_OPEN, entries: ready, notAtBank: o.totals.resolutions.TIMING_OPEN })}.`,
        ...(attention.length ? [`${money(abs(cents(o.totals.unexplained)), currency)} across ${attention.length} item${attention.length === 1 ? '' : 's'} could not be explained and ${attention.length === 1 ? 'is' : 'are'} for you to check.`] : []),
        ...(unnamed.length === 1 ? [`1 ${what} of ${total} still needs you: nothing in your books says what it was for.`] : unnamed.length ? [`${unnamed.length} ${what ? `${what}s` : 'payments and receipts'} (${total} in total) still need you: nothing in your books says what they were for.`] : []),
        ...(attention.length || unnamed.length ? [] : [ready ? 'With these entries your books agree with the bank.' : 'Your bank and your books agree.']),
        // With rows held back (#191) the figures are not the whole documents, so the summary never ends "nothing needs your attention".
        ...(o.held ? [`${o.held} held-back line${o.held === 1 ? ' is' : 's are'} not in these figures.`] : attention.length || unnamed.length ? [] : [NOTHING_OPEN]),
    ].join(' ');
}

const statementItem = (i: ResolvedItem): StatementItem => ({
    category: i.category, side: i.side, status: i.status, adjustment: i.adjustment, effect: i.effect, bankRecordId: i.bankRecordId, ledgerRecordIds: i.ledgerRecordIds,
    date: i.date, reference: i.reference, description: i.description, rule: i.rule, note: i.note,
});

function correctingEntries(item: StatementItem, period: string, currency: string, bankRows: Map<string, CashSourceRow>, ledgerRows: Map<string, CashSourceRow>, offset: number, original: string[] = []): CorrectingEntry[] {
    const make = (n: number, date: string, description: string, cash: bigint, other: string, sourceRecordIds: string[]): CorrectingEntry => {
        const amount = formatCents(abs(cash)), cashLine = { account: CASH_ACCOUNT, amount }, otherLine = { account: other, amount };
        return { id: `CE-${period}-${String(offset + n + 1).padStart(3, '0')}`, period, date, category: item.category, description, debit: cash > 0n ? cashLine : otherLine, credit: cash > 0n ? otherLine : cashLine, cashEffect: formatCents(cash), sourceRecordIds, rule: item.rule };
    };
    const bank = item.bankRecordId ? bankRows.get(item.bankRecordId) : undefined;
    const adjustment = cents(item.adjustment);
    switch (item.category) {
        case 'BANK_CHARGE_NOT_IN_LEDGER': return [make(0, bank!.date, `Bank charge: ${bank!.description}`, adjustment, 'Bank charges', [bank!.recordId])];
        case 'RECEIPT_NOT_IN_LEDGER': return [make(0, bank!.date, `Receipt on the bank statement: ${bank!.description}`, adjustment, TO_BE_IDENTIFIED.receipt, [bank!.recordId])];
        case 'PAYMENT_NOT_IN_LEDGER': return [make(0, bank!.date, `Payment on the bank statement: ${bank!.description}`, adjustment, TO_BE_IDENTIFIED.payment, [bank!.recordId])];
        case 'DUPLICATE_BANK_PAYMENT': return [make(0, bank!.date, `Duplicate payment on the bank statement: ${bank!.description} (reference ${bank!.reference}${original[0] ? `, also ${original[0]}` : ''})`, adjustment, 'Duplicate payments to be recovered', [bank!.recordId, ...original])];
        case 'DUPLICATE_BANK_RECEIPT': return [make(0, bank!.date, `Duplicate receipt on the bank statement: ${bank!.description} (reference ${bank!.reference}${original[0] ? `, also ${original[0]}` : ''})`, adjustment, 'Duplicate receipts to be refunded', [bank!.recordId, ...original])];
        case 'LEDGER_AMOUNT_ERROR': {
            const entry = ledgerRows.get(item.ledgerRecordIds[0])!;
            return [make(0, entry.date, `Correct ${entry.recordId} to the bank amount (${money(abs(BigInt(bank!.signedCents)), currency)})`, adjustment, `Account of ${entry.recordId} (correction)`, [entry.recordId, bank!.recordId])];
        }
        case 'DUPLICATE_LEDGER_POSTING': {
            const { kept, reversed } = duplicateChoice(bank!, item.ledgerRecordIds.map(id => ledgerRows.get(id)!));
            return reversed.map((entry, n) => make(n, entry.date, `Reverse duplicate ${entry.recordId} (kept ${kept.recordId})`, -BigInt(entry.signedCents), `Account of ${entry.recordId} (reversal)`, [entry.recordId, kept.recordId, bank!.recordId]));
        }
        default: return [];
    }
}

/** The result without each month's echoed snapshot and statement, for a context that already carries them. */
export type ReconciliationOutcome = Omit<ReconciliationResult, 'periods'> & { periods: Omit<PeriodReconciliation, 'snapshot' | 'statement'>[] };
export const outcomeOf = ({ periods, ...rest }: ReconciliationResult): ReconciliationOutcome =>
    ({ ...rest, periods: periods.map(p => ({ period: p.period, status: p.status, matched: p.matched, items: p.items, entries: p.entries, checks: p.checks })) });

const csvCell = (v: string) => /^[=+\-@\t\r]/.test(v) ? `"'${v.replaceAll('"', '""')}"` : /[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;
/** Correcting entries as CSV for import into accounting software; cells that a spreadsheet would run as formulas are neutralised. */
export function entriesCsv(entries: CorrectingEntry[]): string {
    // The last column is there only when an entry has something to say, so every other file stays as it was.
    const noted = entries.some(e => e.check), rows = [['Entry', 'Date', 'Description', 'Debit account', 'Credit account', 'Amount', 'Source records', ...(noted ? ['Check before posting'] : [])], ...entries.map(e => [e.id, e.date, e.description, e.debit.account, e.credit.account, e.debit.amount, e.sourceRecordIds.join(' '), ...(noted ? [e.check ?? ''] : [])])];
    return rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';
}
