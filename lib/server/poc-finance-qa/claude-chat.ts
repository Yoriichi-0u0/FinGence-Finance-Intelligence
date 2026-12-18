import 'server-only';
import { z } from 'zod';
import { recordAiRefusal } from '../../ai-calls/index';
import type { AgentReply } from '../../fin/agent-wire';
import { misfit, NEEDS_A_PERSON, numbered, type Draft } from '../../fin/tools';
import { openCheck } from '../../fin/question-filter';
import { count, money, text, type Value } from '../../grounded-qa/facts';
import { RULES, type RuleId } from '../../poc-anomalies/detector';
import { toCents } from '../../poc-anomalies/source';
import { answerQuestion, MAX_QUESTION, type QaFacts } from '../../poc-finance-qa/answer';
import { CLAUDE_MODEL, type ClaudeDeps, type ClaudeTool } from '../ai/claude';
import type { Toolset } from '../agent/loop';
import { SOURCE_SYSTEM } from '../agent/rules';
import { askSource } from '../agent/source-chat';
import { FinanceChatError, questionRefusal } from './groq-chat';
import type { QaSelectionInput } from './service';

/**
 * The finance chatbot answered by Claude. It reads the same authorized, audited facts as the Groq chat, as typed figures
 * instead of sentences, so code fills in each one. What may leave this machine is unchanged: no file, business, person,
 * counterparty, record or reference, only totals and counts. Nothing is previewed; the page says beforehand what is sent.
 */
const TOPICS = ['cash', 'months', 'unusual', 'reconciliation', 'needs_review', 'next_month'] as const;
type Topic = typeof TOPICS[number];
const MAX_MONTHS = 12;
const period = (ym: string): Value => ({ kind: 'PERIOD', ym });
const size = (v: string) => { const c = toCents(v); return c < 0n ? -c : c; };
const MATCHED = new Set(['MATCH_EXACT', 'MATCH_DATE_SHIFT']);

export function sourceDrafts(f: QaFacts, topics: readonly Topic[]): { drafts: Draft[]; total: number } {
    const { currency, period: month } = f.selection, at = period(month), amount = (v: string) => money(toCents(v), currency), snapshot = f.reconciliation.status === 'AVAILABLE' ? f.reconciliation.snapshot : null;
    const totals: Draft['sources'] = [{ kind: 'TOTALS', id: month }], open = f.candidates.filter(c => c.review === 'OPEN'), exceptions = snapshot?.results.filter(r => !MATCHED.has(r.status)) ?? [];
    const notCompared = (): Draft => ({ label: 'Bank against books', primary: 'status', fields: { period: at, status: text('not available, because no reconciliation was saved for this bank file and month.') }, sources: [] });
    let left = 0;
    const of: Record<Topic, () => Draft[]> = {
        cash: () => [{ label: 'Cash movement of the month', primary: 'net', fields: { period: at, moneyIn: amount(f.totals.credits), moneyOut: money(size(f.totals.debits), currency), net: amount(f.totals.net), records: count(f.totals.rows), moneyInRecords: count(f.totals.creditRows), moneyOutRecords: count(f.totals.debitRows) }, sources: totals }],
        months: () => {
            const shown = f.series.slice(-MAX_MONTHS); left += f.series.length - shown.length;
            return shown.map(m => ({ label: 'A month in the uploaded file', primary: 'net', fields: { period: period(m.period), moneyIn: amount(m.credits), moneyOut: money(size(m.debits), currency), net: amount(m.net), records: count(m.rows) }, sources: [{ kind: 'HISTORY', id: m.period }] }));
        },
        unusual: () => [
            { label: 'Unusual records of the month', primary: 'unusual', fields: { period: at, unusual: count(f.candidates.length), high: count(f.candidates.filter(c => c.severity === 'HIGH').length), medium: count(f.candidates.filter(c => c.severity === 'MEDIUM').length), notReviewed: count(open.length), explained: count(f.candidates.filter(c => c.review === 'EXPLAINED').length), escalated: count(f.candidates.filter(c => c.review === 'ESCALATED').length), note: text('An unusual record is a reason to look. One record can meet more than one rule.') }, sources: totals },
            ...(Object.keys(RULES) as RuleId[]).map((id): Draft => ({ label: `Rule for unusual records: ${RULES[id].title}`, primary: 'records', fields: { period: at, rule: text(RULES[id].title), meaning: text(RULES[id].basis), records: count(f.candidates.filter(c => c.rules.includes(id)).length) }, sources: totals })),
        ],
        reconciliation: () => !snapshot ? [notCompared()] : [{ label: 'Bank against books', primary: 'difference', fields: { period: at, bankMovement: amount(snapshot.cashMovement.bank), booksMovement: amount(snapshot.cashMovement.ledger), difference: amount(snapshot.cashMovement.signedDifference), matched: count(snapshot.results.length - exceptions.length), notMatched: count(exceptions.length), ...Object.fromEntries(Object.entries(snapshot.counts).map(([k, n]) => [k.toLowerCase().replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), count(n)])) }, sources: [{ kind: 'RECONCILIATION', id: 'summary' }] }],
        // This chat cannot see whether a document was set aside, so it says nothing about that, and an all-clear is never accepted.
        // Without a reconciliation, the records nobody has looked at are only part of it, so the list is not called complete.
        needs_review: () => [{
            label: NEEDS_A_PERSON, primary: snapshot ? 'needYou' : 'status', sources: totals,
            fields: { period: at, ...(snapshot ? { needYou: count(new Set([...open.map(c => c.rowId), ...exceptions.flatMap(r => r.bankRecordId ?? r.ledgerRecordIds)]).size), notMatched: count(exceptions.length) } : { status: text('only partly known, because the bank was not compared with the books for this month.') }), unusualNotReviewed: count(open.length), note: text('Unusual records nobody has reviewed, and records the bank and the books do not both show. A record that is both counts once.') },
        }],
        next_month: () => {
            const b = f.forecast.forecast, c = f.forecast.currency ?? currency;
            if (b.status !== 'AVAILABLE') return [{ label: 'Next month\'s baseline', primary: 'status', fields: { status: text('not available, because there is not enough history for a baseline.') }, sources: [] }];
            return [{ label: 'Next month\'s baseline: an average of past months, not a promise', primary: 'net', fields: { period: period(b.period), moneyIn: money(toCents(b.credits), c), moneyOut: money(size(b.debits), c), net: money(toCents(b.net), c), basedOn: period(`${b.basis.first}/${b.basis.last}`), monthsTested: count(b.tests) }, sources: [{ kind: 'FORECAST', id: b.period }] }];
        },
    };
    const drafts = [...new Set(topics)].flatMap(t => of[t]());
    return { drafts, total: drafts.length + left };
}

