/**
 * The browser's side of the report's commentary when Claude writes it: one task over the saved run, and its sections in the
 * shape the report already draws. A section that did not pass its checks is marked so, and shows FinGence's own summary.
 */
import { runTask, savedRunId } from '../fin/agent-client';
import { REPORT_VERSION, type ReportReply, type ReportRequestBody } from '../fin/agent-wire';
import type { GroundedRun } from '../grounded-qa/client';
import { AI_REPORT_SECTIONS, type AiReportSectionId } from './sections';

export type WrittenReport = { runs: Record<AiReportSectionId, GroundedRun>; by: string | null };
/** Claude could not be asked, so the other writer may take over. A refusal, a limit or a failed check is an answer, and no other model is asked. */
const NOT_ASKED = /^(NOT_SAVED|UNAVAILABLE|BUDGET_UNAVAILABLE|FILES_\w+|FILE_CHANGED|READING_NOT_KEPT|PERIOD_\w+|OTHER_PERIOD|NOTHING_VERIFIED|NOT_FOUND|HTTP_5\d\d)$/;

const run = (question: string, sentences: ReportSentences | null): GroundedRun => ({
    question, status: sentences ? 'ANSWERED' : 'WITHHELD', refusal: null, queries: [], planChecks: [], facts: [], receipts: [], error: null,
    verdict: sentences ? { decision: 'ACCEPTED', checks: [], sentences, cited: [], derived: [], missing: null } : null,
});
type ReportSentences = Extract<ReportReply, { status: 'WRITTEN' }>['sections'][number]['sentences'];

/** Null when Claude was not asked. */
export async function writeWithClaude(processingId: string, reopened: { id: string } | null, onTools: (tools: string[]) => void): Promise<WrittenReport | null> {
    const id = await savedRunId({ processingId }, reopened);
    const done = id ? await runTask<ReportReply>('report', { version: REPORT_VERSION, run: id, processingId } satisfies ReportRequestBody, onTools) : { code: 'NOT_SAVED' };
    const code = 'code' in done ? done.code : done.reply.status === 'STOPPED' ? done.reply.reason : null;
    if (code && NOT_ASKED.test(code)) return null;
    const reply = 'reply' in done && done.reply.status === 'WRITTEN' ? done.reply : null, written = new Map(reply?.sections.map(s => [s.id, s.sentences]));
    return { by: reply?.by ?? null, runs: Object.fromEntries(AI_REPORT_SECTIONS.map(s => [s.id, run(s.question, written.get(s.id) ?? null)])) as WrittenReport['runs'] };
}
