import 'server-only';
import { NotStarted, runAsCaller, runByItself } from '../../ai-calls/index';
import { processDocuments, type DocumentInput } from '../../demo/pipeline';
import { waitsForAReason } from '../../anomalies/explained';
import { interpretationsOf } from '../../document-ingestion/ingest';
import { modelName, shownFinding, type MonthEndReply } from '../../fin/agent-wire';
import { groundingIndex, type GroundingIndex } from '../../grounded-qa/tools';
import { savedRunPayload } from '../../history/saved-run';
import { addDays, COMPANY, papersThrough, workingDay } from '../../inbox/company';
import { newsOf, type News, type Said } from '../../inbox/news';
import { readAnswers } from '../../workspace/answers';
import { explainedItems, recordNames } from '../../workspace/comments';
import type { KeptContent } from '../../workspace/inbox';
import { readTold } from '../../workspace/told';
import { claudeDoes, type ClaudeDeps } from '../ai/claude';
import { contentOf } from '../agent/kept';
import { aboutOf, checkMonthEnd, endOf, notCovered, titleOf } from '../agent/month-end';
import type { AgentEnv } from '../agent/tools';
import { saveRun } from '../history/save';
import type { HistoryDeps } from '../workspace/history';
import { rpc, type Principal } from '../workspace/store';
import { commentsFor } from '../workspace/comments';
import { knownFrom } from '../workspace/told';

/**
 * The morning check: the papers that came in are processed by the same rules as any other, code decides what is new, and only then is an AI
 * model asked, about those few records alone. A day without anything new asks no model. What it finds is kept for the team as a saved run
 * and as a finding, so opening it later pays for nothing again.
 */
export type MorningDeps = HistoryDeps & ClaudeDeps & { /** Tests give other papers. */ papers?: (through: string) => { name: string; text: string }[]; /** When the function that runs this ends. */ until?: number };
/** `member`: whoever clicked, or null when it began by itself. Then the team's pause holds, before the first step and before every AI call. */
export type Whose = { organizationId: string; member: Pick<Principal, 'memberId'> | null };
export type Looked = { status: 'QUIET' | 'FOUND' | 'FAILED' } | { error: string };
/** The last day the papers of a morning hold: the working day before. */
export const papersDue = (day: string) => workingDay(addDays(day, -1));
type Begun = { id: string; startedAt: string; ai: boolean; since: string | null; said: Said[]; told: unknown; answers: unknown };
type Result = { status: 'QUIET' | 'FOUND' | 'FAILED'; reason?: string; papers: string[]; watchSince?: string; stillOpen?: number; more?: number; run?: string | null; settled?: string[]; things?: { kind: News['kind']; key: string; day: string | null; content: KeptContent }[] };
/** Without a morning before, this many days back are news for what the team asked to be told. */
const FIRST_LOOK_DAYS = 7;
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
/** How long the function that runs a check lives (maxDuration of its route). The model gets what is really left of it, and no more than two minutes. */
export const LIFE_MS = 300_000;
const MODEL_MS = 120_000, /** Too little to come to an answer: then code's own words stand. */ SHORTEST_MS = 20_000;
/** Keeping the finding and writing the morning down, with every call to the database as slow as it may be. */
export const CLOSING_MS = 5 * 15_000 + 3 * 1_000;

