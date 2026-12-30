/**
 * What the browser and the server say to each other when Claude answers for the assistant. The browser sends words and
 * which saved run it means, never a figure: the server rebuilds that run from its stored documents. While Claude works,
 * the server sends the names of the lookups; the answer itself is sent once, after it passed its checks.
 */
import { z } from 'zod';
import type { SourceRef } from '../grounded-qa/facts';
import type { Segment } from '../grounded-qa/gates';
import type { CheckedAnswer, CheckedPart, NextStep } from './answer';
import { GB10_ID, modelIdSchema } from '../ai-models/index';
import { finRequestSchema, hidesFigures, VERIFIED_PREFIX, type FinPage } from './contracts';

export const AGENT_VERSION = 'fingence-agent-v1';
const { name, tone, page, turns } = finRequestSchema.shape;
export const agentRequestSchema = z.strictObject({
    version: z.literal(AGENT_VERSION),
    /** The saved run, and the processing the person has on screen: the two must be the same period. */
    run: z.uuid(), processingId: z.string().regex(/^[0-9a-f]{8,64}$/),
    name, tone, page, turns,
    /** The model this person chose; the usual one when absent. */
    model: modelIdSchema.optional(),
});
export type AgentRequestBody = z.infer<typeof agentRequestSchema>;

/** A figure as shown: at most four of its source records, and how many there are. */
export type ShownSegment = { text: string } | { value: string; ref: string; label: string; sources: SourceRef[]; sourceCount: number };
export type ShownAnswer = { links: FinPage[]; nextStep: NextStep | null } & ({ kind: 'ANSWER'; sentences: ShownSegment[][] } | { kind: 'GUIDE' | 'CANNOT'; text: string });
export type AgentReply =
    | { status: 'ANSWERED'; answer: ShownAnswer; /** The model that wrote it, as a name, and whether it stood in for the usual one. */ by: string; switched: boolean; tools: string[]; seconds: number }
    /** Refused by code before any model was asked, with a question that can be answered. */
    | { status: 'REFUSED'; reply: string; ask: string }
    | { status: 'FALL_BACK'; next: 'GROQ' | 'RULES'; reason: 'UNAVAILABLE' | 'REFUSED' | 'TOO_LONG' | 'LIMIT' | 'CHECK_FAILED'; code: string };
/** One line of the reply's stream, as JSON. */
export type AgentEvent = { type: 'step'; tools: string[] } | { type: 'done'; reply: AgentReply };

// ---- Fin's own review of a run, which nobody asked a question for ----
export const REVIEW_VERSION = 'fingence-review-v1';
const overRun = { run: z.uuid(), processingId: z.string().regex(/^[0-9a-f]{8,64}$/), model: modelIdSchema.optional() };
/** `asked`: a person clicked. Without it the work counts as started by itself, which the team can pause. */
const asked = z.literal(true).optional();
export const reviewRequestSchema = z.strictObject({ ...overRun, version: z.literal(REVIEW_VERSION), asked });
export type ReviewRequestBody = z.infer<typeof reviewRequestSchema>;
/** PAUSED: started by itself, and the team paused that before it was done. */
type StoppedWhy = Extract<AgentReply, { status: 'FALL_BACK' }>['reason'] | 'PAUSED';
export type ReviewFinding = { sentences: ShownSegment[][] };
export type ReviewReply =
    /** Most important first, one to three. `partial`: another finding did not pass its check and was left out. `lookups`: how many it made. */
    | { status: 'REVIEWED'; findings: ReviewFinding[]; nextStep: NextStep | null; partial: boolean; by: string; switched: boolean; tools: string[]; lookups: number; seconds: number }
    | { status: 'STOPPED'; reason: StoppedWhy; code: string };
export type ReviewEvent = { type: 'step'; tools: string[] } | { type: 'done'; reply: ReviewReply };
/** Labels and sources name records by ID, which only the technical pages show, so a finding leaves the server without them. */
export const shownFinding = (part: CheckedPart): ReviewFinding => ({ sentences: part.sentences.map(s => s.map(x => 'text' in x ? x : { ...x, label: '', sources: [], sourceCount: 0 })) });

