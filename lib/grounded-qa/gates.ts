/**
 * Deterministic gates for grounded Finance Q&A. The model's plan and answer are untrusted: a plan is
 * accepted only when it parses against the catalogue-bound schema; an answer only when every figure is a
 * placeholder that resolves to a verified fact, its free text carries no figure of its own, every entity it
 * names is cited, and it draws no conclusion the cash records cannot support. Anything else is withheld.
 */
import { ADVICE, UNSUPPORTED } from '../poc-finance-qa/answer';
import { answerSchema, planSchema, type Answer, type Catalogue, type Refusal, type ToolCall } from './contracts';
import { formatValue, type Fact, type SourceRef, type Value } from './facts';

export type GateCheck = { id: string; label: string; passed: boolean; detail: string };
const ALLEGATION = /\b(fraud\w*|embezzl\w*|launder\w*|theft|steal\w*|stole|crim(e|es|inal)|guilty)\b/;
/**
 * Roles, entity types and payment categories the records do NOT contain: counterparties are named, never classified
 * (not even as companies: one payee is payroll), and payments are not categorised. "The largest payee" is verified;
 * "the largest supplier" or "the outside company paid the most" is not, even when the citation is correct.
 * Live finding (M08, gpt-oss-120b): "Which outside company received the most money?" was answered with Staff Payroll.
 */
export const CLASSIFICATION = /\b(outside compan(y|ies)|compan(y|ies)|firms?|organi[sz]ations?|external|third[- ]part(y|ies)|suppliers?|suppl(y|ies|ied) us|vendors?|contractors?|customers?|clients?|employees?|landlords?|tenants?|creditors?|debtors?|shareholders?|directors?|ingredients?|utilit(y|ies)|rents?|rental|salar(y|ies)|wages?|marketing|insurance|inventory|sales|turnover)\b/i;

/** A role that was retired on 11 November 2026. What is open is Finance's, so nothing is with that team, whatever a sentence cites. */
export const RETIRED_TEAM = /\btechnical[\s-]+(?:team|review\w*|staff|department)\b/i;

/** Catalogue counterparties a text names, by full name or by its distinctive first word (e.g. "Borneo", "GrabFood"). */
export function namedCounterparties(text: string, counterparties: string[]): string[] {
    const t = text.toLowerCase(), first = (n: string) => n.toLowerCase().split(/\s+/)[0].replace(/[^a-z0-9]/g, ''), full = new Set(counterparties.filter(n => t.includes(n.toLowerCase())));
    // "Kilat Demo Trading" does not name "Demo Bank" as well: a first word counts only outside the names that stand there in full.
    const rest = withoutNames(t, [...full], true);
    return counterparties.filter(n => full.has(n) || (first(n).length > 3 && new RegExp(`\\b${first(n)}\\b`).test(rest)));
}
/** The text with every named counterparty removed, so a name like "POS Sales Settlement" is never read as a claim. `wholeWords` leaves "GrabFood" whole when only "Grab" is removed. */
export function withoutNames(text: string, counterparties: string[], wholeWords = false) {
    const edge = (side: '<!' | '!') => wholeWords ? `(?${side}[\\p{L}\\p{N}])` : '';
    return [...counterparties].sort((a, b) => b.length - a.length).reduce((t, n) => t.replace(new RegExp(edge('<!') + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + edge('!'), wholeWords ? 'giu' : 'gi'), ' '), text);
}

/**
 * Refused before any model call:
 * - advice and allegations (the rule-based answerer's own pattern);
 * - measures cash records cannot establish (its UNSUPPORTED pattern, plus sales and turnover);
 * - classifications the records do not contain, unless the question itself names the counterparty
 *   ("How much did we pay our supplier Borneo Fresh Supplies?" is answerable; "Which supplier…" is not).
 */
export function preCheck(question: string, counterparties: string[] = []): Refusal | null {
    const q = question.toLowerCase().replace(/[-_/]/g, ' ');
    if (ADVICE.test(q)) return ALLEGATION.test(q) ? 'ALLEGATION' : 'ADVICE';
    const rest = withoutNames(q, counterparties);
    if (UNSUPPORTED.test(rest) || /\b(sales|turnover)\b/.test(rest)) return 'UNSUPPORTED_MEASURE';
    if (CLASSIFICATION.test(rest) && !namedCounterparties(q, counterparties).length) return 'CLASSIFICATION_NOT_RECORDED';
    return null;
}

