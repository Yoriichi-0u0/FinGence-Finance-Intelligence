import 'server-only';
import { explainable } from '../../anomalies/explained';
import { needsYou } from '../../demo/attention';
import { withColleagues } from '../../inbox/colleagues';
import { askAgainSchema, commentSchema, readComments, readLatest, recordNames, type Comment } from '../../workspace/comments';
import { itemOf } from '../../workspace/work';
import { aboutOf, titleOf } from '../agent/month-end';
import { savedPeriod } from '../agent/saved-period';
import { boundedJson, noStoreJson as json } from '../ai/request';
import type { HistoryDeps } from './history';
import { requireRole } from './session';
import { rpc } from './store';

/**
 * What the team says about a payment (workspace v22). Everyone reads all of it. The payment is found and named here from the saved run's own
 * documents, never by the browser, and no AI model is asked. `normal` is taken only for a payment that waits for nothing but a reason.
 */
const STATUS: Record<string, number> = { FORBIDDEN: 403, NOT_YOURS: 403, NOT_FOUND: 404, INVALID_INPUT: 400, NOT_NORMAL: 409, TOO_MANY: 429 };
type Reply = { ok: true; value: { comments: unknown } } | { ok: false; error: string };
const refused = (error: string) => json({ code: STATUS[error] ? error : 'WORKSPACE_UNAVAILABLE' }, STATUS[error] ?? 503);
/** With what the made-up people of the inbox company said, which no database holds. */
const shown = (r: Reply, business: string | null, deps: HistoryDeps) => r.ok ? json({ comments: withColleagues(business ?? '', readComments(r.value.comments), (deps.now ?? Date.now)()) }) : refused(r.error);
/** The business that the page shows. It only says whose made-up people join the answer. */
const onPage = (request: Request) => new URL(request.url).searchParams.get('business');
const off = () => new Response('Not found', { status: 404 });

/** Those of one business, or without one the last few of the whole team: real people only. */
export async function listComments(request: Request, deps: HistoryDeps) {
    if (!deps.store) return off();
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport), business = new URL(request.url).searchParams.get('business');
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    if (business === null) { const r = await rpc<{ latest: unknown }>('fingence_workspace_latest_comments', { p_token_hash: who.tokenHash }, deps.store, deps.transport); return r.ok ? json({ latest: readLatest(r.value.latest) }) : refused(r.error); }
    return !business || business.length > 64 ? refused('INVALID_INPUT') : shown(await rpc<{ comments: unknown }>('fingence_workspace_comments', { p_token_hash: who.tokenHash, p_business: business }, deps.store, deps.transport), business, deps);
}

export async function addComment(request: Request, deps: HistoryDeps) {
    if (!deps.store) return off();
    const body = await boundedJson(request, 6_000);
    if ('refusal' in body) return body.refusal;
    const b = commentSchema.safeParse(body.body);
    if (!b.success) return refused('INVALID_INPUT');
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    const period = await savedPeriod(request.headers, b.data.run, deps);
    if (!period.ok) return json({ code: period.code, reason: period.reason }, period.status);
    const c = period.index.context, r = needsYou(c).find(x => itemOf(x) === b.data.item), record = recordNames(c).get(b.data.item);
    if (!r || !record) return refused('NOT_FOUND');
    const flag = c.outputs.anomalyResolution?.items.find(a => a.row.rowId === r.bankRecordId);
    if (b.data.normal && !(flag && explainable(flag))) return refused('NOT_NORMAL');
    return shown(await rpc<{ comments: unknown }>('fingence_workspace_comment', { p_token_hash: who.tokenHash, p_business: c.scope!.businessId, p_record: record, p_title: titleOf(aboutOf(period.index, r), r).slice(0, 300), p_said: b.data.said, p_normal: b.data.normal, p_run: b.data.run }, deps.store, deps.transport), c.scope!.businessId, deps);
}

export async function removeComment(request: Request, deps: HistoryDeps) {
    if (!deps.store) return off();
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport), id = new URL(request.url).searchParams.get('id') ?? '';
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    return !/^[0-9a-f-]{36}$/.test(id) ? refused('INVALID_INPUT') : shown(await rpc<{ comments: unknown }>('fingence_workspace_uncomment', { p_token_hash: who.tokenHash, p_id: id }, deps.store, deps.transport), onPage(request), deps);
}

/** Asks again about a payment that someone called normal. */
export async function askAgain(request: Request, deps: HistoryDeps) {
    if (!deps.store) return off();
    const body = await boundedJson(request, 500);
    if ('refusal' in body) return body.refusal;
    const b = askAgainSchema.safeParse(body.body);
    if (!b.success) return refused('INVALID_INPUT');
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    return shown(await rpc<{ comments: unknown }>('fingence_workspace_ask_again', { p_token_hash: who.tokenHash, p_id: b.data.id }, deps.store, deps.transport), onPage(request), deps);
}

/** The same for Fin's own tasks. Without a reply, Fin works without them. */
export async function commentsFor(who: { tokenHash: string } | { organizationId: string }, business: string, deps: HistoryDeps): Promise<Comment[]> {
    const r = await ('tokenHash' in who ? rpc<{ comments: unknown }>('fingence_workspace_comments', { p_token_hash: who.tokenHash, p_business: business }, deps.store, deps.transport)
        : rpc<{ comments: unknown }>('fingence_workspace_comments_for', { p_org: who.organizationId, p_business: business }, deps.store, deps.transport)).catch(() => null);
    try { return r?.ok ? withColleagues(business, readComments(r.value.comments), (deps.now ?? Date.now)()) : []; } catch { return []; }
}