// ---- The month-end check: every open item, one by one ----
export const MONTH_END_VERSION = 'fingence-month-end-v1';
/** How many open items Fin takes on without being asked: about US$0.16 for one and US$0.25 to US$0.42 for five. A click goes on with the rest. */
export const FIRST_ITEMS = 5;
/** FIRST: the first few only. REST: what the team's kept finding does not cover yet. Absent: from the beginning, as far as the list goes. */
export type MonthEndPart = 'FIRST' | 'REST';
export const monthEndRequestSchema = z.strictObject({ ...overRun, version: z.literal(MONTH_END_VERSION), asked, part: z.enum(['FIRST', 'REST']).optional() });
export type MonthEndRequestBody = z.infer<typeof monthEndRequestSchema>;
/** `item` is the name the team takes it by (lib/workspace/work.ts). `end` is code's, never Claude's. */
export type MonthEndItem = { item: string; title: string; sentences: ShownSegment[][]; end: { kind: 'COMPARE' | 'ASK'; text: string } };
export type MonthEndReply =
    | { status: 'NOTHING_OPEN' }
    /** `left`: open items not covered. `more`: how many of those a click can still have looked into. */
    | { status: 'CHECKED'; items: MonthEndItem[]; left: number; more?: number; by: string; switched: boolean; tools: string[]; lookups: number; seconds: number }
    | { status: 'STOPPED'; reason: StoppedWhy; code: string };
/** A finding the team already has, checked again before it was sent. */
export type KeptFinding<R> = { reply: R; at: string; by: string | null; mine: boolean };

// ---- The commentary of the AI report, written in one task ----
export const REPORT_VERSION = 'fingence-agent-report-v1';
export const reportRequestSchema = z.strictObject({ ...overRun, version: z.literal(REPORT_VERSION) });
export type ReportRequestBody = z.infer<typeof reportRequestSchema>;
export type WrittenSection = { id: string; sentences: ShownSegment[][] };
export type ReportReply =
    /** The sections that passed, in the report's order. One that is missing is left to FinGence's own summary. */
    | { status: 'WRITTEN'; sections: WrittenSection[]; by: string; switched: boolean; tools: string[]; lookups: number; seconds: number }
    | { status: 'STOPPED'; reason: Extract<AgentReply, { status: 'FALL_BACK' }>['reason']; code: string };

const shown = (s: Segment): ShownSegment => 'text' in s ? s : { ...s, sources: s.sources.slice(0, 4), sourceCount: s.sources.length };
export function shownAnswer(a: CheckedAnswer): ShownAnswer {
    const { links, nextStep } = a;
    return a.kind === 'ANSWER' ? { kind: 'ANSWER', links, nextStep, sentences: a.parts.flatMap(p => p.sentences.map(s => s.map(shown))) } : { kind: a.kind, links, nextStep, text: a.text };
}
/** Who wrote a finding that was made in parts: each model once, in the order they came in. */
export const writtenBy = (before: string | undefined, now: string) => before?.split(' and ').includes(now) ? before : [before, now].filter(Boolean).join(' and ');
/** "claude-opus-5-5" as "Claude Opus 5.5". */
export function modelName(id: string): string {
    if (id === GB10_ID) return 'Qwen4 on the GB10';
    const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
    return m ? `Claude ${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : 'Claude';
}

/** What a lookup is, in words, for the line shown while Claude works. */
const LOOKUPS: Record<string, string> = {
    cash_summary: 'the cash totals', transactions: 'the transactions', counterparties: 'who was paid and who paid', monthly_history: 'the months', reconciliation: 'the bank against the books',
    anomalies: 'the unusual records', needs_you: 'what needs a person', exceptions: 'the open differences', exception_detail: 'one difference', candidate_matches: 'possible matches', anomaly_detail: 'one unusual record',
    categories: 'the categories', cash_flow_statement: 'the cash flow statement', biggest_changes: 'what changed most', high_spending: 'spending that runs high', cash_plan: 'the cash plan', budget: 'the budget', confidence: 'the confidence', cash_ratios: 'the cash ratios',
    record_source: 'where a record came from', compute: 'a calculation', check_match: 'a possible match', saved_runs: 'the team\'s other periods', saved_run_summary: 'another saved period', standing_instructions: 'your instructions', team_answers: 'what your team said', source_summary: 'the checked summary', search_notes: 'your notes',
};
export function stepWords(tools: string[]): string {
    const words = [...new Set(tools.map(t => LOOKUPS[t] ?? 'the records'))];
    return words.length === 0 ? 'Reading the verified records' : `Looking at ${words.length === 1 ? words[0] : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`}`;
}

/** What the assistant remembers of its answer for a follow-up question: its words and names, never a figure. */
export function agentContext(reply: AgentReply | undefined): string | null {
    if (reply?.status !== 'ANSWERED' || reply.answer.kind !== 'ANSWER') return null;
    const words = reply.answer.sentences.map(s => s.map(x => 'text' in x ? x.text : hidesFigures(x.value)).join('')).join(' ').replace(/\s+/g, ' ').trim();
    return words ? `${VERIFIED_PREFIX} ${words}`.slice(0, 400) : null;
}
