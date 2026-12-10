/**
 * Keeps only what a model pointed at on the page. A model never gives a value: it quotes the printed words, and code turns
 * them into values and checks each one against the page, so an answer can be wrong by leaving things out but never by
 * making them up. It knows what is on a page, not what a person can see there: text hidden from people is the prompt's job.
 */
import { z } from 'zod';
import { ACCOUNT_CODES, type AccountCode } from './chart';
import { FIELD_NAMES, KIND_OF, KINDS, PAPER_TYPES, paperReadingSchema, type FieldName, type PaperReading, type PaperType, type TextLine } from './contract';
import { fold, holds, sameValue, valueOf } from './values';

const paperType = z.enum(PAPER_TYPES as [PaperType, ...PaperType[]]);
/** What a model may answer: it points at words, and code turns them into values. Opus will fill the same shape in milestone 2. */
export const paperAnswerSchema = z.strictObject({
    kind: z.enum(KINDS), type: paperType,
    fields: z.array(z.strictObject({ name: z.enum(FIELD_NAMES), page: z.number().int(), quote: z.string() })),
    lines: z.array(z.strictObject({ page: z.number().int(), description: z.string(), amount: z.string(), account: z.enum(ACCOUNT_CODES as [AccountCode, ...AccountCode[]]).nullable() })),
    refers: z.array(z.strictObject({ type: paperType, number: z.string() })),
});
export type PaperAnswer = z.infer<typeof paperAnswerSchema>;

const onPage = (lines: TextLine[], page: number) => lines.filter(l => l.page === page);
// Any printed words, read whole: the rule `holds` uses for a name, and the scorer for a quote.
const printed = (lines: TextLine[], words: string) => holds(lines, 'issuer', words);

/**
 * The value a field's quote stands for, or the fault that drops it. A quote neither printed nor a value is the graver
 * NOT_ON_PAGE. Money, dates, currency and accounts are found by their value, which keeps a figure whole ("311.66" is not on a
 * page that prints "1 311.66") and lets a quote leave out a currency word glued to its figure.
 */
function fieldValue(name: FieldName, quote: string, page: TextLine[]): { value: string } | { fault: string } {
    const value = valueOf(name, quote);
    if (value === null) return { fault: `${printed(page, quote) ? 'NOT_A_VALUE' : 'NOT_ON_PAGE'}:${name}` };
    return holds(page, name, value) ? { value } : { fault: `NOT_ON_PAGE:${name}` };
}

type Word = { key: string; text: string; row: number };
// A figure with exactly two decimals, kept whole. It errs towards money: a row that might print an amount ends a wrap.
const MONEY_FIGURE = /(?<![\d.,])\d+(?:,\d{3})*\.\d{2}(?![\d.])/;
/**
 * Whether a line's description is a run of whole words on its page, read across cells and lines. A description that wraps
 * past its amount onto the next row ("HDMI cable, 2 metres, 4 | 79.60" over "units") may step over that amount once, with a
 * currency word before it, but only where the amount ends its row; the rest of the description then starts the next row and
 * stays on rows that print no money figure. So a row with an amount of its own is never joined on as a wrap of the one above.
 */
function describedOnPage(page: TextLine[], description: string, cents: string): boolean {
    const target = fold(description);
    if (!target) return false;
    const words: Word[] = page.flatMap((l, row) => l.cells.flatMap(c => c.split(/\s+/)).map(text => ({ key: fold(text), text, row })).filter(w => w.key));
    // A row prints money when it holds a figure, or a word that reads as one, so the amount's own row always does.
    const money = page.map((l, row) => MONEY_FIGURE.test(l.cells.join(' ')) || words.some(w => w.row === row && valueOf('total', w.text) !== null));
    // How many words from i are this line's own amount, with its currency word before it; 0 when they are not.
    const ownAmountAt = (i: number): number => {
        const currency = valueOf('currency', words[i]?.text ?? '') !== null ? 1 : 0;
        return valueOf('total', words[i + currency]?.text ?? '') === cents ? currency + 1 : 0;
    };
    return words.some((_, from) => {
        let joined = '', wrapped = false;
        for (let to = from; to < words.length;) {
            // After the skip no word may sit on a row that prints money. The amount's own row does, so the amount must end its
            // row, and the rest of the description starts the next row and stays on rows without an amount.
            if (wrapped && money[words[to].row]) return false;
            if (target.startsWith(joined + words[to].key)) {
                joined += words[to++].key;
                if (joined === target) return true;
                continue;
            }
            const skip = joined && !wrapped ? ownAmountAt(to) : 0;
            if (!skip) return false;
            wrapped = true;
            to += skip;
        }
        return false;
    });
}

/**
 * The reading an answer holds once everything not on its page is dropped, with a fault for each thing dropped:
 * NOT_ON_PAGE and NOT_A_VALUE for a field, TWO_VALUES when one field is given two different values (both go),
 * LINE_NOT_ON_PAGE and LINE_NOT_A_VALUE for a line, and REFERS_NOT_ON_PAGE for a number of another paper printed nowhere.
 * Lines and references are counted from 1. The kind comes from the type, and the model's kind is used only for `other`.
 * An answer that does not fit the schema gives no reading and the one fault UNREADABLE_ANSWER.
 */
export function ground(answer: unknown, lines: TextLine[]): { reading: PaperReading | null; faults: string[] } {
    const parsed = paperAnswerSchema.safeParse(answer);
    if (!parsed.success) return { reading: null, faults: ['UNREADABLE_ANSWER'] };
    const a = parsed.data, faults: string[] = [], found: PaperReading['fields'] = [];
    for (const f of a.fields) {
        const result = fieldValue(f.name, f.quote, onPage(lines, f.page));
        if ('fault' in result) faults.push(result.fault); else found.push({ name: f.name, value: result.value, page: f.page, quote: f.quote });
    }
    // In the contract's order, as the rules reader gives them.
    const fields: PaperReading['fields'] = [];
    for (const name of FIELD_NAMES) {
        const all = found.filter(f => f.name === name);
        if (!all.length) continue;
        if (all.every(f => sameValue(name, f.value, all[0].value))) fields.push(all[0]); else faults.push(`TWO_VALUES:${name}`);
    }
    const kept: PaperReading['lines'] = [];
    a.lines.forEach((line, i) => {
        const cents = valueOf('total', line.amount), page = onPage(lines, line.page);
        if (cents === null || !Number.isSafeInteger(Number(cents))) faults.push(`LINE_NOT_A_VALUE:${i + 1}`);
        else if (!holds(page, 'total', cents) || !describedOnPage(page, line.description, cents)) faults.push(`LINE_NOT_ON_PAGE:${i + 1}`);
        else kept.push({ description: line.description.replace(/\s+/g, ' ').trim(), cents: Number(cents), account: line.account });
    });
    const refers: PaperReading['refers'] = [];
    a.refers.forEach((r, i) => { if (printed(lines, r.number)) refers.push({ type: r.type, number: r.number }); else faults.push(`REFERS_NOT_ON_PAGE:${i + 1}`); });
    const reading: PaperReading = { kind: a.type === 'other' ? a.kind : KIND_OF[a.type], type: a.type, fields, lines: kept, refers };
    // Built to fit, so this only guards against a later change to the contract.
    return paperReadingSchema.safeParse(reading).success ? { reading, faults } : { reading: null, faults: [...faults, 'UNREADABLE_ANSWER'] };
}
