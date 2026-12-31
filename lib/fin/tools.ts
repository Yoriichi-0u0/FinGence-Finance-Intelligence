/**
 * The assistant's tools: read-only and compute functions over one completed processing context, the same verified records
 * every page shows. Each wraps code FinGence already has; none applies anything. A call is validated with zod, runs
 * without a model or I/O, and returns facts in the grounded Q&A's shape (lib/grounded-qa/facts.ts): typed values,
 * the record IDs behind them, at most MAX_ROWS rows and a `truncated` flag. Facts are numbered F1, F2… across one task,
 * so an answer can only cite a figure with a placeholder such as {F3.net}, which code fills (PR 5's claim checker).
 *
 * Text copied from the documents themselves (descriptions, references, counterparty and category names) is untrusted:
 * UNTRUSTED_FIELDS lists those fields so the prompt can quote them as data, never as instructions.
 */
import { variance } from '../monthly-figures';
import { z } from 'zod';
import { catalogue, listedFor, runQueries, type GroundingIndex } from '../grounded-qa/tools';
import { RECONCILIATION_FILTERS, toolCallSchema, type ToolCall } from '../grounded-qa/contracts';
import { count, money, text, type Fact, type SourceRef, type Value } from '../grounded-qa/facts';
import { rankPayees } from '../payees';
import { toCents } from '../poc-anomalies/source';
import { flaggedOutcome, paidBack, toCheck, type AnomalyOutcome } from '../anomalies/resolve';
import { ANOMALY_RULES } from '../anomalies/rules';
import { judgesSpending, spendingOf } from '../anomalies/spending';
import { biggestChanges, cashFlowStatement, notCompared } from '../cash-classification/insights';
import { summarizeMonths } from '../cash-classification/classify';
import { addMonths } from '../cash-forecast/plan';
import { processingConfidence } from '../confidence';
import { attentionCounts, needsYou, openTotal, type NeedsYouRecord } from '../demo/attention';
import { combinedSnapshot } from '../demo/pipeline';
import { periodRange } from '../poc-reconciliation/engine';
import { RESOLUTION_LABEL } from '../reconciliation/reconcile';
import { tally } from '../reconciliation/tally';

export const MAX_ROWS = 20;
/** Fields whose text comes from the documents or from a person, not from FinGence: quoted to the model as untrusted data. */
export const UNTRUSTED_FIELDS = new Set(['description', 'reference', 'counterparty', 'name', 'category', 'rationale', 'document', 'salesCategories', 'question', 'answer']);

export type Draft = Omit<Fact, 'id' | 'query'>;
/** `total` counts every matching row; `truncated` is set when the wrapped code listed fewer than matched. */
export type Ran = { drafts: Draft[]; total: number; truncated?: boolean };
export type ToolResult = { tool: string; ok: true; facts: Fact[]; total: number; truncated: boolean } | { tool: string; ok: false; error: string };

const abs = (v: bigint) => v < 0n ? -v : v;
const percentValue = (percent: string | number | null): Value => percent === null ? text('not available') : { kind: 'PERCENT', tenths: Math.round(Number(percent) * 10) };
const plain = (s: string | null | undefined) => text(s ?? 'none');

// ---- Some months of the run ------------------------------------------------------------------------------------------
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const range = {
    from: month.optional().describe('First month, as YYYY-MM. Leave from and to out for the whole statement period'),
    to: month.optional().describe('Last month, as YYYY-MM'),
};
type Range = { from?: string; to?: string };
/**
 * The same run cut down to some of its months, so every tool counts only those. Months before the statement come from the
 * verified bank history, for the tools that need nothing else (`HISTORY`); only the statement's own months were
 * reconciled and checked for unusual records (`STATEMENT`). No months asked for: the run itself, untouched.
 */
function within(index: GroundingIndex, args: Range, covers: 'STATEMENT' | 'HISTORY'): { index: GroundingIndex; months: string[] } {
    if (!args.from && !args.to) return { index, months: index.statementMonths };
    const from = args.from ?? index.statementMonths[0], to = args.to ?? index.statementMonths.at(-1)!, months: string[] = [];
    if (from > to) throw new ToolError(`from (${from}) is after to (${to}).`);
    const statement = new Set(index.statementMonths), known = covers === 'STATEMENT' ? statement : new Set([...statement, ...index.history.map(r => r.period)]);
    for (let m = from; m <= to; m = addMonths(m, 1)) {
        if (!known.has(m)) throw new ToolError(covers === 'STATEMENT' ? `Only the months of the bank statement were reconciled and checked: the bank statement covers ${periodRange(index.statementMonths)}.` : `There are no verified records for ${m}.`);
        months.push(m);
    }
    const period = periodRange(months), inside = new Set(months), o = index.context.outputs, periods = o.periods.filter(p => inside.has(p.period));
    const outputs: typeof o = {
        ...o, periods, notReconciled: o.notReconciled.filter(n => inside.has(n.period)), anomalies: o.anomalies.filter(a => inside.has(a.row.period)),
        reconciliation: periods.length ? combinedSnapshot({ periods, scope: { periods: period } }) : null,
        reconciliationView: periods.length ? o.reconciliationView : { status: 'UNAVAILABLE', reason: 'The books do not cover these months, so they were not reconciled.' },
    };
    return {
        months,
        index: { ...index, scope: { ...index.scope, period }, rows: [...index.history.filter(r => inside.has(r.period) && !statement.has(r.period)), ...index.rows.filter(r => inside.has(r.period))], statementMonths: months, context: { ...index.context, outputs } },
    };
}

const NOTE = 'onBothSides is what is on both sides, whatever the date; entriesReady is ready to enter; notAtBank is not at the bank yet. The share of the bank records is in cash_ratios. The records listed are what exact matching within one month left; exactMatchingCount is how many of the one kind asked for, and nothing else. settled says what became of each. needs_you lists what is still open.';
/**
 * The records listed are those that the first matching pass, one month at a time, could not match. The rules settled most of them afterwards, so each
 * says how: without that, a list of nine reads as nine things still open.
 */
function settledAfterwards(whole: GroundingIndex, index: GroundingIndex, drafts: Draft[]) {
    const { reconciliation, resolution } = index.context.outputs;
    if (!reconciliation || !resolution || !drafts.length) return;
    const open = new Set(needsYou(whole.context).flatMap(r => [r.bankRecordId, ...r.ledgerRecordIds])), how = new Map(resolution.periods.flatMap(p => p.items).flatMap(i => [i.bankRecordId, ...i.ledgerRecordIds].map(id => [id, i.resolution] as const)));
    Object.assign(drafts[0].fields, { note: text(NOTE) });
    for (const d of drafts.slice(1)) {
        const mine = d.sources.filter(s => s.kind !== 'RECONCILIATION').map(s => s.id), found = mine.map(id => how.get(id)).find(Boolean);
        if (mine.some(id => open.has(id))) d.fields = { ...d.fields, settled: text('Still needs a person') };
        else if (found) d.fields = { ...d.fields, settled: text(RESOLUTION_LABEL[found]) };
    }
}

const SINCE_THEN = new Set(['onBothSides', 'bankRecords', 'entriesReady', 'notAtBank', 'exactMatchingCount']);
/**
 * The facts of `reconciliation` and `cash_ratios` as they were counted until 31 December 2026: by the first matching pass. Only what Fin found
 * before then is compared with them (lib/server/agent/kept.ts). Nothing shows them.
 */
