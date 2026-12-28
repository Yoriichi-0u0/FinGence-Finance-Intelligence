import 'server-only';
import { z } from 'zod';
import { WORK_DAYS, type FinWork } from '../../workspace/fin-work';
import { boundedJson, noStoreJson as json } from '../ai/request';
import { requireRole } from './session';
import { rpc, type Store } from './store';

/** What Fin did, and the switch that stops what it does by itself (workspace v19). Every member reads and pauses; the database decides who may let it go on. */
export type FinWorkDeps = { store: Store | null; transport: typeof fetch };
const STATUS: Record<string, number> = { FORBIDDEN: 403, NOT_YOURS: 403, INVALID_INPUT: 400 };
const refused = (error: string) => json({ code: STATUS[error] ? error : 'WORKSPACE_UNAVAILABLE' }, STATUS[error] ?? 503);
const off = () => new Response('Not found', { status: 404 });

export async function finWork(request: Request, deps: FinWorkDeps) {
    if (!deps.store) return off();
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    const r = await rpc<FinWork>('fingence_workspace_fin_work', { p_token_hash: who.tokenHash, p_since: new Date(Date.now() - WORK_DAYS * 86_400_000).toISOString() }, deps.store, deps.transport);
    return r.ok ? json(r.value) : refused(r.error);
}

const body = z.strictObject({ paused: z.boolean() });
export async function changeFinPause(request: Request, deps: FinWorkDeps) {
    if (!deps.store) return off();
    const read = await boundedJson(request, 1_000);
    if ('refusal' in read) return read.refusal;
    const parsed = body.safeParse(read.body);
    if (!parsed.success) return json({ code: 'INVALID_INPUT' }, 400);
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    const r = await rpc<{ paused: boolean }>('fingence_workspace_pause_fin', { p_token_hash: who.tokenHash, p_paused: parsed.data.paused }, deps.store, deps.transport);
    return r.ok ? json(r.value) : refused(r.error);
}
