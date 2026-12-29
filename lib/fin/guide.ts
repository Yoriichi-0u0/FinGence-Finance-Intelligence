import { otherAmount, whyItStays } from '../anomalies/explained';
import { toCheck } from '../anomalies/resolve';
import { attentionCounts, needsYou } from '../demo/attention';
import { money, formatValue } from '../grounded-qa/facts';
import { toCents } from '../poc-anomalies/source';
import type { ProcessingContext } from '../demo/pipeline';
import { readToday, type Open } from '../today';
import { standing, type MorningView, type Thing } from '../workspace/inbox';
import { itemOf, type Work } from '../workspace/work';
import type { FinPage } from './contracts';

/**
 * Where Fin takes a person, one stop after the other: what needs somebody, what to do about it, and where. Code decides it from the checked
 * records and from who is on what, so it costs nothing, is there at once, and says the same as the pages. No AI model is asked.
 *
 * Fin leads and never acts: a stop has no button that decides something. It is gone from the round when the thing is settled, explained, done or
 * taken by a teammate, never because it was looked at.
 */
export type Stop = {
    /** The same for the same thing, however often the round is worked out: what was passed over can be left out by it. */
    key: string;
    kind: 'RECORD' | 'QUESTION' | 'SET_ASIDE' | 'MORNING' | 'REPORT' | 'BEGIN';
    page: FinPage;
    /** `data-fin-stop` of what Fin stands at. A page that is open already and shows it needs no change of page. Null: the page as a whole. */
    at: string | null;
    /** Which payment, in words; for where its card is not in sight. Null when it is not one payment. */
    about: string | null;
    /** What to do, in one short sentence. It stands beside the card, so it repeats neither the amount nor the day. */
    say: string;
    /** Why Fin came here, in one short sentence. */
    why: string | null;
    /** On the button that leads to this stop. */
    go: string;
};
export type GuideInput = {
    /** The period on screen, with what the team explained; null while none is open. */
    context: ProcessingContext | null;
    /** Who is on what; null where nobody signs in, or while it is not known. */
    work: Work[] | null;
    /** Fin's questions that nobody has answered or skipped. */
    questions: number;
    /** What came of the newest papers (`latest`), when there is an inbox. */
    morning: MorningView | null;
};
/** What a stop stands at when it is not a payment. */
export const AT = { question: 'fin-question', setAside: 'set-aside', heldBack: 'held-back' } as const;

const many = (n: number, one: string, more: string) => (n === 1 ? one : `${n} ${more}`);
const amountOf = (o: Open, currency: string) => { const cents = toCents(o.amount.replace('−', '-').replace(/[+,]/g, '')); return { out: cents < 0n, words: formatValue(money(cents < 0n ? -cents : cents, currency)) }; };

/** The first thing to do; the card says the rest. */
const first = (words: string) => /^.+?[.!?](?= |$)/.exec(words)?.[0] ?? words;
const sentence = (words: string) => `${words[0].toUpperCase()}${words.slice(1).replace(/\.$/, '')}.`;
/** What Fin saw about it that morning, when that fits in one short sentence. */
const WHY_MAX = 150;
const sawIn = (x: Thing) => { const saw = first((x.content.sentences[0] ?? []).map(s => 'text' in s ? s.text : s.value).join('').trim()); return saw && saw.length <= WHY_MAX ? saw : null; };
/** What to do about an open record that no pattern was seen in, and why it is open. */
const PLAIN = {
    UNIDENTIFIED: { say: 'Find out what it was for, then record it in your books.', why: 'Your books do not hold it.' },
    UNEXPLAINED: { say: 'Compare it with the original papers, then correct your books.', why: 'Bank and books do not agree, and no rule explains it.' },
    OTHER: { say: 'Check it against the original papers.', why: 'It looks unusual, and your books could not settle it.' },
};