export function countedBefore(whole: GroundingIndex, call: { name: string; arguments: unknown }, facts: Fact[]): Fact[] {
    if (!facts.length || (call.name !== 'reconciliation' && call.name !== 'cash_ratios')) return facts;
    const args = call.arguments as Range & { status?: string }, { index } = within(whole, args, 'STATEMENT'), rec = index.context.outputs.reconciliation;
    if (!rec) return facts;
    const first = (r: { status: string }) => r.status === 'MATCH_EXACT' || r.status === 'MATCH_DATE_SHIFT', left = rec.results.filter(r => !first(r)), matched = rec.counts.MATCH_EXACT + rec.counts.MATCH_DATE_SHIFT;
    if (call.name === 'cash_ratios') return facts.map(f => f.fields.onBothSides ? { ...f, label: `Bank records matched to the books, ${rec.scope.period}`, fields: { matched: count(matched), bankRecords: count(rec.rows.bank.length), share: shareOf(BigInt(matched), BigInt(rec.rows.bank.length)) } } : f);
    const open = new Set(needsYou(whole.context).flatMap(r => [r.bankRecordId, ...r.ledgerRecordIds])), settled = left.filter(r => ![r.bankRecordId, ...r.ledgerRecordIds].some(id => id && open.has(id)));
    return facts.map(f => {
        if (!f.fields.onBothSides) return f;
        const same = Object.fromEntries(Object.entries(f.fields).filter(([k]) => !SINCE_THEN.has(k)));
        return { ...f, fields: { ...same, matched: count(matched), exceptions: count(left.length), selected: count(args.status === 'ALL_EXCEPTIONS' ? left.length : rec.results.filter(r => r.status === args.status).length),
            ...Object.fromEntries(Object.entries(rec.counts).map(([s, n]) => [s.toLowerCase().replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), count(n)])), settledByRules: count(settled.length),
            note: text('Exceptions are what the initial matching left. settledByRules counts those a stated rule settled afterwards; needs_you lists what is still open.') } };
    });
}

// ---- Read: the grounded Q&A tools, re-exposed with the catalogue's own enums checked at run time --------------------
const direction = z.enum(['IN', 'OUT', 'ANY']);
const grounded = (tool: ToolCall['tool'], covers: 'STATEMENT' | 'HISTORY' = 'STATEMENT') => (whole: GroundingIndex, { from, to, ...args }: Range & { period?: string }): Ran => {
    const { index, months } = within(whole, { from, to }, covers), names = catalogue(whole), inside = catalogue(index);
    if (tool === 'cash_summary') {
        if (args.period && (from || to)) throw new ToolError('Give a period, or from and to, not both.');
        args = { period: args.period ?? index.scope.period };
    }
    // A name from anywhere in the run is valid: in these months it may simply have nothing.
    const call = toolCallSchema({ months: [...names.months, index.scope.period], counterparties: [...new Set([...names.counterparties, ...inside.counterparties])] }).parse({ tool, ...args });
    const drafts: Draft[] = runQueries(index, [call]).map(f => ({ label: f.label, primary: f.primary, fields: { period: { kind: 'PERIOD', ym: index.scope.period }, ...f.fields }, sources: f.sources }));
    if (tool === 'reconciliation') settledAfterwards(whole, index, drafts);
    // The grounded tools list a bounded number of rows (a limit, or eight); their first fact counts every match. Keep that
    // full count, so a bounded list is never mistaken for a complete one.
    if (tool === 'cash_summary' && (from || to) && months.some(m => !whole.statementMonths.includes(m))) for (const d of drafts) d.sources = [{ kind: 'HISTORY', id: index.scope.period }];
    const countOf = (field: string) => { const v = drafts[0]?.fields[field]; return v?.kind === 'COUNT' ? v.n : drafts.length - 1; };
    // The unnamed total follows the ranked payees and is not one of them.
    const ranking = call.tool === 'counterparties' ? rankPayees(index.rows, call.direction) : null;
    const matching = call.tool === 'transactions' ? countOf('matching') : call.tool === 'reconciliation' ? index.context.outputs.reconciliation ? listedFor(index.context.outputs.reconciliation, call.status).length : drafts.length - 1 : call.tool === 'anomalies' ? countOf('candidates')
        : ranking ? ranking.payees.length : null;
    if (matching === null) return { drafts, total: drafts.length };
    const listed = ranking ? drafts.length - (ranking.unnamed ? 1 : 0) : drafts.length - 1;
    return { drafts, total: matching + drafts.length - listed, truncated: listed < matching };
};