export type PlanVerdict = { kind: 'QUERIES'; queries: ToolCall[]; checks: GateCheck[] } | { kind: 'REFUSED'; reason: Refusal; checks: GateCheck[] } | { kind: 'INVALID'; checks: GateCheck[] };
export function verifyPlan(raw: unknown, cat: Catalogue): PlanVerdict {
    const parsed = planSchema(cat).safeParse(raw);
    const checks: GateCheck[] = [{ id: 'plan-schema', label: 'Plan uses only catalogue tools and values', passed: parsed.success, detail: parsed.success ? 'Valid' : parsed.error.issues.slice(0, 2).map(i => `${i.path.join('.')}: ${i.message}`).join('; ') }];
    if (!parsed.success) return { kind: 'INVALID', checks };
    const { plan } = parsed.data;
    if (plan.kind === 'REFUSE') return { kind: 'REFUSED', reason: plan.reason, checks };
    const unique = [...new Map(plan.queries.map(q => [JSON.stringify(q), q])).values()];
    return { kind: 'QUERIES', queries: unique, checks };
}

export type Segment = { text: string } | { value: string; ref: string; label: string; sources: SourceRef[] };
export type DerivedFact = { id: string; label: string; value: Value; from: string[] };
export type AnswerVerdict = {
    decision: 'ACCEPTED' | 'WITHHELD' | 'INSUFFICIENT';
    checks: GateCheck[]; sentences: Segment[][] | null; cited: string[]; derived: DerivedFact[]; missing: string | null;
};

const PLACEHOLDER = /\{(F\d{1,3}|D[1-4])(?:\.([A-Za-z]{1,24}))?\}/g;
/** The counts of `tally()` by the name of their field, with the words that every page uses for them. */
const COUNT_OF = { onBothSides: /both sides|as well/i, entriesReady: /ready/i, notAtBank: /bank/i };
const CALLED = /\{(F\d{1,3}|D[1-4])(?:\.([A-Za-z]{1,24}))?\}[^{}.;]*?\b(on both sides|in (?:your|the) books as well|ready to (?:enter|be entered)|not (?:yet )?at the bank)\b/gi;
/** Count words. "one"/"once" included: "There was one payment" is a count claim; only the idioms "one of" and "no one" are not. */
const NUMBER_WORDS = /\b(zero|one|once|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|dozen|half|twice|double|triple|percent|per cent)\b/i;
const COUNT_IDIOMS = /\b(one of)\b/gi;
/** Exclusivity claims ("no one other than X was paid") assert something about every other counterparty; no fact establishes that. */
const EXCLUSIVITY = /\b(no one|nobody|none other|no other)\b/i;
/** Clause boundaries: a rank word describes the entity in its own clause ("X was second, ahead of Y" ranks X, not Y). */
const CLAUSE = /[,;:]|\b(?:and|but|while|whereas|ahead of|behind|followed by|than)\b/i;
/** Rank words; each must match a cited fact's own rank label ("Counterparty #2", "Earliest #1"). */
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const MONTH_WORDS = /\b(january|february|march|april|june|july|august|september|october|november|december|januari|februari|mac|mei|jun|julai|ogos|oktober|disember)\b/i;
const MONTH_NAMES = [['january', 'januari'], ['february', 'februari'], ['march', 'mac'], ['april'], ['may', 'mei'], ['june', 'jun'], ['july', 'julai'], ['august', 'ogos'], ['september'], ['october', 'oktober'], ['november'], ['december', 'disember']];
/** Accounting conclusions, causes, advice and allegations the cash records cannot support. */
const CONCLUSIONS = /\b(profit\w*|loss[- ]making|revenues?|income|earnings|margins?|ebitda|expenses?|tax(es|ation)?|vat|gst|sst|solven\w*|insolven\w*|bankrupt\w*|liquidity|healthy|unhealthy|fraud\w*|embezzl\w*|launder\w*|theft|stole|steal\w*|illegal|crim(e|es|inal)|guilty|errors?|mistakes?|intentional\w*|deliberate\w*|because|caused|causes?|due to|likely|probably|perhaps|presumably|possibly|should|recommend\w*|advi[cs]e\w*|must|ought|invest\w*)\b/i;
const VOCABULARY = new Set(['MYR', 'RM', 'I', 'AI', 'The', 'This', 'These', 'There', 'It', 'In', 'Of', 'On', 'At', 'For', 'From', 'To', 'And', 'With', 'Bank', 'Ledger', 'Money', 'Net', 'Total', 'No', 'None', 'Your', 'All', 'Each', 'A', 'An', 'By', 'As', 'Over']);

