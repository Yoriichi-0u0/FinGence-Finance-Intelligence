import 'server-only';
import { z } from 'zod';
import { workItemSchema, workActionSchema, type Work } from '../../workspace/work';
import { boundedJson, noStoreJson as json } from '../ai/request';
import { requireRole } from './session';
import { rpc, type Store } from './store';

/**
 * Who in the team is handling which open item (workspace v14). Every member reads all of it; the database decides who may
 * take, finish, give back or reopen an item, so two people never hold the same one. It changes no figure.
 */
export type WorkDeps = { store: Store | null; transport: typeof fetch };
const body = z.strictObject({ processingId: z.string().regex(/^[0-9a-f]{8,64}$/), item: workItemSchema, action: workActionSchema, note: z.string().trim().min(1).max(300).optional() })
    .refine(b => b.action !== 'DONE' || !!b.note);
const STATUS: Record<string, number> = { FORBIDDEN: 403, NOT_FOUND: 404, INVALID_INPUT: 400, HELD_BY_ANOTHER: 409, ALREADY_DONE: 409, NOT_DONE: 409, TOO_MANY_ITEMS: 429 };
const answer = (result: { ok: true; value: { work: Work[] } } | { ok: false; error: string }) => result.ok ? json(result.value) : json({ code: STATUS[result.error] ? result.error : 'WORKSPACE_UNAVAILABLE' }, STATUS[result.error] ?? 503);

export async function listWork(request: Request, deps: WorkDeps) {
    if (!deps.store) return new Response('Not found', { status: 404 });
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    return answer(await rpc<{ work: Work[] }>('fingence_workspace_work', { p_token_hash: who.tokenHash }, deps.store, deps.transport));
}
export async function changeWork(request: Request, deps: WorkDeps) {
    if (!deps.store) return new Response('Not found', { status: 404 });
    const read = await boundedJson(request, 4_000);
    if ('refusal' in read) return read.refusal;
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    const b = body.safeParse(read.body);
    if (!b.success) return json({ code: 'INVALID_INPUT' }, 400);
    const { processingId, item, action, note } = b.data;
    return answer(await rpc<{ work: Work[] }>('fingence_workspace_change_work', { p_token_hash: who.tokenHash, p_processing: processingId, p_item: item, p_action: action, p_note: note ?? null }, deps.store, deps.transport));
}