// ---- Read: reconciliation exceptions, one exception, and the records that might settle it ---------------------------
function exceptions(index: GroundingIndex): Ran {
    const r = index.context.outputs.resolution, currency = index.currency;
    if (!r) return { drafts: [{ label: 'Reconciliation exceptions', primary: 'status', fields: { status: text('No reconciliation in this run.') }, sources: [] }], total: 1 };
    const total = r.attention.reduce((n, i) => n + abs(toCents(i.effect)), 0n);
    return {
        drafts: [
            { label: 'Unexplained reconciliation items', primary: 'items', fields: { period: { kind: 'PERIOD', ym: index.scope.period }, items: count(r.attention.length), total: money(total, currency), note: text('Only items no stated rule explained; matched, timing and corrected items are not listed.') }, sources: r.attention.map(i => ({ kind: 'RECONCILIATION', id: i.id })) },
            ...r.attention.map((i, n): Draft => ({
                label: `Unexplained item #${n + 1}`, primary: 'amount',
                fields: { id: text(i.id), period: { kind: 'PERIOD', ym: i.period }, side: text(SIDE_TEXT[sideOf(i)]), amount: money(abs(toCents(i.effect)), currency), date: { kind: 'DATE', iso: i.date }, reference: text(i.reference), description: text(i.description), summary: text(i.summary) },
                sources: itemSources(i),
            })),
        ],
        total: r.attention.length + 1,
    };
}
type Item = NonNullable<GroundingIndex['context']['outputs']['resolution']>['attention'][number];
/** Which side an item has records on, from the records themselves (its `side` field says which movement it adjusts). */
const sideOf = (i: Item): 'BANK' | 'LEDGER' | 'BOTH' => i.bankRecordId && !i.ledgerRecordIds.length ? 'BANK' : !i.bankRecordId && i.ledgerRecordIds.length ? 'LEDGER' : 'BOTH';
const SIDE_TEXT = { BANK: 'On the bank statement only', LEDGER: 'In the books only', BOTH: 'On both sides' } as const;
const itemSources = (i: Item): SourceRef[] => [{ kind: 'RECONCILIATION', id: i.id }, ...(i.bankRecordId ? [{ kind: 'BANK_ROW' as const, id: i.bankRecordId }] : []), ...i.ledgerRecordIds.map(id => ({ kind: 'LEDGER_ROW' as const, id }))];
function allItems(index: GroundingIndex): Item[] { return index.context.outputs.resolution?.periods.flatMap(p => p.items) ?? []; }
function records(index: GroundingIndex) {
    const rec = index.context.outputs.reconciliation;
    return { bank: new Map((rec?.rows.bank ?? []).map(r => [r.recordId, r])), ledger: new Map((rec?.rows.ledger ?? []).map(r => [r.recordId, r])) };
}
type Rec = NonNullable<GroundingIndex['context']['outputs']['reconciliation']>['rows']['bank'][number];
const recordDraft = (label: string, side: 'BANK' | 'LEDGER', r: Rec, currency: string): Draft => ({
    label, primary: 'amount',
    fields: { recordId: text(r.recordId), side: text(side === 'BANK' ? 'Bank statement' : 'Books'), amount: money(abs(BigInt(r.signedCents)), currency), direction: text(BigInt(r.signedCents) < 0n ? 'Money out' : 'Money in'), date: { kind: 'DATE', iso: r.date }, reference: text(r.reference), description: text(r.description) },
    sources: [{ kind: side === 'BANK' ? 'BANK_ROW' : 'LEDGER_ROW', id: r.recordId }],
});
function exceptionDetail(index: GroundingIndex, args: { id: string }): Ran {
    const i = allItems(index).find(x => x.id === args.id), currency = index.currency;
    if (!i) throw new ToolError(`No reconciliation item ${args.id} in this run.`);
    const { bank, ledger } = records(index), o = index.context.outputs;
    const entries = (o.resolution?.entries ?? []).filter(e => i.entryIds.includes(e.id));
    const drafts: Draft[] = [{
        label: `Reconciliation item ${i.id}`, primary: 'amount',
        fields: {
            id: text(i.id), period: { kind: 'PERIOD', ym: i.period }, resolution: text(i.resolution), status: text(i.status), side: text(SIDE_TEXT[sideOf(i)]),
            amount: money(abs(toCents(i.effect)), currency), effectOnDifference: money(toCents(i.effect), currency), date: { kind: 'DATE', iso: i.date },
            reference: text(i.reference), description: text(i.description), rule: text(i.rule), summary: text(i.summary), settledBy: plain(i.link?.recordId),
        },
        sources: itemSources(i),
    }];
    const b = i.bankRecordId ? bank.get(i.bankRecordId) : undefined;
    if (b) drafts.push(recordDraft('The bank record', 'BANK', b, currency));
    for (const id of i.ledgerRecordIds) { const l = ledger.get(id); if (l) drafts.push(recordDraft('A ledger record', 'LEDGER', l, currency)); }
    for (const e of entries) drafts.push({ label: `Correcting entry ${e.id}`, primary: 'cashEffect', fields: { description: text(e.description), debit: text(e.debit.account), credit: text(e.credit.account), cashEffect: money(toCents(e.cashEffect), currency), rule: text(e.rule) }, sources: e.sourceRecordIds.map(id => ({ kind: bank.has(id) ? 'BANK_ROW' as const : 'LEDGER_ROW' as const, id })) });
    return { drafts, total: drafts.length };
}

/**
 * Records on the other side that might settle an exception, ranked by code: a shared reference token, the amount (exact,
 * within 1%, within 5%), then how many days apart. A candidate is only a lead for a person to judge, never a match.
 */
export function rankCandidates(target: { amount: bigint; date: string; reference: string; exclude: Set<string>; direction?: 'IN' | 'OUT' }, pool: Rec[]) {
    // Bank and books share one cash-direction convention, so a receipt can never settle a payment: keep the same direction.
    const sameDirection = (r: Rec) => !target.direction || (BigInt(r.signedCents) > 0n) === (target.direction === 'IN');
    const tokens = (s: string) => new Set(s.toUpperCase().match(/[A-Z0-9]{3,}/g) ?? []);
    const mine = tokens(target.reference), day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;
    return pool.filter(r => !target.exclude.has(r.recordId) && sameDirection(r)).map(r => {
        const amount = abs(BigInt(r.signedCents)), gap = abs(amount - target.amount);
        const amountScore = gap === 0n ? 3 : gap * 100n <= target.amount ? 2 : gap * 20n <= target.amount ? 1 : 0;
        const shared = [...tokens(r.reference)].filter(t => mine.has(t));
        // A shared reference is strong evidence (worth two points); the amount adds up to three; days apart break ties.
        return { record: r, amountScore, shared, score: amountScore + (shared.length ? 2 : 0), days: Math.abs(Math.round(day(r.date) - day(target.date))) };
    }).filter(c => c.score > 0)
        .sort((a, b) => b.score - a.score || b.shared.length - a.shared.length || a.days - b.days || a.record.recordId.localeCompare(b.record.recordId));
}
function candidateMatches(index: GroundingIndex, args: { id: string; limit: number }): Ran {
    const i = allItems(index).find(x => x.id === args.id), currency = index.currency;
    if (!i) throw new ToolError(`No reconciliation item ${args.id} in this run.`);
    const side = sideOf(i);
    if (side === 'BOTH') return { drafts: [{ label: 'Possible matches', primary: 'status', fields: { status: text('This item already has records on both sides.') }, sources: itemSources(i) }], total: 1 };
    const { bank, ledger } = records(index);
    const pool = [...(side === 'BANK' ? ledger : bank).values()];
    // The direction comes from the item's own record (its effect on bank minus books is signed the other way for a books
    // record), and so does the amount when the record is found.
    const own = side === 'BANK' ? bank.get(i.bankRecordId!) : ledger.get(i.ledgerRecordIds[0]);
    const amount = own ? abs(BigInt(own.signedCents)) : abs(toCents(i.effect)), direction = own ? (BigInt(own.signedCents) > 0n ? 'IN' as const : 'OUT' as const) : undefined;
    const ranked = rankCandidates({ amount, direction, date: i.date, reference: i.reference, exclude: new Set([...(i.bankRecordId ? [i.bankRecordId] : []), ...i.ledgerRecordIds]) }, pool);
    const AMOUNT = ['different amount', 'within 5%', 'within 1%', 'same amount'];
    return {
        drafts: ranked.slice(0, args.limit).map((c, n) => {
            const d = recordDraft(`Possible match #${n + 1} for ${i.id} (a lead, not confirmed)`, side === 'BANK' ? 'LEDGER' : 'BANK', c.record, currency);
            return { ...d, fields: { ...d.fields, amountMatch: text(AMOUNT[c.amountScore]), sharedReference: text(c.shared.join(', ') || 'none'), daysApart: count(c.days) } };
        }),
        total: ranked.length,
    };
}