/**
 * Ordinary words that may open a sentence. A capital there is only grammar for these; any other opening word may be a name,
 * so it must come from the question or the facts ("Acme paid us ..."). A word missing here costs one correction, never a
 * wrong answer, so add plain words only and never one that could be a business.
 */
const OPENERS = new Set(('fingence a about above according across actually additionally after again against all almost already also although altogether always among amounts an and any anything apart are around as aside at balance bank based because before being below beside besides beyond books both briefly but by can cash checking checks compared comparing confidence confirmed consider correcting counting currently deposits despite differences do does during each earlier either else even every everything exactly except excluding fees fewer figures finally financing first for forecasts from further given going half he her here how however i if in including incoming individually initial instead investing is it its just keep largest last later ledger less let like listed look looking matched matching missing money month monthly months more moreover most mostly movements much my net neither next no none nor not note nothing now of on once one only open opening operating or other others otherwise our outgoing outside over overall payments payouts per please processing receipts records refunds regular remaining right same second see seen separately settled she similarly since small smaller so some someone something sorry spending stated still such taken taking that the their them then there these they things this those though through throughout thus to today together total totals transactions try two under unfortunately unlike unmatched until unusual up using was we well were what whatever when where whether which while who whoever why with withdrawals within without yes yet you your '
    + 'ask avoid build choose collect cut decide ensure focus follow grow improve increase invest lower move pay plan prepare raise record reduce review save send spend start stop talk tell '
    + 'january february march april may june july august september october november december').split(' '));
