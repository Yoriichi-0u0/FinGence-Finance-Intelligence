import { admit, budgetStore, clientAddress } from '@/lib/server/ai/budget';
import { boundedJson, noStoreJson as json } from '@/lib/server/ai/request';
import { joinSavedRuns } from '@/lib/server/history/join-saved';
import { clientHash } from '@/lib/server/ingestion-store';
import { processingStore } from '@/lib/server/processing/store';
import { processingGate, runRefusal } from '@/lib/server/workspace/session';
import { workspaceStore } from '@/lib/server/workspace/store';

export const dynamic = 'force-dynamic';
/** The saved months are fetched, checked again and processed together before the answer. */
export const maxDuration = 300;

/**
 * Joins runs that are already in History into one longer run: `{ runs: [id, ...] }`, never a file. Same gates and limits as
 * a processing job (app/api/processing/jobs/route.ts), and only for a signed-in member. 201 with the new run's ID, 200 when
 * the team already has that run, 409 with the reason and what to do when the files do not belong together.
 */
export async function POST(request: Request) {
    const budget = budgetStore(), store = workspaceStore(), processing = processingStore();
    if (!processing || !budget || !store) return new Response('Not found', { status: 404 });
    const read = await boundedJson(request, 4_000);
    if ('refusal' in read) return read.refusal;
    const gate = await processingGate(request.headers);
    if ('refusal' in gate) return json({ code: gate.refusal.code, ...(gate.refusal.reason ? { reason: gate.refusal.reason } : {}) }, gate.refusal.status);
    if (!gate.principal) return json({ code: 'SIGN_IN_REQUIRED' }, 401);
    const tooMany = await runRefusal('job', gate.principal.memberId);
    if (tooMany) return json({ code: tooMany.code }, tooMany.status);
    const client = clientAddress(request.headers), admission = await admit({ client, worstCaseUsd: 0 }, budget);
    if (!admission.admitted) return json({ code: admission.code }, admission.status);
    await admission.settle(0);
    const joined = await joinSavedRuns(request.headers, (read.body as { runs?: unknown } | null)?.runs, { store, transport: fetch, processing, client, clientHash: clientHash(client, budget.secret) });
    return joined.ok ? json({ id: joined.id, already: joined.already }, joined.already ? 200 : 201) : json({ code: joined.code, why: joined.why, next: joined.next }, joined.status);
}
