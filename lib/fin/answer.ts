/**
 * The one format Claude answers in, and the checks every answer passes before anyone sees it. The format is the same for
 * every task, person and period, so the cached part of a request never changes: names, months and fact numbers are checked
 * here, in code, instead of being written into the schema.
 *
 * Figures and names in an answer are placeholders that code fills from cited facts (verifyAnswer). Words without figures,
 * such as how to use a page, go through Fin's own check (verifyFinReply).
 */
import { z } from 'zod';
import type { Catalogue } from '../grounded-qa/contracts';
import type { Fact } from '../grounded-qa/facts';
import { namedCounterparties, verifyAnswer, type Segment } from '../grounded-qa/gates';
import { FIN_LINKS, verifyFinReply, type FinPage } from './contracts';
import { askedCategories } from './question-filter';

/** What an answer may suggest doing next. Claude picks one by its key; the words and the page are fixed here. */
export const NEXT_STEPS = {
    CHECK_OPEN_ITEMS: { label: 'Check the open items', href: '/reconciliation' },
    CHECK_UNUSUAL_RECORDS: { label: 'Check the unusual records', href: '/anomalies' },
    SEE_CASH_PLAN: { label: 'See the cash plan', href: '/forecasting' },
    SEE_CATEGORIES: { label: 'See cash by category', href: '/analytics' },
    READ_REPORT: { label: 'Read the report', href: '/reports' },
    ADD_DOCUMENTS: { label: 'Add documents', href: '/data' },
} as const satisfies Record<string, { label: string; href: FinPage }>;
export type NextStep = keyof typeof NEXT_STEPS;

const replySchema = z.strictObject({
    kind: z.enum(['ANSWER', 'GUIDE', 'CANNOT']),
    parts: z.array(z.strictObject({ about: z.string(), sentences: z.array(z.strictObject({ text: z.string(), cites: z.array(z.string()) })) })),
    links: z.array(z.enum(FIN_LINKS)),
    nextStep: z.enum(Object.keys(NEXT_STEPS) as [NextStep, ...NextStep[]]).nullable(),
});
/** The format as the provider enforces it. */
export const ANSWER_FORMAT: Record<string, unknown> = (() => { const { $schema: _, ...schema } = z.toJSONSchema(replySchema); void _; return schema; })();

/** `topics`: what the task asked about, each needing one part. A question has one, "question"; other tasks name their items. */
export type AnswerContext = { question: string; catalogue: Catalogue; categories: string[]; topics: string[] };
export type CheckedPart = { about: string; sentences: Segment[][]; cited: string[] };
export type CheckedAnswer = { links: FinPage[]; nextStep: NextStep | null } & ({ kind: 'ANSWER'; parts: CheckedPart[] } | { kind: 'GUIDE' | 'CANNOT'; text: string });
export type AnswerCheck =
    | { ok: true; answer: CheckedAnswer }
    /** `code` is for the Technical log; `problem` tells Claude what to correct; `passed` are the parts that were fine. */
    | { ok: false; code: string; problem: string; passed: CheckedPart[] };
export const plainWords = (part: CheckedPart) => part.sentences.map(s => s.map(x => 'text' in x ? x.text : x.value).join('')).join(' ');

/** `texts`: the reply as read. After a change of model in mid-answer there are two readings, and one good one is enough. */
export function checkAnswer(texts: string[], facts: Fact[], ctx: AnswerContext): AnswerCheck {
    let worst: AnswerCheck = { ok: false, code: 'FORMAT', problem: 'The reply is not in the agreed format.', passed: [] };
    for (const text of texts) {
        let raw: unknown;
        try { raw = JSON.parse(text); } catch { continue; }
        const parsed = replySchema.safeParse(raw);
        if (!parsed.success) continue;
        const checked = checkReply(parsed.data, facts, ctx);
        if (checked.ok) return checked;
        worst = checked;
    }
    return worst;
}

const asCode = (id: string) => `CHECK_${id.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`;
function checkReply(reply: z.infer<typeof replySchema>, facts: Fact[], ctx: AnswerContext): AnswerCheck {
    const links = [...new Set(reply.links)].slice(0, 3), { nextStep } = reply;
    const fail = (id: string, problem: string, passed: CheckedPart[] = []): AnswerCheck => ({ ok: false, code: asCode(id), problem, passed });
    if (reply.kind !== 'ANSWER') {
        const text = reply.parts.flatMap(p => p.sentences.map(s => s.text.trim())).join(' ');
        const fin = verifyFinReply({ kind: reply.kind === 'GUIDE' ? 'GUIDE' : 'DECLINE', reply: text, links, financeQuestion: null }, { run: null });
        if (fin.decision === 'WITHHELD') return fail(fin.reason, fin.reason === 'FIGURE_IN_REPLY' ? `A ${reply.kind} reply may not hold a figure or a number word. Use ANSWER with cited facts.` : 'The reply is empty or too long.');
        // Nothing here is cited, so it may not say anything about a counterparty the person did not name.
        const asked = namedCounterparties(ctx.question, ctx.catalogue.counterparties), named = namedCounterparties(text, ctx.catalogue.counterparties).filter(n => !asked.includes(n));
        return named.length ? fail('UNCITED_NAME', `A ${reply.kind} reply may not name ${named[0]}. Use ANSWER with cited facts.`) : { ok: true, answer: { kind: reply.kind, text, links, nextStep } };
    }
    if (!facts.length) return fail('NO_FACTS', 'No fact was read, so nothing can be answered. Use a tool first, or reply with CANNOT.');

    const categories = askedCategories(ctx.question, ctx.categories).map(c => c.toLowerCase()), byId = new Map(facts.map(f => [f.id, f]));
    const passed: CheckedPart[] = [], problems: { id: string; text: string }[] = [], seen = new Set<string>();
    for (const part of reply.parts) {
        if (!ctx.topics.includes(part.about) || seen.has(part.about)) { problems.push({ id: 'PARTS', text: `"${part.about.slice(0, 80)}" was not asked for, or is there twice` }); continue; }
        seen.add(part.about);
        const verdict = verifyAnswer({ answer: { kind: 'ANSWERED', sentences: part.sentences, derived: [] } }, facts, { question: ctx.question, catalogue: ctx.catalogue });
        if (verdict.decision !== 'ACCEPTED') { const c = verdict.checks.find(x => !x.passed)!; problems.push({ id: c.id, text: `${part.about}: ${c.label} (${c.detail})` }); continue; }
        // A question about rent may only be answered with facts about rent: a correct figure for something else is a wrong answer.
        const about = verdict.cited.flatMap(id => { const v = byId.get(id)?.fields.category; return v?.kind === 'TEXT' ? [v.text.toLowerCase()] : []; });
        if (categories.length && !about.some(c => categories.includes(c))) { problems.push({ id: 'RELEVANCE', text: `${part.about}: the question is about ${categories.join(' and ')}, but no cited fact is` }); continue; }
        passed.push({ about: part.about, sentences: verdict.sentences!, cited: verdict.cited });
    }
    for (const topic of ctx.topics) if (!seen.has(topic)) problems.push({ id: 'PARTS', text: `there is no part about "${topic}"` });
    return problems.length ? fail(problems[0].id, problems.map(p => p.text).slice(0, 5).join('. '), passed) : { ok: true, answer: { kind: 'ANSWER', parts: passed, links, nextStep } };
}
