import 'server-only';
import { z } from 'zod';
import { COMPANY, papersThrough, workingDay } from '../../inbox/company';
import { dayInMalaysia, readInbox } from '../../workspace/inbox';
import { boundedJson, noStoreJson as json } from '../ai/request';
import { processingGate, requireRole } from '../workspace/session';
import { rpc } from '../workspace/store';
import { lookAtMorning, papersDue, type MorningDeps } from './morning';

/** The company inbox for a signed-in person: everyone reads it, asks Fin to look and says what was of no use; an Admin turns it on and off. */
export type InboxDeps = MorningDeps & { now?: () => number };
const STATUS: Record<string, number> = { FORBIDDEN: 403, NOT_FOUND: 404, INVALID_INPUT: 400, INBOX_OFF: 409, ALREADY_LOOKED: 409, BUSY: 409, PROCESSING_PAUSED: 423 };
/** A member whose access ended a moment ago gets the same answer as on every other page. */
const refused = (error: string): Response => error === 'MEMBER_MISMATCH' ? refused('FORBIDDEN') : json({ code: STATUS[error] ? error : 'WORKSPACE_UNAVAILABLE' }, STATUS[error] ?? 503);
const off = () => new Response('Not found', { status: 404 });
const today = (deps: InboxDeps) => dayInMalaysia((deps.now ?? Date.now)());
type Answer = { ok: true; value: unknown } | { ok: false; error: string };
/** Null for rows this version cannot read, which is a refusal and never a crash. */
function viewed(value: unknown, deps: InboxDeps) {
    try { return readInbox(value, today(deps), papersDue(today(deps))); }
    catch { console.error(JSON.stringify({ event: 'INBOX_UNREADABLE' })); return null; }
}
function shown(r: Answer, deps: InboxDeps) { const view = r.ok ? viewed(r.value, deps) : null; return view ? json(view) : refused(r.ok ? 'WORKSPACE_UNAVAILABLE' : r.error); }
const read = (tokenHash: string, deps: InboxDeps) => rpc<unknown>('fingence_workspace_inbox', { p_token_hash: tokenHash }, deps.store, deps.transport);

export async function inbox(request: Request, deps: InboxDeps) {
    if (!deps.store) return off();
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    return 'refusal' in who ? json({ code: who.refusal.code }, who.refusal.status) : shown(await read(who.tokenHash, deps), deps);
}

const body = z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('TURN'), on: z.boolean() }),
    z.strictObject({ action: z.literal('LOOK') }),
    z.strictObject({ action: z.literal('USEFUL'), id: z.uuid(), useful: z.boolean() }),
]);
export async function changeInbox(request: Request, deps: InboxDeps) {
    if (!deps.store) return off();
    const sent = await boundedJson(request, 1_000);
    if ('refusal' in sent) return sent.refusal;
    const b = body.safeParse(sent.body);
    if (!b.success) return refused('INVALID_INPUT');
    const who = await requireRole(request.headers, b.data.action === 'TURN' ? 'ADMIN' : 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    const call = (fn: string, args: object) => rpc<unknown>(fn, { p_token_hash: who.tokenHash, ...args }, deps.store, deps.transport);
    if (b.data.action === 'TURN') return shown(await call('fingence_workspace_set_inbox', { p_on: b.data.on, p_company: COMPANY.id }), deps);
    if (b.data.action === 'USEFUL') return shown(await call('fingence_workspace_thing_useful', { p_id: b.data.id, p_useful: b.data.useful }), deps);
    const gate = await processingGate(request.headers, {}, deps.store, deps.transport);
    if ('refusal' in gate) return json({ code: gate.refusal.code }, gate.refusal.status);
    const looked = await lookAtMorning({ organizationId: who.principal.organization.id, member: who.principal }, today(deps), deps);
    // Someone else was quicker, or took over: their morning is the answer.
    return 'error' in looked && !['ALREADY_LOOKED', 'NOT_YOURS'].includes(looked.error) ? refused(looked.error) : shown(await read(who.tokenHash, deps), deps);
}

/** One paper of a day, to look at. It is worked out again from the date, for a day the inbox has reached. */
export async function paper(request: Request, deps: InboxDeps) {
    if (!deps.store) return off();
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    const url = new URL(request.url), through = url.searchParams.get('through') ?? '', name = url.searchParams.get('name');
    const now = await read(who.tokenHash, deps), view = now.ok ? viewed(now.value, deps) : null;
    if (!view) return refused(now.ok ? 'WORKSPACE_UNAVAILABLE' : now.error);
    const known = view.mornings.some(m => m.through === through && m.papers.includes(name ?? ''));
    const found = known && workingDay(through) === through ? papersThrough(through).find(p => p.name === name) : undefined;
    return found ? new Response(found.text, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="${found.name}"` } }) : refused('NOT_FOUND');
}
