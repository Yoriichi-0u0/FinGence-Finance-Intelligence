import 'server-only';
import { z } from 'zod';
import { FIN_TOOLS, misfit, numbered, runFinTool, ToolError, type Draft, type Ran, type ToolResult } from '../../fin/tools';
import { count, formatValue, text, type Fact } from '../../grounded-qa/facts';
import type { GroundingIndex } from '../../grounded-qa/tools';
import { comparableName } from '../../poc-anomalies/source';
import type { ClaudeTool } from '../ai/claude';
import { verifyUnexplainedPair, websiteReviewCandidateScope } from '../reconciliation/website-gpt-policy';
import { teamSavedRuns, type HistoryDeps, type TeamSavedRun } from '../workspace/history';
import { savedPeriod, type SavedPeriod } from './saved-period';

/**
 * Every tool Claude may use: the read-only tools over the open period (lib/fin/tools.ts), and five that need the server.
 * None changes anything, so an instruction hidden in a document has nothing to trigger. Database reads are named functions,
 * never a query from the model, and the person comes from their session, never from an argument.
 */
/** What a teammate answered when Fin asked about a payment (lib/fin/asks.ts): `about` is the payee, or the bank's words when it names none. */
export type TeamWord = { about: string; question: string; answer: string; by: string; on: string; /** Said by one of the made-up company's people (lib/inbox/colleagues.ts). */ madeUp?: true };
/** What the team told Fin (lib/server/workspace/told.ts). */
export type StandingInstructions = { goal: string | null; instructions: string[]; answers: TeamWord[] };
/** One task's view of the world: the open period, and what else the signed-in person may read. */
export type AgentEnv = {
    index: GroundingIndex;
    otherRuns: () => Promise<TeamSavedRun[] | null>;
    openRun: (id: string) => Promise<SavedPeriod>;
    instructions: StandingInstructions | null;
    /** Open records that someone in the team explained, by the names of their items. A task that goes through what is open leaves them out. */
    explained?: ReadonlySet<string>;
    /** Saved periods opened in this task. */
    opened: Set<string>;
};
export const MAX_OPENED = 2;
export function agentEnv(period: Extract<SavedPeriod, { ok: true }>, headers: Headers, deps: HistoryDeps, instructions: StandingInstructions | null = null, explained?: ReadonlySet<string>): AgentEnv {
    return {
        index: period.index, instructions, explained, opened: new Set(),
        otherRuns: async () => (await teamSavedRuns(headers, deps))?.filter(r => r.id !== period.id && r.processingId !== period.index.processingId && r.status !== 'QUARANTINED') ?? null,
        openRun: id => savedPeriod(headers, id, deps),
    };
}

async function others(env: AgentEnv) {
    const runs = await env.otherRuns();
    if (!runs) throw new ToolError('The saved runs cannot be read right now.');
    return runs;
}
async function savedRuns(env: AgentEnv): Promise<Ran> {
    const runs = await others(env);
    if (!runs.length) return { drafts: [{ label: 'Other saved periods', primary: 'status', fields: { status: text('There are no other saved periods.') }, sources: [] }], total: 1 };
    return {
        drafts: runs.map((r): Draft => ({
            label: 'A saved period', primary: 'period',
            fields: { id: text(r.id), name: text(r.businessName ?? 'not stated'), period: r.period ? { kind: 'PERIOD', ym: r.period } : text('not stated'), currency: text(r.currency ?? 'not stated'), processed: { kind: 'DATE', iso: r.at.slice(0, 10) }, canBeOpened: text(r.filesKept ? 'yes' : 'no, it was saved without its documents') },
            sources: [],
        })),
        total: runs.length,
    };
}
/** The main figures of another period, by the same tools that read the open one. */
async function savedRunSummary(env: AgentEnv, args: { id: string }): Promise<Ran> {
    if (!(await others(env)).some(r => r.id === args.id)) throw new ToolError(`No saved period ${args.id}. Use saved_runs for the list.`);
    if (!env.opened.has(args.id) && env.opened.size >= MAX_OPENED) throw new ToolError('Only two other periods can be opened in one task.');
    env.opened.add(args.id);
    const opened = await env.openRun(args.id);
    if (!opened.ok) throw new ToolError(opened.reason);
    const { index } = opened, when: Draft['fields'][string] = { kind: 'PERIOD', ym: index.scope.period }, period = formatValue(when);
    const first = (name: string, args: object): Draft[] => { const r = runFinTool(index, { name, arguments: args }, []); return r.ok ? r.facts.slice(0, 1).map(({ label, primary, fields, sources }) => ({ label: `Saved period ${period}: ${label}`.slice(0, 300), primary, fields: { ...fields, savedPeriod: when }, sources })) : []; };
    const drafts = [...first('cash_summary', {}), ...first('categories', { limit: 1 }), ...first('reconciliation', { status: 'ALL_EXCEPTIONS' }), ...first('exceptions', {}), ...first('anomalies', { severity: 'ANY' }), ...first('confidence', {})];
    return { drafts, total: drafts.length };
}

