/**
 * Which figure the words "on both sides", "ready to enter" and "not at the bank yet" belong to.
 *
 * Every page shows these three counts (`tally()`), so an answer may give them no other number. A model puts the words before or after the
 * figure, and may name the whole beside it ("615 of the bank's 633 records"), so a sentence is cut into clauses and each phrase is given to
 * the figures it is said of. What cannot be decided passes only for a figure that is one of the three. Pure, no model.
 */
export type Figure = {
    /** The name of its field, or null for one worked out from others. */
    field: string | null; kind: string; n: number | null;
    /** A share that is worked out from `onBothSides` and `bankRecords`, by FinGence or in the answer. */
    share?: boolean;
    /** What the whole has more than is on both sides, worked out in the answer. */
    rest?: boolean;
    /** From the list of unusual records, whose own counts also speak of the books. */
    unusual?: boolean;
};
type Claim = 'onBothSides' | 'entriesReady' | 'notAtBank';
const CLAIMS: Record<Claim, string> = { onBothSides: 'on both sides', entriesReady: 'ready to enter', notAtBank: 'not at the bank yet' };
/** One letter for what a phrase says; small letters deny it. S and T, that the books hold it and that it agrees, are looser: they refuse only what is surely another count, and only where no clear phrase stands. */
const NAME: Record<string, Claim> = { B: 'onBothSides', b: 'onBothSides', R: 'entriesReady', r: 'entriesReady', N: 'notAtBank' };

