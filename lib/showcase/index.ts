/**
 * What the public page shows of the fictional sample: one finished run, read into words and figures. Every value comes
 * from the run and every reason is the reconciliation's own sentence, so the page cannot claim more than FinGence did.
 * Pure: no I/O, no storage.
 */
import type { ProcessingContext } from '../demo/pipeline';
import { groupDigits } from '../poc-anomalies/format';
import { fromCents } from '../poc-anomalies/source';
import type { ItemCategory } from '../poc-reconciliation/statement';
import { dateOf, KIND, weave, type Side, type Stitch, type Woven } from '../woven/stitches';

export { SAMPLE_FILES } from './files';

const TITLE: Partial<Record<ItemCategory, string>> = {
    LEDGER_AMOUNT_ERROR: 'The books have the wrong amount', DUPLICATE_LEDGER_POSTING: 'The books have it twice',
    BANK_CHARGE_NOT_IN_LEDGER: 'The bank took a fee', RECEIPT_NOT_IN_LEDGER: 'The books missed a receipt',
    UNPRESENTED_CHEQUE: 'A cheque has not been cashed', DEPOSIT_IN_TRANSIT: 'A deposit is on its way',
};

export type Difference = { id: string; day: string; who: string; gap: string; title: string; bank: string; books: string; reason: string };
export type Showcase = {
    woven: Woven; both: number; bankRecords: number; bookEntries: number; entries: number; differences: Difference[];
    report: { month: string; currency: string; moneyIn: string; moneyOut: string; bank: string; books: string; difference: string };
};

const on = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const day = (iso: string) => on(iso, { day: 'numeric', month: 'short' });
const record = (r: Side) => `${day(r.date)}, ${groupDigits(fromCents(r.cents))}`;

/** The page's view of a finished run, or null when there is none to show. */
export function readShowcase(c: ProcessingContext | null): Showcase | null {
    const woven = weave(c), o = c?.outputs;
    if (!woven || !o?.totals || !o.reconciliation || !o.resolution) return null;
    const items = o.resolution.periods.flatMap(p => p.items);
    const differences = woven.stitches.filter(s => s.kind !== 'agrees' && s.kind !== 'dates').map((s: Stitch): Difference => {
        const item = items.find(i => (s.bank ? i.bankRecordId === s.bank.id : s.books.some(b => i.ledgerRecordIds.includes(b.id))));
        const [first] = s.books;
        return {
            id: s.id, day: day(dateOf(s)), who: s.payee, gap: groupDigits((item?.effect ?? '0.00').replace('-', '')), title: (item && TITLE[item.category]) ?? KIND[s.kind].title,
            bank: s.bank ? record(s.bank) : 'Nothing', books: first ? `${record(first)}${s.books.length > 1 ? ', twice' : ''}` : 'Nothing', reason: item?.summary ?? KIND[s.kind].detail,
        };
    });
    const cash = o.reconciliation.cashMovement;
    return {
        woven, differences, both: woven.counts.agrees + woven.counts.dates, entries: o.resolution.entries.length,
        bankRecords: woven.stitches.filter(s => s.bank).length, bookEntries: woven.stitches.reduce((n, s) => n + s.books.length, 0),
        report: {
            month: on(`${woven.months[0]}-01`, { month: 'long', year: 'numeric' }), currency: woven.currency, moneyIn: groupDigits(o.totals.credits), moneyOut: groupDigits(o.totals.debits),
            bank: groupDigits(cash.bank), books: groupDigits(cash.ledger), difference: groupDigits(cash.signedDifference),
        },
    };
}
