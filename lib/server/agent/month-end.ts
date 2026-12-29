import 'server-only';
import type { AnswerContext, CheckedPart } from '../../fin/answer';
import { needsYou, type NeedsYouRecord } from '../../demo/attention';
import { periodCategories } from '../../fin/question-filter';
import { MAX_ROWS, underSameReference } from '../../fin/tools';
import { formatValue, money, type Fact } from '../../grounded-qa/facts';
import { catalogue, type GroundingIndex } from '../../grounded-qa/tools';
import { toCheck } from '../../anomalies/resolve';
import { comparableName, namesCounterparty, toCents } from '../../poc-anomalies/source';
import { itemOf } from '../../workspace/work';
import type { ClaudeDeps, ClaudeStopReason } from '../ai/claude';
import { runAgent, type AgentOutcome } from './loop';
import { periodMessage } from './question';
import { namesARecord, notEarlier } from './review';
import { isSaid, type AgentEnv } from './tools';

/**
 * The month-end check: Claude goes through every open item, not only the ones that matter most. It decides what to look up and
 * says what it found about each. How an item ends is decided by code, from the lookups, never by Claude's words: either the
 * records hold something exact to compare it with, or one exact paper is asked for. Nothing is settled, posted or
 * changed, and no total depends on it.
 */
/** The list itself takes one of the rows a lookup gives. The rest are named as left for another time. */
const LISTED = MAX_ROWS - 1;
export const MAX_ITEMS = Math.min(12, LISTED);
const topic = (n: number) => `item ${n}`;
const TASK = `Go through every open item before the month is closed, as a careful colleague would. The topics are the items of needs_you, in
its order: "item 1" is the fact labelled "Needs a person #1", and so on. Write one part for each, and leave none out.
INVESTIGATE FIRST. Call needs_you. Then look into every item, several calls in one turn:
- its own detail: anomaly_detail for an unusual bank record, exception_detail for a difference no rule explains (exceptions gives its id);
- a possible match on the other side: candidate_matches, then check_match for each pair that looks right. Only check_match says whether a pair passes;
- the same payee in the earlier months: transactions with from and to. A payment like the ones before it is a gap in the books, and
  a payee never seen before is a different question;
- what a teammate already told Fin (team_answers), for each payee that teamAnswersAbout names;
- where it was read from (record_source), when the amount or the name looks misread.
THEN WRITE one part for each item, in order, with two or three short sentences, never more:
- say which record it is by its payee, date and amount, from its "Needs a person" fact, and cite that fact;
- say what you looked at and what it shows, and cite at least one other fact, also when the lookup found nothing.
- If anomaly_detail lists entries "In the books under the same reference", say what they hold: that is what the person must compare.
  Then never say that the books do not show the payment.
- When team_answers has something about its payee, one of the sentences passes it on and ends there: {F9.toldBy} told Fin on {F9.toldOn}: “{F9.answer}”.
  Cite that fact in no other sentence. It is that person's word: never call the item settled by it.
- For a payment like the ones before it, give the latest earlier one with its amount and date. That helps more than a total.
- Write as you would speak to a colleague. Leave out the fields outcome, rules, severity, bookedAs and needsYouBecause, and the words
  flagged and outlier: say "the books do not confirm it" yourself. When its outcome says that the books hold it, never say that: say that the
  books hold it too, and what stands out beside the earlier payments. Give the document and line only when you think something was misread.
  No number words either, not even one, two, first or second. Before a count, use words that fit one and many, as in "Earlier payments to this payee: {F9.matching}".
- Do not ask for a paper and do not say what to do: FinGence adds that under each item.
- Never say that an item is settled, matched, explained or resolved. A pair that passed check_match is "a record in the books that passes every test".
- Never give a record's ID, and leave out fields that hold one. Never write "because". Name each month with a period field.
- Report only what you looked up.`;

export type ItemEnd =
    /** The records themselves hold something to compare it with, proven by code. A person still decides. */
    | { kind: 'COMPARE'; text: string }
    /** The one paper that would settle it. */
    | { kind: 'ASK'; text: string };
