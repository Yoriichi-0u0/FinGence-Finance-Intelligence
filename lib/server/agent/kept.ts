import 'server-only';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { withExplained } from '../../anomalies/explained';
import { countedBefore } from '../../fin/tools';
import { formatValue, type Fact } from '../../grounded-qa/facts';
import { groundingIndex, type GroundingIndex } from '../../grounded-qa/tools';
import { explainedIn, type Comment } from '../../workspace/comments';
import type { Call } from './loop';
import { claudeDoes } from '../ai/claude';
import { noStoreJson as json } from '../ai/request';
import type { HistoryDeps } from '../workspace/history';
import { requireRole } from '../workspace/session';
import { rpc } from '../workspace/store';
import { teamKnows } from '../workspace/told';
import { endsAgain } from './month-end';
import { leftToTheCheck } from './review';
import { savedPeriod } from './saved-period';
import { agentEnv, runAgentTool, type AgentEnv } from './tools';

/**
 * What Fin found in a run, remembered for the team (fin_findings, workspace v14). It is kept with the lookups behind it and
 * a fingerprint of the facts each one gave. Before it is shown again, the period is rebuilt from its documents and the same
 * lookups run once more: if any fact differs, the finding is not shown. No model is asked, so this costs nothing.
 */
export type KeptKind = 'REVIEW' | 'MONTH_END';
/** Raise it when the checks on an answer's words become stricter: what passed the older ones is then not shown again. */
const VERSION = 'fingence-kept-v2';
/** These look at the team's other runs, or at what the team told Fin, which change at any time. They count only when cited. */
const OTHER_RUNS = new Set(['saved_runs', 'saved_run_summary', 'standing_instructions', 'team_answers']);
const contentSchema = z.object({
    version: z.literal(VERSION), reply: z.record(z.string(), z.unknown()), cited: z.array(z.string()),
    calls: z.array(z.object({ name: z.string(), arguments: z.unknown(), facts: z.number().int().min(0).max(500), sum: z.string(), /** Each fact by itself, where others may join it later. */ each: z.array(z.string()).optional() })).max(200),
});
/** Everything a reader or a check can see of the facts, in a fixed order: labels, values and the records they come from. */
const sumOf = (facts: Fact[]) => createHash('sha256').update(JSON.stringify(facts.map(f => [f.id, f.label, f.primary, Object.entries(f.fields).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)]), f.sources.map(s => [s.kind, s.id])]))).digest('hex');

/**
 * Until 31 December 2026 these sentences sent a person to a technical team, a role that is gone. The facts are the same, so a finding from
 * before is compared in the old words and stays the team's, and nobody pays for it twice. One that says the old words itself is not shown.
 */
const OLD_WORDS = /technical (?:team|review)/i, SINCE: [now: RegExp, then: string][] = [
    [/^(FinGence could not explain .+ here\.) Compare it with the original papers and correct your books\.$/, '$1 It has been flagged for your technical team.'],
    [/( but did not\.) Compare it with the original papers and correct your books\.$/, '$1 FinGence has flagged it for your technical team.'],
    [/( may be the other side of it\.) Correct (?:that line|those lines) in the original file and upload it again on Documents\.$/, '$1 FinGence has flagged it for your technical team.'],
    [/^(Flagged.*); (?:the bank record contradicts itself|its other marks are open) as well$/, '$1; also open for technical review'],
];
export const asItWasPut = (text: string) => SINCE.reduce((t, [now, then]) => t.replace(now, then), text);
const asBefore = (facts: Fact[]): Fact[] => facts.map(f => ({ ...f, fields: Object.fromEntries(Object.entries(f.fields).map(([k, v]) => [k, v.kind === 'TEXT' ? { ...v, text: asItWasPut(v.text) } : v])) }));
/** One fact by what it says, whatever number it has. */
const alone = (f: Fact) => sumOf([{ ...f, id: '' }]);
const TEAM_ANSWERS = 'team_answers', /* Only a fact counted the old way has it. */ COUNTED = 'matched';

type KeptContent = z.infer<typeof contentSchema>;
/** `before`: a kept finding that this one goes on from. Its lookups come first, as they did when the facts were numbered. */
export const contentOf = (reply: object, calls: Call[], cited: string[], before?: KeptContent) => ({ version: VERSION, reply, cited: [...new Set([...(before?.cited ?? []), ...cited])], calls: [...(before?.calls ?? []), ...calls.map(c => ({ name: c.name, arguments: c.arguments, facts: c.facts.length, sum: sumOf(c.facts), ...(c.name === TEAM_ANSWERS ? { each: c.facts.map(alone) } : {}) }))] });

