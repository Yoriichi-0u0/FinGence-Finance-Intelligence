/**
 * The browser's side of the report's commentary when Claude writes it: one task over the saved run, and its sections in the
 * shape the report already draws. A section that did not pass its checks is marked so, and shows FinGence's own summary.
 */
import { agentField, choseGroq, onSharedMachine } from '../ai-models/choice';
import { runTask, savedRunId } from '../fin/agent-client';
import { REPORT_VERSION, type ReportReply, type ReportRequestBody } from '../fin/agent-wire';
import type { GroundedRun } from '../grounded-qa/client';
import { AI_REPORT_SECTIONS, type AiReportSectionId } from './sections';

export type WrittenReport = { runs: Record<AiReportSectionId, GroundedRun>; by: string | null };
/**
 * Claude could not be asked, so the other writer may take over. A refusal, a limit or a failed check is an answer, and no
 * other model is asked; nor after a broken connection, when the report may already have been written and paid for.
 */
const NOT_ASKED = /^(NOT_SAVED|UNAVAILABLE|BUDGET_UNAVAILABLE|FILES_\w+|FILE_CHANGED|READING_NOT_KEPT|PERIOD_\w+|OTHER_PERIOD|NOTHING_VERIFIED|NOT_FOUND|MODEL_NOT_AVAILABLE|HTTP_5\d\d)$/;

const run = (question: string, sentences: ReportSentences | null, without: 'WITHHELD' | 'UNAVAILABLE'): GroundedRun => ({
    question, status: sentences ? 'ANSWERED' : without, refusal: null, queries: [], planChecks: [], facts: [], receipts: [], error: null,
    verdict: sentences ? { decision: 'ACCEPTED', checks: [], sentences, cited: [], derived: [], missing: null } : null,
});
type ReportSentences = Extract<ReportReply, { status: 'WRITTEN' }>['sections'][number]['sentences'];

/** Null when Claude was not asked. */
export async function writeWithClaude(processingId: string, reopened: { id: string } | null, onTools: (tools: string[]) => void): Promise<WrittenReport | null> {
    // The person chose a Groq model, so it writes the report.
    if (choseGroq()) return null;
    // Read once: a choice changed while this one writes must not send the report elsewhere.
    const inside = onSharedMachine(), chosen = agentField();
    const id = await savedRunId({ processingId }, reopened);
    const done = id ? await runTask<ReportReply>('report', { version: REPORT_VERSION, run: id, processingId, model: chosen.model } satisfies ReportRequestBody, onTools) : { code: 'NOT_SAVED' };
    const code = 'code' in done ? done.code : done.reply.status === 'STOPPED' ? done.reply.reason : null;
    // Qwen4 was chosen so that nothing leaves SAIC: without it, FinGence's own summaries stand, and Groq is not asked.
    if (code && NOT_ASKED.test(code) && !inside) return null;
    const reply = 'reply' in done && done.reply.status === 'WRITTEN' ? done.reply : null, written = new Map(reply?.sections.map(s => [s.id, s.sentences]));
    // "Did not pass its checks" is said only of a section that did not.
    const without = !code || code === 'CHECK_FAILED' ? 'WITHHELD' : 'UNAVAILABLE';
    return { by: reply?.by ?? null, runs: Object.fromEntries(AI_REPORT_SECTIONS.map(s => [s.id, run(s.question, written.get(s.id) ?? null, without)])) as WrittenReport['runs'] };
}
