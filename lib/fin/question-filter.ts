/**
 * Which questions reach the assistant's tools. Runs before any model call, so a refusal costs nothing.
 *
 * The older filter, `preCheck` (lib/grounded-qa/gates.ts), still guards the Groq path, which has no category tool. This
 * one opens only what a read-only tool can answer from the period's own records: what to check next, the cash flow
 * statement, the cash ratios, a budget, the revenue that is planned, and a category the books themselves use. Who someone is (supplier, customer, staff),
 * accounting measures, advice and accusations stay closed.
 */
import { ADVICE, UNSUPPORTED } from '../poc-finance-qa/answer';
import { CLASSIFICATION, namedCounterparties, withoutNames } from '../grounded-qa/gates';
import type { GroundingIndex } from '../grounded-qa/tools';

export type QuestionRefusal = 'ADVICE' | 'ALLEGATION' | 'UNSUPPORTED_MEASURE' | 'CLASSIFICATION_NOT_RECORDED';

/** The categories of the period, as its books (and a few stated bank rules) name them. */
export const periodCategories = (index: GroundingIndex): string[] => index.context.outputs.classification?.current.categories.map(c => c.category) ?? [];

const ALLEGATION = /\b(fraud\w*|embezzl\w*|launder\w*|theft|thie(f|ves)|steal\w*|stole|stolen|crim(e|es|inal)|guilty|scam\w*|brib\w*|corrupt\w*)\b/;
/** Looking into the records is what FinGence is for. Only as a "what" or "which" question: "should we look into buying…" is advice. */
const WHAT_TO_CHECK = /\b(what|which|where)\b.*?\bshould (i|we) ((check|review|look at|look into|start|investigate|reconcile)\b|do( first| next| now| today| this (week|month))?\s*$)/;
/** A heading of the cash flow statement, which the books fill. Doing more or less of it is a decision. */
const INVESTING_HEADING = /\binvesting activities\b/g;
const INVESTING_DECISION = /\b(can|could|would|may|might|must|want|need|how to|ought|let s|lets)\b.*\b(do|start|put|move|spend|increase|grow|expand|cut|reduce|stop|fund)\b.*\binvesting activities\b/;
const ANSWERED_BY_A_TOOL = /\bcash flow statements?\b|\bcash ratios?\b|\binvestigat\w*|\b(over|under)?budget(s|ed)?\b/g;
/** Revenue ahead, or what customers will pay, is in the cash plan as money from customers. Revenue that was earned is not in bank and cash records. */
const REVENUE_AHEAD = /\b(expect\w*|forecast\w*|predict\w*)\b|\b(next|coming|upcoming)\s+(\w+\s+)?(week|month|quarter|year)s?\b/, LOOKING_BACK = /\b(was|were|did|had|last|previous|past)\b/;
/** Borrowing is a decision; a loan the books already record is a category. */
const BORROWING = /\b(can|could|would|may|might|must|to|want|need)\b.*\b(get|take|afford|apply|qualify|borrow|refinance)\b.*\bloans?\b/;
/** Words for what a payment was for. Each is let through only when one of the period's categories uses it. */
const CATEGORY_WORDS = new Set(['loan', 'tax', 'rent', 'utility', 'ingredient', 'salary', 'wage', 'marketing', 'insurance', 'inventory']);
/** One-word categories too general to tell what a question is about. */
const GENERAL = new Set(['cash', 'bank', 'other', 'payment', 'receipt', 'transfer', 'deposit', 'withdrawal', 'fee', 'charge']);

const stem = (word: string) => word === 'rental' ? 'rent' : word.replace(/ies$/, 'y').replace(/(x|ss|sh|ch)es$/, '$1').replace(/([^s])s$/, '$1');
const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Where `name` stands in the question as whole words, singular or plural; -1 when it does not. */
const find = (stems: string[], name: string[]) => stems.findIndex((_, i) => name.length > 0 && name.every((w, k) => stems[i + k] === w));