/** Whether a word may open a sentence without being read as a name. */
export const opensOrdinarily = (word: string) => OPENERS.has(word.toLowerCase().replace(/'(?:s|re|ve|d|ll|m|t)$/, ''));
/** A text's opening words, one per sentence: at its start, and after a full stop, question or exclamation mark. */
const OPENING = /(^|[.!?]["')\]]*\s+)(["'(\[]*)([A-Z][A-Za-z']*)/g;

function fieldOf(f: Fact, field: string | null | undefined) { return f.fields[field ?? f.primary]; }
function derive(d: NonNullable<Extract<Answer['answer'], { kind: 'ANSWERED' }>['derived']>[number], facts: Map<string, Fact>): DerivedFact | string {
    const a = fieldOf(facts.get(d.a)!, d.aField), b = fieldOf(facts.get(d.b)!, d.bField);
    if (!a || !b) return `${d.id}: unknown field`;
    const amount = (v: Value) => v.kind === 'MONEY' ? BigInt(v.cents) : v.kind === 'COUNT' ? BigInt(v.n) : null;
    const x = amount(a), y = amount(b);
    if (x === null || y === null || a.kind !== b.kind) return `${d.id}: ${d.op} needs two amounts or two counts`;
    if (a.kind === 'MONEY' && b.kind === 'MONEY' && a.currency !== b.currency) return `${d.id}: different currencies`;
    const label = `${d.op === 'DIFFERENCE' ? 'Difference' : d.op === 'SUM' ? 'Sum' : 'Share'} of ${d.a}${d.aField ? '.' + d.aField : ''} and ${d.b}${d.bField ? '.' + d.bField : ''} (computed by FinGence)`;
    if (d.op === 'SHARE_PERCENT') {
        if (y === 0n || x < 0n || y < 0n || x > y) return `${d.id}: a share needs 0 ≤ part ≤ whole and a non-zero whole`;
        return { id: d.id, label, value: { kind: 'PERCENT', tenths: Number((x * 2000n / y + 1n) / 2n) }, from: [d.a, d.b] };
    }
    const v = d.op === 'DIFFERENCE' ? x - y : x + y;
    return { id: d.id, label, value: a.kind === 'MONEY' ? { kind: 'MONEY', cents: v.toString(), currency: a.currency } : { kind: 'COUNT', n: Number(v) }, from: [d.a, d.b] };
}

/**
 * Three options, all left out by the Groq path. `headings` takes out words the conclusions check may skip, given a sentence
 * as written and the facts it cites. `manySentences` reads every sentence inside one text, the first too: its opening word is an ordinary word
 * or a name to check like any other. `ownNames` are FinGence's page names.
 */
export function verifyAnswer(raw: unknown, facts: Fact[], ctx: { question: string; catalogue: Catalogue; headings?: (text: string, cited: Fact[]) => string; manySentences?: boolean; ownNames?: string[] }): AnswerVerdict {
    const checks: GateCheck[] = [], result = (decision: AnswerVerdict['decision'], extra: Partial<AnswerVerdict> = {}): AnswerVerdict => ({ decision, checks, sentences: null, cited: [], derived: [], missing: null, ...extra });
    const gate = (id: string, label: string, problems: string[]) => { checks.push({ id, label, passed: !problems.length, detail: problems.length ? problems.slice(0, 3).join('; ') : 'Passed' }); return !problems.length; };
    const parsed = answerSchema(facts.map(f => f.id)).safeParse(raw);
    if (!gate('answer-schema', 'Answer matches the strict grounded-answer schema', parsed.success ? [] : parsed.error.issues.slice(0, 2).map(i => `${i.path.join('.')}: ${i.message}`))) return result('WITHHELD');
    const answer = parsed.data!.answer;
    if (answer.kind === 'INSUFFICIENT') return result('INSUFFICIENT', { missing: answer.missing });
    const byId = new Map(facts.map(f => [f.id, f]));

    // 1. Derivations are computed here, never by the model.
    const derived: DerivedFact[] = [], derivationProblems: string[] = [];
    for (const d of answer.derived) { const r = derive(d, byId); if (typeof r === 'string') derivationProblems.push(r); else derived.push(r); }
    if (new Set(answer.derived.map(d => d.id)).size !== answer.derived.length) derivationProblems.push('a derivation ID is used twice');
    if (!gate('derived', 'Derived figures are computed from two verified facts', derivationProblems)) return result('WITHHELD');
    const derivedById = new Map(derived.map(d => [d.id, d]));

    // 2. Every placeholder resolves and is cited by its sentence; no stray braces remain.
    const resolution: string[] = [];
    for (const [i, s] of answer.sentences.entries()) {
        for (const m of s.text.matchAll(PLACEHOLDER)) {
            const [, id, field] = m, f = byId.get(id), d = derivedById.get(id);
            if (!f && !d) resolution.push(`sentence ${i + 1}: {${id}} is not a fact of this answer`);
            else if (f && field && !f.fields[field]) resolution.push(`sentence ${i + 1}: {${id}.${field}} has no such field`);
            else if (d && field) resolution.push(`sentence ${i + 1}: derived {${id}} has no fields`);
            if (!s.cites.includes(id as never)) resolution.push(`sentence ${i + 1}: {${id}} is not in its citations`);
        }
        if (/[{}]/.test(s.text.replace(PLACEHOLDER, ''))) resolution.push(`sentence ${i + 1}: malformed placeholder`);
        for (const c of s.cites) if (!byId.has(c) && !derivedById.has(c)) resolution.push(`sentence ${i + 1}: cites undefined ${c}`);
    }
    if (!gate('placeholders', 'Every figure is a placeholder for a cited, verified fact', resolution)) return result('WITHHELD');

    // 3. The free text carries no figure, date, percentage or record identifier of its own. A bare month name is
    // allowed only when it is the month of a cited period/date fact (no year: digits stay banned). A one-month processing
    // also allows its own month. In a multi-month processing a month name must be the month of a single-month fact cited
    // in THAT sentence: a whole-range fact never vouches for one month inside it.
    const free = answer.sentences.map(s => s.text.replace(PLACEHOLDER, ' '));
    const expand = (cites: string[]) => cites.flatMap(c => derivedById.get(c)?.from ?? [c]);
    const citedIds = new Set(expand(answer.sentences.flatMap(s => s.cites)));
    const factMonths = (ids: Iterable<string>) => [...ids].flatMap(id => Object.values(byId.get(id)?.fields ?? {}).flatMap(v => v.kind === 'PERIOD' ? (v.ym.includes('/') ? [] : [+v.ym.slice(5, 7)]) : v.kind === 'DATE' ? [+v.iso.slice(5, 7)] : []));
    const single = !ctx.catalogue.scope.period.includes('/');
    const answerMonths = new Set([+ctx.catalogue.scope.period.slice(5, 7), ...factMonths(citedIds)]);
    const monthsFor = (i: number) => single ? answerMonths : new Set(factMonths(expand(answer.sentences[i].cites)));
    const unverifiedMonth = (t: string, i: number) => {
        const months = [...monthsFor(i)], rest = months.length ? t.replace(new RegExp(`\\b(${months.flatMap(m => MONTH_NAMES[m - 1]).join('|')})\\b`, 'gi'), ' ') : t;
        return MONTH_WORDS.test(rest) || /\bMay\b/.test(rest);
    };
    const figures = free.flatMap((t, i) => { const counted = t.replace(COUNT_IDIOMS, ' '); return [/\d/.test(t) ? `sentence ${i + 1}: digits outside placeholders` : '', NUMBER_WORDS.test(counted) ? `sentence ${i + 1}: number word "${counted.match(NUMBER_WORDS)![0]}"` : '', EXCLUSIVITY.test(t) ? `sentence ${i + 1}: an exclusivity claim ("${t.match(EXCLUSIVITY)![0]}") no fact establishes` : '', unverifiedMonth(t, i) ? `sentence ${i + 1}: a month name that is not a verified period of this answer` : '', /%/.test(t) ? `sentence ${i + 1}: percentage outside a placeholder` : ''].filter(Boolean); });
    if (!gate('no-free-figures', 'No amount, count, date, percentage or identifier typed by the model', figures)) return result('WITHHELD');
    // 3b. A rank word ("second-largest", "the third") must be the rank of the entity it describes: the ranked facts
    // placed in its own clause must have exactly the ranks the clause states. A rank clause with no entity of its own is
    // an appositive: of the entity just before it only when the phrase is set off by commas after that entity
    // ("{F2.name}, the second-largest payee, …"); otherwise, across a conjunction or any other boundary, of the entity
    // just after it ("… and the second-largest payee, {F2.name}, …"). That entity must match exactly. Citing some other fact of that
    // rank elsewhere does not count.
    const rankOf = (id: string) => { const m = /#(\d+)/.exec(byId.get(id)?.label ?? ''); return m ? Number(m[1]) : null; };
    const ranks = answer.sentences.flatMap((s, i) => {
        // Split keeping the delimiters: parts alternate clause, delimiter, clause, …
        const parts = s.text.split(new RegExp(`(${CLAUSE.source})`, 'gi'));
        const delimiters = parts.filter((_, n) => n % 2 === 1).map(d => d.trim());
        const clauses = parts.filter((_, n) => n % 2 === 0).map(c => ({
            stated: ORDINALS.flatMap((word, n) => new RegExp(`\\b${word}\\b`, 'i').test(c.replace(PLACEHOLDER, ' ')) ? [n + 1] : []),
            ranked: [...c.matchAll(PLACEHOLDER)].flatMap(([, id]) => { const r = rankOf(id); return r === null ? [] : [r]; }),
        }));
        return clauses.flatMap((c, k) => {
            if (!c.stated.length) return [];
            const matches = (ranked: number[]) => ranked.length > 0 && new Set(ranked).size === new Set(c.stated).size && ranked.every(r => c.stated.includes(r));
            // Backward only for a true appositive: a comma before the phrase, and a comma or the sentence end after it.
            const before = clauses[k - 1]?.ranked ?? [];
            const appositive = k > 0 && delimiters[k - 1] === ',' && (k === clauses.length - 1 || delimiters[k] === ',') && before.length > 0;
            const same = matches(c.ranked.length ? c.ranked : appositive ? before : clauses[k + 1]?.ranked ?? []);
            return same ? [] : [`sentence ${i + 1}: "${ORDINALS[c.stated[0] - 1]}" is not the rank of the entity it describes`];
        });
    });
    if (!gate('ranks', 'Rank words match the rank of a cited fact', ranks)) return result('WITHHELD');

    // 4. Entities: a known name must come from a cited fact; any other proper name must appear in the question or the facts.
    const cited = [...new Set(answer.sentences.flatMap(s => s.cites).flatMap(c => derivedById.get(c)?.from ?? [c]))];
    const citedText = cited.flatMap(id => Object.values(byId.get(id)!.fields).filter(v => v.kind === 'TEXT').map(v => (v as { text: string }).text.toLowerCase()));
    const known = [ctx.catalogue.scope.businessName, ...ctx.catalogue.counterparties];
    const corpus = [...ctx.ownNames ?? [], ctx.question, ...facts.map(f => f.label), ...citedText, ...known].join(' ').toLowerCase();
    const entityProblems: string[] = [];
    for (const [i, said] of free.entries()) {
        // The role, only in this phrase: alone, the word is a name like any other.
        const t = said.replace(/\bfor Finance to check\b/g, 'to check');
        for (const name of ctx.catalogue.counterparties) if (t.toLowerCase().includes(name.toLowerCase()) && !citedText.some(v => v.includes(name.toLowerCase()))) entityProblems.push(`sentence ${i + 1}: names ${name} without citing a fact about it`);
        const words = (ctx.manySentences ? t.trim().replace(OPENING, (m, before, quote, w) => opensOrdinarily(w) ? before + quote + w.toLowerCase() : m).split(/\s+/) : t.trim().split(/\s+/).slice(1)).map(w => w.replace(/^[^A-Za-z]+|[^A-Za-z'&]+$/g, '')).filter(w => /^[A-Z]/.test(w));
        for (const w of words) if (!VOCABULARY.has(w) && !corpus.includes(w.toLowerCase())) entityProblems.push(`sentence ${i + 1}: unrecognised name "${w}"`);
    }
    if (!gate('entities', 'Every named counterparty or entity comes from a cited fact', entityProblems)) return result('WITHHELD');

    // 5. No conclusion the cash records cannot support (accounting classification, cause, advice, allegation).
    const plainText = free.map(t => withoutNames(t, known));
    const conclusions = plainText.flatMap((t, i) => { const said = ctx.headings ? withoutNames(ctx.headings(answer.sentences[i].text, expand(answer.sentences[i].cites).map(id => byId.get(id)!)).replace(PLACEHOLDER, ' '), known) : t, m = said.match(CONCLUSIONS); return m ? [`sentence ${i + 1}: "${m[0]}"`] : []; });
    if (!gate('conclusions', 'No unsupported accounting conclusion, cause, advice or allegation', conclusions)) return result('WITHHELD');
    // 5b. No role or category the records do not contain (a correctly cited payee is not thereby a "supplier"),
    // unless the question itself used that word about a counterparty it named.
    const questionTerms = new Set((withoutNames(ctx.question, known).match(new RegExp(CLASSIFICATION, 'gi')) ?? []).map(w => w.toLowerCase()));
    const classification = plainText.flatMap((t, i) => (t.match(new RegExp(CLASSIFICATION, 'gi')) ?? []).filter(w => !questionTerms.has(w.toLowerCase()) || !namedCounterparties(ctx.question, ctx.catalogue.counterparties).length).map(w => `sentence ${i + 1}: "${w}" is not a classification the records contain`));
    if (!gate('classification', 'No supplier, customer, employee or payment-category claim the records do not contain', classification)) return result('WITHHELD');
    // 5c. A comparison stated with a negative amount reads as a double negative ("lower than the ledger by −MYR 2,692.92").
    const COMPARISON = /\b(lower|higher|less|more|greater|smaller|below|above|exceed\w*|short\w*|behind|ahead)\b/i;
    const negative = (s: { text: string }) => [...s.text.matchAll(PLACEHOLDER)].some(([, id, field]) => { const v = byId.get(id) ? fieldOf(byId.get(id)!, field) : derivedById.get(id)?.value; return v?.kind === 'MONEY' && v.cents.startsWith('-'); });
    // A direction verb followed by "by" and a negative amount ("decreased by −MYR 10,813.01") is the same double negative.
    const DIRECTION_BY = /\b(decreas\w*|increas\w*|declin\w*|fell|fall\w*|dropp?\w*|rose|ris(?:e|es|en|ing)|grew|grow\w*|reduc\w*|went (?:up|down))\s+by\s+\{(F\d{1,3}|D[1-4])(?:\.([A-Za-z]{1,24}))?\}/gi;
    const negativeValue = (id: string, field: string | undefined) => { const v = byId.get(id) ? fieldOf(byId.get(id)!, field) : derivedById.get(id)?.value; return v?.kind === 'MONEY' && v.cents.startsWith('-'); };
    const signWording = answer.sentences.flatMap((s, i) => [
        ...(COMPARISON.test(free[i]) && negative(s) ? [`sentence ${i + 1}: "${free[i].match(COMPARISON)![0]}" with a negative amount`] : []),
        ...[...s.text.matchAll(DIRECTION_BY)].filter(([, , id, field]) => negativeValue(id, field)).map(([, verb]) => `sentence ${i + 1}: "${verb} by" with a negative amount`),
    ]);
    if (!gate('sign-wording', 'Comparisons are not stated with a negative amount', signWording)) return result('WITHHELD');

    // 5d. How an anomaly was resolved is a fact, not wording: a sentence that calls a record flagged (or unconfirmed) may
    // cite only records FinGence flagged, and one that calls a record confirmed or known may cite only confirmed ones.
    // "The books do not confirm it" is FinGence's own way to say flagged. Only the books, and only about the record itself: that
    // something else is not confirmed ("the statement does not confirm the invoice date") claims neither.
    const NOT_CONFIRM = String.raw`\b(?:(?:do|does|did|could)(?: not|n['’]t)|can(?:not| not|['’]t)) (?:yet )?confirm\b`;
    const BOOKS_DO_NOT = new RegExp(String.raw`\b(?:books|ledger)\b[^.,;:]{0,30}?${NOT_CONFIRM}(?=\s*(?:$|[.,;:)]|(?:it|them|either|and|but|or|so)\b|(?:this|that|the|these|those)\s+(?:payments?|receipts?|records?|transactions?|items?|entry|entries|one|ones)\b(?!['’]|\s+(?:date|amount|reference|description|method|terms?|details?|name)\b)))`, 'i');
    const FLAGGED_WORDS = /\b(flag\w*|unconfirmed|not confirmed|unresolved|unexplained|needs? (attention|review|investigation))\b/i;
    const NEGATED_FLAG = /(\bnot|\bnever|n't|\bno longer)\s+(been\s+|be\s+)?flag\w*/i;
    const CONFIRMED_WORDS = /\b(confirm(ed|s)?|corroborat\w*|known transactions?|recorded in (your|the) books|no action needed)\b/i;
    const outcomeOf = (id: string) => { const v = byId.get(id)?.fields.outcome; return v?.kind === 'TEXT' ? (v.text.startsWith('Flagged') ? 'FLAGGED' : 'CONFIRMED') : null; };
    // A flagged payment can be in the books, such as an invoice paid twice: then "the books do not confirm it" is untrue.
    // Only a claim that the books lack the record: "not only in your books" and "not a duplicate in the books" claim no such thing.
    const BOOKS = String.raw`(?:(?:the|your|our)\s+)?(?:books|ledger)\b`, DENY = String.raw`(?:not|never|n['’]t)`;
    const MISSING = new RegExp([
        String.raw`\b(?:is|are|was|were|be|been|appears?|does|do|did)\s*${DENY}\s+(?:yet\s+|been\s+|be\s+)?(?:(?:recorded|booked|entered|found|shown|listed|held|appear|present)\s+)?(?:in|on)\s+${BOOKS}`,
        String.raw`\b(?:missing|absent)\s+(?:from|in)\s+${BOOKS}`, String.raw`\b(?:no|nothing|without an?)\s+(?:(?:matching\s+)?(?:entry|entries|record|records)\s+)?(?:for it\s+)?in\s+${BOOKS}`,
        String.raw`\b(?:books|ledger)\s+(?:do|does|did)\s*${DENY}\s+(?:yet\s+)?(?:show|record|hold|have|contain|list|explain|include)\b`, String.raw`\b(?:books|ledger)\s+(?:never\s+\w+|(?:hold|have|show|contain)s?\s+(?:no|nothing)\b)`,
    ].join('|'), 'i');
    const inTheBooks = (id: string) => { const v = byId.get(id)?.fields.outcome; return v?.kind === 'TEXT' && v.text.startsWith('Flagged: the books hold it'); };
    const outcomes = answer.sentences.flatMap((s, i) => {
        const cited = expand(s.cites).map(id => [id, outcomeOf(id)] as const).filter(([, o]) => o);
        // "was not flagged" says the record was NOT flagged: a negated flag is a confirmed claim, never a flagged one.
        const t = free[i], unnegated = t.replace(new RegExp(NEGATED_FLAG.source, 'gi'), ' ');
        const says = FLAGGED_WORDS.test(unnegated) || BOOKS_DO_NOT.test(t) ? 'FLAGGED' : NEGATED_FLAG.test(t) || CONFIRMED_WORDS.test(t.replace(new RegExp(NOT_CONFIRM, 'gi'), ' ')) ? 'CONFIRMED' : null;
        // "It is recorded in your books" is true of such a payment, and does not call it settled.
        const onlyBooked = says === 'CONFIRMED' && !NEGATED_FLAG.test(t) && !/\b(confirm(ed|s)?|corroborat\w*|known transactions?|no action needed)\b/i.test(t);
        const denied = BOOKS_DO_NOT.test(t) || MISSING.test(t) ? cited.filter(([id]) => inTheBooks(id)).map(([id]) => `sentence ${i + 1}: says that the books do not confirm ${byId.get(id)!.label}, but they hold it`) : [];
        // A payee may be called that, so names are left out first.
        const team = RETIRED_TEAM.exec(withoutNames(t, ctx.catalogue.counterparties));
        if (team) denied.push(`sentence ${i + 1}: there is no "${team[0]}". What is open is for Finance to check`);
        const ordinary = says ? cited.filter(([id, o]) => o !== says && !(onlyBooked && inTheBooks(id))).map(([id]) => `sentence ${i + 1}: calls ${byId.get(id)!.label} ${says === 'FLAGGED' ? 'flagged' : 'confirmed'}, but it was ${says === 'FLAGGED' ? 'confirmed by the books' : 'flagged'}`) : [];
        return [...new Set([...denied, ...ordinary])];
    });
    if (!gate('outcomes', 'A record called flagged or confirmed was resolved that way', outcomes)) return result('WITHHELD');

    // 5e. "On both sides", "ready to enter" and "not at the bank yet" are counts that every page shows, so only the figure of that name may be
    // called so: another count that is also about bank and books would be a second number for the same thing. "A of B bank records" is about A.
    const counts = answer.sentences.flatMap((s, i) => [...(/\.exactMatchingCount\}/.test(s.text) && !/\bexact(?:ly)? match/i.test(s.text) ? [`sentence ${i + 1}: exactMatchingCount is only what exact matching found or left before the rules, so the sentence must say "exact matching"`] : []), ...[...s.text.replace(/\}\s+of\s+(?:the\s+|your\s+)?\{F\d{1,3}\.bankRecords\}/g, '}').matchAll(CALLED)].flatMap(([, id, field, said]) => {
        const f = byId.get(id), v = f ? fieldOf(f, field) : derivedById.get(id)?.value, name = Object.entries(COUNT_OF).find(([, words]) => words.test(said))![0];
        return v?.kind !== 'COUNT' || (f && (field ?? f.primary) === name) ? [] : [`sentence ${i + 1}: "${said}" is the figure ${name}, not {${id}${field ? `.${field}` : ''}}`];
    })]);
    if (!gate('counts', 'What is on both sides, ready to enter or not at the bank yet is the figure of that name', counts)) return result('WITHHELD');

    // 6. What the question names (a counterparty or a month) must be what the cited facts are about.
    const q = ctx.question.toLowerCase(), citedFacts = cited.map(id => byId.get(id)!);
    const about = (needle: string) => citedFacts.some(f => f.label.toLowerCase().includes(needle) || Object.values(f.fields).some(v => formatValue(v).toLowerCase().includes(needle)));
    const asked = namedCounterparties(q, ctx.catalogue.counterparties).map(n => n.toLowerCase());
    const relevance = asked.filter(n => !about(n)).map(n => `the question names ${n} but no cited fact is about it`);
    if (!gate('relevance', 'Cited facts are about what the question names', relevance)) return result('WITHHELD');

    // Render: code substitutes every value.
    const sentences = answer.sentences.map(s => {
        const out: Segment[] = []; let last = 0;
        for (const m of s.text.matchAll(PLACEHOLDER)) {
            if (m.index! > last) out.push({ text: s.text.slice(last, m.index) });
            const [, id, field] = m, f = byId.get(id), d = derivedById.get(id)!;
            out.push(f ? { value: formatValue(fieldOf(f, field)), ref: field ? `${id}.${field}` : id, label: f.label, sources: f.sources } : { value: formatValue(d.value), ref: id, label: d.label, sources: d.from.flatMap(x => byId.get(x)!.sources) });
            last = m.index! + m[0].length;
        }
        if (last < s.text.length) out.push({ text: s.text.slice(last) });
        return out;
    });
    return result('ACCEPTED', { sentences, cited, derived });
}