// ---- Read: what needs a person, exactly as Today counts it ---------------------------------------------------------
export const NEEDS_A_PERSON = 'What needs a person';
/** Whether a fact came from `needs_you`: only these may carry an answer about what is open. */
export const saysWhatNeedsYou = (f: Fact) => f.label === NEEDS_A_PERSON || !!f.fields.needsYouBecause;
/** Facts that may say something is still unexplained or open: the list itself, and the items no rule explained. */
export const saysWhatIsOpen = (f: Fact) => saysWhatNeedsYou(f) || f.label.startsWith('Unexplained ');
/** The list's first fact, when it says that no record and no document needs anyone. */
export const listIsEmpty = (f: Fact) => f.label === NEEDS_A_PERSON && [f.fields.needYou, f.fields.documentsSetAside].every(v => v?.kind === 'COUNT' && v.n === 0);
const OPEN_IN_THE_BOOKS = { UNEXPLAINED: 'no stated rule explains the difference', UNIDENTIFIED: 'the books do not show it, and nothing says what it was for' } as const;
/** A clause, not a sentence, so it can stand inside one: "It needs a person: it looks unusual, and…". */
function because(r: NeedsYouRecord, outcome: AnomalyOutcome | null): string {
    if (r.reason !== 'FLAGGED') return OPEN_IN_THE_BOOKS[r.reason];
    const pattern = toCheck(outcome, r.bankRecordId), checked = !!outcome;
    if (pattern) return `${pattern.saw}${r.reconciliation ? `, and ${OPEN_IN_THE_BOOKS[r.reconciliation]}` : ''}`;
    return `it looks unusual, and ${r.reconciliation ? OPEN_IN_THE_BOOKS[r.reconciliation] : checked ? 'the books do not confirm it' : 'it was not checked against the books'}`;
}
const outcomeOf = (o: AnomalyOutcome, id: string | null) => { const a = o.items.find(x => x.row.rowId === id); return a ? flaggedOutcome(a) : 'Flagged: the books do not confirm it'; };
function needsAPerson(index: GroundingIndex): Ran {
    const { context, currency } = index, o = context.outputs;
    // Without a reconciliation nothing was compared, so an empty list would read as "nothing is open".
    if (!o.reconciliation || !o.resolution) return { drafts: [{ label: NEEDS_A_PERSON, primary: 'status', fields: { status: text('Not known: these documents were not reconciled, so nobody can say what is open.') }, sources: [] }], total: 1 };
    const open = needsYou(context), { bank, ledger } = records(index), rows = new Map(index.rows.map(r => [r.rowId, r]));
    const sourcesOf = (r: NeedsYouRecord): SourceRef[] => [...(r.bankRecordId ? [{ kind: 'BANK_ROW' as const, id: r.bankRecordId }] : []), ...r.ledgerRecordIds.map(id => ({ kind: 'LEDGER_ROW' as const, id }))];
    return {
        drafts: [
            { label: NEEDS_A_PERSON, primary: 'needYou', fields: { period: { kind: 'PERIOD', ym: index.scope.period }, needYou: count(open.length), total: money(toCents(openTotal(open).amount), currency), documentsSetAside: count(attentionCounts(context).documents), note: text('The same list as on Today. Everything else was matched, explained by a rule or confirmed by the books.') }, sources: open.flatMap(sourcesOf) },
            ...open.map((r, n): Draft => {
                const row = r.bankRecordId ? rows.get(r.bankRecordId) : undefined, rec = (r.bankRecordId ? bank.get(r.bankRecordId) : undefined) ?? ledger.get(r.ledgerRecordIds[0] ?? '');
                const signed = row ? toCents(row.signedAmount) : rec ? BigInt(rec.signedCents) : null, date = row?.date ?? rec?.date;
                return {
                    label: `Needs a person #${n + 1}`, primary: 'amount',
                    fields: {
                        recordId: text(r.bankRecordId ?? r.ledgerRecordIds.join(', ')), needsYouBecause: text(because(r, o.anomalyResolution)), amount: money(r.cents, currency),
                        ...(signed === null ? {} : { direction: text(signed < 0n ? 'Money out' : 'Money in') }), ...(date ? { date: { kind: 'DATE' as const, iso: date } } : {}), ...(row ? { counterparty: text(row.counterparty) } : {}),
                        // Only a flagged record has an outcome: the answer check reads any other outcome as "confirmed".
                        ...(r.reason === 'FLAGGED' && o.anomalyResolution ? { outcome: text(outcomeOf(o.anomalyResolution, r.bankRecordId)) } : {}),
                    },
                    sources: sourcesOf(r),
                };
            }),
        ],
        total: open.length + 1,
    };
}

/**
 * The records on the other side under the same reference as this one, when only this record on its own side has that
 * reference. A flagged payment can still stand in the books like this: mistyped, booked twice or on the wrong side.
 */
export function underSameReference(index: GroundingIndex, recordId: string): Rec[] {
    const { bank, ledger } = records(index), inBank = bank.has(recordId), own = bank.get(recordId) ?? ledger.get(recordId), reference = own?.reference.trim();
    const here = [...(inBank ? bank : ledger).values()], there = [...(inBank ? ledger : bank).values()], same = (r: Rec) => r.reference.trim() === reference;
    return reference && here.filter(same).length === 1 ? there.filter(same) : [];
}

// ---- Read: one anomaly ----------------------------------------------------------------------------------------------
function anomalyDetail(index: GroundingIndex, args: { rowId: string }): Ran {
    const o = index.context.outputs, a = o.anomalies.find(x => x.row.rowId === args.rowId), currency = index.currency;
    if (!a) throw new ToolError(`No anomaly candidate on bank row ${args.rowId} in this run.`);
    const r = o.anomalyResolution?.items.find(x => x.row.rowId === args.rowId), held = r?.resolution === 'FLAGGED' ? underSameReference(index, args.rowId) : [];
    const cents = toCents(a.row.signedAmount);
    return {
        drafts: [{
            label: `Anomaly candidate on ${a.row.rowId}`, primary: 'amount',
            fields: {
                id: text(a.row.rowId), amount: money(abs(cents), currency), direction: text(cents < 0n ? 'Money out' : 'Money in'), date: { kind: 'DATE', iso: a.row.date },
                counterparty: text(a.row.counterparty), description: text(a.row.description), reference: text(a.row.reference), severity: text(a.severity),
                rules: text(a.findings.map(f => ANOMALY_RULES[f.ruleId].title).join('; ')), rationale: text(a.findings.map(f => f.rationale).join(' ')),
                outcome: text(!r ? 'Not checked against the books' : r.explained ? `Explained by ${r.explained.by} on ${r.explained.on}, and held by the books with the same amount` : paidBack(r) ? `Made twice, and the same amount came back on ${r.returned!.date}; the books hold both` : r.resolution === 'CORROBORATED_BY_BOOKS' ? 'Confirmed by the books' : flaggedOutcome(r)),
                bookedAs: plain(r?.booked?.ledgerRecordIds.join(', ')),
            },
            sources: [{ kind: 'ANOMALY', id: a.row.rowId }, { kind: 'BANK_ROW', id: a.row.rowId }, ...(r?.booked?.ledgerRecordIds ?? []).map(id => ({ kind: 'LEDGER_ROW' as const, id }))],
        }, ...held.map((x, n) => recordDraft(`In the books under the same reference #${n + 1}`, 'LEDGER', x, currency))],
        total: 1 + held.length,
    };
}