/** The stops of a round, the most pressing first. Empty when there is nothing to say. */
export function roundOf({ context: c, work, questions, morning }: GuideInput): Stop[] {
    const t = readToday(c);
    if (!c || !t) {
        const things = standing(morning).filter(x => x.kind === 'OPEN');
        if (things.length) return things.map((x): Stop => ({ key: `morning:${x.id}`, kind: 'MORNING', page: '/inbox', at: x.content.item, about: x.content.title, say: x.content.end ? `${x.content.end.kind === 'ASK' ? 'Find: ' : ''}${first(x.content.end.text)}` : PLAIN.OTHER.say, why: sawIn(x) ?? 'It was new in these papers, and nobody has settled it.', go: 'Show me' }));
        return [{ key: 'begin', kind: 'BEGIN', page: '/data', at: null, about: null, say: 'Give me a bank statement and the books of the same month, or try a sample.', why: 'No period is open, so there is nothing to show yet.', go: 'Choose documents' }];
    }
    const on = new Map((work ?? []).filter(w => w.processingId === c.processingId).map(w => [w.item, w])), stops: Stop[] = [];
    // First what is not in the figures: it can be the missing half of an open payment, so nobody corrects the books before looking at it.
    const { documents, rows } = attentionCounts(c);
    if (documents) stops.push({ key: `aside:${c.processingId}`, kind: 'SET_ASIDE', page: '/data', at: AT.setAside, about: null, say: `I could not use ${many(documents, 'one document', 'documents')}. Look at the reason.`, why: 'Nothing from it is in your figures.', go: 'See why' });
    if (rows) stops.push({ key: `held:${c.processingId}`, kind: 'SET_ASIDE', page: '/data', at: AT.heldBack, about: null, say: `I left ${many(rows, 'one row', 'rows')} out. Compare ${rows === 1 ? 'it' : 'them'} with the paper.`, why: `I could not read ${rows === 1 ? 'it' : 'them'} for sure, so no total holds ${rows === 1 ? 'it' : 'them'}.`, go: 'See why' });
    // One that a teammate is on, or that is done, needs nobody else. What this person took comes first: they said they would look.
    const open = t.open.filter(o => { const w = on.get(o.item); return !w || (w.state === 'TAKEN' && (w.mine || w.gone)); }), mine = (o: Open) => on.get(o.item)?.mine ?? false, left = new Map(needsYou(c).map(r => [itemOf(r), r]));
    for (const o of [...open.filter(mine), ...open.filter(o => !mine(o))]) {
        const a = amountOf(o, t.currency), seen = toCheck(c.outputs.anomalyResolution, o.item.replace(/^bank:/, '')), r = left.get(o.item), plain = PLAIN[r?.reconciliation ?? 'OTHER'];
        // The books hold it, and not as the bank does: then what differs says more than that it looks unusual. A difference alone gets a prepared entry and no question, so it also says why this one is asked.
        const apart = r && !seen && c.outputs.anomalyResolution?.items.some(x => x.row.rowId === r.bankRecordId && x.disputed) ? whyItStays(c, r) : null;
        stops.push({ key: `record:${c.processingId}:${o.item}`, kind: 'RECORD', page: o.href as FinPage, at: o.item, about: `${a.words} ${a.out ? 'to' : 'from'} ${o.payee}, ${o.date}`,
            say: seen ? first(seen.check) : apart ? otherAmount(c, r!.bankRecordId) ? 'Check which amount is right, then correct the other one.' : 'Compare the bank with your books, then correct your books.' : plain.say, why: mine(o) ? 'You said you would look into it.' : seen ? sentence(seen.saw) : apart ? `${apart} The payment looks unusual too, so somebody should look before anything is corrected.` : plain.why, go: 'Show me' });
    }
    if (questions) stops.push({ key: `question:${c.processingId}`, kind: 'QUESTION', page: '/', at: AT.question, about: null, say: `I have ${many(questions, 'a question', 'questions')} for you. I remember the answer for the whole team.`, why: 'No paper says it, so only a person can.', go: 'Hear it' });
    // Only what Today says as well: with anything open or unsure, the report is not the next thing.
    if (!stops.length && !t.open.length && !t.notes.length && t.high) stops.push({ key: `report:${c.processingId}`, kind: 'REPORT', page: '/reports', at: null, about: null, say: `${t.headline}. The report is ready.`, why: 'Nothing in this period waits for anybody.', go: 'Open the report' });
    return stops;
}
