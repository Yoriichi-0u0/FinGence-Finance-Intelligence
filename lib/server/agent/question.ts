import 'server-only';
import { recordAiRefusal } from '../../ai-calls/index';
import type { CheckedAnswer } from '../../fin/answer';
import type { FinPage, FinTurn, Tone } from '../../fin/contracts';
import { openCheck, periodCategories, REFUSAL_REPLY, type QuestionRefusal } from '../../fin/question-filter';
import { highSpendingNames } from '../../fin/tools';
import { catalogue } from '../../grounded-qa/tools';
import { afterClaude, CLAUDE_MODEL, type ClaudeDeps, type ClaudeStopReason } from '../ai/claude';
import { runAgent, type AgentOutcome } from './loop';
import type { AgentEnv } from './tools';

/** One question to Fin about the open period, answered by Claude with the read-only tools. */
export type Question = { question: string; name: string; tone: Tone; page: FinPage | null; /** Earlier turns, oldest first, as plain text. */ earlier: FinTurn[] };
export type QuestionOutcome =
    /** Refused by code before any model was asked, with a question that can be answered instead. */
    | { status: 'REFUSED'; reason: QuestionRefusal; reply: string; ask: string }
    | { status: 'ANSWERED'; answer: CheckedAnswer; run: AgentOutcome }
    /** Claude gave no answer that passed. `next` answers instead, from the start, and the screen says so. */
    | { status: 'FALL_BACK'; next: 'GROQ' | 'RULES'; reason: ClaudeStopReason; code: string; run: AgentOutcome };

const MAX_NAMES = 200;
/** The open period as every task is told about it: its names and months, never an amount. */
export function periodMessage(env: AgentEnv) {
    const { index } = env, c = catalogue(index), high = highSpendingNames(index);
    return {
        period: { business: c.scope.businessName, period: c.scope.period, currency: c.scope.currency, statementMonths: index.statementMonths, verifiedMonths: c.months.filter(m => !m.includes('/')) },
        counterparties: c.counterparties.slice(0, MAX_NAMES), moreCounterparties: Math.max(0, c.counterparties.length - MAX_NAMES), categories: periodCategories(index).slice(0, MAX_NAMES),
        ...(high.length ? { spendingRunsHigh: high } : {}),
        ...(env.instructions ? { goal: env.instructions.goal, standingInstructions: env.instructions.instructions, ...(env.instructions.answers.length ? { teamAnswersAbout: [...new Set(env.instructions.answers.map(a => a.about))].slice(0, MAX_NAMES) } : {}) } : {}),
    };
}
/** The first message. The order is fixed, and everything that differs between people and periods is here, not in the rules. */
export const questionMessage = (env: AgentEnv, q: Question) => ({ task: 'Answer the question.', topics: ['question'], assistantName: q.name, tone: q.tone, page: q.page, ...periodMessage(env), conversation: q.earlier, question: q.question });

export async function askAgent(env: AgentEnv, q: Question, deps: ClaudeDeps & { onStep?: (tools: string[]) => void; limits?: { requests?: number; ms?: number } } = {}): Promise<QuestionOutcome> {
    const c = catalogue(env.index), categories = periodCategories(env.index), refused = openCheck(q.question, c.counterparties, categories);
    if (refused) {
        await recordAiRefusal({ feature: 'fin-assistant', model: CLAUDE_MODEL }, 'REFUSED_BEFORE_MODEL');
        return { status: 'REFUSED', reason: refused, ...REFUSAL_REPLY[refused] };
    }
    const run = await runAgent({ feature: 'fin-assistant', env, first: questionMessage(env, q), answer: { question: q.question, catalogue: c, categories, topics: ['question'], runsHigh: highSpendingNames(env.index).length > 0 }, onStep: deps.onStep, limits: deps.limits }, deps);
    if (run.status === 'ANSWERED') return { status: 'ANSWERED', answer: run.answer, run };
    // A model inside SAIC was chosen so that nothing leaves it, so no other provider takes over.
    return { status: 'FALL_BACK', next: deps.engine ? 'RULES' : afterClaude('assistant', run.reason) as 'GROQ' | 'RULES', reason: run.reason, code: run.code, run };
}
