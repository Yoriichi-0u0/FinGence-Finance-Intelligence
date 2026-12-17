import 'server-only';
import { modelName, shownAnswer, type AgentReply } from '../../fin/agent-wire';
import type { FinPage } from '../../fin/contracts';
import { afterClaude, type ClaudeDeps } from '../ai/claude';
import { runAgent, type Toolset } from './loop';

/**
 * One question about one prepared source, for the finance chatbot and the notes chat: Claude's loop and checks, with that
 * chat's own lookup. The first message holds the question, the period and the currency, and no business, person or file.
 */
export type SourceQuestion = { question: string; scope: { period: string; currency: string }; months: string[]; toolset: Toolset; /** The pages that exist beside this chat. */ pages: FinPage[] };
/** Stands where Fin has the business's name, so a name in the answer is never recognised as a known one. */
const UNNAMED = 'this business';

export async function askSource(q: SourceQuestion, deps: ClaudeDeps = {}): Promise<AgentReply> {
    const started = Date.now(), tools: string[] = [];
    const run = await runAgent({
        feature: 'finance-chat', toolset: q.toolset, onStep: names => tools.push(...names), limits: { requests: 6, ms: 120_000 },
        first: { task: 'Answer the question.', topics: ['question'], tone: 'concise', source: q.scope, question: q.question },
        answer: {
            question: q.question, categories: [], topics: ['question'],
            catalogue: { version: 'fingence-grounded-qa-v1', scope: { businessId: '', businessName: UNNAMED, ...q.scope }, months: q.months, counterparties: [], reconciliationStatuses: [], anomalySeverities: [] },
        },
    }, deps);
    if (run.status === 'STOPPED') return { status: 'FALL_BACK', next: afterClaude('assistant', run.reason) as 'GROQ' | 'RULES', reason: run.reason, code: run.code };
    const answer = shownAnswer(run.answer);
    return { status: 'ANSWERED', answer: { ...answer, nextStep: null, links: answer.links.filter(l => q.pages.includes(l)) }, by: modelName(run.model ?? ''), switched: run.switched, tools: [...new Set(tools)], seconds: Math.round((Date.now() - started) / 100) / 10 };
}