export type CheckedItem = { item: string; title: string; part: CheckedPart; end: ItemEnd };
export type MonthEndOutcome =
    /** Nothing is open, so Claude was not asked. */
    | { status: 'NOTHING_OPEN' }
    | { status: 'CHECKED'; items: CheckedItem[]; /** Open items this check did not reach, or whose text did not pass. */ left: number; lookups: number; run: AgentOutcome }
    | { status: 'STOPPED'; reason: ClaudeStopReason; code: string; run: AgentOutcome };

type About = { payee: string | null; /** The books' own words, for an entry only they have. */ memo: string | null; amount: string; date: string; out: boolean; /** The bank's own words call it pay. */ payroll: boolean };
/** The open record in words, from the verified records alone. */
export function aboutOf(index: GroundingIndex, r: NeedsYouRecord): About {
    const o = index.context.outputs, row = r.bankRecordId ? index.rows.find(x => x.rowId === r.bankRecordId) : undefined;
    const rec = o.reconciliation?.rows.ledger.find(x => x.recordId === r.ledgerRecordIds[0]), bank = o.reconciliation?.rows.bank.find(x => x.recordId === r.bankRecordId);
    const signed = row ? toCents(row.signedAmount) : BigInt((bank ?? rec)?.signedCents ?? 0), iso = row?.date ?? (bank ?? rec)?.date ?? '';
    return { payee: row && namesCounterparty(row) ? row.counterparty : null, memo: r.bankRecordId ? null : rec?.description.trim() || null, amount: formatValue(money(r.cents, index.currency)), date: iso ? formatValue({ kind: 'DATE', iso }) : 'an unknown date', out: signed < 0n, payroll: /\b(payroll|salar(?:y|ies)|wages|gaji)\b/i.test(row ? `${row.counterparty} ${row.description}` : '') };
}
export function titleOf(a: About, r: NeedsYouRecord) {
    if (!r.bankRecordId) return `${a.amount} ${a.out ? 'out' : 'in'}, ${a.memo ? `“${a.memo.slice(0, 80)}”, ` : ''}${a.date}, in the books only`;
    return `${a.amount} ${a.out ? 'to' : 'from'} ${a.payee ?? 'someone the records do not name'}, ${a.date}`;
}
/** The paper to ask for follows from the record: which side has it, and which way the money went. */
export function askFor(a: About, r: NeedsYouRecord): string {
    if (!r.bankRecordId) return `The bank slip or statement line for ${a.amount}, which the books show on ${a.date} and the bank does not, or what shows that no cash moved.`;
    if (a.out && a.payroll) return `The payroll summary or payslips for ${a.amount}, paid to ${a.payee ?? 'a payee the statement does not name'} on ${a.date}.`;
    return a.out ? `The invoice or receipt for ${a.amount}, paid to ${a.payee ?? 'a payee the statement does not name'} on ${a.date}.`
        : `The sales invoice or remittance advice for ${a.amount}, received from ${a.payee ?? 'a payer the statement does not name'} on ${a.date}.`;
}
/**
 * What the words of a part may not claim. Every item here is open, so none is settled; and two records are the same, or one
 * explains the other, only when a pair for this item passed every test and the part cites it. A clause that denies it is fine:
 * "No record in the books matches it".
 */