/** Why a pair fails, in words. Checks that only guard against a broken record share the last line. */
const FAILED: [string[], string][] = [
    [['equalSignedCents', 'sameDirection'], 'the amounts differ'], [['sameCurrency'], 'the currencies differ'], [['dateWithinSevenDays'], 'the dates are more than two days apart'],
    [['referenceAgreement', 'authoritativeReferences'], 'the references do not agree'], [['uniqueFinancialPartner'], 'another record fits just as well'],
    [['finalUnexplained', 'bankEligibility', 'ledgerEligibility', 'authoritativeRecordIds', 'pairTopology', 'uniqueAssignment'], 'this run already explains one of them another way'],
];
/** Whether the rules already put these two together, by reference or by amount. Such a pair would fail the test for a new match. */
function alreadyTogether(context: GroundingIndex['context'], bankId: string, ledgerId: string) {
    const { reconciliation, resolution } = context.outputs;
    return !!reconciliation?.results.some(r => (r.status === 'MATCH_EXACT' || r.status === 'MATCH_DATE_SHIFT') && r.bankRecordId === bankId && r.ledgerRecordIds.includes(ledgerId))
        || !!resolution?.periods.some(p => p.items.some(i => i.resolution === 'MATCHED_BY_AMOUNT' && i.bankRecordId === bankId && i.ledgerRecordIds.includes(ledgerId)));
}
function checkMatch(env: AgentEnv, args: { bankRecordId: string; ledgerRecordId: string }): Ran {
    const { context } = env.index, scope = websiteReviewCandidateScope(context);
    if (!scope) throw new ToolError('Pairs cannot be tested in this run: it has no reconciliation that passed all its checks.');
    const bank = scope.bankAll.find(r => r.recordId === args.bankRecordId), ledger = scope.ledgerAll.find(r => r.recordId === args.ledgerRecordId);
    if (!bank) throw new ToolError(`No bank record ${args.bankRecordId} in this run.`);
    if (!ledger) throw new ToolError(`No ledger record ${args.ledgerRecordId} in this run.`);
    const sources: Draft['sources'] = [{ kind: 'BANK_ROW', id: bank.recordId }, { kind: 'LEDGER_ROW', id: ledger.recordId }], label = `Test of ${bank.recordId} with ${ledger.recordId}`;
    if (alreadyTogether(context, bank.recordId, ledger.recordId)) return { drafts: [{ label, primary: 'verdict', fields: { verdict: text('The rules already matched these two records') }, sources }], total: 1 };
    const { checks, passed } = verifyUnexplainedPair(context, scope, bank, ledger), bad = new Set(Object.entries(checks).filter(([, v]) => v === false).map(([k]) => k));
    const opposite = BigInt(bank.signedCents) === -BigInt(ledger.signedCents);
    const why = FAILED.filter(([ids]) => ids.some(id => bad.has(id))).map(([ids, words]) => opposite && ids.includes('equalSignedCents') ? 'the amount is the same, but one is money in and the other is money out' : words), known = new Set(FAILED.flatMap(([ids]) => ids));
    if ([...bad].some(id => !known.has(id))) why.push('a record could not be confirmed against its document');
    return {
        drafts: [{
            label, primary: 'verdict',
            fields: { verdict: text(passed ? 'This pair passes every check' : 'This pair does not pass'), failedBecause: text(why.join('; ') || 'nothing failed'), failedChecks: count(bad.size), note: text('Nothing was changed. A person decides whether to accept a match.') },
            sources,
        }],
        total: 1,
    };
}
function standingInstructions(env: AgentEnv): Ran {
    const i = env.instructions, one = (label: string, primary: string, fields: Draft['fields']): Draft => ({ label, primary, fields, sources: [] });
    const drafts = !i ? [] : [...(i.goal ? [one('The person\'s goal', 'goal', { goal: text(i.goal) })] : []), ...i.instructions.map(t => one('A standing instruction', 'instruction', { instruction: text(t) }))];
    return drafts.length ? { drafts, total: drafts.length } : { drafts: [one('Goal and instructions', 'status', { status: text('The person has not set a goal or any instructions.') })], total: 1 };
}
/** A person's word about a payee, never a record: it names who said it and when, and it cites nothing. */
const TEAM_WORD = 'What a teammate told Fin', MADE_UP_WORD = 'What a made-up colleague said';
/** Somebody's word, and nothing that the records show. */
export const isSaid = (f: { label: string }) => f.label === TEAM_WORD || f.label === MADE_UP_WORD;
function teamAnswers(env: AgentEnv, args: { about: string }): Ran {
    const wanted = comparableName(args.about), said = (env.instructions?.answers ?? []).filter(a => comparableName(a.about) === wanted);
    return said.length ? { drafts: said.map((a): Draft => ({ label: a.madeUp ? MADE_UP_WORD : TEAM_WORD, primary: 'answer', fields: { counterparty: text(a.about), question: text(a.question), answer: text(a.answer), toldBy: text(a.by), toldOn: { kind: 'DATE', iso: a.on } }, sources: [] })), total: said.length }
        : { drafts: [{ label: TEAM_WORD, primary: 'status', fields: { status: text('Nobody in the team has told Fin anything about this name.') }, sources: [] }], total: 1 };
}