export async function lookAtMorning(whose: Whose, day: string, deps: MorningDeps): Promise<Looked> {
    const { organizationId, member } = whose, through = papersDue(day), call = <T>(fn: string, args: Record<string, unknown>) => rpc<T>(fn, args, deps.store, deps.transport);
    const begun = await call<Begun>('fingence_workspace_begin_morning', { p_org: organizationId, p_member: member?.memberId ?? null, p_day: day, p_through: through, p_business: COMPANY.id });
    if (!begun.ok) return { error: begun.error };
    const until = deps.until ?? Date.now() + LIFE_MS;
    let names: string[] = [];
    const looked = async (): Promise<Omit<Result, 'papers'>> => {
        const files = (deps.papers ?? papersThrough)(through);
        names = files.map(f => f.name);
        const documents = files.map((f): DocumentInput => ({ name: f.name, bytes: new TextEncoder().encode(f.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' })), context = await processDocuments(documents), index = groundingIndex(context);
        // Figures that did not pass are never news: the morning says that it could not look, and may be tried again.
        if (context.status === 'QUARANTINED' || !context.scope || !context.outputs.reconciliation || !index) return { status: 'FAILED', reason: 'PAPERS_SET_ASIDE' };
        const told = readTold(begun.value.told), comments = await commentsFor({ organizationId }, COMPANY.id, deps), known = knownFrom(told, readAnswers(begun.value.answers), context, comments), explained = explainedItems(context, comments), news = newsOf(context, begun.value.said, told, begun.value.since ?? addDays(through, -FIRST_LOOK_DAYS), explained), same = { stillOpen: news.stillOpen, more: news.more, settled: news.settled, watchSince: news.watchSince };
        if (!news.things.length) return { status: 'QUIET', ...same };
        // Everything code has to say stands before anything is saved or paid for, so a fault from here on loses neither.
        const payments = recordNames(context), things = news.things.map(t => ({ kind: t.kind, key: t.key, day: t.day, content: contentFor(t, index, payments) })), payload = await savedRunPayload(context, documents, { interpretations: interpretationsOf(context.documents) }, new Date().toISOString());
        const saved = await saveRun(organizationId, member?.memberId ?? null, payload, documents, deps), run = 'error' in saved ? null : saved.id;
        const items = things.flatMap(t => t.content.item ?? []), written = items.length && begun.value.ai && claudeDoes('month-end') ? await inWords(whose, index, items, known, explained, run, until, deps) : null;
        return { status: 'FOUND', ...same, run, things: things.map(t => { const w = written?.items.find(i => i.item === t.content.item); return w ? { ...t, content: { ...t.content, sentences: w.sentences, by: written!.by, end: w.end } } : t; }) };
    };
    const result = await looked().catch((error): Omit<Result, 'papers'> => {
        console.error(JSON.stringify({ event: 'MORNING_BROKE_OFF', name: error instanceof Error ? error.name : 'unknown' }));
        return { status: 'FAILED', reason: 'CHECK_BROKE_OFF' };
    });
    // The model was paid for by now, so a store that does not answer at once is asked again before that is lost.
    for (let left = 3; ; left--) {
        const done = await call('fingence_workspace_finish_morning', { p_id: begun.value.id, p_started: begun.value.startedAt, p_result: { papers: names, ...result } satisfies Result });
        if (done.ok) return { status: result.status };
        if (!left || !done.error.startsWith('STORE_')) return { error: done.error };
        await (deps.sleep ?? pause)(1_000);
    }
}

type Checked = Extract<MonthEndReply, { status: 'CHECKED' }>;
/** What stands on the card before any model is asked: which record it is, and what to compare or find. */
function contentFor(t: News, index: GroundingIndex, payments: Map<string, string>): KeptContent {
    if (t.kind === 'WATCH') return { title: t.title, sentences: [[{ text: t.text }]], by: null, end: null, item: null, told: t.told };
    return { title: titleOf(aboutOf(index, t.record), t.record), sentences: [], by: null, end: endOf(index, t.record, []), item: t.item, record: payments.get(t.item) ?? null, reason: waitsForAReason(index.context, t.record.bankRecordId), told: null };
}

/** Claude looks into the new records, by the same rules and checks as the month-end check, or null when it could not. */
async function inWords(whose: Whose, index: GroundingIndex, items: string[], instructions: AgentEnv['instructions'], explained: ReadonlySet<string>, run: string | null, until: number, deps: MorningDeps): Promise<Checked | null> {
    const ms = Math.min(MODEL_MS, until - CLOSING_MS - Date.now());
    if (ms < SHORTEST_MS) return null;
    // Nobody is signed in, so the team's other periods are not at hand.
    const env: AgentEnv = { index, instructions, explained, opened: new Set(), otherRuns: async () => null, openRun: async () => ({ ok: false, status: 409, code: 'NOT_HERE', reason: 'Other periods cannot be opened in the morning check.' }) };
    const started = Date.now(), tools = new Set<string>(), caller = { organizationId: whose.organizationId, memberId: whose.member?.memberId ?? null, jobId: null }, about = { processingId: index.processingId };
    const work = () => checkMonthEnd(env, { client: deps.client, sleep: deps.sleep, only: items, feature: 'fin-morning', limits: { ms }, onStep: names => { for (const n of names) tools.add(n); } });
    const refusal = async () => { const r = await rpc<{ refused: string | null }>('fingence_workspace_fin_may', { p_org: whose.organizationId }, deps.store, deps.transport); return r.ok ? r.value.refused : 'WORKSPACE_UNAVAILABLE'; };
    try {
        const r = await (whose.member ? runAsCaller(caller, work, about) : runByItself(caller, refusal, work, about));
        if (r.status !== 'CHECKED') return null;
        const reply: Checked = { status: 'CHECKED', items: r.items.map(i => ({ item: i.item, title: i.title, ...shownFinding(i.part), end: i.end })), ...notCovered(index, r.items.map(i => i.item), explained), by: modelName(r.run.model ?? ''), switched: r.run.switched, tools: [...tools], lookups: r.lookups, seconds: Math.round((Date.now() - started) / 100) / 10 };
        // Kept like any month-end check, so whoever opens the period finds it done. These papers were never seen before, so nothing is replaced.
        if (run) await rpc('fingence_workspace_save_finding', { p_org: whose.organizationId, p_member: whose.member?.memberId ?? null, p_processing: index.processingId, p_kind: 'MONTH_END', p_content: contentOf(reply, r.run.calls, r.items.flatMap(i => i.part.cited)), p_over: '-infinity' }, deps.store, deps.transport);
        return reply;
    } catch (error) {
        if (!(error instanceof NotStarted)) console.error(JSON.stringify({ event: 'MORNING_WITHOUT_WORDS', name: error instanceof Error ? error.name : 'unknown' }));
        return null;
    }
}
