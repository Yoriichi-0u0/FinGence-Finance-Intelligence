import 'server-only';
import { runByItself } from '../../ai-calls/index';
import type { ProcessingContext } from '../../demo/pipeline';
import { aiCaller, byItselfRefusal, processingGate, sessionToken } from '../workspace/session';
import { secretHash, type Principal, type Store } from '../workspace/store';
import { websiteGPTGenerationAllowed } from './website-gpt-storage';
import { saveWebsiteJobSuggestions } from './website-job-gpt';

/** Leaves enough of the 300-second function for one model call. */
const LATEST_MS = 230_000;
type Deps = { headers: Headers; principal: Principal | null; jobId: string; client: string; startedAt: number; allowed?: (member?: string) => boolean; save?: typeof saveWebsiteJobSuggestions; store?: Store | null; transport?: typeof fetch };
/**
 * The matching suggestions after a finished server job. No button asks for them, so they are work that starts by itself: with Fin paused
 * none are made, and the job is not written down as tried. A pause that lands in the moment after that still stops the call: the try has then
 * begun, but is not recorded as a failure.
 */
export async function suggestAfterJob(context: ProcessingContext, d: Deps): Promise<void> {
    if (!d.principal || !(d.allowed ?? websiteGPTGenerationAllowed)(d.principal.memberId) || Date.now() - d.startedAt > LATEST_MS) return;
    const current = await processingGate(d.headers, { ai: true }, d.store, d.transport), token = sessionToken(d.headers);
    if ('refusal' in current || !token || !current.principal || current.principal.fin?.paused || current.principal.memberId !== d.principal.memberId || current.principal.organization.id !== d.principal.organization.id) return;
    const { memberId, organization } = current.principal, owner = { organizationId: organization.id, memberId, jobId: d.jobId };
    await runByItself(aiCaller(current.principal, d.jobId), byItselfRefusal(d.headers, d.store, d.transport), () => (d.save ?? saveWebsiteJobSuggestions)(context, owner, d.client, secretHash(token)), { processingId: context.processingId });
}
