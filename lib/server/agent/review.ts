import 'server-only';
import { comparableName } from '../../poc-anomalies/source';
import type { AnswerContext, CheckedPart, NextStep } from '../../fin/answer';
import { periodCategories } from '../../fin/question-filter';
import { needsYou } from '../../demo/attention';
import { NEEDS_A_PERSON, saysWhatIsOpen, saysWhatNeedsYou } from '../../fin/tools';
import type { Fact } from '../../grounded-qa/facts';
import { catalogue, type GroundingIndex } from '../../grounded-qa/tools';
import { claudeDoes, type ClaudeDeps, type ClaudeStopReason } from '../ai/claude';
import { runAgent, type AgentOutcome } from './loop';
import { periodMessage } from './question';
import type { AgentEnv } from './tools';

/**
 * Fin's own review of a run: nobody asked a question, so Claude decides what to look into, follows up on what it finds and
 * says what matters, at most three things. It has the same read-only tools, rules and checks as a question. What it must
 * not decide is what is open: the first finding rests on the list Today shows, so an open payment cannot go unsaid.
 * Where the month-end check is on, that check goes through every open item, so the review gives only their number and total and
 * looks at the rest of the period: nobody reads, or pays for, the same thing twice.
 */
export const FINDINGS = ['finding 1', 'finding 2', 'finding 3'];
const TASK = `Review this period before the person asks anything, as a careful colleague would before the month is closed.
INVESTIGATE FIRST. Start with needs_you, anomalies, reconciliation, biggest_changes and cash_plan in one turn. Then follow up on what stands out
until you can explain it or know that the records cannot: a detail of the record (exception_detail, anomaly_detail), where it came from
(record_source), a possible match (candidate_matches, then check_match) or an earlier month (monthly_history). For a payment that needs a
person, always look for the same payee in the earlier months (transactions with from and to): a payment like the ones before it is a gap in
the books, and a payee never seen before is a different question. Do not follow up on what the rules already settled unless it changes what the person would do.
THEN REPORT what matters most, most important first, one part for each topic. "finding 1" is needed; leave out "finding 2" and
"finding 3" unless each tells the person something they would want to know and the one before it does not.
- "finding 1" says what still needs a person, from needs_you: the largest record, why it is open, and what you checked about it.
  If the list is empty, say so from its count in one sentence.
- Each other finding is one thing: an unusual payment and what the books say about it, spending that runs high (high_spending, when
  "spendingRunsHigh" is in the first message), a large change, or cash planned to run low.
- Two to four short sentences each. Say what the records show and what you checked, then what is left to find out.
- Say why a record is open only with {F.needsYouBecause} from needs_you, as in "It needs a person: {F2.needsYouBecause}." Never write "because".
- Never give a record's ID: the reader is a finance person, so name a record by its payee, date and amount. Leave out fields that hold
  an ID, such as recordId, id, bookedAs and an outcome that names one, and say in plain words whether the books hold it.
- biggest_changes gives net movements, where money out has a minus. To say what was paid, use "moneyOut" from categories.
- Name each month with a period field, never "the earlier period".
- Report only what you looked up. If nothing else matters, one finding is the right answer.`;

/** The same job beside the month-end check, which looks into the open items itself. */
const TASK_BESIDE = `Review this period before the person asks anything, as a careful colleague would before the month is closed.
The month-end check goes through every open item on its own, right beside your review. So look into none of them and describe none of them:
your job is what the person would otherwise not hear about.
INVESTIGATE FIRST. Start with needs_you, biggest_changes, cash_plan and anomalies in one turn. Then choose the one or two things that matter most
apart from the open items, and look up everything you need about them together in one more turn: the category behind a change (categories),
the earlier months (monthly_history), or the payments behind it (transactions). Then write. A change you cannot explain by then is
still worth saying, with what is left to find out.
THEN REPORT what matters most, most important first, one part for each topic. "finding 1" is needed; leave out "finding 2" and
"finding 3" unless each tells the person something they would want to know and the one before it does not.
- "finding 1" is one sentence, from the first fact of needs_you, in these words with its fields filled in: "Still waiting for a person in
  {F1.period}: {F1.needYou}, worth {F1.total} in total." Name no record, no payee and no reason.
- Each other finding is one thing: spending that runs high (high_spending, when "spendingRunsHigh" is in the first message: look it up
  in the first turn), a large change and what is behind it, cash planned to run low, or a payment that looks unusual but is
  not open. When an open item is behind it, say the change and leave the item out.
- Two to four short sentences each for those. Say what the records show and what you checked, then what is left to find out.
- Never write "because". Never give a record's ID: name a record by its payee, date and amount. Leave out fields that hold an ID, such as
  recordId, id, bookedAs and an outcome that names one, and say in plain words whether the books hold it.
- biggest_changes gives net movements, where money out has a minus. To say what was paid, use "moneyOut" from categories.
- Name each month with a period field, never "the earlier period".
- Report only what you looked up. If nothing else matters, one finding is the right answer.`;