const SETTLED = /\b(settle[sd]?|resolve[sd]?|reconcile[sd]?|clears|cleared|clear (?:it|this|the (?:payment|record|item)))\b/i, SAME = /\b(match(?:es|ed|ing)?|explain(?:s|ed)?|pass(?:es|ed)?(?! through)|belongs?|already (?:recorded|booked|in the books)|same (?:payment|receipt|transaction|record|entry)(?=.*\b(?:books|entry|entries|ledger)\b))\b/i;
const DENIED = /\b(no|not|never|nothing|none|nobody|neither|nor|without|cannot|\w+n't)\b/i;
export function overclaim(part: CheckedPart, proven: boolean): string | null {
    for (const s of part.sentences) for (const clause of s.map(x => 'text' in x ? x.text : ' # ').join('').replace(/\bpossible match(?:es)?\b/gi, '').split(/[.,;:]|\b(?:but|and|while)\b/i)) {
        const found = SETTLED.exec(clause) ?? (proven ? null : SAME.exec(clause));
        if (found && !DENIED.test(clause.slice(0, found.index))) return `it says "${found[0]}", but this item is open and ${proven ? 'nothing has settled it' : 'no pair for it that you cite passed check_match'}. Say only what the lookups show`;
    }
    return null;
}
const passed = (f: Fact) => f.fields.failedChecks?.kind === 'COUNT' && f.fields.failedChecks.n === 0 && f.label.startsWith('Test of ');
const idsOf = (r: NeedsYouRecord) => [...(r.bankRecordId ? [r.bankRecordId] : []), ...r.ledgerRecordIds];
/**
 * How an item ends, decided from the verified records and what the lookups really returned. In this order: the one record on
 * the other side that passed every test for a match; entries under the same reference that do not agree with it; the one other
 * open record of the same amount on the other side; and otherwise the paper that would settle it.
 */
export function endOf(index: GroundingIndex, r: NeedsYouRecord, facts: Fact[], open = needsYou(index.context)): ItemEnd {
    const a = aboutOf(index, r), rows = index.context.outputs.reconciliation?.rows, bank = rows?.bank ?? [], ledger = rows?.ledger ?? [], ask: ItemEnd = { kind: 'ASK', text: askFor(a, r) };
    const inBank = !!r.bankRecordId, own = (inBank ? bank : ledger).find(x => x.recordId === idsOf(r)[0]), other = inBank ? ledger : bank, where = inBank ? 'Your books show' : 'The bank shows';
    // A payment pattern: the books cannot settle it, and what to compare follows from the pattern itself.
    const pattern = toCheck(index.context.outputs.anomalyResolution, r.bankRecordId);
    if (pattern) return { kind: 'COMPARE', text: pattern.check };
    if (!own) return ask;
    const amount = (x: { signedCents: string }) => { const v = BigInt(x.signedCents); return formatValue(money(v < 0n ? -v : v, index.currency)); }, on = (x: { date: string }) => formatValue({ kind: 'DATE', iso: x.date });
    const ids = new Set(idsOf(r)), tested = new Set(facts.filter(f => passed(f) && f.sources.some(s => ids.has(s.id))).flatMap(f => f.sources.filter(s => !ids.has(s.id)).map(s => s.id)));
    const match = tested.size === 1 ? other.find(x => tested.has(x.recordId)) : undefined;
    if (match) return { kind: 'COMPARE', text: `${where} ${amount(match)} on ${on(match)}, which passes every test for a match. If they are the same, correct your books.` };
    // The bank statement is never what a person corrects, so when it holds the copies, they look there first.
    const which = (words: string) => inBank ? `${words} and correct your books.` : 'Check the bank statement, then correct your books.';
    const same = underSameReference(index, own.recordId);
    if (same.length > 1) {
        const days = [...new Set(same.map(on))].join(' and '), sum = same.reduce((t, x) => t + BigInt(x.signedCents), 0n), several = `${where} ${same.length} entries under the same reference that add up to`;
        if (same.every(x => x.signedCents === own.signedCents)) return { kind: 'COMPARE', text: `${where} it ${same.length} times under the same reference, on ${days}. ${inBank ? 'Keep one and correct your books.' : 'Check the bank statement, and whether one is missing from your books.'}` };
        return { kind: 'COMPARE', text: sum === BigInt(own.signedCents) ? `${several} the same amount, on ${days}. Check whether together they are this record.` : `${several} ${amount({ signedCents: String(sum) })}, on ${days}. ${which('Check which are right')}` };
    }
    if (same.length === 1 && same[0].signedCents !== own.signedCents) {
        const sides = BigInt(same[0].signedCents) < 0n !== BigInt(own.signedCents) < 0n;
        return { kind: 'COMPARE', text: `${where} ${amount(same[0])}${sides ? ` as money ${BigInt(same[0].signedCents) < 0n ? 'out' : 'in'}` : ''} under the same reference, on ${on(same[0])}. ${which('Check which is right')}` };
    }
    // The same amount on the other side that no rule tied to anything: open like this one, or with an entry prepared for it. Adding
    // that entry as well would book one payment twice, so the person is told.
    const loose = (index.context.outputs.resolution?.periods ?? []).flatMap(p => p.items).filter(i => i.resolution === 'UNEXPLAINED' || i.resolution === 'ENTRY_PREPARED' || i.resolution === 'TIMING_OPEN');
    const prepared = new Set(loose.flatMap(i => i.resolution === 'ENTRY_PREPARED' && i.bankRecordId ? [i.bankRecordId] : [])), untied = new Set([...loose.flatMap(i => [...(i.bankRecordId ? [i.bankRecordId] : []), ...i.ledgerRecordIds]), ...open.flatMap(idsOf)]);
    const alike = (side: typeof other) => side.filter(x => untied.has(x.recordId) && x.signedCents === own.signedCents), there = alike(other);
    if (there.length === 1 && alike(inBank ? bank : ledger).length === 1) {
        const both = prepared.has(inBank ? own.recordId : there[0].recordId) ? 'FinGence prepared an entry for the bank record, so do not add it if they are the same.' : 'Check whether they are the same.';
        return { kind: 'COMPARE', text: `${where} the same amount on ${on(there[0])}, under another reference. ${both}` };
    }
    return ask;
}

/** "Nothing in the books records it", when the books do hold entries under its reference: those are what the person must compare. */
const NOT_IN_BOOKS = /\b(?:nothing|no (?:entry|entries|record|records)|not|never|missing|absent|without)\b[^.,;:]{0,60}\bbooks\b|\bbooks\b[^.,;:]{0,60}\b(?:not|\w+n't|no|nothing|none|never|without)\b/i;
const deniesBooks = (part: CheckedPart) => part.sentences.some(s => NOT_IN_BOOKS.test(s.map(x => 'text' in x ? x.text : '#').join('').replace(/\b(?:do|does|did)(?: not|n't) (?:confirm|agree|match)\b/gi, '')));
const MAX_SENTENCES = 3;

const NOBODY: ReadonlySet<string> = new Set();
/** The open items, each with its number in the list that a lookup gives, without those someone explained. */
const listed = (index: GroundingIndex, explained: ReadonlySet<string>) => needsYou(index.context).map((r, i) => ({ r, item: itemOf(r), n: i + 1 })).filter(x => !explained.has(x.item));
/** Those of them that a check can go through. An explained one takes nobody's place. */
const within = (index: GroundingIndex, explained: ReadonlySet<string>) => listed(index, explained).filter(x => x.n <= LISTED).slice(0, MAX_ITEMS);
/** How many open items a check does not cover, and how many of them it could still go on with. What someone explained needs no check (`explained`). */
export function notCovered(index: GroundingIndex, covered: string[], explained: ReadonlySet<string> = NOBODY): { left: number; more: number } {
    const rest = (of: { item: string }[]) => of.filter(x => !covered.includes(x.item)).length;
    return { left: rest(listed(index, explained)), more: rest(within(index, explained)) };
}
/** What an earlier part of the check covered, and every fact it was given. */
export type CheckedBefore = { items: string[]; facts: Fact[] };
/** A kept reply with its titles and endings worked out again, so a correction made here since reaches it; null when an item is no longer open. */
export function endsAgain(index: GroundingIndex, reply: Record<string, unknown>, facts: Fact[], explained: ReadonlySet<string> = NOBODY): Record<string, unknown> | null {
    if (!Array.isArray(reply.items)) return null;
    const open = needsYou(index.context), items = (reply.items as { item?: string }[]).filter(i => !explained.has(i.item ?? ''));
    const now = items.map(i => { const r = open.find(x => itemOf(x) === i.item); return r ? { ...i, title: titleOf(aboutOf(index, r), r), end: endOf(index, r, facts, open) } : null; });
    return now.every(i => i) ? { ...reply, items: now, ...notCovered(index, items.map(i => i.item!), explained) } : null;
}

/**
 * The last payment to the same payee, or receipt from it, before this one: from all the bank records there are. One on the same day is not
 * counted, because a bank statement does not say which of the two came first.
 */
export function lastBefore(index: GroundingIndex, bankRecordId: string | null): { payee: string; day: string } | null {
    const all = [...index.history, ...index.rows], own = all.find(x => x.rowId === bankRecordId);
    if (!own || !namesCounterparty(own)) return null;
    const name = comparableName(own.counterparty), day = all.filter(x => comparableName(x.counterparty) === name && x.direction === own.direction && x.date < own.date).map(x => x.date).sort().at(-1);
    return day ? { payee: own.counterparty, day } : null;
}
/** `atMost`: how many items to take on now. `only`: these alone, wherever they stand in the list that a lookup gives. `before`: the items an earlier part covered, which are not gone through again. `feature`: whose work it is on the Technical log. */
export async function checkMonthEnd(env: AgentEnv, deps: ClaudeDeps & { onStep?: (tools: string[]) => void; limits?: { requests?: number; ms?: number }; atMost?: number; only?: string[]; before?: CheckedBefore; feature?: 'fin-month-end' | 'fin-morning' } = {}): Promise<MonthEndOutcome> {
    const { index } = env, open = needsYou(index.context), explained = env.explained ?? NOBODY, here = (deps.only ? listed(index, explained).filter(x => x.n <= LISTED && deps.only!.includes(x.item)) : within(index, explained)).filter(x => !deps.before?.items.includes(x.item)).slice(0, Math.min(deps.atMost ?? MAX_ITEMS, MAX_ITEMS));
    if (!here.length) return { status: 'NOTHING_OPEN' };
    const topics = here.map(x => topic(x.n)), byTopic = new Map(here.map(x => [topic(x.n), x]));
    const partCheck: AnswerContext['partCheck'] = (part, byId) => {
        const { r, n } = byTopic.get(part.about)!, label = `Needs a person #${n}`, cited = part.cited.map(id => byId.get(id)!).filter(Boolean);
        const wrong = namesARecord(part, byId) ?? notEarlier(part, byId, lastBefore(index, r.bankRecordId));
        if (wrong) return wrong;
        if (!cited.some(f => f.label === label && f.sources.some(s => idsOf(r).includes(s.id)))) return `it must cite the fact labelled "${label}", and be about that record`;
        if (!cited.some(f => f.label !== label && !isSaid(f))) return 'it cites only the list, or only what a teammate said. Look into the record with another tool, and cite what that shows';
        const held = r.bankRecordId ? underSameReference(index, r.bankRecordId).length : 0;
        if (held && deniesBooks(part)) return 'it says that the books do not hold this record, but they hold an entry or entries under the same reference. Look at them with anomaly_detail and say what they show';
        if (part.sentences.length > MAX_SENTENCES) return 'it is too long. Keep to at most three sentences, with what helps the person most';
        return overclaim(part, cited.some(f => passed(f) && f.sources.some(s => idsOf(r).includes(s.id))));
    };
    let lookups = 0;
    const run = await runAgent({
        feature: deps.feature ?? 'fin-month-end', env, corrections: 2, before: deps.before?.facts,
        first: { task: TASK, topics, ...(here.length < Math.min(open.length, MAX_ITEMS) || here.at(-1)!.n > here.length ? { only: 'Go through the listed topics only. The other items of needs_you are not part of this task: look into none of them.' } : {}), ...periodMessage(env) },
        answer: { question: '', catalogue: catalogue(index), categories: periodCategories(index), topics, partCheck },
        onStep: tools => { lookups += tools.length; deps.onStep?.(tools); }, limits: deps.limits,
    }, deps);
    const parts = run.status === 'ANSWERED' ? run.answer.kind === 'ANSWER' ? run.answer.parts : [] : run.kept;
    const items = here.flatMap(({ r, n }): CheckedItem[] => { const part = parts.find(p => p.about === topic(n)), a = aboutOf(index, r); return part ? [{ item: itemOf(r), title: titleOf(a, r), part, end: endOf(index, r, run.facts, open) }] : []; });
    // What passed for one item is true whatever happened to the others, and the page says how many are left.
    if (items.length) return { status: 'CHECKED', items, left: notCovered(index, [...(deps.before?.items ?? []), ...items.map(i => i.item)], env.explained).left, lookups, run };
    return run.status === 'STOPPED' ? { status: 'STOPPED', reason: run.reason, code: run.code, run } : { status: 'STOPPED', reason: 'CHECK_FAILED', code: 'NO_ITEMS', run };
}
