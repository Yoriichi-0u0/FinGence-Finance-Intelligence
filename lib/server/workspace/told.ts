import 'server-only';
import { runAsCaller } from '../../ai-calls/index';
import type { ProcessingContext } from '../../demo/pipeline';
import { saidAbout, type TeamAnswer } from '../../fin/asks';
import { needsYou } from '../../demo/attention';
import { namesCounterparty } from '../../poc-anomalies/source';
import { whoDid } from '../../history/team';
import { readTold, tellSchema, TOLD_MAX, type Told } from '../../workspace/told';
import type { StandingInstructions } from '../agent/tools';
import { savedPeriod } from '../agent/saved-period';
import { readSentence } from '../agent/watch';
import { claudeDoes, ClaudeStopped, type ClaudeDeps } from '../ai/claude';
import { boundedJson, noStoreJson as json } from '../ai/request';
import { commentsOn, explainedItems, recordNames, type Comment } from '../../workspace/comments';
import { itemOf } from '../../workspace/work';
import { answersFor } from './answers';
import { commentsFor } from './comments';
import type { HistoryDeps } from './history';
import { aiCaller, processingGate, requireRole } from './session';
import { rpc } from './store';

/**
 * What the team told Fin (workspace v17): one goal, rules that code applies to every period, and notes. Everyone reads all of it. An AI model
 * reads a new sentence once; the database never sees a rule that the server did not check.
 */
export type ToldDeps = HistoryDeps & ClaudeDeps;
const STATUS: Record<string, number> = { FORBIDDEN: 403, NOT_FOUND: 404, INVALID_INPUT: 400, NOT_YOURS: 403, TOO_MANY: 429 };
type Answer = { ok: true; value: { told: unknown } } | { ok: false; error: string };
const refused = (error: string) => json({ code: STATUS[error] ? error : 'WORKSPACE_UNAVAILABLE' }, STATUS[error] ?? 503);
const shown = (r: Answer, more: object = {}) => r.ok ? json({ told: readTold(r.value.told), ...more }) : refused(r.error);
const off = () => new Response('Not found', { status: 404 });

export async function listTold(request: Request, deps: ToldDeps) {
    if (!deps.store) return off();
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    return shown(await rpc<{ told: unknown }>('fingence_workspace_told', { p_token_hash: who.tokenHash }, deps.store, deps.transport), { reads: claudeDoes('assistant') });
}

export async function tell(request: Request, deps: ToldDeps) {
    if (!deps.store) return off();
    const read = await boundedJson(request, 4_000);
    if ('refusal' in read) return read.refusal;
    const b = tellSchema.safeParse(read.body);
    if (!b.success) return json({ code: 'INVALID_INPUT' }, 400);
    const watch = b.data.kind === 'WATCH', who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    let rule: object | null = null;
    if (watch) {
        if (!claudeDoes('assistant')) return off();
        // A full list is said before anything is paid for. The database decides again.
        const had = await rpc<{ told: unknown }>('fingence_workspace_told', { p_token_hash: who.tokenHash }, deps.store, deps.transport);
        if (!had.ok) return refused(had.error);
        if (readTold(had.value.told).filter(t => t.kind !== 'GOAL').length >= TOLD_MAX) return refused('TOO_MANY');
        const gate = await processingGate(request.headers, { ai: true }, deps.store, deps.transport);
        if ('refusal' in gate) return json({ code: gate.refusal.code }, gate.refusal.status);
        const period = await savedPeriod(request.headers, b.data.run!, deps);
        if (!period.ok) return json({ code: period.code, reason: period.reason }, period.status);
        try { rule = (await runAsCaller(aiCaller(gate.principal), () => readSentence(b.data.said, period.index.context, deps))).rule; }
        // Nothing is kept: the person can send the sentence again.
        catch (error) { if (error instanceof ClaudeStopped) return json({ code: 'NOT_READ' }, 503); throw error; }
    }
    return shown(await rpc<{ told: unknown }>('fingence_workspace_tell', { p_token_hash: who.tokenHash, p_kind: watch ? rule ? 'RULE' : 'NOTE' : 'GOAL', p_said: b.data.said, p_rule: rule }, deps.store, deps.transport));
}