const args = z.strictObject({ topics: z.array(z.enum(TOPICS)).min(1).max(TOPICS.length) });
const { $schema: _, ...schema } = z.toJSONSchema(args);
void _;
const SUMMARY: ClaudeTool = {
    name: 'source_summary', input_schema: schema as ClaudeTool['input_schema'], eager_input_streaming: true,
    description: 'Checked figures of the open source, by topic. cash: money in, out and net for the month. months: the same for up to twelve recent months. unusual: how many records look unusual, and what each rule means. reconciliation: the bank against the books. needs_review: how many records still need a person; use it for anything about what is open or to check. next_month: an average-based baseline. It holds no names, references or single records.',
};
/** The same tool in every request; only the facts behind it differ. */
const toolset = (facts: QaFacts): Toolset => ({
    system: SOURCE_SYSTEM, tools: [SUMMARY],
    run: async (call, ledger) => {
        if (call.name !== SUMMARY.name) return { tool: call.name, ok: false, error: `There is no tool called ${call.name}.` };
        const parsed = args.safeParse(call.arguments);
        return parsed.success ? numbered(call.name, sourceDrafts(facts, parsed.data.topics), ledger) : misfit(call.name, parsed.error);
    },
});

const REFUSED: Record<string, string> = {
    MEASURE: 'This source holds bank and cash movement, and that can\'t show what the business earned, such as profit, revenue or sales.',
    ADVICE: 'I don\'t give advice or say that someone did something wrong. I can show which records look unusual and what each rule means.',
    CAUSE: 'The records show what moved, not why.',
    OTHER: 'This chat can\'t answer that. It reads the totals and counts of the open bank file.',
    NAMES: 'This chat reads totals and counts only, so it can\'t say who was paid or what a payment was for.',
};
export const refusalText = (code: string) => REFUSED[/MEASURE|METRIC/.test(code) ? 'MEASURE' : /ADVICE|ALLEGATION/.test(code) ? 'ADVICE' : /CAUSE/.test(code) ? 'CAUSE' : /CLASSIFICATION|NAME/.test(code) ? 'NAMES' : 'OTHER'];
const REFUSAL_ASK = 'What was the net cash movement this month?';

/** `rule` is the fixed-rule answer, for when Claude's did not pass and no other AI may be asked. */
export type FinanceClaudeReply = { reply: AgentReply; rule: { headline: string; interpretation: string } | null };
export function createFinanceClaudeChat(options: { resolveFacts: (token: string, selection: QaSelectionInput) => Promise<{ status: 'OK'; facts: QaFacts } | { status: 'REFUSED'; code: 'UNAVAILABLE' }> } & ClaudeDeps) {
    /** One question at a time for each signed-in session, so a double click cannot pay twice. */
    const asking = new Set<string>();
    return {
        async ask(token: string, selection: QaSelectionInput, raw: unknown): Promise<FinanceClaudeReply> {
            if (typeof token !== 'string' || !token || token.length > 256) throw new FinanceChatError('SESSION_REQUIRED', 401);
            if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_QUESTION) throw new FinanceChatError('QUESTION_INVALID');
            const question = raw.trim(), refused = questionRefusal(question) ?? openCheck(question, [], []);
            if (refused) {
                await recordAiRefusal({ feature: 'finance-chat', model: CLAUDE_MODEL }, 'REFUSED_BEFORE_MODEL');
                return { reply: { status: 'REFUSED', reply: refusalText(refused), ask: REFUSAL_ASK }, rule: null };
            }
            if (asking.has(token)) throw new FinanceChatError('CHAT_BUSY', 409);
            asking.add(token);
            try {
                const resolved = await options.resolveFacts(token, selection);
                if (resolved.status !== 'OK') throw new FinanceChatError('SOURCE_UNAVAILABLE', 404);
                const { facts } = resolved, { period: month, currency } = facts.selection;
                const reply = await askSource({ question, scope: { period: month, currency }, months: [...new Set([...facts.periods.slice(-24), month])], toolset: toolset(facts), pages: ['/transactions', '/analytics', '/anomalies', '/reconciliation', '/forecasting'], about: 'Transactions, Analytics and Forecasting show the open bank file. A new bank file is uploaded on Anomalies. The bank file and the books are uploaded together on Reconciliation.' }, { client: options.client, sleep: options.sleep });
                if (reply.status !== 'FALL_BACK' || reply.next !== 'RULES') return { reply, rule: null };
                const { headline, interpretation } = answerQuestion(facts, question);
                return { reply, rule: { headline, interpretation } };
            } finally { asking.delete(token); }
        },
    };
}