/** Null when the question may go to the assistant. */
export function openCheck(question: string, counterparties: string[], categories: string[]): QuestionRefusal | null {
    const q = question.toLowerCase().replace(/[-_/]/g, ' ');
    if (ALLEGATION.test(q)) return 'ALLEGATION';
    let rest = words(withoutNames(q, counterparties)).join(' ');
    if (BORROWING.test(rest)) return 'ADVICE';
    if (WHAT_TO_CHECK.test(rest)) rest = rest.replace(/\bshould (i|we)\b/, ' ');
    if (INVESTING_DECISION.test(rest)) return 'ADVICE';
    if (REVENUE_AHEAD.test(rest) && !LOOKING_BACK.test(rest)) rest = rest.replace(/\b(revenues?|customers?)\b/g, ' ');
    rest = rest.replace(ANSWERED_BY_A_TOOL, ' ').replace(INVESTING_HEADING, ' ');
    // A category's whole name, when it is more than one word: "supplier payments" is a category, "supplier" is a role.
    const left = words(rest), stems = left.map(stem), names = categories.map(c => words(c).map(stem));
    for (const name of names.filter(n => n.length > 1)) for (let at = find(stems, name); at >= 0; at = find(stems, name)) { left.splice(at, name.length); stems.splice(at, name.length); }
    const used = new Set(names.flat()), missing = stems.some(s => CATEGORY_WORDS.has(s) && !used.has(s));
    rest = left.filter((_, i) => !CATEGORY_WORDS.has(stems[i])).join(' ');
    if (ADVICE.test(rest)) return 'ADVICE';
    if (UNSUPPORTED.test(rest) || /\b(sales|turnover)\b/.test(rest)) return 'UNSUPPORTED_MEASURE';
    return (missing || CLASSIFICATION.test(rest)) && !namedCounterparties(q, counterparties).length ? 'CLASSIFICATION_NOT_RECORDED' : null;
}

const NEEDS_A_PERSON = /\bneeds?\b.{0,30}\b(person|people|human|someone|somebody|attention|review\w*|checking|looking|action|me|us)\b|\bwaiting (for|on) (me|us|my|our|a person|someone|somebody|review|approval)\b|\b(is|are|anything|something|what s) still open\b|\bopen items?\b|\b(anything|something|what|which)\b.*\bleft (for (me|us) )?to (do|check|review|settle|resolve)\b/;
/** Whether a question is about what still needs a person, which only the list that Today shows can answer. */
export function asksWhatNeedsYou(question: string): boolean {
    const q = words(question).join(' ');
    return WHAT_TO_CHECK.test(q) || NEEDS_A_PERSON.test(q);
}

/** The period's categories a question asks about. The answer must then be about one of them, never about another payment. */
export function askedCategories(question: string, categories: string[]): string[] {
    const asked = words(question).map(stem), spoken = new Set(asked);
    return categories.filter(c => {
        const name = words(c).map(stem);
        return (name.length > 1 || !GENERAL.has(name[0])) && find(asked, name) >= 0 || name.some(w => CATEGORY_WORDS.has(w) && spoken.has(w));
    });
}

/** What the person reads instead: the reason in plain words, and a question these records can answer. */
export const REFUSAL_REPLY: Record<QuestionRefusal, { reply: string; ask: string }> = {
    ADVICE: { reply: 'What to do with your money is your decision, so I don\'t give advice on it. I can show what is planned to come in and go out.', ask: 'What does the cash plan show for the coming months?' },
    ALLEGATION: { reply: 'Bank and cash records can\'t show that someone did something wrong. I can show the records that look unusual and what your books say about each.', ask: 'Which records are unusual?' },
    UNSUPPORTED_MEASURE: { reply: 'I read bank and cash records, and those can\'t give profit, revenue or anything from a balance sheet. I can show the cash that came in and went out.', ask: 'What was our net cash movement?' },
    CLASSIFICATION_NOT_RECORDED: { reply: 'Your records name who was paid, but they do not mark who is a supplier, a customer or staff, and I can only show a category your books use in this period.', ask: 'Who was our largest payee?' },
};
