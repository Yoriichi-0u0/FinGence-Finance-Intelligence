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
import { CLASSIFICATION, namedCounterparties, RETIRED_TEAM, verifyAnswer, withoutNames, type Segment } from '../grounded-qa/gates';
import { ADVICE, UNSUPPORTED } from '../poc-finance-qa/answer';
import { FIN_LINKS, FIN_PAGES, verifyFinReply, type FinPage } from './contracts';
import { askedCategories, asksWhatNeedsYou } from './question-filter';
import { listIsEmpty, saysHighSpending, saysWhatIsOpen, saysWhatNeedsYou } from './tools';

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
export type AnswerContext = {
    question: string; catalogue: Catalogue; categories: string[]; topics: string[];
    /** Topics that may be left out, for a task that decides itself how much there is to say. */
    optional?: string[];
    /** Spending runs high in this period, so "nothing needs you" alone would keep it from the person. */
    runsHigh?: boolean;
    /** What this kind of task asks of a part beyond the checks every part passes: what is wrong with it, or null. */
    partCheck?: (part: CheckedPart, byId: Map<string, Fact>, earlier: CheckedPart[]) => string | null;
};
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

/** A statement about this business's money, which needs a cited fact: a movement, a rank or a verdict. */
const CLAIM = /\b(rose|fell|grew|dropped|increased|decreased|declined|went (up|down))\b|\b(was|were|is|are)\b[^.]{0,40}\b(largest|biggest|highest|lowest|smallest|most|least|high|low|good|bad|fine|strong|weak|healthy|unhealthy)\b|\b(looks?|seems?|appears?)\b(?! (at|for|into|up|unusual|through|over|(in|on) (this|the|your|any))\b)(?= \w)/i;
const JUDGEMENT = /\b(scam\w*|brib\w*|corrupt\w*|stolen|thie(f|ves)|illegal|(you|we|i) (should|must|ought)|afford|borrow\w*|likely|probably)\b/i;
/** "The records do not say…", "I can't give…": what is missing, not what is so. Never "you cannot" or "that payment does not". */
const LIMIT = /\b(records?|statements?|ledgers?|books|i|fingence)\b[^.]{0,30}?\b(can(no|')t|can not|(do|does)( not|n't) (say|show|hold|mark|give|record|include|state))\b/i;
/** FinGence's own words for what it has, as its page descriptions put them. */
const OWN_WORDS = /\bcash flow statements?\b|\bcash ratios?\b|\bnever a fraud finding\b|\bbursa-listed company's\b/gi;
/**
 * "Investing activities" is a heading of the cash flow statement, not a thing to do, so the advice checks may skip it.
 * It stays in, and is refused, wherever the sentence suggests something.
 */
