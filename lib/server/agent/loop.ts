import 'server-only';
import type { AiFeature } from '../../ai-calls/index';
import { ANSWER_FORMAT, checkAnswer, type AnswerCheck, type AnswerContext, type CheckedAnswer, type CheckedPart } from '../../fin/answer';
import { modelView, type Fact } from '../../grounded-qa/facts';
import type { ToolResult } from '../../fin/tools';
import { askClaude, ClaudeStopped, ClaudeTask, type ClaudeDeps, type ClaudeMessage, type ClaudeRequest, type ClaudeStopReason, type ClaudeTool, type ClaudeToolCall } from '../ai/claude';
import { AGENT_SYSTEM } from './rules';
import { AGENT_TOOLS, runAgentTool, type AgentEnv } from './tools';

/**
 * One task for Claude: it looks things up with read-only tools until it can answer, and code checks the answer. The
 * conversation only ever grows, and the tools, rules and answer format are the same in every request of every task, so each
 * turn pays in full only for what is new. Nothing Claude wrote leaves here unchecked.
 */
/** One lookup and the facts it gave. */
export type Call = { name: string; arguments: unknown; facts: Fact[] };
export type AgentOutcome = {
    /** The model that wrote the last reply, when there was one, and whether Anthropic switched models for it. */
    model: string | null; switched: boolean;
    facts: Fact[]; task: ClaudeTask;
    /** Every lookup that gave facts, in order, with what it gave. */
    calls: Call[];
} & (
    | { status: 'ANSWERED'; answer: CheckedAnswer }
    /** No full answer. `kept` holds the parts that passed their check, for a task made of separate items. */
    | { status: 'STOPPED'; reason: ClaudeStopReason; code: string; kept: CheckedPart[] }
);
/** What one kind of task may look up, and the rules it works by. Both stay the same in every request of that kind. */
export type Toolset = { system: ClaudeRequest['system']; tools: ClaudeTool[]; run: (call: { name: string; arguments: unknown }, facts: Fact[]) => Promise<ToolResult> };
export type AgentRequest = {
    feature: AiFeature;
    /** The first message: the task and everything that differs between people and periods. */
    first: Record<string, unknown>;
    answer: AnswerContext;
    limits?: { requests?: number; ms?: number };
    /** Facts that an earlier part of the same work gave. New ones are numbered after them, so both can be kept as one. */
    before?: Fact[];
    /** How often an answer that failed its check may be written again: once, unless the task says otherwise. The checks stay the same. */
    corrections?: number;
    /** Told which tools are about to run, by name only. */
    onStep?: (tools: string[]) => void;
} & (/** Fin's tools, over a saved period. */ { env: AgentEnv } | { toolset: Toolset });
const finTools = (env: AgentEnv): Toolset => ({ system: AGENT_SYSTEM, tools: AGENT_TOOLS, run: (call, facts) => runAgentTool(env, call, facts) });

export async function runAgent(req: AgentRequest, deps: ClaudeDeps = {}): Promise<AgentOutcome> {
    const task = new ClaudeTask(req.limits ?? deps.engine?.limits), facts: Fact[] = [...(req.before ?? [])], calls: Call[] = [], kept = new Map<string, CheckedPart>(), kit = 'env' in req ? finTools(req.env) : req.toolset;
    const messages: ClaudeMessage[] = [{ role: 'user', content: JSON.stringify(req.first) }];
    let model: string | null = null, switched = false, corrected = 0;
    try {
        for (;;) {
            let check: AnswerCheck | null = null;
            const turn = await askClaude({
                feature: req.feature, system: kit.system, tools: kit.tools, messages, answerSchema: ANSWER_FORMAT,
                judge: t => { if (t.toolCalls.length) return null; check = checkAnswer(t.texts, facts, req.answer); return check.ok ? { verdict: 'ANSWERED' } : { verdict: 'WITHHELD', reasonCode: check.code }; },
            }, task, deps);
            model = turn.servedBy; switched ||= turn.switched;
            messages.push(turn.echo);
            if (turn.toolCalls.length) {
                req.onStep?.(turn.toolCalls.map(c => c.name));
                messages.push({ role: 'user', content: await results(kit, turn.toolCalls, facts, calls) });
                continue;
            }
            const verdict = (check as AnswerCheck | null) ?? checkAnswer(turn.texts, facts, req.answer);
            if (verdict.ok) return { status: 'ANSWERED', answer: verdict.answer, model, switched, facts, calls, task };
            for (const part of verdict.passed) kept.set(part.about, part);
            if (corrected++ >= (req.corrections ?? 1) + (deps.engine?.moreCorrections ?? 0)) throw new ClaudeStopped('CHECK_FAILED', verdict.code);
            messages.push({ role: 'user', content: `FinGence's check did not pass this answer. ${verdict.problem}. Write the whole answer again with this corrected, in the same format.` });
        }
    } catch (error) {
        if (!(error instanceof ClaudeStopped)) throw error;
        return { status: 'STOPPED', reason: error.reason, code: error.code, kept: [...kept.values()], model, switched, facts, calls, task };
    }
}

/** Runs the calls in order, so facts are numbered the same way every time, and answers all of them in one message. */
async function results(kit: Toolset, calls: ClaudeToolCall[], facts: Fact[], done: Call[]) {
    const out: { type: 'tool_result'; tool_use_id: string; content: string; is_error?: true }[] = [];
    for (const call of calls) {
        const result: ToolResult = await kit.run({ name: call.name, arguments: call.input }, facts);
        if (result.ok) { facts.push(...result.facts); done.push({ name: call.name, arguments: call.input, facts: result.facts }); }
        out.push({ type: 'tool_result', tool_use_id: call.id, ...(result.ok ? { content: JSON.stringify({ total: result.total, truncated: result.truncated, facts: modelView(result.facts) }) } : { content: result.error, is_error: true as const }) });
    }
    return out;
}
