import 'server-only';
import { z } from 'zod';
import { TEST_NOTICE } from '../../notify/words';
import { boundedJson, noStoreJson as json } from '../ai/request';
import { requireRole } from '../workspace/session';
import { rpc, type Store } from '../workspace/store';
import { knownService, push, pushKey, type Device } from './push';

/** Notifications on the device someone is signed in on: turning them on and off, and a test. Every one of these is about that one device. */
export type NoticeDeps = { store: Store | null; transport: typeof fetch; /** What reaches the push services, apart from the database. */ carrier?: typeof fetch; sleep?: (ms: number) => Promise<void>; secret?: string };
const STATUS: Record<string, number> = { FORBIDDEN: 403, NOT_FOUND: 404, INVALID_INPUT: 400, TOO_SOON: 429, NOT_SENT: 502 };
const refused = (error: string) => json({ code: STATUS[error] ? error : 'WORKSPACE_UNAVAILABLE' }, STATUS[error] ?? 503);
const endpoint = z.string().max(1_000).refine(knownService);
const body = z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('ON'), endpoint, p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/) }),
    z.strictObject({ action: z.enum(['HERE', 'OFF', 'TEST']), endpoint }),
]);
const FUNCTION = { ON: 'fingence_workspace_device_on', HERE: 'fingence_workspace_device_here', OFF: 'fingence_workspace_device_off' } as const;

/** The public half of the signing key, which a browser needs to turn notifications on; null where FinGence sends none. */
export async function noticeKey(request: Request, deps: NoticeDeps) {
    if (!deps.store) return new Response('Not found', { status: 404 });
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    return 'refusal' in who ? json({ code: who.refusal.code }, who.refusal.status) : json({ key: pushKey(deps.secret)?.publicKey ?? null });
}

export async function changeDevice(request: Request, deps: NoticeDeps) {
    if (!deps.store) return new Response('Not found', { status: 404 });
    const sent = await boundedJson(request, 2_000);
    if ('refusal' in sent) return sent.refusal;
    const b = body.safeParse(sent.body), key = pushKey(deps.secret);
    if (!b.success) return refused('INVALID_INPUT');
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    // Without a signing key nothing can be sent, so nothing is turned on either. Turning off always works.
    if (!key && (b.data.action === 'ON' || b.data.action === 'TEST')) return refused('NOT_FOUND');
    const call = <T>(fn: string, args: object) => rpc<T>(fn, { p_token_hash: who.tokenHash, p_endpoint: b.data.endpoint, ...args }, deps.store, deps.transport);
    if (b.data.action !== 'TEST') {
        const r = await call<{ on: boolean; others: number }>(FUNCTION[b.data.action], b.data.action === 'ON' ? { p_p256dh: b.data.p256dh, p_auth: b.data.auth } : {});
        return r.ok ? json(r.value) : refused(r.error);
    }
    const device = await call<Device & { id: string }>('fingence_workspace_device_test', {});
    if (!device.ok) return refused(device.error);
    const came = await push(device.value, TEST_NOTICE, key!, { transport: deps.carrier, sleep: deps.sleep });
    if (came === 'GONE') { await rpc('fingence_workspace_devices_gone', { p_ids: [device.value.id] }, deps.store, deps.transport); return refused('NOT_FOUND'); }
    return came === 'SENT' ? json({ sent: true }) : refused('NOT_SENT');
}