/** A place that keeps its number and says nothing. */
const gone = (id: string): Fact => ({ id, label: '', primary: 'none', fields: {}, sources: [], query: -1 });
/** Whether a reply prints a figure that a page now gives otherwise, or works one out of facts that hold such a figure: it would contradict the page beside it. */
function printsOld(reply: unknown, then: Map<string, Fact>, now: Fact[]): boolean {
    if (Array.isArray(reply)) return reply.some(x => printsOld(x, then, now));
    if (!reply || typeof reply !== 'object') return false;
    const { ref } = reply as { ref?: unknown };
    if (typeof ref === 'string') {
        const [id, field] = ref.split('.'), old = then.get(id), same = now.find(f => f.id === id), show = (f: Fact) => { const v = f.fields[field ?? f.primary]; return v && formatValue(v); };
        if (/^D\d$/.test(id) ? [...then.values()].some(f => COUNTED in f.fields) : old && same && show(old) !== show(same)) return true;
    }
    return Object.values(reply).some(x => printsOld(x, then, now));
}
/** The kept reply and the facts behind it, or null when one of them is no longer exactly what it was. */
export async function recheck(env: AgentEnv, content: unknown): Promise<{ reply: Record<string, unknown>; facts: Fact[] } | null> {
    const kept = contentSchema.safeParse(content);
    if (!kept.success || OLD_WORDS.test(JSON.stringify(kept.data.reply))) return null;
    const ledger: Fact[] = [], cited = new Set(kept.data.cited), then = new Map<string, Fact>();
    for (const call of kept.data.calls) {
        const r = await runAgentTool(env, { name: call.name, arguments: call.arguments }, ledger), facts = r.ok ? r.facts : [], first = ledger.length;
        if (facts.length === call.facts && sumOf(facts) === call.sum) { ledger.push(...facts); continue; }
        const before = asBefore(countedBefore(env.index, call, facts));
        if (facts.length === call.facts && sumOf(before) === call.sum) { ledger.push(...facts); for (const f of before) then.set(f.id, f); continue; }
        const ids = Array.from({ length: call.facts }, (_, n) => `F${first + n + 1}`);
        // People go on writing about a payee. What was relied on still stands as long as it is among what they say now, word for word.
        if (call.each && ids.every((id, n) => !cited.has(id) || facts.some(f => alone(f) === call.each![n]))) {
            ledger.push(...ids.map((id, n): Fact => { const same = facts.find(f => alone(f) === call.each![n]); return same ? { ...same, id } : gone(id); }));
            continue;
        }
        if (!OTHER_RUNS.has(call.name) || ids.some(id => cited.has(id))) return null;
        // Nobody relied on these, so empty places keep the numbers of the facts after them.
        ledger.push(...ids.map(gone));
    }
    if (printsOld(kept.data.reply, then, ledger)) return null;
    return [...cited].every(id => ledger.some(f => f.id === id)) ? { reply: kept.data.reply, facts: ledger } : null;
}

type Found = { content: unknown; at: string; by: string | null };
const found = (tokenHash: string, run: string, kind: KeptKind, deps: HistoryDeps) => rpc<Found>('fingence_workspace_finding', { p_token_hash: tokenHash, p_run: run, p_kind: kind }, deps.store, deps.transport);
/** The kept reply as it may be shown now, with the facts behind it, or null when it no longer holds. */
async function holds(env: AgentEnv, kind: KeptKind, content: unknown): Promise<{ reply: Record<string, unknown>; facts: Fact[] } | null> {
    const same = await recheck(env, content), apart = kind === 'REVIEW' ? leftToTheCheck(env.index, claudeDoes('month-end')) : null;
    // A review from before the month-end check took over the open items would say them twice.
    if (same && apart && contentSchema.parse(content).cited.some(id => same.facts.some(f => f.id === id && apart(f)))) return null;
    const reply = same && (kind === 'MONTH_END' ? endsAgain(env.index, same.reply, same.facts, env.explained) : same.reply);
    return same && reply ? { reply, facts: same.facts } : null;
}
/** What the team has for this run, when it still holds: the reply as it may be shown now, the facts behind it, and what was stored. */
export async function keptBefore(env: AgentEnv, headers: Headers, run: string, kind: KeptKind, deps: HistoryDeps): Promise<{ reply: Record<string, unknown>; facts: Fact[]; content: KeptContent } | null> {
    const who = await requireRole(headers, 'FINANCE', deps.store, deps.transport), had = 'refusal' in who ? null : await found(who.tokenHash, run, kind, deps);
    const now = had?.ok ? await holds(env, kind, had.value.content) : null;
    return now && had?.ok ? { ...now, content: contentSchema.parse(had.value.content) } : null;
}
/** How much a reply leaves out: items not gone through, or a finding that did not pass. */
const leftOut = (reply: object) => { const r = reply as { left?: unknown; partial?: unknown }; return typeof r.left === 'number' ? r.left : r.partial === true ? 1 : 0; };

