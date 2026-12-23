import 'server-only';
import { groundingIndex, type GroundingIndex } from '../../grounded-qa/tools';
import { reopenRun } from '../history/reopen';
import type { HistoryDeps } from '../workspace/history';

/**
 * The verified period behind a saved run, for the assistant: the run rebuilt from its own documents (`reopenRun`), or only
 * a reason.
 */
export type SavedPeriod =
    | { ok: true; id: string; organizationId: string; memberId: string; index: GroundingIndex }
    | { ok: false; status: number; code: string; reason: string };

export async function savedPeriod(headers: Headers, id: string, deps: HistoryDeps): Promise<SavedPeriod> {
    const run = await reopenRun(headers, id, deps);
    if (!run.ok) return run;
    const index = groundingIndex(run.context);
    return index ? { ok: true, id, organizationId: run.organizationId, memberId: run.memberId, index } : { ok: false, status: 409, code: 'NOTHING_VERIFIED', reason: 'This run has no verified bank figures to work from.' };
}