export async function untell(request: Request, deps: ToldDeps) {
    if (!deps.store) return off();
    const who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport), id = new URL(request.url).searchParams.get('id') ?? '';
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    if (!/^[0-9a-f-]{36}$/.test(id)) return json({ code: 'INVALID_INPUT' }, 400);
    return shown(await rpc<{ told: unknown }>('fingence_workspace_untell', { p_token_hash: who.tokenHash, p_id: id }, deps.store, deps.transport));
}

/** The day it was in Malaysia, where the team works. */
const dayOf = (at: string) => new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kuching' });
/** What the team told Fin, answered and wrote beside a payment, for Fin's own tasks. When it cannot be read, Fin works without it. */
export async function teamKnows(headers: Headers, deps: HistoryDeps, context: ProcessingContext): Promise<{ instructions: StandingInstructions | null; comments: Comment[]; explained: ReadonlySet<string> }> {
    const who = await requireRole(headers, 'FINANCE', deps.store, deps.transport), business = context.scope?.businessId;
    if ('refusal' in who || !deps.store) return { instructions: null, comments: [], explained: new Set() };
    const [r, said, comments] = await Promise.all([rpc<{ told: unknown }>('fingence_workspace_told', { p_token_hash: who.tokenHash }, deps.store, deps.transport).catch(() => null), business ? answersFor(who.tokenHash, business, deps) : [], business ? commentsFor(who, business, deps) : []]);
    let told: Told[]; try { told = r?.ok ? readTold(r.value.told) : []; } catch { told = []; }
    return { instructions: knownFrom(told, said, context, comments), comments, explained: explainedItems(context, comments) };
}
export const instructionsFor = async (headers: Headers, deps: HistoryDeps, context: ProcessingContext) => (await teamKnows(headers, deps, context)).instructions;
/** The newest of a payment that Fin is given, and of all payments together: more says no more. */
const COMMENTS_EACH = 3, COMMENTS_ALL = 30, /** Of the made-up people, who come after everybody. */ COLLEAGUES_ALL = 20, /** What team_answers can be asked about. */ NAME_MAX = 200;
/** The same from what was read already, for work that has no session. What the team answered about anyone in this period, the open items first. */
export function knownFrom(told: Told[], said: TeamAnswer[], context: ProcessingContext, comments: Comment[] = []): StandingInstructions | null {
    const open = new Set(needsYou(context).map(n => n.bankRecordId)), about = new Map<string, StandingInstructions['answers'][number]>(), rows = said.length || comments.length ? [...context.outputs.bankRows].sort((a, b) => Number(open.has(b.rowId)) - Number(open.has(a.rowId))) : [];
    for (const r of rows) for (const t of saidAbout(r, said))
        if (!about.has(t.id)) about.set(t.id, { about: t.subject.startsWith('payee:') ? r.counterparty.trim() : t.subject.slice('words:'.length), question: t.question, answer: t.answer, by: whoDid({ by: t.by, mine: false }), on: dayOf(t.at) });
    const names = comments.length ? recordNames(context) : null;
    // By the payee's name where the bank gives one; an entry that only the books have, or a payment without a payee, goes by its own words.
    const records = names ? [...rows.map(r => ({ item: itemOf({ bankRecordId: r.rowId, ledgerRecordIds: [] }), payee: namesCounterparty(r) ? r.counterparty.trim() : null })), ...(context.outputs.reconciliation?.rows.ledger ?? []).map(l => ({ item: itemOf({ bankRecordId: null, ledgerRecordIds: [l.recordId] }), payee: null }))] : [];
    // The people of the made-up company come after, with room of their own, so they never take any from what a person said.
    if (names) for (const [list, most] of [[comments.filter(x => !x.madeUp), COMMENTS_ALL], [comments.filter(x => x.madeUp), COLLEAGUES_ALL]] as const) {
        let left = most;
        for (const { item, payee } of records) {
            if (left <= 0 || !list.length) break;
            const said = commentsOn(list, names.get(item)).slice(-Math.min(COMMENTS_EACH, left)); left -= said.length;
            for (const x of said) about.set(x.id, { about: payee ?? x.title.slice(0, NAME_MAX), question: `A comment on ${x.title}`, answer: x.said, by: whoDid({ by: x.by, mine: false }), on: dayOf(x.at), ...(x.madeUp ? { madeUp: true as const } : {}) });
        }
    }
    return told.length || about.size ? { goal: told.find(t => t.kind === 'GOAL')?.said ?? null, instructions: told.filter(t => t.kind !== 'GOAL').map(t => t.said), answers: [...about.values()] } : null;
}