// ---- Read: categories, the cash flow statement and the biggest changes (from the books' own categories) ------------
function classification(index: GroundingIndex) {
    const k = index.context.outputs.classification;
    if (!k) throw new ToolError('Cash categories are not available for this run (no reconciliation).');
    return k;
}
// Money out is stored below zero. A field whose name already says "out" or "payments" shows it without the minus, because
// "paid −MYR 100" reads as money back; a net figure keeps its sign.
function categories(whole: GroundingIndex, args: Range & { limit: number; category?: string }): Ran {
    const k = classification(whole), { index, months } = within(whole, args, 'HISTORY'), currency = index.currency;
    const c = index === whole ? k.current : summarizeMonths(k, whole.history, months)!, inside = new Set(months);
    const period: Value = { kind: 'PERIOD', ym: index.scope.period };
    const sorted = [...c.categories].sort((a, b) => Number(abs(BigInt(b.netCents)) - abs(BigInt(a.netCents))) || a.category.localeCompare(b.category));
    const wanted = args.category?.trim().toLowerCase(), list = wanted === undefined ? sorted : sorted.filter(t => t.category.toLowerCase() === wanted);
    if (!list.length && wanted !== undefined) throw new ToolError(`No category called ${args.category} in ${index.scope.period}. The categories are: ${sorted.map(t => t.category).join(', ')}.`.slice(0, 600));
    return {
        drafts: [
            { label: `Cash by category, ${index.scope.period}`, primary: 'categories', fields: { period, categories: count(c.categories.length), classifiedShare: percentValue(c.classifiedShare), fromTheBooksShare: percentValue(c.booksShare), note: text('Categories come from the books\' own labels and a few stated bank rules, never from AI.') }, sources: [{ kind: 'TOTALS', id: index.scope.period }] },
            ...list.slice(0, args.limit).map((t): Draft => {
                const rows = k.rows.filter(r => r.category === t.category && inside.has(r.period)).slice(0, 50).map(r => ({ kind: 'BANK_ROW' as const, id: r.rowId }));
                return {
                    label: `Category #${sorted.indexOf(t) + 1} by size`, primary: 'net',
                    fields: { category: text(t.category), period, activity: text(t.activity), basis: text(t.basis === 'BOOKS' ? 'From the books' : t.basis === 'BANK_RULE' ? 'Stated bank rule' : 'Not classified'), moneyIn: money(BigInt(t.inCents), currency), moneyOut: money(-BigInt(t.outCents), currency), net: money(BigInt(t.netCents), currency), records: count(t.records) },
                    sources: rows.length ? rows : [{ kind: 'HISTORY', id: index.scope.period }],
                };
            }),
        ],
        total: list.length + 1,
    };
}
function cashFlow(index: GroundingIndex): Ran {
    const k = classification(index), currency = index.currency, sections = cashFlowStatement(k), drafts: Draft[] = [];
    const prior = (v: bigint | null): Value => v === null ? text(k.prior ? 'not known: some earlier records could not be classified' : 'no prior period') : money(v, currency);
    // The total and the net of each activity come first, so a long list of categories can never push them out.
    drafts.push({ label: 'Net cash movement, all activities', primary: 'current', fields: { period: { kind: 'PERIOD', ym: index.scope.period }, current: money(BigInt(k.current.netCents), currency), prior: prior(k.prior ? BigInt(k.prior.netCents) : null) }, sources: [{ kind: 'TOTALS', id: index.scope.period }] });
    for (const s of sections) {
        drafts.push({ label: `Net cash from ${s.activity.toLowerCase()} activities`, primary: 'current', fields: { activity: text(s.activity), current: money(s.net.current, currency), prior: prior(s.net.prior) }, sources: [{ kind: 'TOTALS', id: index.scope.period }] });
    }
    for (const s of sections) {
        for (const [kind, lines, sign] of [['Receipts', s.receipts, 1n], ['Payments', s.payments, -1n]] as const)
            for (const l of lines) drafts.push({ label: `${kind}: ${s.activity.toLowerCase()}`, primary: 'current', fields: { category: text(l.category), current: money(sign * l.current, currency), prior: prior(l.prior === null ? null : sign * l.prior) }, sources: [{ kind: 'TOTALS', id: index.scope.period }] });
    }
    return { drafts, total: drafts.length };
}
function changes(index: GroundingIndex, args: { limit: number }): Ran {
    // Every changed category first, so the total says how many changed; then the largest `limit` of them.
    const k = classification(index), currency = index.currency, all = biggestChanges(k, Number.MAX_SAFE_INTEGER), list = all.slice(0, args.limit), unknown = notCompared(k);
    // Categories whose earlier amount is not known are named, so their absence never reads as "did not change".
    const left: Draft[] = unknown.length ? [{ label: 'Not compared with the earlier period', primary: 'category', fields: { category: text(unknown.join(', ')), status: text('Their earlier amounts are not known: some earlier records could not be classified.') }, sources: [{ kind: 'HISTORY', id: index.scope.period }] }] : [];
    if (!list.length) return { drafts: left.length ? left : [{ label: 'Biggest changes', primary: 'status', fields: { status: text(k.prior ? 'No category changed against the earlier period.' : 'No earlier period of the same length to compare with.') }, sources: k.prior ? [{ kind: 'HISTORY', id: index.scope.period }] : [] }], total: 1 };
    return { drafts: [...list.map((c, n): Draft => ({ label: `Change #${n + 1} against the earlier period`, primary: 'change', fields: { category: text(c.category), current: money(c.current, currency), prior: money(c.prior, currency), change: money(c.change, currency), percent: percentValue(c.percent) }, sources: [{ kind: 'TOTALS', id: index.scope.period }, { kind: 'HISTORY', id: index.scope.period }] })), ...left], total: all.length + left.length };
}

// ---- Read: spending that runs high ----------------------------------------------------------------------------------
/** Its own lookup, so no other one changes and what the team has kept stays good. It is about a kind of spending and is never an open item. */
const HIGH_SPENDING = 'Spending that runs high';
export const saysHighSpending = (f: Fact) => f.label.startsWith(HIGH_SPENDING) && !!f.fields.monthNow;
/** Nobody can always tell, so "none" says what it takes. */
export const NO_HIGH_SPENDING = 'No category of payments stands out as running high. Only spending that the books put in a category, with at least nine months in a row, can be judged.';
/** Too little to judge by is not the same as no rise. */
export const SPENDING_NOT_JUDGED = 'Whether spending runs high cannot be judged for this period. It takes the books\' own categories and at least nine months in a row.';
/** The categories by name, for a task to know of before it looks anything up. */
export const highSpendingNames = (index: GroundingIndex) => spendingOf(index.context.outputs).map(x => x.category);
function highSpending(index: GroundingIndex): Ran {
    const { currency } = index, rows = index.context.outputs.classification?.rows ?? [], over = (months: string[]): Value => ({ kind: 'PERIOD', ym: periodRange(months) });
    const drafts = spendingOf(index.context.outputs).map((x, n): Draft => {
        const last = new Set(x.months), paid = rows.filter(r => r.category === x.category && last.has(r.period) && BigInt(r.signedCents) < 0n).sort((a, b) => Number(BigInt(a.signedCents) - BigInt(b.signedCents))).slice(0, /* The largest, where there are more. */ 50).map(r => ({ kind: 'BANK_ROW' as const, id: r.rowId }));
        return {
            label: `${HIGH_SPENDING} #${n + 1}`, primary: 'category',
            fields: { category: text(x.category), monthNow: money(BigInt(x.monthlyCents), currency), usualMonth: money(BigInt(x.usualCents), currency), moreThanUsual: /* A whole number, as the pages and the report print it. */ text(`${x.percent.toFixed(0)}%`), lastMonths: over(x.months), comparedWith: over(x.seen.slice(0, -x.months.length).map(s => s.month)) },
            sources: paid.length ? paid : [{ kind: 'HISTORY', id: periodRange(x.months) }],
        };
    });
    return drafts.length ? { drafts, total: drafts.length } : { drafts: [{ label: HIGH_SPENDING, primary: 'status', fields: { status: text(judgesSpending(index.context.outputs) ? NO_HIGH_SPENDING : SPENDING_NOT_JUDGED) }, sources: [] }], total: 1 };
}

