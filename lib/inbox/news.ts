import { needsYou, type NeedsYouRecord } from '../demo/attention';
import type { ProcessingContext } from '../demo/pipeline';
import { applyRule, ruleWords, type Hit } from '../fin/watch';
import { formatValue, money } from '../grounded-qa/facts';
import type { Told } from '../workspace/told';
import { itemOf } from '../workspace/work';

/**
 * What a morning has to say, decided by code from the checked records and from what was said before. Nothing is said twice, whatever the papers
 * show again; at most three things a morning, the newest first; and what does not fit waits for the next one. No model is asked.
 */
export const MOST = 3;
/** Something Fin said before. `day`: of the record it was about. */
export type Said = { key: string; kind: 'OPEN' | 'WATCH'; day: string | null; settled: boolean };
export type News =
    | { kind: 'OPEN'; key: string; day: string | null; item: string; record: NeedsYouRecord }
    | { kind: 'WATCH'; key: string; day: string | null; title: string; text: string; said: string; by: string | null };
export type Morning = { things: News[]; /** New, but not among the three. */ more: number; stillOpen: number; /** Said before, and no longer open. */ settled: string[] };

const dayOf = (c: ProcessingContext, r: NeedsYouRecord) => (r.bankRecordId ? c.outputs.bankRows.find(x => x.rowId === r.bankRecordId)?.date : c.outputs.reconciliation?.rows.ledger.find(x => x.recordId === r.ledgerRecordIds[0])?.date) ?? null;
export const openKey = (business: string, item: string) => `open:${business}:${item}`;
const on = (iso: string) => formatValue({ kind: 'DATE', iso }), month = (ym: string) => formatValue({ kind: 'PERIOD', ym });

/** `since`: the last day the morning before had seen. Only what came after it is news for a rule; an open record is news until it was said. */
export function newsOf(c: ProcessingContext, said: Said[], told: Told[], since: string): Morning {
    const business = c.scope!.businessId, currency = c.scope!.currency, before = new Set(said.map(s => s.key));
    const all = needsYou(c).map(record => ({ record, item: itemOf(record), day: dayOf(c, record) })), open = new Set(all.map(o => openKey(business, o.item))), known = new Set(all.map(o => o.record.bankRecordId));
    const fresh = all.filter(o => !before.has(openKey(business, o.item))).sort((a, b) => Number((b.day ?? '') > since) - Number((a.day ?? '') > since) || (a.record.cents < b.record.cents ? 1 : a.record.cents > b.record.cents ? -1 : 0));
    const last = c.outputs.bankRows.reduce((d, r) => r.date > d ? r.date : d, ''), now = last.slice(0, 7);
    const watched = told.flatMap((t): News[] => {
        if (!t.rule) return [];
        const result = applyRule(t.rule, c), title = ruleWords(t.rule, currency), base = { kind: 'WATCH' as const, title, said: t.said, by: t.by };
        if (result.status !== 'CHECKED') return [];
        const amount = (h: Hit) => formatValue(money(BigInt(h.amount!.replace('.', '')), currency)), out = t.rule.direction === 'OUT';
        // One line for all the payments of a morning, however many there are. What is open already is said as such.
        const payments = result.hits.filter(h => h.recordId && h.date! > since && !known.has(h.recordId)).sort((a, b) => b.date!.localeCompare(a.date!) || Number(b.amount) - Number(a.amount));
        const each = payments.slice(0, 2).map(h => `${amount(h)} ${out ? 'to' : 'from'} ${h.payee} on ${on(h.date!)}`), others = payments.length - each.length;
        if (payments.length) return [{ ...base, key: `watch:${t.id}:${last}`, day: payments[0].date, text: `${each.join(', and ')}${others ? `, and ${others} more` : ''}.` }];
        // A month that is still going on has not come up short yet.
        const early = t.rule.kind === 'MONTH_TOTAL' && t.rule.side === 'BELOW' ? now : null;
        const whole = result.hits.filter(h => !h.recordId && h.month >= since.slice(0, 7) && h.month !== early && !before.has(`watch:${t.id}:${h.month}`)).at(-1);
        return whole ? [{ ...base, key: `watch:${t.id}:${whole.month}`, day: null, text: whole.amount === null ? `Nothing like it in ${month(whole.month)} so far, up to ${on(last)}.` : `${month(whole.month)} has ${amount(whole)}${whole.month === now ? ` so far, up to ${on(last)}` : ''}.` }] : [];
    }).filter(w => !before.has(w.key));
    const news: News[] = [...fresh.map((o): News => ({ kind: 'OPEN', key: openKey(business, o.item), day: o.day, item: o.item, record: o.record })), ...watched];
    // Only inside the months of these papers: a record that has left them says nothing about whether it was settled.
    const first = `${c.scope!.months[0]}-01`, settled = said.filter(s => s.kind === 'OPEN' && !s.settled && s.key.startsWith(`open:${business}:`) && s.day !== null && s.day >= first && !open.has(s.key)).map(s => s.key);
    return { things: news.slice(0, MOST), more: Math.max(0, news.length - MOST), stillOpen: all.length, settled };
}