/** Record IDs are for Admins (the technical pages show them), and everyone reads what Fin writes by itself: no ID, filled in or typed. */
export function namesARecord(part: CheckedPart, byId: Map<string, Fact>): string | null {
    const cited = part.cited.flatMap(id => byId.get(id) ?? []);
    // This one outcome (lib/grounded-qa/tools.ts) names the records of the other side, which are not among the fact's own.
    const other = cited.flatMap(f => f.fields.outcome?.kind === 'TEXT' ? /^Confirmed by the books \((.+)\); no action needed$/.exec(f.fields.outcome.text)?.[1].split(', ') ?? [] : []);
    const ids = [...cited.flatMap(f => f.sources.map(x => x.id)), ...other].filter(id => id.length > 3), said = part.sentences.flat().map(s => 'text' in s ? s.text : s.value), named = said.find(t => ids.some(id => t.includes(id)));
    return named ? `"${named.trim().slice(0, 60)}" is or holds a record's ID. Name the record by its payee, date and amount instead` : null;
}

const TOP = '(?:largest|biggest|highest|greatest|latest|last|most recent|smallest|lowest)', OLD = '(?:earlier|previous|prior|preceding)', KIND = '(?: (?:payment|amount|one|sum)s?)?';
/** What may stand between "the largest earlier payment" and its figure. "Is far below" is not there: that figure is another payment's. */
const IS = '(?:[\\s,:(–—-]|was|is|were|of|at|on|only|just|came to|to them|to this payee|to the same payee|by date)*';
const CALLED_EARLIER = [
    new RegExp(`\\b(?:${TOP} ${OLD}|${OLD} ${TOP})${KIND}${IS}#(\\d+)#`, 'gi'),
    new RegExp(`\\b${TOP}\\b[^.;#]{0,40}?\\bbefore (?:it|this|that|then)(?: (?:day|date|one|payment))?${IS}#(\\d+)#`, 'gi'),
    new RegExp(`#(\\d+)#,? (?:was|is) (?:the|their|its) (?:${TOP} ${OLD}|${OLD} ${TOP})\\b`, 'gi'),
];
const LATE = /\b(?:latest|last|most recent)\b/i;
/** "… the largest before it was A on that day, and the latest was B": B is still about the earlier ones. */
const GOES_ON = new RegExp(`^(?: on #\\d+#)?,? (?:and|while) the ${TOP}${KIND} (?:was|is) #(\\d+)#`, 'i');
/**
 * "The largest earlier payment was …" names a payment from before the open one it is compared with. The figures of a wrong one are
 * real, so no other check sees it: the open payment itself, or one that came after it. `latest`: the payee and the day of the last payment before the open one,
 * where the records are at hand. Then "the latest earlier payment" has to be that one, and not the last of an older month that was looked up.
 */
export function notEarlier(part: CheckedPart, byId: Map<string, Fact>, latest: { payee: string; day: string } | null = null): string | null {
    const day = (f?: Fact) => f?.fields.date?.kind === 'DATE' ? f.fields.date.iso : null, who = (f?: Fact) => f?.fields.counterparty?.kind === 'TEXT' ? comparableName(f.fields.counterparty.text) : null;
    const open = part.cited.map(id => byId.get(id)).filter(f => f?.label.startsWith('Needs a person #') && day(f) && who(f));
    for (const s of part.sentences) {
        const text = s.map((x, i) => 'text' in x ? x.text : `#${i}#`).join('');
        const named = CALLED_EARLIER.flatMap(p => [...text.matchAll(p)]).flatMap(m => { const more = GOES_ON.exec(text.slice(m.index + m[0].length)); return [{ n: m[1], late: LATE.test(m[0]) }, ...(more ? [{ n: more[1], late: LATE.test(more[0]) }] : [])]; });
        for (const { n, late } of named) {
            const x = s[Number(n)], f = 'ref' in x ? byId.get(x.ref.split('.')[0]) : undefined, at = day(f), same = open.filter(o => who(o) === who(f));
            // With two open payments to one payee, the first really is earlier than the second.
            if (at && same.length && same.every(o => at >= day(o)!)) return `it calls the payment of ${at} earlier, but that is not before the open payment of ${day(same[0])} to the same payee. Look for this payee's payments before that day (transactions with "to" set to an earlier month) and name one of those, or say that there are none`;
            if (late && at && latest && who(f) === comparableName(latest.payee) && at < latest.day && same.length) return `it calls the payment of ${at} the latest earlier one, but this payee was also paid on ${latest.day}. Name that one (transactions with sort LATEST, up to this month), or say up to which month you looked`;
        }
    }
    return null;
}

