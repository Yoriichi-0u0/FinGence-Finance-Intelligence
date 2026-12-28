import 'server-only';
import { askOf } from '../../fin/asks';
import { answerSchema, changeSchema, readAnswers } from '../../workspace/answers';
import { savedPeriod } from '../agent/saved-period';
import { boundedJson, noStoreJson as json } from '../ai/request';
import type { HistoryDeps } from './history';
import { requireRole } from './session';
import { rpc } from './store';

/**
 * What Fin asked the team, and the answers (workspace v18). Everyone reads them. The question is worded here from the saved run's own
 * documents, never by the browser, and no AI model is asked. An answer is kept beside the records: nothing is settled or changed by it.
 */
const STATUS: Record<string, number> = { FORBIDDEN: 403, NOT_YOURS: 403, NOT_FOUND: 404, INVALID_INPUT: 400, ALREADY_ANSWERED: 409, TOO_MANY: 429 };
type Reply = { ok: true; value: { answers: unknown } } | { ok: false; error: string };
const refused = (error: string) => json({ code: STATUS[error] ? error : 'WORKSPACE_UNAVAILABLE' }, STATUS[error] ?? 503);
const shown = (r: Reply) => r.ok ? json({ answers: readAnswers(r.value.answers) }) : refused(r.error);
const off = () => new Response('Not found', { status: 404 });
const read = (tokenHash: string, business: string, deps: HistoryDeps) => rpc<{ answers: unknown }>('fingence_workspace_answers', { p_token_hash: tokenHash, p_business: business }, deps.store, deps.transport);

export async function listAnswers(request: Request, deps: HistoryDeps) {
    if (!deps.store) return off();
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport), business = new URL(request.url).searchParams.get('business') ?? '';
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    return !business || business.length > 64 ? refused('INVALID_INPUT') : shown(await read(who.tokenHash, business, deps));
}

/** Answers one question about a saved run, or skips it. */
export async function giveAnswer(request: Request, deps: HistoryDeps) {
    if (!deps.store) return off();
    const body = await boundedJson(request, 4_000);
    if ('refusal' in body) return body.refusal;
    const b = answerSchema.safeParse(body.body);
    if (!b.success) return refused('INVALID_INPUT');
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    const period = await savedPeriod(request.headers, b.data.run, deps);
    if (!period.ok) return json({ code: period.code, reason: period.reason }, period.status);
    const ask = askOf(period.index.context, b.data.key);
    if (!ask) return refused('NOT_FOUND');
    return shown(await rpc<{ answers: unknown }>('fingence_workspace_answer', { p_token_hash: who.tokenHash, p_business: period.index.context.scope!.businessId, p_kind: ask.kind, p_direction: ask.direction, p_subject: ask.subject, p_question: ask.question, p_answer: b.data.answer }, deps.store, deps.transport));
}

/** Changes an answer, or takes its words away. The question is not asked again. */
export async function changeAnswer(request: Request, deps: HistoryDeps) {
    if (!deps.store) return off();
    const body = await boundedJson(request, 4_000);
    if ('refusal' in body) return body.refusal;
    const b = changeSchema.safeParse(body.body);
    if (!b.success) return refused('INVALID_INPUT');
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    return shown(await rpc<{ answers: unknown }>('fingence_workspace_change_answer', { p_token_hash: who.tokenHash, p_id: b.data.id, p_answer: b.data.answer }, deps.store, deps.transport));
}

/** The same for Fin's own tasks. Without a reply, Fin works without them. */
export async function answersFor(tokenHash: string, business: string, deps: HistoryDeps) {
    const r = await read(tokenHash, business, deps).catch(() => null);
    try { return r?.ok ? readAnswers(r.value.answers) : []; } catch { return []; }
}
