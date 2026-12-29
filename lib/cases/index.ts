/**
 * The use cases: one story for each kind of thing that happens in the made-up company behind the inbox, for showing what FinGence does with it.
 * A story is not written down here. Its records come from the company's own papers, FinGence checks them again while somebody looks, what the
 * colleagues say is what they say in the inbox, and how it ended is read from the checked papers of a later day. Only the title and one sentence
 * about what the case shows are words of ours. Pure and free of the server, so it all runs in the reader's browser, and no AI model is asked.
 */
import { whyItStays } from '../anomalies/explained';
import { MADE_TWICE } from '../anomalies/patterns';
import { patternsOf } from '../anomalies/rules';
import { needsYou, type NeedsYouRecord } from '../demo/attention';
import { processDocuments, type ProcessingContext } from '../demo/pipeline';
import { roundOf } from '../fin/guide';
import { colleaguesSay, inWords } from '../inbox/colleagues';
import { addDays, addMonths, MORE_FROM, papersThrough, plantedIn, type Planted } from '../inbox/company';
import type { Comment } from '../workspace/comments';
import { itemOf } from '../workspace/work';
import type { CaseKind } from './list';
import { RECORDED, type Recorded } from './words';

export { CASES, caseOf, type Case, type CaseKind } from './list';

export type Ending =
    /** FinGence settled it by itself on the same morning. */ | { how: 'ALONE'; day: string; text: string }
    /** Later papers settled it. */ | { how: 'PAPERS'; day: string; text: string }
    /** It is open for as long as no person ends it. `books`: bank or books have to change. `reason`: somebody who knows the payment has to say that it is right. */ | { how: 'PERSON'; text: string; books: boolean; reason: boolean };
export type Story = {
    kind: CaseKind; /** The day the papers first show it, and the morning Fin reads them. */ day: string; morning: string;
    payee: string; cents: number; out: boolean; item: string; bankId: string;
    /** The payment in words. */ about: string;
    /** What Fin says that morning, in code's words; null where it has nothing to ask. */ asks: { why: string; say: string } | null; /** The same from Claude, in its own words, where they were recorded. */ claude: Recorded | null;
    /** What the made-up colleagues say over the following days, up to the end. */ said: Comment[];
    ending: Ending; /** The checked papers of that morning, for drawings and to look further. */ context: ProcessingContext; /** The later papers that ended it, null where none did. */ after: ProcessingContext | null;
};

/** The first time it happens. */
function exampleOf(kind: CaseKind): Planted {
    for (let i = 0; i < 12; i++) { const p = plantedIn(addMonths(MORE_FROM, i)).find(x => x.kind === kind); if (p) return p; }
    throw Error(`no month holds ${kind}`);
}
const check = (day: string) => processDocuments(papersThrough(day).map(p => ({ name: p.name, bytes: new TextEncoder().encode(p.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const })));
const openIn = (c: ProcessingContext, item: string) => needsYou(c).find(r => itemOf(r) === item);
const longDate = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** What later papers brought. */
function broughtBy(c: ProcessingContext, bankId: string): string {
    const back = c.outputs.anomalyResolution?.items.find(a => a.row.rowId === bankId)?.returned;
    return back ? `The same amount came back on ${longDate(back.date)}, and the books hold both. Nobody has to do anything.` : 'The books hold it now, with the same amount as the bank. Nobody has to do anything.';
}
function waitsFor(c: ProcessingContext, r: NeedsYouRecord): Ending {
    const flagged = c.outputs.anomalyResolution?.items.find(a => a.row.rowId === r.bankRecordId), patterns = flagged ? patternsOf(flagged) : [], books = !flagged?.booked, reason = patterns.length > 0;
    if (!r.bankRecordId || flagged?.disputed) return { how: 'PERSON', books, reason, text: whyItStays(c, r) ?? '' };
    const until = [...(books ? ['the books hold it'] : []), ...(reason ? ['somebody who knows says that it is right'] : [])].join(' and ');
    return { how: 'PERSON', books, reason, text: `It stays open until ${until}${patterns.some(p => MADE_TWICE.has(p.ruleId)) ? ', or until the money is back and the books hold both' : ''}.` };
}

export async function storyOf(kind: CaseKind): Promise<Story> {
    const p = exampleOf(kind), context = await check(p.day), open = openIn(context, p.item), morning = addDays(p.day, 1), base = { kind, day: p.day, morning, payee: p.payee, cents: p.cents, out: p.out, item: p.item, bankId: p.bankId, about: inWords(p), claude: RECORDED[kind] ?? null, context, after: null };
    if (!open) return { ...base, asks: null, said: [], ending: { how: 'ALONE', day: morning, text: context.outputs.resolution?.periods.flatMap(x => x.items).find(i => i.bankRecordId === p.bankId)?.summary ?? '' } };
    const stop = roundOf({ context, work: null, questions: 0, morning: null }).find(s => s.at === p.item)!, said = colleaguesSay(Date.parse(`${addDays(p.day, 60)}T00:00:00Z`)).filter(x => x.id.startsWith(`made-up:${p.bankId}:`)), told = { ...base, asks: { why: stop.why!, say: stop.say }, said };
    if (p.ends) { const after = await check(p.ends); if (!openIn(after, p.item)) return { ...told, after, ending: { how: 'PAPERS', day: addDays(p.ends, 1), text: broughtBy(after, p.bankId) } }; }
    return { ...told, ending: waitsFor(context, open) };
}
