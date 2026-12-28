import 'server-only';
import { dayInMalaysia } from '../../workspace/inbox';
import { noStoreJson as json } from '../ai/request';
import { cronRefusal } from '../cron';
import { rpc } from '../workspace/store';
import { LIFE_MS, lookAtMorning, papersDue, type MorningDeps } from './morning';

/**
 * The daily call (vercel.json, lib/server/cron.ts). It answers with counts only. Papers that were looked at already are not looked at again, whoever calls.
 */
/** Before its model is asked, a check may take two minutes at its slowest (one call to begin, one to plan, three files, one to save the run), and closing it a little over one. */
export const LATEST_START_MS = 100_000;
export async function dailyMorning(request: Request, deps: MorningDeps & { secret: string | undefined; now?: () => number }) {
    const { secret } = deps, now = deps.now ?? Date.now;
    if (!deps.store) return new Response('Not found', { status: 404 });
    const refusal = cronRefusal(request, secret);
    if (refusal) return refusal;
    const day = dayInMalaysia(now()), due = await rpc<string[]>('fingence_workspace_mornings_due', { p_through: papersDue(day) }, deps.store, deps.transport), started = Date.now(), counts: Record<string, number> = {};
    if (!due.ok) return json({ code: 'WORKSPACE_UNAVAILABLE' }, 503);
    for (const organizationId of due.value) {
        const r = Date.now() - started > LATEST_START_MS ? { error: 'NO_TIME_LEFT' } : await lookAtMorning({ organizationId, member: null }, day, { ...deps, until: started + LIFE_MS }), word = 'error' in r ? r.error : r.status;
        counts[word] = (counts[word] ?? 0) + 1;
    }
    // A failure is an error for Vercel too, so it shows there and in the server's own count. So is a morning that was left out for lack of time:
    // nobody looks at it until someone asks. What changed a moment before the call is neither.
    return json({ day, due: due.value.length, counts }, Object.keys(counts).some(k => !['QUIET', 'FOUND', 'ALREADY_LOOKED', 'BUSY', 'NOT_YOURS', 'INBOX_OFF', 'FIN_PAUSED', 'PROCESSING_PAUSED'].includes(k)) ? 500 : 200);
}