// ---- Read: the cash plan and the run's confidence ------------------------------------------------------------------
function cashPlan(index: GroundingIndex): Ran {
    const p = index.context.outputs.cashPlan, currency = index.currency;
    if (!p || p.status !== 'AVAILABLE') return { drafts: [{ label: 'Cash plan', primary: 'status', fields: { status: text(p?.status === 'UNAVAILABLE' ? p.reason : 'No cash plan for this run.') }, sources: [{ kind: 'FORECAST', id: 'unavailable' }] }], total: 1 };
    const m = (s: string | null): Value => s === null ? text('not available') : money(toCents(s), currency);
    const drafts: Draft[] = p.projection.map((x, i) => ({ label: `Planned month ${x.period}`, primary: 'net', fields: { period: { kind: 'PERIOD', ym: x.period }, receipts: m(x.receipts), ...(p.revenue ? { salesReceipts: m(p.revenue.months[i].amount), salesCategories: text(`${p.revenue.categories.join(' and ')}${p.revenue.unnamed ? ', and receipts that have no category yet' : ''}`) } : {}), payments: money(-toCents(x.payments), currency), net: m(x.net), balance: m(x.balance), low: m(x.low), high: m(x.high) }, sources: [{ kind: 'FORECAST', id: x.period }] }));
    if (p.accuracy) drafts.push({ label: 'How the plan tested on past months (rolling backtest)', primary: 'tests', fields: { tests: count(p.accuracy.tests), receiptsMiss: percentValue(p.accuracy.receiptsWape), paymentsMiss: percentValue(p.accuracy.paymentsWape), ...(p.revenue?.accuracy?.wape ? { salesReceiptsMiss: percentValue(p.revenue.accuracy.wape) } : {}), averageNetMiss: m(p.accuracy.netMiss), simpleAverageReceiptsMiss: percentValue(p.accuracy.baseline.receiptsWape) }, sources: [{ kind: 'FORECAST', id: 'backtest' }] });
    return { drafts, total: drafts.length };
}
/** The budget, or a management report's figures, against the verified cash of the same months. */
function budget(index: GroundingIndex): Ran {
    const f = index.context.outputs.figures, currency = index.currency, sources: SourceRef[] = [{ kind: 'TOTALS', id: index.scope.period }];
    if (!f) return { drafts: [{ label: 'Budget', primary: 'status', fields: { status: text('No budget or reported figures were given for this run. They can be added on Documents as a table of month, category and budget.') }, sources }], total: 1 };
    const side = (d: 'IN' | 'OUT') => d === 'IN' ? 'money in' : 'money out';
    // What a file calls a category is document text, so it stands in the field and never in the label.
    const one = (what: string, l: Parameters<typeof variance>[0] & { named?: boolean }, stated: string | null, kind: 'budget' | 'reported', category?: string): Draft[] => { const v = variance(l, stated); return v ? [{ label: `${what}, ${side(l.direction)}`, primary: 'difference', fields: { ...(category ? { category: text(category) } : {}), [kind]: money(BigInt(stated!), currency), actual: money(BigInt(l.actualCents), currency), difference: money(v.cents, currency), percent: percentValue(v.percent === null ? null : v.percent.toFixed(1)), effect: text(l.named === false ? 'not known: the books have no such category' : v.favorable === null ? 'the same' : v.favorable ? 'better for cash' : 'worse for cash') }, sources }] : []; };
    const missing = f.budgetMonths.length ? f.lines.filter(l => l.budgetCents === null && l.actualCents !== '0').map((l): Draft => ({ label: `Not in the budget at all, ${side(l.direction)}`, primary: 'actual', fields: { category: text(l.category), actual: money(BigInt(l.actualCents), currency) }, sources })) : [];
    const unknown = f.totals.filter(t => t.unknownCents !== '0').map((t): Draft => ({ label: `Budgeted under names the books do not use, so in no total, ${side(t.direction)}`, primary: 'budget', fields: { budget: money(BigInt(t.unknownCents), currency) }, sources }));
    const drafts = [...f.totals.flatMap(t => one('All that was budgeted', t, t.budgetCents, 'budget')), ...unknown, ...(f.budgetMonths.length ? f.totals.filter(t => t.unbudgetedCents !== '0').map((t): Draft => ({ label: `All that was not in the budget, ${side(t.direction)}`, primary: 'actual', fields: { actual: money(BigInt(t.unbudgetedCents), currency) }, sources })) : []), ...f.lines.flatMap(l => one('Budget against actual', l, l.budgetCents, 'budget', l.category)), ...missing, ...f.lines.filter(l => l.reportedCents !== null && l.reportedCents !== l.actualCents).flatMap(l => l.named ? one('Reported against verified', l, l.reportedCents, 'reported', l.category) : [{ label: `Reported under a name the books do not use, so not compared, ${side(l.direction)}`, primary: 'reported', fields: { category: text(l.category), reported: money(BigInt(l.reportedCents!), currency) }, sources }])];
    if (f.reportedMonths.length) drafts.push({ label: 'Management report against verified cash', primary: 'differ', fields: { compared: count(f.lines.filter(l => l.reportedCents !== null).length), differ: count(f.lines.filter(l => l.reportedCents !== null && l.reportedCents !== l.actualCents).length) }, sources });
    return { drafts, total: drafts.length };
}
function confidence(index: GroundingIndex): Ran {
    const c = processingConfidence(index.context);
    if (c.status === 'INCOMPLETE') return { drafts: [{ label: 'Processing confidence', primary: 'status', fields: { status: text('Incomplete'), reason: text(c.reason), checksPassed: count(c.checks.passed), checks: count(c.checks.total) }, sources: [{ kind: 'TOTALS', id: index.scope.period }] }], total: 1 };
    return {
        drafts: [{
            label: 'Processing confidence: how much of the bank movement, by value, FinGence read reliably, checked and explained (not a probability of being right)', primary: 'percent',
            fields: { percent: percentValue(c.percent), band: text(c.band === 'HIGH' ? 'High' : c.band === 'CHECK' ? 'Check advised' : 'Low'), counted: money(BigInt(c.countedCents), c.currency), total: money(BigInt(c.totalCents), c.currency), notReadReliably: money(BigInt(c.read.cents), c.currency), notExplained: money(BigInt(c.explained.cents), c.currency), checksPassed: count(c.checks.passed), checks: count(c.checks.total) },
            sources: [{ kind: 'TOTALS', id: index.scope.period }],
        }],
        total: 1,
    };
}