/** What a finding must hold beyond the checks every answer passes. */
export const findingCheck: AnswerContext['partCheck'] = (part, byId, earlier) => {
    const wrong = namesARecord(part, byId) ?? notEarlier(part, byId);
    if (wrong) return wrong;
    if (part.about === FINDINGS[0]) return part.cited.some(id => { const f = byId.get(id); return !!f && saysWhatNeedsYou(f) && !f.fields.savedPeriod; }) ? null : 'it must rest on the needs_you list, so call that tool and cite its facts';
    const same = earlier.find(e => part.cited.every(id => e.cited.includes(id)));
    return same ? `it says nothing that ${same.about} does not already say, so leave it out` : null;
};

/**
 * Which facts are about one open item of this period, whatever lookup gave them, or null when the review itself has to tell of the
 * open items. `checked`: the month-end check is there for this person, to go through them. A single record carries a date; a total that an open item is part of does not, and may be said.
 */
export function leftToTheCheck(index: GroundingIndex, checked: boolean): ((f: Fact) => boolean) | null {
    const open = checked ? new Set(needsYou(index.context).flatMap(r => [...(r.bankRecordId ? [r.bankRecordId] : []), ...r.ledgerRecordIds])) : null;
    return open?.size ? f => !f.fields.savedPeriod && f.label !== NEEDS_A_PERSON && (saysWhatIsOpen(f) || (f.fields.date?.kind === 'DATE' && f.sources.some(s => open.has(s.id)))) : null;
}

export type ReviewOutcome =
    | { status: 'REVIEWED'; findings: CheckedPart[]; partial: boolean; nextStep: NextStep | null; lookups: number; run: AgentOutcome }
    | { status: 'STOPPED'; reason: ClaudeStopReason; code: string; run: AgentOutcome };

export async function reviewPeriod(env: AgentEnv, deps: ClaudeDeps & { onStep?: (tools: string[]) => void; limits?: { requests?: number; ms?: number } } = {}): Promise<ReviewOutcome> {
    const c = catalogue(env.index), categories = periodCategories(env.index),
        // Another model in Claude's place does every task, the month-end check too.
        apart = leftToTheCheck(env.index, !!deps.engine || claudeDoes('month-end'));
    const partCheck: AnswerContext['partCheck'] = (part, byId, earlier) => apart && part.cited.some(id => apart(byId.get(id)!))
        ? `it describes one open item, which the month-end check does. ${part.about === FINDINGS[0] ? 'Give only the number and the total, and cite only the first fact of needs_you' : 'Leave that item out, or the whole finding when it is about nothing else'}`
        : findingCheck!(part, byId, earlier);
    let lookups = 0;
    const run = await runAgent({
        // Several findings meet more checks than one answer, and each check names one fault at a time.
        feature: 'fin-review', env, corrections: 2, first: { task: apart ? TASK_BESIDE : TASK, topics: FINDINGS, ...periodMessage(env) },
        answer: { question: '', catalogue: c, categories, topics: FINDINGS, optional: FINDINGS.slice(1), partCheck },
        onStep: tools => { lookups += tools.length; deps.onStep?.(tools); }, limits: deps.limits,
    }, deps);
    if (run.status === 'ANSWERED' && run.answer.kind === 'ANSWER') return { status: 'REVIEWED', findings: inOrder(run.answer.parts), partial: false, nextStep: run.answer.nextStep, lookups, run };
    // A finding that passed is still true when another one did not. Without the first there is no review.
    if (run.status === 'STOPPED') return run.kept.some(p => p.about === FINDINGS[0]) ? { status: 'REVIEWED', findings: inOrder(run.kept), partial: true, nextStep: null, lookups, run } : { status: 'STOPPED', reason: run.reason, code: run.code, run };
    return { status: 'STOPPED', reason: 'CHECK_FAILED', code: 'NO_FINDINGS', run };
}
const inOrder = (parts: CheckedPart[]) => [...parts].sort((a, b) => FINDINGS.indexOf(a.about) - FINDINGS.indexOf(b.about));