type ServerTool = { description: string; args: z.ZodType; run: (env: AgentEnv, args: never) => Ran | Promise<Ran> };
const id = z.string().min(1).max(200);
const SERVER_TOOLS: Record<string, ServerTool> = {
    check_match: { description: 'Test whether one bank record and one ledger record may be the same transaction. Returns pass or fail with the reason, and changes nothing. Use it before you say that two records belong together.', args: z.strictObject({ bankRecordId: id, ledgerRecordId: id }), run: checkMatch },
    saved_runs: { description: 'The team\'s other saved periods, whoever processed them: business, period, currency and ID.', args: z.strictObject({}), run: savedRuns },
    saved_run_summary: { description: 'The main figures of one other saved period, by its ID from saved_runs. At most two periods in one task.', args: z.strictObject({ id }), run: savedRunSummary },
    standing_instructions: { description: 'The goal and standing instructions the person gave.', args: z.strictObject({}), run: standingInstructions },
    team_answers: { description: 'What a teammate told Fin about a payee when Fin asked, with who said it and when. Only for a name in teamAnswersAbout of the first message.', args: z.strictObject({ about: id.describe('One name from teamAnswersAbout, exactly') }), run: teamAnswers },
};

/** The tools as the provider sees them: the same bytes for every person, period and task, or the cache is lost. */
export const AGENT_TOOLS: ClaudeTool[] = Object.entries({ ...FIN_TOOLS, ...SERVER_TOOLS }).map(([name, tool]) => {
    const { $schema: _, ...schema } = z.toJSONSchema(tool.args);
    void _;
    return { name, description: tool.description, input_schema: schema as ClaudeTool['input_schema'], eager_input_streaming: true };
});

/** Runs one call. A mistake by the model comes back as an error it can read and correct. */
export async function runAgentTool(env: AgentEnv, call: { name: string; arguments: unknown }, ledger: Fact[]): Promise<ToolResult> {
    const tool = Object.hasOwn(SERVER_TOOLS, call.name) ? SERVER_TOOLS[call.name] : undefined;
    if (!tool) return runFinTool(env.index, call, ledger);
    const args = tool.args.safeParse(call.arguments);
    if (!args.success) return misfit(call.name, args.error);
    try { return numbered(call.name, await tool.run(env, args.data as never), ledger); }
    catch (error) { if (error instanceof ToolError) return { tool: call.name, ok: false, error: error.message }; throw error; }
}
