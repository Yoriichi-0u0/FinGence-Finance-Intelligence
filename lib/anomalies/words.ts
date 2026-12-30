import { groupDigits } from '../poc-anomalies/format';
import { fromCents } from '../poc-anomalies/source';
import { NOTHING_OPEN } from '../reconciliation/reconcile';
import type { RisingSpending } from './spending';

/** What the pages and the reports say about rising spending. Every figure is the rule's own (spending.ts), so they all say the same. */
export const SPENDING_CHECK = 'Check whether a price or the volume went up, or entries went to the wrong account.';
const NONE_FOUND = 'No rule found anything unusual in the bank records.';
export const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const more = (x: RisingSpending) => `${x.percent.toFixed(0)}%`, amount = (currency: string, cents: string) => `${currency} ${groupDigits(fromCents(BigInt(cents)))}`;

/**
 * A summary of records (resolve.ts, reconcile.ts) where rising spending stands beside it. That one asks for a look as well, but at a kind of
 * spending and not at one payment, so the summary then speaks of the records only. Without rising spending it stays word for word.
 */
export function besideSpending(summary: string, rising: number): string {
    if (!rising) return summary;
    if (summary.startsWith(NONE_FOUND)) return `No single record looked unusual.${summary.slice(NONE_FOUND.length)}`;
    return summary.endsWith(NOTHING_OPEN) ? `${summary.slice(0, -NOTHING_OPEN.length)}No single record needs your attention.` : summary;
}

/** For the reports: every category with its figures. */
export const spendingSentence = (rising: RisingSpending[], currency: string) => !rising.length ? null
    : `Spending has run high in each of the last three months, to ${monthName(rising[0].months.at(-1)!)}: ${rising.map(x => `${x.category} at ${amount(currency, x.monthlyCents)} a month, ${more(x)} more than the usual ${amount(currency, x.usualCents)}`).join('; ')}.`;

/** For Fin's own line, which holds no figure of money: which kind of spending it is. */
export const spendingNamed = (rising: Pick<RisingSpending, 'category'>[]) => !rising.length ? null
    : rising.length > 2 ? `Spending has run high in ${rising.length} categories for three months.`
    : `Spending on ${rising.map(x => x.category).join(' and ')} has run high for three months.`;

/** For Today: the same line, and by how much when it is one. */
export const spendingBriefly = (rising: RisingSpending[]) => rising.length === 1 ? `${spendingNamed(rising)!.slice(0, -1)}, ${more(rising[0])} more than usual.` : spendingNamed(rising);

/** The same table on paper and on screen. */
export const spendingTable = (rising: RisingSpending[], currency: string) => ({
    title: `Spending that runs high (${rising.length})`, columns: ['Category', 'A month now', 'A usual month', 'More than usual', 'What to check'],
    rows: rising.map(x => [x.category, amount(currency, x.monthlyCents), amount(currency, x.usualCents), more(x), 'Whether a price or the volume went up, or entries went to the wrong account.']),
});