/** The reply waits for this step, so a store that does not answer may not use up the time the route has left. */
const KEEP_MS = 10_000;
/**
 * Keeps a finding for the team. An incomplete one never replaces a fuller one that still holds. One that cannot be kept, or
 * not in time, is still shown to the person who asked for it.
 */
export async function keep(env: AgentEnv, headers: Headers, deps: HistoryDeps & { keepMs?: number }, of: { run: string; organizationId: string; memberId: string }, kind: KeptKind, reply: object, calls: Call[], cited: string[], before?: KeptContent): Promise<void> {
    // Only a code, never what was found: without it, nobody would know that the team pays for the same run twice.
    const notKept = (reason: string) => console.error(JSON.stringify({ event: 'FIN_FINDING_NOT_KEPT', kind, reason }));
    /** For an incomplete one: the finding it may replace, by its time, so that one a teammate keeps in the meantime stays. */
    let over: string | null = null, timer: ReturnType<typeof setTimeout> | undefined, late = false;
    const save = async () => {
        if (leftOut(reply) > 0) {
            const who = await requireRole(headers, 'FINANCE', deps.store, deps.transport), had = 'refusal' in who ? null : await found(who.tokenHash, of.run, kind, deps);
            const fuller = had?.ok ? await holds(env, kind, had.value.content) : null;
            if (fuller && leftOut(fuller.reply) < leftOut(reply)) return;
            over = had?.ok ? had.value.at : '-infinity';
        }
        const saved = await rpc<{ kept?: boolean }>('fingence_workspace_save_finding', { p_org: of.organizationId, p_member: of.memberId, p_processing: env.index.processingId, p_kind: kind, p_content: contentOf(reply, calls, cited, before), p_over: over }, deps.store, deps.transport);
        if (late) return;
        if (!saved.ok) notKept(saved.error); else if (saved.value.kept === false) notKept('NEWER_KEPT');
    };
    const slow = new Promise<void>(resolve => { timer = setTimeout(() => { late = true; notKept('SLOW'); resolve(); }, deps.keepMs ?? KEEP_MS); });
    await Promise.race([save().catch(() => { if (!late) notKept('FAILED'); }), slow]);
    clearTimeout(timer);
}

/** The period as the pages show it: what the team explained is open no more. */
export function asShown<P extends { index: GroundingIndex }>(period: P, comments: Comment[]): P {
    const base = period.index.context, context = withExplained(base, explainedIn(base, comments));
    return context === base ? period : { ...period, index: groundingIndex(context) ?? period.index };
}
/** What was kept for a saved run, checked again now. Anyone in the team may read it, with AI turned off too. */
export async function keptReply(request: Request, run: string, kind: KeptKind, deps: HistoryDeps): Promise<Response> {
    /** `stale`: something was kept, but a fact behind it is no longer the same, so a copy in a browser must go too. */
    const nothing = (stale = false) => json({ kept: null, ...(stale ? { stale } : {}) }), who = await requireRole(request.headers, 'FINANCE', deps.store, deps.transport);
    if ('refusal' in who) return json({ code: who.refusal.code }, who.refusal.status);
    if (!z.uuid().safeParse(run).success) return nothing();
    const had = await found(who.tokenHash, run, kind, deps);
    if (!had.ok) return nothing();
    const period = await savedPeriod(request.headers, run, deps);
    if (!period.ok) return nothing();
    const known = await teamKnows(request.headers, deps, period.index.context), now = await holds(agentEnv(kind === 'REVIEW' ? asShown(period, known.comments) : period, request.headers, deps, known.instructions, known.explained), kind, had.value.content);
    return now ? json({ kept: { reply: now.reply, at: had.value.at, by: had.value.by, mine: had.value.by === who.principal.email } }) : nothing(true);
}
