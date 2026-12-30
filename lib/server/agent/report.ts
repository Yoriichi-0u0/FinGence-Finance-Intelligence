import 'server-only';
import { AI_REPORT_SECTIONS, type AiReportSectionId } from '../../ai-report/sections';
import type { AnswerContext, CheckedPart } from '../../fin/answer';
import { periodCategories } from '../../fin/question-filter';
import { saysWhatIsOpen, saysWhatNeedsYou } from '../../fin/tools';
import type { Fact } from '../../grounded-qa/facts';
import { catalogue } from '../../grounded-qa/tools';
import type { ClaudeDeps, ClaudeStopReason } from '../ai/claude';
import { runAgent, type AgentOutcome } from './loop';
import { periodMessage } from './question';
import { namesARecord } from './review';
import type { AgentEnv } from './tools';

/**
 * The commentary of the AI report, written by Claude in one task: it studies the period with the same read-only tools and
 * checks as a question, then writes all five sections, so they tell one story and do not repeat each other. Every statement,
 * note and table of the report stays FinGence's own. A section that does not pass is left to FinGence's own summary.
 */
export const REPORT_TOPICS = AI_REPORT_SECTIONS.map(s => s.id);
const TASK = `Write the commentary of this period's report, for the people who run the business. The tables and notes beside it are already done.
STUDY THE PERIOD FIRST. Start with cash_summary, cash_flow_statement, biggest_changes, reconciliation, needs_you, anomalies and cash_plan in one
turn. Then look up what explains the largest movements: the categories, the counterparties and single payments behind them.
THEN WRITE one part for each topic, in this order, two or three short sentences each, with no more than three figures in a sentence. A reader
should get the point at once: leave out what the tables already list. Do not say in one section what another already said.
- "summary": how the period went. Money in, money out and the net, the change that matters most, and whether anything is open.
- "cash": what money came in from and went out on, and which categories, payees or single payments explain the change from the earlier period.
  When "spendingRunsHigh" is in the first message, say here what high_spending gives.
- "reconciliation": how far the bank and the books agree, what the stated rules settled, and what is still open, from needs_you.
- "review": the unusual records. What stood out and what the books say about it. If a record needs a person, start with that one.
- "outlook": the cash plan for the coming months, how far it missed on past months, and the planned balance. Say that it is a plan built from
  past months, not a promise.
HOW TO WRITE IT
- Explain with facts: "Payments under {F3.category} were {F3.moneyOut} in {F3.period}, against {F4.moneyOut} in {F4.period}, and {F9.amount} of it was
  a single payment to {F9.counterparty}." Never state a cause that the records do not show, and never write "because".
- Never give a record's ID: name a record by its payee, date and amount. Leave out fields that hold an ID, such as recordId, id and bookedAs.
- biggest_changes gives net movements, where money out has a minus. To say what was paid, use "moneyOut" or "payments".
- Name each month with a period field, never "the earlier period" alone.
- Plain, factual and calm, as a listed company's management would write. No advice.`;

/** What each section must be about: a correct sentence about something else is not that section. */
const about = (kind: Fact['sources'][number]['kind'], label: RegExp) => (f: Fact) => label.test(f.label) || f.sources.some(s => s.kind === kind);
const SUBJECT: Record<AiReportSectionId, { is: (f: Fact) => boolean; from: string }> = {
    summary: { is: about('TOTALS', /^Cash summary/), from: 'cash_summary' },
    cash: { is: f => about('TOTALS', /^Cash summary/)(f) || ['category', 'activity', 'counterparty', 'name'].some(k => !!f.fields[k]), from: 'cash_summary, cash_flow_statement, categories or counterparties' },
    reconciliation: { is: f => about('RECONCILIATION', /^Reconciliation/)(f) || saysWhatIsOpen(f), from: 'reconciliation' },
    review: { is: f => about('ANOMALY', /^(Anomaly|Flagged anomaly|Review candidate)/)(f) || saysWhatNeedsYou(f), from: 'anomalies' },
    outlook: { is: about('FORECAST', /^(Cash plan|Planned month|Next-month cash baseline)/), from: 'cash_plan' },
};
const sectionCheck: AnswerContext['partCheck'] = (part, byId) => {
    const named = namesARecord(part, byId), cited = part.cited.map(id => byId.get(id)!), subject = SUBJECT[part.about as AiReportSectionId];
    if (named) return named;
    if (!cited.some(f => !f.fields.savedPeriod && subject.is(f))) return `it must rest on facts from ${subject.from}`;
    return null;
};

export type ReportOutcome =
    | { status: 'WRITTEN'; sections: CheckedPart[]; lookups: number; run: AgentOutcome }
    | { status: 'STOPPED'; reason: ClaudeStopReason; code: string; run: AgentOutcome };

export async function writeReport(env: AgentEnv, deps: ClaudeDeps & { onStep?: (tools: string[]) => void; limits?: { requests?: number; ms?: number } } = {}): Promise<ReportOutcome> {
    const c = catalogue(env.index), categories = periodCategories(env.index);
    let lookups = 0;
    const run = await runAgent({
        feature: 'report-explain', env, corrections: 2, first: { task: TASK, topics: REPORT_TOPICS, ...periodMessage(env) },
        answer: { question: '', catalogue: c, categories, topics: REPORT_TOPICS, partCheck: sectionCheck },
        onStep: tools => { lookups += tools.length; deps.onStep?.(tools); }, limits: deps.limits,
    }, deps);
    const parts = run.status === 'ANSWERED' ? run.answer.kind === 'ANSWER' ? run.answer.parts : [] : run.kept;
    if (parts.length) return { status: 'WRITTEN', sections: [...parts].sort((a, b) => REPORT_TOPICS.indexOf(a.about as AiReportSectionId) - REPORT_TOPICS.indexOf(b.about as AiReportSectionId)), lookups, run };
    return run.status === 'STOPPED' ? { status: 'STOPPED', reason: run.reason, code: run.code, run } : { status: 'STOPPED', reason: 'CHECK_FAILED', code: 'NO_SECTIONS', run };
}
