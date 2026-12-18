import { namesCounterparty, toCents, type SourceRow } from '../poc-anomalies/source';

export type PayeeTotal = { rows: SourceRow[]; moneyIn: bigint; moneyOut: bigint; volume: bigint };
export type PayeeRanking = { payees: (PayeeTotal & { name: string })[]; unnamed: PayeeTotal | null };
/** What a screen calls the money that names no payee, beside the ranked payees and never among them. */
export const NO_PAYEE = 'No payee stated';

const totalOf = (rows: SourceRow[]): PayeeTotal => {
    let moneyIn = 0n, moneyOut = 0n;
    for (const r of rows) { const v = toCents(r.signedAmount); if (v > 0n) moneyIn += v; else moneyOut -= v; }
    return { rows, moneyIn, moneyOut, volume: moneyIn + moneyOut };
};
/**
 * The payees of these bank rows, most money first. Rows that name no payee are not one payee (#191): they take no rank,
 * and come back as a total of their own so that the parts still add up to the whole.
 */
export function rankPayees(rows: SourceRow[], direction: 'IN' | 'OUT' | 'ANY'): PayeeRanking {
    const groups = new Map<string, SourceRow[]>(), unnamed: SourceRow[] = [];
    for (const r of rows) {
        if (direction !== 'ANY' && (direction === 'IN') !== (toCents(r.signedAmount) > 0n)) continue;
        if (!namesCounterparty(r)) { unnamed.push(r); continue; }
        const own = groups.get(r.counterparty);
        if (own) own.push(r); else groups.set(r.counterparty, [r]);
    }
    const payees = [...groups].map(([name, own]) => ({ name, ...totalOf(own) }))
        .sort((a, b) => (a.volume < b.volume ? 1 : a.volume > b.volume ? -1 : a.name.localeCompare(b.name)));
    return { payees, unnamed: unnamed.length ? totalOf(unnamed) : null };
}