// ---- Read: what bank and cash records can say about financial health ------------------------------------------------
const shareOf = (part: bigint, of: bigint): Value => { const t = tenthsOf(part, of); return t === null ? text('not available') : { kind: 'PERCENT', tenths: t }; };
function cashRatios(index: GroundingIndex): Ran {
    const currency = index.currency, o = index.context.outputs, period = index.scope.period, whole: SourceRef[] = [{ kind: 'TOTALS', id: period }];
    const signed = index.rows.map(r => toCents(r.signedAmount)), moneyIn = signed.reduce((n, v) => v > 0n ? n + v : n, 0n), moneyOut = signed.reduce((n, v) => v < 0n ? n - v : n, 0n);
    const largest = (who: 'payer' | 'payee', direction: 'IN' | 'OUT', of: bigint): Draft[] => runQueries(index, [{ tool: 'counterparties', direction, limit: 1 }])
        .map(f => ({ label: `Largest ${who} in ${period}`, primary: 'share', fields: { name: f.fields.name, total: f.fields.total, share: shareOf(BigInt((f.fields.total as { cents: string }).cents), of) }, sources: f.sources }));
    const last = index.statementMonths.at(-1)!, plan = o.cashPlan, balance = plan?.status === 'AVAILABLE' ? plan.history.find(h => h.period === last)?.balance ?? null : null;
    const months = balance === null || moneyOut === 0n ? null : tenthsOf(toCents(balance) * BigInt(index.statementMonths.length), moneyOut * 100n);
    const left = `Months of cash left: the closing balance of ${last} against the average month's payments, if no money came in`, rec = o.reconciliation, stand = rec && tally(index.context, index.statementMonths);
    const drafts: Draft[] = [
        { label: `Money in against money out, ${period}`, primary: 'inAsShareOfOut', fields: { moneyIn: money(moneyIn, currency), moneyOut: money(moneyOut, currency), inAsShareOfOut: shareOf(moneyIn, moneyOut) }, sources: whole },
        balance === null ? { label: left, primary: 'status', fields: { status: text('Not available: these documents have no closing balance that FinGence could verify.') }, sources: whole }
            : months === null || months < 0 ? { label: left, primary: 'status', fields: { status: text(months === null ? 'Not available: no money went out.' : 'None: the closing balance is below zero.'), closingBalance: money(toCents(balance), currency) }, sources: [{ kind: 'HISTORY', id: last }] }
                : { label: left, primary: 'months', fields: { months: text((months / 10).toFixed(1)), closingBalance: money(toCents(balance), currency) }, sources: [{ kind: 'HISTORY', id: last }] },
        ...largest('payer', 'IN', moneyIn), ...largest('payee', 'OUT', moneyOut),
        rec && stand ? { label: `Bank records that are in the books as well, ${rec.scope.period}`, primary: 'share', fields: { onBothSides: count(stand.both), bankRecords: count(stand.bank), share: shareOf(BigInt(stand.both), BigInt(stand.bank)) }, sources: [{ kind: 'RECONCILIATION', id: 'summary' }] }
            : { label: 'Bank records that are in the books as well', primary: 'status', fields: { status: text('No reconciliation in this run.') }, sources: whole },
        { label: 'Ratios that cannot be worked out here', primary: 'note', fields: { note: text('Profit margin, current ratio and debt ratio need a profit and loss account and a balance sheet. FinGence reads bank and cash records only.') }, sources: whole },
    ];
    return { drafts, total: drafts.length };
}

// ---- Read: where a record came from --------------------------------------------------------------------------------
const ROLE_TEXT = { BANK_STATEMENT: 'Bank statement', GENERAL_LEDGER: 'Books', BANK_HISTORY: 'Bank history', MONTHLY_FIGURES: 'Monthly figures' } as const;
function recordSource(index: GroundingIndex, args: { recordId: string }): Ran {
    // One transaction can stand in two documents (the statement and the bank history), so every place is listed.
    const drafts = index.context.documents.flatMap((d): Draft[] => {
        const at = d.role && d.reading?.records.find(r => r.id === args.recordId);
        return !at ? [] : [{ label: `Where record ${args.recordId} was read from`, primary: 'document', fields: { document: text(d.name), kind: text(ROLE_TEXT[d.role!]), line: count(at.line + 1) }, sources: [{ kind: d.role === 'GENERAL_LEDGER' ? 'LEDGER_ROW' : 'BANK_ROW', id: args.recordId }] }];
    });
    if (!drafts.length) throw new ToolError(`No record ${args.recordId} in this run.`);
    return { drafts, total: drafts.length };
}

// ---- Compute: the only way a derived number can appear ------------------------------------------------------------
const REF = /^F([1-9]\d*)\.([A-Za-z][A-Za-z0-9]*)$/;
function moneyOf(ledger: Fact[], ref: string): { cents: bigint; currency: string; fact: Fact } {
    const m = REF.exec(ref);
    const fact = m ? ledger.find(f => f.id === `F${m[1]}`) : undefined;
    const v = fact && m ? fact.fields[m[2]] : undefined;
    if (!fact || !v) throw new ToolError(`${ref} is not a fact field from this task.`);
    if (v.kind !== 'MONEY') throw new ToolError(`${ref} is not an amount.`);
    return { cents: BigInt(v.cents), currency: v.currency, fact };
}
/** Tenths of a percent of part / whole, rounded half away from zero; null when the whole is zero. */
export function tenthsOf(part: bigint, whole: bigint): number | null {
    if (whole === 0n) return null;
    const num = part * 1000n, q = num / whole, r = num % whole;
    return Number(abs(r) * 2n >= abs(whole) ? q + ((num < 0n) !== (whole < 0n) ? -1n : 1n) : q);
}
function compute(_index: GroundingIndex, args: { op: 'sum' | 'difference' | 'percent_change' | 'share'; refs: string[] }, ledger: Fact[]): Ran {
    const vals = args.refs.map(r => moneyOf(ledger, r));
    if (new Set(vals.map(v => v.currency)).size > 1) throw new ToolError('Those amounts are in different currencies.');
    const need = args.op === 'sum' ? [2, 12] : [2, 2];
    if (vals.length < need[0] || vals.length > need[1]) throw new ToolError(args.op === 'sum' ? 'sum needs 2 to 12 amounts.' : `${args.op} needs exactly 2 amounts: the first, then the second.`);
    // A figure from another saved period stays one: the answer must still say which period it is from.
    const periods = new Map(vals.flatMap(v => { const p = v.fact.fields.savedPeriod; return p ? [[JSON.stringify(p), p] as const] : []; }));
    if (periods.size > 1) throw new ToolError('Those amounts are from two other periods. Compare one other period with the open one at a time.');
    const currency = vals[0].currency, sources = vals.flatMap(v => v.fact.sources);
    const label = `${args.op.replace('_', ' ')} of ${args.refs.join(', ')}`;
    let result: Value;
    if (args.op === 'sum') result = money(vals.reduce((n, v) => n + v.cents, 0n), currency);
    else if (args.op === 'difference') result = money(vals[0].cents - vals[1].cents, currency);
    else if (args.op === 'percent_change') { const t = tenthsOf(vals[0].cents - vals[1].cents, abs(vals[1].cents)); result = t === null ? text('not available: the earlier amount is zero') : { kind: 'PERCENT', tenths: t }; }
    else { const t = tenthsOf(vals[0].cents, vals[1].cents); result = t === null ? text('not available: the whole is zero') : { kind: 'PERCENT', tenths: t }; }
    return { drafts: [{ label, primary: 'result', fields: { result, of: text(args.refs.join(', ')), ...(periods.size ? { savedPeriod: [...periods.values()][0] } : {}) }, sources }], total: 1 };
}