const NOT = String.raw`(?:\bnot|\bnever|n['’]t|\bno longer|\bneither)(?: yet| all| also| both| been| currently| actually| always| found| be| in)* `, BANK = String.raw`(?:the |your )?bank(?: statement|['’]s statement)?`, BOOKS = String.raw`(?:the |your |its )?(?:books|ledger)`;
const either = (...parts: string[]) => `(?:${parts.join('|')})`;
const BOTH = either(
    String.raw`\b(?:on |in |by |from |to )?(?:both|either|each)(?: of (?:the|these|your))?(?: two)? sides?(?! (?:still )?differ)`, String.raw`\b(?:on )?the two sides(?! (?:still )?differ)`,
    String.raw`\b(?:in |on |by )?both(?: in| on| by)? ${BANK} and (?:in |on |by )?${BOOKS}`, String.raw`\b(?:in |on |by )?both(?: in| on| by)? ${BOOKS} and (?:in |on |by )?${BANK}`,
    String.raw`\bin both(?: of)?(?: the| your)?(?: two)? (?:documents|records|sources|places|files)`, String.raw`\bboth(?: of)?(?: the| your)?(?: two)? (?:documents|sources|files) (?:have|hold|show|contain|list)`,
    String.raw`\b(?:in|on) ${BANK} and (?:in |on )?${BOOKS}`, String.raw`\b(?:in|on) ${BOOKS} and (?:in |on )?${BANK}`,
    String.raw`\b${BANK} and ${BOOKS} (?:both |each )?(?:have|hold|show|share|contain|list|agree on|agree about|agree for|tie out for|tie out on)`, String.raw`\b${BOOKS} and ${BANK} (?:both |each )?(?:have|hold|show|share|contain|list|agree on|agree about|agree for|tie out for|tie out on)`,
    String.raw`\b(?:also |as well |too )(?:are |is )?in ${BOOKS}`, String.raw`\bin ${BOOKS}(?:,)? (?:as well|too|also)\b`, String.raw`\b${BOOKS} (?:also|as well) (?:have|hold|show|contain|list)`, String.raw`\b${BOOKS} (?:have|hold|show|contain|list)(?= [^,;]* (?:as well|too)\b)`,
    String.raw`\b(?:matched|match|matches|paired|agree|agrees) (?:to |with |against |in )?(?:an? )?(?:entr(?:y|ies) in )?${BOOKS}`,
);
const RULES: [RegExp, string][] = [
    // What exact matching does is about its own count, and that has a check of its own.
    [/\bexact(?:ly)? match\w*/gi, 'exactly'],
    [new RegExp(either(
        String.raw`\b(?:not|never)(?: yet| been| shown| seen)* (?:at|on|in|with|by|to) ${BANK}(?: yet)?`, String.raw`\b(?:has|have|had|did|do|does)(?: not|n['’]t)(?: yet)? (?:reach|reached|arrived?(?: at)?|cleared?(?: at)?|show up (?:at|on)|appear(?:ed)? (?:at|on)) ${BANK}(?: yet)?`,
        String.raw`\b${BANK} (?:does not|doesn['’]t|do not|has not|hasn['’]t|did not|didn['’]t)(?: yet)? (?:have|show|shown|seen|see|hold|list|listed|processed)(?: yet)?`, String.raw`\bon (?:its|their|the) way to ${BANK}`, String.raw`\byet to (?:reach|clear|arrive|appear)(?: (?:at|on))?(?: ${BANK})?`,
        String.raw`\b(?:missing|absent) (?:from|at|on) ${BANK}`, String.raw`\b${BANK} (?:is |still |yet )*(?:missing|lacks?|lacking)`, String.raw`\b(?:still )?(?:waiting|expected|outstanding|pending|awaiting clearance) (?:at|with) ${BANK}`, String.raw`\b(?:not|never|n['’]t)(?: yet)? cleared(?: yet)?`, String.raw`\bin transit`, String.raw`\b(?:has|have|had) ${BANK} not(?: yet)? (?:seen|shown|had|processed)(?: yet)?`,
    ), 'gi'), '⟦N⟧'],
    // "Your books hold it as well" is about the payment just named, and no count of what agrees.
    [new RegExp(String.raw`\b${BOOKS} (?:(?:also|already|both|do) )*(?:have|hold|show|contain|list) (?:it|them|this|that)\b(?: (?:as well|too))?`, 'gi'), '⟦S⟧'],
    [new RegExp(`${NOT}${BOTH}`, 'gi'), '⟦b⟧'], [new RegExp(BOTH, 'gi'), '⟦B⟧'],
    // To enter it, or an invoice, is what somebody does about a payment. Only entries are counted as ready: "ready for review" is another thing.
    [/\benter(?:ed|ing)? (?:it|them|this|that|these|those)\b/gi, 'record it'], [/\b(?:not|never|n['’]t)(?: yet| been)* entered(?: yet)?/gi, '⟦R⟧'],
    [new RegExp(`${NOT}ready(?: to (?:be )?(?:enter|entered|post|posted|book|booked|record|recorded))?`, 'gi'), '⟦r⟧'],
    [/\bready(?: for you)? to (?:be )?(?:enter|entered|post|posted|book|booked|record|recorded)\b|\bready for (?:entry|posting|booking)\b|\bready(?: for you)?(?! (?:for|to)\b)/gi, '⟦R⟧'], [/\b(?:left|still|waiting|for you|need|needs|have|has|remain|remains) to (?:be )?enter(?:ed)?\b|\benter(?:ed|ing)?\b(?=[^,;:]*\b(?:entr(?:y|ies)|corrections?)\b)|(?<=\b(?:entr(?:y|ies)|corrections?)\b[^,;:]*)\benter(?:ed|ing)?\b/gi, '⟦R⟧'],
    [/\b(?:still |yet )?(?:have |has |need |needs )?to be (?:posted|booked|added|recorded)\b(?=[^,;:]*\bentr(?:y|ies)\b)|(?<=\bentr(?:y|ies)\b[^,;:]*)\b(?:have |has |need |needs )?to be (?:posted|booked|added|recorded)\b/gi, '⟦R⟧'], [/\bprepared\b(?=[^,;]*\bentr(?:y|ies)\b)|(?<=\bentr(?:y|ies)\b[^,;]*)\bprepared\b/gi, '⟦R⟧'],
    [new RegExp(`${NOT}in ${BOOKS}|\\b(?:missing|absent) (?:from|in) ${BOOKS}`, 'gi'), '⟦s⟧'], [new RegExp(`${NOT}(?:agree|match)`, 'gi'), '⟦t⟧'], [new RegExp(String.raw`\bin ${BOOKS}`, 'gi'), '⟦S⟧'], [/\b(?:agrees?|match(?:es|ed)?|ties? out|reconciled?)\b/gi, '⟦T⟧'],
    // Two words for one thing: no new clause begins there.
    [/\b(payments?|receipts?|debits?|credits?) and (payments?|receipts?|debits?|credits?)\b/gi, '$1+$2'], [/\bbank and (the |your )?(books|ledger)\b/gi, 'bank+books'], [/\b(books|ledger) and (the |your )?bank\b/gi, 'books+bank'],
];
/** Every bank record, as two lookups call it: the whole that a part is of. */
const ALL_RECORDS = new Set(['bankRecords', 'transactions']);
const CUT = /(;|,|\(|\)|:(?=\s*(?:all|every|each|they|these|those)\b)| [-–—] |[–—]|\b(?:and|but|while|whereas|although|though|or|so|with|plus|leaving|against|besides)\b)/i;
const OWN_VERB = /\b(?:is|are|was|were|has|have|had|do|does|did|will|can|needs?|remains?|leaves?|shows?|holds?|waits?|differs?)\b/i, RELATIVE = /^(?:all of |some of |of )?(?:which|who|that|whose)\b/i;
/** What may stand between a figure's clause and words that are still said of it: "…, all of them already on both sides". */
const GOES_ON = /^(?:(?:are|is|was|were|be|been|also|all|both|already|still|now|then|they|it|these|those|which|that|of|them|have|has|therefore|thus|each|every|one|single|only|just|currently|found|shown|stand|sit|appear|counted|held|as|in|total|together|altogether|can|could|must|may|should|to|for|you|yet)\s+)*⟦/i;
/** A clause that says nothing of a figure after it. */
const ASIDE = /^(?:and |but )?(?:nothing|none|no\b|neither|once|after|when|if|as soon as|because|since|before|until|unless|by)\b/i;
/** Only a figure and what it counts, so words after "and" are said of it too: "{a} payments and {b} receipts are on both sides". */
const BARE = /^(?:(?:there|here|we|you|have|about|the|only|all|some|your|bank|are|is)\s+)*⟦#\d+⟧\s*(?:(?:bank|book|ledger)\s+)?(?:payments?|receipts?|entr(?:y|ies)|records?|transactions?|items?|lines?|\w+\+\w+)?\s*$/i;
const WHOLE = /(?:\bout of|\bof|\bamong|\bfrom)(?:\s+(?:all|the|your|these|those|its|a|total|bank|bank['’]s|statement['’]s))*\s*$/i, PART = /\b(?:most|some|many|part|several|nearly all|almost all|the rest|the majority|a few)\s+(?:out )?of(?:\s+(?:all|the|your|these|those|its|bank['’]s))*\s*$/i;
const PLACE = /\{(F\d{1,3}|D[1-4])(?:\.([A-Za-z]{1,24}))?\}/g;

/** What is wrong in the sentences of one answer, in words for the model. `look` gives the figure behind a placeholder. */
export function wrongCounts(texts: string[], look: (id: string, field: string | undefined) => Figure | null): string[] {
    const figures: (Figure & { as: string; sentence: number; line: number })[] = [], problems: string[] = [], lines: string[] = [], after: string[] = [];
    for (const [n, text] of texts.entries()) for (const said of text.replace(/\*\*/g, '').split(/(?<=[.!?])\s+|\n+/)) {
        // What joins this line to the next: a question and its answer are one clause ("How many are on both sides? {a}."), and a heading is the label of the line under it.
        const first = figures.length; after.push(/\?\s*$/.test(said) ? ' : ' : /[.!]\s*$/.test(said) || /\{/.test(said) ? ' ; ' : ' – ');
        lines.push(said.replace(PLACE, (as, id: string, field?: string) => { const f = look(id, field); if (!f || (f.kind !== 'COUNT' && f.kind !== 'PERCENT')) return 'something'; figures.push({ ...f, as, sentence: n + 1, line: lines.length }); return `⟦#${figures.length - 1}⟧`; }).replace(/[.!?]+$/, '').trim());
        if (!/\bexact(?:ly)? match/i.test(said)) for (const f of figures.slice(first)) if (f.field === 'exactMatchingCount') problems.push(`sentence ${n + 1}: ${f.as} is only what exact matching found or left before the rules, so the sentence must say "exact matching"`);
    }
    // A new sentence is a new clause. It can still speak of the figure before it: "There are {a} records. All of them are on both sides."
    let s = lines.reduce((all, line, n) => all + (n ? after[n - 1] : '') + line, '');
    if (!figures.length) return problems;
    for (const [from, to] of RULES) s = s.replace(from, to);
    // The whole beside a part, "of {F1.bankRecords} bank records", is no claim of its own. Without a part it is one: "all of the {F1.bankRecords} records".
    s = s.replace(/⟦#(\d+)⟧/g, (as, i: string, at: number) => { const f = figures[+i], before = s.slice(0, at); return (ALL_RECORDS.has(f.field ?? '') || f.field === 'exactMatchingCount') && (PART.test(before) || (WHOLE.test(before) && figures.some((x, k) => k !== +i && x.line === f.line && (x.field !== f.field) && (x.n === null || f.n === null || x.kind === 'PERCENT' || x.n <= f.n)))) ? 'whole' : as; });
    // "… are {a} and {b} respectively": the words and the figures in the same order.
    const inOrder = new Map<number, string>();
    for (const part of s.split(' ; ')) if (/\brespectively\b/i.test(part)) { const words = [...part.matchAll(/⟦([BRN])⟧/g)].map(m => m[1]), of = [...part.matchAll(/⟦#(\d+)⟧/g)].map(m => +m[1]); if (words.length === of.length) of.forEach((i, k) => inOrder.set(i, words[k])); }
    // Clauses, each with the mark that opens it.
    const cut = s.split(CUT), clauses = cut.flatMap((t, i) => (i % 2 ? [] : [{ text: t.trim(), mark: i ? cut[i - 1].trim().toLowerCase() : '' }])).filter(c => c.text), in_ = (t: string) => [...t.matchAll(/⟦#(\d+)⟧/g)].map(m => +m[1]), says = (t: string) => [...t.matchAll(/⟦([A-Za-z])⟧/g)].map(m => m[1]);
    const said = figures.map(() => ({ own: [] as string[], more: [] as string[] }));
    // Two figures and no mark between them: words between them are said of the first, unless they lead up to the second ("ready to enter are {b}").
    const parts = clauses.flatMap(c => { const ids = in_(c.text); if (ids.length < 2) return [c]; const at = ids.map(i => c.text.indexOf(`⟦#${i}⟧`)); return ids.map((_, k) => ({ text: c.text.slice(k ? at[k] : 0, at[k + 1] ?? undefined).trim(), mark: k ? '' : c.mark })); });
    /** A figure by itself behind its label: "Ready to enter ({b})", "Ready to enter — {b}". */
    const labelled = (k: number) => k > 0 && k < parts.length && /^(?:\(|[-–—])$/.test(parts[k].mark) && BARE.test(parts[k].text) && !in_(parts[k - 1].text).length && says(parts[k - 1].text).length > 0;
    let topic: string[] = [];
    /** Whether a figure stands before this clause in the same sentence. */
    const led = (k: number) => { for (let j = k; j > 0 && parts[j].mark !== ';'; j--) if (in_(parts[j - 1].text).length) return true; return false; };
    for (const [k, c] of parts.entries()) {
        const [i] = in_(c.text), words = says(c.text);
        if (i !== undefined && labelled(k)) { said[i].own = says(parts[k - 1].text); topic = []; continue; }
        if (c.mark === ';') topic = [];
        if (i === undefined) { if (words.length && !ASIDE.test(c.text) && (!OWN_VERB.test(c.text) || /^(?:here|the following|these|those)\b/i.test(c.text)) && !led(k)) topic = words; continue; }
        said[i].own = words.length ? words : topic.length && (!led(k) || !OWN_VERB.test(c.text)) ? topic : [];
        // Words before the figure lead a list: "On both sides: {a} payments and {b} receipts".
        if (words.length && says(c.text.slice(0, c.text.indexOf('⟦#'))).length && !ASIDE.test(c.text)) topic = words; else if (words.length) topic = [];
        for (const p of parts.slice(k + 1)) {
            if (in_(p.text).length) { if (!said[i].own.length && /^(?:and|or|plus)$/.test(p.mark) && BARE.test(c.text)) { const after = p.text.slice(p.text.indexOf('⟧') + 1); said[i].own = says(after); } break; }
            // A label belongs to the figure behind it, once this one has words of its own.
            if (said[i].own.length && labelled(parts.indexOf(p) + 1)) break;
            if (GOES_ON.test(p.text)) { said[i].more.push(...says(p.text)); continue; }
            if (p.mark === ';' || (OWN_VERB.test(p.text) && !RELATIVE.test(p.text))) break;
        }
    }
    return [...problems, ...figures.flatMap((f, i) => { const paired = inOrder.get(i); if (paired) return fits(f, paired) ? [] : [`sentence ${f.sentence}: ${why(f, paired)}`]; const clear = said[i].own.filter(w => NAME[w]), own = clear.length ? clear : said[i].own, wrong = own.some(w => fits(f, w)) ? [] : own, w = [...wrong, ...said[i].more.filter(x => !fits(f, x))][0]; return w ? [`sentence ${f.sentence}: ${why(f, w)}`] : []; })];
}
/** Whether a figure may stand under these words. */
function fits(f: Figure, w: string): boolean {
    // Loose words refuse only the two counts that are never what agrees.
    if (w === 'S' || w === 'T') return !ALL_RECORDS.has(f.field ?? '') && f.field !== 'exactMatchingCount';
    if (w === 't') return !ALL_RECORDS.has(f.field ?? '') && f.field !== 'onBothSides';
    // What is not at the bank yet is in the books.
    if (w === 's') return !ALL_RECORDS.has(f.field ?? '') && !['onBothSides', 'notAtBank', 'exactMatchingCount'].includes(f.field ?? '');
    if (w === 'b') return !!f.rest || f.field === 'notAtBank';
    if (w === 'r') return f.field !== 'entriesReady' && !ALL_RECORDS.has(f.field ?? '');
    if (w === 'B' && (f.share || f.unusual)) return true;
    return f.kind === 'COUNT' && f.field === NAME[w];
}
const why = (f: Figure & { as: string }, w: string) => NAME[w] && w === w.toUpperCase() ? `"${CLAIMS[NAME[w]]}" is the figure ${NAME[w]}, not ${f.as}` : `${f.as} does not count what agrees between bank and books, or what does not`;