const INVESTING_HEADING = /\binvesting(?=(?:,? (?:and )?(?:operating|financing))?,? activities\b)/gi;
const SUGGESTS = /(?:^|[.,;:]|\b(?:to|then|now|please|let's|you|we))\s*(?:grow|expand|increase|raise|boost|cut|reduce|put|move|start|stop|try|do|make|use|fund|favou?r|choose|consider)\b|\b(?:would|could|might|can|should|better|best|worth|wise\w*|sensible|good|ideal|consider)\b/i;
/** "9 items are still unexplained", from the first matching pass: the rules may have settled every one of them since. */
const STILL_OPEN = /\b(still|remain\w*)\b[^.,;:]{0,30}\b(unexplained|unresolved|unsettled|unmatched|open|exceptions?|outstanding)\b|\bunexplained\b/i;
const withoutHeading = (text: string) => SUGGESTS.test(text.trim()) ? text : text.replace(INVESTING_HEADING, ' ');
/** In an answer with figures, the sentence must also rest on the statement itself. */
const statementHeading = (text: string, cited: Fact[]): string => cited.some(f => /\binvesting\b|\ball activities\b/i.test(`${f.label} ${f.fields.activity?.kind === 'TEXT' ? f.fields.activity.text : ''}`)) ? withoutHeading(text) : text;
/** Something else standing where the months belong: "In 14, you paid…", "In GrabFood you received…". */
const COUNT_AS_PERIOD = /\b(?:in|during|since|until)\s+\{(F\d+)(?:\.(\w+))?\}(?=\s*(?:[,.;]|$))|\b(?:year|quarter|period)\s*\(\s*\{(F\d+)(?:\.(\w+))?\}\s*\)/gi;
const NAME_AS_PERIOD = /\b(?:in|during)\s+\{F\d+\.(?:counterparty|name)\}(?!\S)/gi;
/** The words the conclusions check may skip: that heading, and "because" where the reason after it is FinGence's own. */
const allowedWords = (text: string, cited: Fact[]) => statementHeading(text.replace(/\bbecause(?=:?\s+\{F\d+\.needsYouBecause\})/gi, ' '), cited);
const PAGE_NAMES = Object.values(FIN_PAGES).map(p => p.label);
/** "Nothing needs you", however it is put. Only the list that Today shows can say so. */
const NOTHING_OPEN = /\b(nothing(?! else)|none|no one|nobody|no(?! other| more)|not any\w*|zero)\b(?:(?!\b(?:and|but)\b)[^.,;:]){0,60}\b(needs? (you|your|a person|attention|review\w*|checking|action|to be)|need (you|your|a person|attention|review\w*|checking|action|to be)|(waiting|left) for (you|a person|someone|review)|still open|left to (do|check|review|settle))\b|\ball clear\b/i;

/**
 * Words without a citation may explain FinGence or say what the records cannot show. They may not say what is so about
 * this business, give advice or accuse anyone: Claude picks the kind of reply, so the kind cannot be a way around the checks.
 */
function uncitedClaim(reply: string, ctx: AnswerContext): string | null {
    const asked = askedCategories(ctx.question, ctx.categories);
    for (const part of reply.replace(/\u2019/g, '\'').replace(OWN_WORDS, ' ').split(/(?<=[.!?])\s+|;|\b(?:but|while|whereas|although|however)\b/i)) {
        // A category's name is a claim about its payments. A general word such as "rent" may still say what the records cannot show.
        const category = askedCategories(part, ctx.categories).find(c => !asked.includes(c));
        if (category && !CLASSIFICATION.test(category)) return category;
        const team = RETIRED_TEAM.exec(withoutNames(part, ctx.catalogue.counterparties));
        if (team) return team[0];
        if (LIMIT.test(part)) continue;
        const open = NOTHING_OPEN.exec(part);
        if (open) return open[0];
        const said = [ADVICE, JUDGEMENT, UNSUPPORTED, CLASSIFICATION, CLAIM].map(r => new RegExp(r.source, 'i').exec(withoutHeading(part))).find(Boolean);
        if (said) return said[0];
    }
    return null;
}

/**
 * Spending that runs high is about a kind of spending. It is no open item, says nothing against anyone, and its two amounts are for one month,
 * so a sentence that turns them round, or makes a total or a fall of them, is wrong although each figure is right. Null, or what is wrong.
 */
const ACCUSES = /\b(overspen\w*|over[- ]?paid|wast(e|ed|es|eful|ing)\b|excessive\w*|too (much|high|many)|careless\w*|reckless\w*|blam\w*|fault|wrong\w*|abuse\w*|mismanag\w*|suspicious\w*|abnormal\w*|out of control|alarming\w*|worrying\w*)\b/i;
const CALLS_OPEN = /\bneeds? (?:you|your|a person|someone|attention|review\w*|checking|action|to be)\b|\b(?:waiting|flagged|unresolved|open items?|still open|outstanding)\b/i;
/** Said fairly, so taken out before the words above are looked for: a denial right before the word, and an account that may be the wrong one. */
const DENIED = /(?:\b(?:no|not|never|nor|neither|without)|n['’]t)(?: (?!only\b|just\b)(?:an?|any|anyone['’]s|counted as|treated as|one of the|among the)){0,2} (?:open items?|flagged|waiting|unresolved|outstanding|fault|wrong\w*|suspicious|abnormal|excessive|wasteful)\b/gi;
const MAY_BE_MISPLACED = /(\b(?:whether|if|may|might|could)\b[^.;:]*?)\bwrong (?:account|category)\b/gi;
/** "Down", "less" and "lower" that do not say it fell: a breakdown, "no less than", and the usual month, which was the lower one. */
const NO_FALL = /\b(?:broken|break(?:s|ing)?) down\b|\bno(?:t|thing)? less than\b|\blower (?:usual|normal|typical) month\b/gi;
const A_MONTH = /\b(?:a|per|each|every|one|usual|normal|typical)\s+month\b|\bmonthly\b/i, FALLS = /\b(?:less|lower|fell|fall(?:s|en)?|dropp?(?:s|ed)?|decreas\w*|cheaper|down|sav(?:es?|ed|ing))\b/i;
function misreadsHighSpending(said: string, cited: Fact[]): string | null {
    const mine = cited.filter(saysHighSpending).map(f => f.id);
    if (!mine.length) return null;
    const of = (field: string) => `\\{(?:${mine.join('|')})\\.${field}\\}`, has = (p: string) => new RegExp(p, 'i').test(said), claims = said.replace(DENIED, ' ').replace(MAY_BE_MISPLACED, '$1'), accuses = ACCUSES.exec(claims), open = CALLS_OPEN.exec(claims);
    if (accuses) return `"${accuses[0]}" says something against someone, and the records only show what it cost`;
    if (open && !cited.some(saysWhatNeedsYou)) return `"${open[0]}": spending that runs high is no open item. Say only what it costs now and in a usual month`;
    if (has(of('(?:monthNow|usualMonth)')) && !A_MONTH.test(said)) return 'monthNow and usualMonth are amounts for one month, so say "a month"';
    if (has(`\\bfrom ${of('monthNow')}[^.]{0,40}\\bto ${of('usualMonth')}`) || has(`(?<!\\bthan )(?:\\busual(?:ly)?|\\bnormally|\\bused to)\\b(?:(?!\\bto\\b)[^{.,;:]){0,30}${of('monthNow')}`) || has(`\\bnow\\b[^{.,;:]{0,30}${of('usualMonth')}`)) return 'monthNow is what it costs now and usualMonth what it used to cost, and the sentence has them the wrong way round';
    return said.replace(NO_FALL, ' ').split(/[,;:]|\b(?:and|but|while|although)\b/i).some(part => new RegExp(of('\\w+')).test(part) && FALLS.test(part)) ? 'this spending went up, and the sentence says that it went down' : null;
}

/** How a sentence passes on what a teammate said: who, when and the words themselves. Only which payment it was about may come before, and nothing after, so no conclusion rests on it. */
const passesOn = (id: string) => new RegExp(`^\\s*(?:About (?:an earlier|that|this) payment(?: to this payee)?, )?\\{${id}\\.toldBy\\} told [\\p{L}\\p{N}' -]{1,40} on \\{${id}\\.toldOn\\}: [“"]\\{${id}(?:\\.answer)?\\}[.]?[”"][.]?\\s*$`, 'u');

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
        if (named.length) return fail('UNCITED_NAME', `A ${reply.kind} reply may not name ${named[0]}. Use ANSWER with cited facts.`);
        const claim = uncitedClaim(text, ctx);
        return claim ? fail('UNCITED_CLAIM', `A ${reply.kind} reply may not say "${claim.slice(0, 60)}" about this business. Use ANSWER with cited facts, or say only what the records do not show.`) : { ok: true, answer: { kind: reply.kind, text, links, nextStep } };
    }
    if (!facts.length) return fail('NO_FACTS', 'No fact was read, so nothing can be answered. Use a tool first, or reply with CANNOT.');

    const categories = askedCategories(ctx.question, ctx.categories).map(c => c.toLowerCase()), byId = new Map(facts.map(f => [f.id, f]));
    const passed: CheckedPart[] = [], problems: { id: string; text: string }[] = [], seen = new Set<string>();
    for (const part of reply.parts) {
        if (!ctx.topics.includes(part.about) || seen.has(part.about)) { problems.push({ id: 'PARTS', text: `"${part.about.slice(0, 80)}" was not asked for, or is there twice` }); continue; }
        seen.add(part.about);
        const verdict = verifyAnswer({ answer: { kind: 'ANSWERED', sentences: part.sentences, derived: [] } }, facts, { question: ctx.question, catalogue: ctx.catalogue, headings: allowedWords, manySentences: true, ownNames: PAGE_NAMES });
        if (verdict.decision !== 'ACCEPTED') { const c = verdict.checks.find(x => !x.passed)!; problems.push({ id: c.id, text: `${part.about}: ${c.label} (${c.detail})` }); continue; }
        // Another period's figure reads like this period's unless its own sentence says which period it is.
        const unnamed = part.sentences.flatMap(s => s.cites.filter(id => byId.get(id)?.fields.savedPeriod && !s.text.includes(`{${id}.savedPeriod}`)));
        if (unnamed.length) { problems.push({ id: 'OTHER_PERIOD', text: `${part.about}: ${unnamed[0]} is from another period, so its sentence must include {${unnamed[0]}.savedPeriod}` }); continue; }
        const counted = part.sentences.flatMap(s => [...s.text.matchAll(COUNT_AS_PERIOD)].filter(([, a, x, b, y]) => { const f = byId.get(a ?? b)!; return f.fields[x ?? y ?? f.primary].kind === 'COUNT'; }).map(m => m[0]).concat(...s.text.matchAll(NAME_AS_PERIOD)));
        if (counted.length) { problems.push({ id: 'COUNT_AS_PERIOD', text: `${part.about}: "${counted[0]}" is not the months it covers. Use a field that holds the period, such as {F1.period}` }); continue; }
        // What a teammate said is that person's word: it never becomes a statement of Fin's own, and no conclusion hangs on it.
        const own = part.sentences.flatMap(s => s.cites.filter(id => byId.get(id)?.fields.toldBy && !passesOn(id).test(s.text)));
        if (own.length) { problems.push({ id: 'PERSONS_WORD', text: `${part.about}: ${own[0]} is a person's word, not a record. Cite it in one sentence only, which is exactly this, with only "About an earlier payment, " before it when it was about another one: {${own[0]}.toldBy} told Fin on {${own[0]}.toldOn}: “{${own[0]}.answer}”. Put nothing after it, and cite other facts for everything else` }); continue; }
        // A question about rent may only be answered with facts about rent: a correct figure for something else is a wrong answer.
        const about = verdict.cited.flatMap(id => { const f = byId.get(id)!, v = f.fields.category; return v?.kind === 'TEXT' && !f.fields.savedPeriod ? [v.text.toLowerCase()] : []; });
        if (categories.length && !about.some(c => categories.includes(c))) { problems.push({ id: 'RELEVANCE', text: `${part.about}: the question is about ${categories.join(' and ')}, but no cited fact is` }); continue; }
        const misread = part.sentences.map(s => misreadsHighSpending(s.text, s.cites.flatMap(id => byId.get(id) ?? []))).find(Boolean);
        if (misread) { problems.push({ id: 'HIGH_SPENDING', text: `${part.about}: ${misread}` }); continue; }
        const open = part.sentences.find(s => STILL_OPEN.test(s.text) && !s.cites.some(id => saysWhatIsOpen(byId.get(id)!)));
        if (open) { problems.push({ id: 'STILL_OPEN', text: `${part.about}: "${STILL_OPEN.exec(open.text)![0]}" needs a fact from needs_you or exceptions in the same sentence. Exceptions of the reconciliation are only what the initial matching left, and the rules may have settled them` }); continue; }
        // What is open is one list, the one Today shows: "none" from the reconciliation alone leaves out the flagged records.
        // A count of zero says "none" as much as the word does.
        const none = part.sentences.some(s => NOTHING_OPEN.test(s.text.replace(/\{(F\d+)(?:\.(\w+))?\}/g, (_, id, field) => { const f = byId.get(id)!, v = f.fields[field ?? f.primary]; return v.kind === 'COUNT' && v.n === 0 ? ' zero ' : ' '; })));
        if ((none || asksWhatNeedsYou(ctx.question)) && !verdict.cited.some(id => { const f = byId.get(id)!; return saysWhatNeedsYou(f) && !f.fields.savedPeriod; })) { problems.push({ id: 'OPEN_ITEMS', text: `${part.about}: what still needs a person comes only from the needs_you tool, so call it and cite its facts` }); continue; }
        // Citing the list is not enough: "nothing is open" must also be what it says.
        if (none && !verdict.cited.some(id => listIsEmpty(byId.get(id)!))) { problems.push({ id: 'OPEN_ITEMS', text: `${part.about}: it says that nothing is open, but the needs_you list is not empty` }); continue; }
        if (none && ctx.runsHigh && !verdict.cited.some(id => saysHighSpending(byId.get(id)!))) { problems.push({ id: 'HIGH_SPENDING', text: `${part.about}: no record needs anyone, but spending runs high. Call high_spending and add one sentence with its category` }); continue; }
        const checked: CheckedPart = { about: part.about, sentences: verdict.sentences!, cited: verdict.cited }, missing = ctx.partCheck?.(checked, byId, passed);
        if (missing) { problems.push({ id: 'TASK', text: `${part.about}: ${missing}` }); continue; }
        passed.push(checked);
    }
    for (const topic of ctx.topics) if (!seen.has(topic) && !ctx.optional?.includes(topic)) problems.push({ id: 'PARTS', text: `there is no part about "${topic}"` });
    return problems.length ? fail(problems[0].id, problems.map(p => p.text).slice(0, 5).join('. '), passed) : { ok: true, answer: { kind: 'ANSWER', parts: passed, links, nextStep } };
}