// ---- The registry --------------------------------------------------------------------------------------------------
export class ToolError extends Error {}
type Tool = { tier: 'READ' | 'COMPUTE'; description: string; args: z.ZodType; run: (index: GroundingIndex, args: never, ledger: Fact[]) => Ran };
// Reconciliation item IDs join the period, the bank ID and every ledger ID (lib/reconciliation/reconcile.ts), so they can be
// long; the bound only keeps a request sane.
const id = z.string().min(1).max(2000);
export const FIN_TOOLS = {
    cash_summary: { tier: 'READ', description: 'Money in, money out, net and counts: for the statement period, for one month (period), or for some months (from, to).', args: z.strictObject({ period: z.string().optional().describe('One month as YYYY-MM. Leave out when using from and to'), ...range }), run: grounded('cash_summary', 'HISTORY') },
    transactions: { tier: 'READ', description: 'Bank transactions, filtered by direction and counterparty, sorted, with record IDs.', args: z.strictObject({ direction, counterparty: z.string().nullable(), sort: z.enum(['LARGEST', 'EARLIEST', 'LATEST']), limit: z.number().int().min(1).max(8), ...range }), run: grounded('transactions', 'HISTORY') },
    counterparties: { tier: 'READ', description: 'The largest counterparties by money received, paid or both.', args: z.strictObject({ direction, limit: z.number().int().min(1).max(10), ...range }), run: grounded('counterparties', 'HISTORY') },
    monthly_history: { tier: 'READ', description: 'Money in, out and net for every month in the verified history.', args: z.strictObject({}), run: grounded('monthly_history') },
    reconciliation: { tier: 'READ', description: 'Bank against books: the difference, how many payments and receipts are on both sides, entries ready to enter, what is not at the bank yet, and the records that exact matching left with how each was settled. For what is still open, use needs_you.', args: z.strictObject({ status: z.enum(RECONCILIATION_FILTERS), ...range }), run: grounded('reconciliation') },
    anomalies: { tier: 'READ', description: 'Unusual bank records and whether the books confirmed or flagged each. A candidate is never a finding of fraud.', args: z.strictObject({ severity: z.enum(['ANY', 'HIGH', 'MEDIUM']), ...range }), run: grounded('anomalies') },
    needs_you: { tier: 'READ', description: 'Everything in this period that still needs a person, the same list as on Today: records that look unusual and are not confirmed, differences no rule explains, and money nothing identifies, each with its reason. Use it for what is open, waiting or to check first.', args: z.strictObject({}), run: needsAPerson },
    exceptions: { tier: 'READ', description: 'Only the reconciliation items no stated rule explained, with their IDs. An empty list does not mean that nothing needs a person: use needs_you for that.', args: z.strictObject({}), run: exceptions },
    exception_detail: { tier: 'READ', description: 'One reconciliation item with its bank and ledger records and any correcting entry.', args: z.strictObject({ id }), run: exceptionDetail },
    candidate_matches: { tier: 'COMPUTE', description: 'Records on the other side that might settle an item, ranked by code on amount, shared reference and days apart. Leads only, never confirmed matches.', args: z.strictObject({ id, limit: z.number().int().min(1).max(5) }), run: candidateMatches },
    anomaly_detail: { tier: 'READ', description: 'One anomaly candidate: its record, the rules it met, what the books say, and any entries the books hold under the same reference.', args: z.strictObject({ rowId: id }), run: anomalyDetail },
    categories: { tier: 'READ', description: 'Cash by category, from the books\' own labels, largest first, with how much was classified.', args: z.strictObject({ limit: z.number().int().min(1).max(MAX_ROWS - 1), category: z.string().min(1).max(60).optional().describe('One category by its exact name'), ...range }), run: categories },
    cash_flow_statement: { tier: 'READ', description: 'The cash flow statement by activity and category, against the earlier period of the same length.', args: z.strictObject({}), run: cashFlow },
    biggest_changes: { tier: 'READ', description: 'The categories that changed most against the earlier period.', args: z.strictObject({ limit: z.number().int().min(1).max(6) }), run: changes },
    high_spending: { tier: 'READ', description: 'Categories of payments that cost clearly more in each of the last three months than in a usual month. Use it for why costs went up or what costs more. Not an open item.', args: z.strictObject({}), run: highSpending },
    cash_plan: { tier: 'READ', description: 'The six-month cash plan by month, with its tested range and how it scored on past months.', args: z.strictObject({}), run: cashPlan },
    confidence: { tier: 'READ', description: 'How much of the bank movement FinGence read reliably, checked and explained, with what fell short.', args: z.strictObject({}), run: confidence },
    budget: { tier: 'READ', description: 'A budget, or the figures of a management report, against the verified cash of the same months, by category: what was more, less, better or worse. Says so when none was given.', args: z.strictObject({}), run: budget },
    cash_ratios: { tier: 'READ', description: 'Money in against money out, months of cash left, the share of the largest payer and payee, and the share of the bank records that are in the books as well. Also says which ratios bank and cash records cannot give.', args: z.strictObject({}), run: cashRatios },
    record_source: { tier: 'READ', description: 'The document and line a bank or ledger record was read from.', args: z.strictObject({ recordId: id }), run: recordSource },
    compute: { tier: 'COMPUTE', description: 'Sum, difference, percent change or share of amounts already in this task\'s facts, cited as F3.net. The only way to derive a new figure.', args: z.strictObject({ op: z.enum(['sum', 'difference', 'percent_change', 'share']), refs: z.array(z.string().regex(REF)).min(2).max(12) }), run: compute },
} satisfies Record<string, Tool>;
export type FinToolName = keyof typeof FIN_TOOLS;
export const FIN_TOOL_NAMES = Object.keys(FIN_TOOLS) as FinToolName[];

/** What a tool found, with its facts numbered after the task's earlier ones. */
export function numbered(tool: string, { drafts, total, truncated }: Ran, ledger: Fact[]): ToolResult {
    const kept = drafts.slice(0, MAX_ROWS), query = new Set(ledger.map(f => f.query)).size;
    return { tool, ok: true, facts: kept.map((d, n) => ({ ...d, id: `F${ledger.length + n + 1}`, query })), total, truncated: !!truncated || drafts.length > MAX_ROWS || total > kept.length };
}
/** Arguments that do not fit, as an error the model can read. */
export const misfit = (tool: string, error: z.ZodError): ToolResult => ({ tool, ok: false, error: `The arguments do not fit: ${error.issues.map(i => `${i.path.join('.') || 'arguments'} ${i.message}`).join('; ')}`.slice(0, 300) });

/**
 * Run one tool call: validate its arguments, run it, and number its facts after the task's earlier ones. Errors come
 * back as a result the model can read and recover from, never as an exception.
 */
export function runFinTool(index: GroundingIndex, call: { name: string; arguments: unknown }, ledger: Fact[]): ToolResult {
    // Only the registry's own entries: never an inherited name such as toString or __proto__.
    const tool = Object.hasOwn(FIN_TOOLS, call.name) ? (FIN_TOOLS as Record<string, Tool>)[call.name] : undefined;
    if (!tool) return { tool: call.name, ok: false, error: `There is no tool called ${call.name}.` };
    const args = tool.args.safeParse(call.arguments);
    if (!args.success) return misfit(call.name, args.error);
    try { return numbered(call.name, tool.run(index, args.data as never, ledger), ledger); }
    catch (error) {
        if (error instanceof ToolError) return { tool: call.name, ok: false, error: error.message };
        if (error instanceof z.ZodError) return { tool: call.name, ok: false, error: 'Those values are not in this run (for example a month or counterparty it does not have).' };
        throw error;
    }
}
