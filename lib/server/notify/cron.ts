import 'server-only';
import { morningNotice } from '../../notify/words';
import { noStoreJson as json } from '../ai/request';
import { cronRefusal } from '../cron';
import { rpc } from '../workspace/store';
import type { NoticeDeps } from './http';
import { push, pushKey, type Device, type Sent } from './push';

/**
 * The one notification of the day, on working days between 8 and 9 in the morning in Malaysia (vercel.json), two hours after Fin looked. The
 * database says whom to tell and takes note of it in the same step, so a morning goes out once: rather not told than told twice. A day on
 * which nothing new was found sends nothing.
 */
const AT_ONCE = 10;
/** No message begins after this, so the slowest one still ends within the life of the function that sends (maxDuration of its route). */
export const LAST_START_MS = 220_000;
export async function dailyNotices(request: Request, deps: NoticeDeps & { cron: string | undefined; now?: () => number }) {
    if (!deps.store) return new Response('Not found', { status: 404 });
    const now = deps.now ?? Date.now, started = now(), refusal = cronRefusal(request, deps.cron), counts: Partial<Record<Sent | 'LEFT', number>> = {};
    if (refusal) return refusal;
    const key = pushKey(deps.secret);
    if (!key) return json({ code: 'NO_PUSH_KEY' });
    const due = await rpc<(Device & { id: string; count: number })[]>('fingence_workspace_notices_due', {}, deps.store, deps.transport);
    if (!due.ok) return json({ code: 'WORKSPACE_UNAVAILABLE' }, 503);
    const waiting = [...due.value];
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, waiting.length) }, async () => {
        for (let d = waiting.shift(); d; d = waiting.shift()) {
            const came = now() - started > LAST_START_MS ? 'LEFT' : await push(d, morningNotice(d.count), key, { transport: deps.carrier, sleep: deps.sleep });
            counts[came] = (counts[came] ?? 0) + 1;
            if (came === 'GONE') await rpc('fingence_workspace_devices_gone', { p_ids: [d.id] }, deps.store, deps.transport);
        }
    }));
    return json({ devices: due.value.length, counts }, counts.FAILED || counts.LEFT ? 500 : 200);
}
