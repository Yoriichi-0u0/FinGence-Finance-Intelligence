/** Turns printed words into values and finds a value on a page, so every reader is judged by the same rules. */
import { parseAmount, parseDate, type DateFormat } from '../interpretation/formats';
import type { FieldName, TextLine } from './contract';

const MONEY: readonly FieldName[] = ['subtotal', 'discount', 'tax', 'rounding', 'total'];
const DATES: readonly FieldName[] = ['date', 'dueDate'];
// Day first only: a numeric date is never read month first.
const DATE_FORMATS: DateFormat[] = ['YYYY-MM-DD', 'DD/MM/YYYY', 'DD-MM-YYYY', 'DD.MM.YYYY', 'DD-Mon-YYYY', 'D Mon YYYY'];
// Printed names a currency goes by, as upper case words without full stops.
const CURRENCIES: Record<string, string[]> = {
    MYR: ['RM', 'MYR', 'RINGGIT', 'RINGGIT MALAYSIA', 'MALAYSIAN RINGGIT'], SGD: ['SGD', 'S$', 'SINGAPORE DOLLAR', 'SINGAPORE DOLLARS'],
    USD: ['USD', 'US$', 'US DOLLAR', 'US DOLLARS'], EUR: ['EUR', '€', 'EURO'], GBP: ['GBP', '£', 'POUND STERLING'], IDR: ['IDR', 'RP', 'RUPIAH'], INR: ['INR', 'INDIAN RUPEE'],
};

/** Lower case, letters and digits only: "Sdn. Bhd." equals "SDN BHD". */
export function fold(text: string): string { return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); }

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
const upper = (text: string) => tidy(text).toUpperCase().replace(/\./g, '');
// "5 Oct 26" and "05/10/26" mean 2026; a year of any other length is left for the parser to refuse.
const SHORT_YEAR = /^(\d{1,2}(?:[/.-]\d{1,2}[/.-]|[ -][A-Za-z]{3,9}[ -]))(\d{2})$/;
// `parseDate` takes any word that starts like a month ("Marketing"), so the word is checked here.
const MONTH_WORDS = new Set([
    'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
    'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
    'januari', 'februari', 'mac', 'mei', 'julai', 'ogos', 'oktober', 'disember', 'ogo', 'okt', 'dis',
]);
function dateOf(quote: string): string | null {
    const day = tidy(quote).replace(/^(\d{1,2})(?:st|nd|rd|th)\b/i, '$1');
    const word = /[A-Za-z]+/.exec(day);
    if (word && !MONTH_WORDS.has(word[0].toLowerCase())) return null;
    const text = day.replace(SHORT_YEAR, '$120$2');
    for (const format of DATE_FORMATS) { const iso = parseDate(text, format); if (iso) return iso; }
    return null;
}
function moneyOf(quote: string): string | null {
    // Exactly two decimals: "1,311.6" and "1,311" are not money, and the parser alone would accept them.
    const cents = parseAmount(quote.replace(/[−–]/g, '-'), 'COMMA_THOUSANDS_DOT_DECIMAL');
    return typeof cents === 'bigint' && /\d\.\d{2}(?!\d)/.test(quote) ? cents.toString() : null;
}

/** The value printed words stand for, or null. Money is whole cents as digits ("131166"), dates are ISO, RM is MYR, a bank account is its digits. */
export function valueOf(name: FieldName, quote: string): string | null {
    if (MONEY.includes(name)) return moneyOf(quote);
    if (DATES.includes(name)) return dateOf(quote);
    if (name === 'currency') return Object.keys(CURRENCIES).find((code) => CURRENCIES[code].includes(upper(quote))) ?? null;
    if (name === 'bankAccount') { const digits = quote.replace(/\D/g, ''); return digits.length >= 6 ? digits : null; }
    return fold(quote) ? tidy(quote) : null;
}

export function sameValue(name: FieldName, a: string, b: string): boolean {
    return MONEY.includes(name) || DATES.includes(name) || name === 'currency' || name === 'bankAccount' ? a === b : fold(a) === fold(b);
}

// A figure with exactly two decimals, kept whole: it may not touch more digits, be followed by more of a figure after a dot
// or comma, or be a rate ("6.00%"). It is also in doubt, so not found, when it could be the tail of a space grouped number:
// a bare group of one to three digits, one space, then exactly three digits and the point ("1 311.66"). A minus counts only
// when it does not follow a letter or digit ("INV-12.50" is not negative); brackets mean negative too, with an optional currency word inside.
const CURRENCY_WORDS = Object.values(CURRENCIES).flat().sort((a, b) => b.length - a.length).map((w) => w.replace(/[$.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')).join('|');
const FIGURE = new RegExp(`(\\(\\s*(?:(?:${CURRENCY_WORDS})\\s*)?)?((?<![\\w.,])[-−–])?(?<![\\d.,])(?<!(?<![\\d.,])\\d{1,3} (?=\\d{3}\\.\\d{2}))(\\d+(?:,\\d{3})*\\.\\d{2})(?!\\d)(?![.,]\\d)(?!\\s*%)(\\s*\\))?`, 'gi');
const NUMERIC_DATE = /(?<![\d/.-])(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{2}(?:\d{2})?|\d{4}-\d{2}-\d{2})(?!\d)(?![/.-]\d)/g;
// A two digit year after a month word is not read: "5 Oct 12 pcs" is a quantity.
const TEXT_DATE = /(?<![\w])(\d{1,2})(?:st|nd|rd|th)?[ .-]*([A-Za-z]{3,9})\.?[ ,.-]*(\d{4})(?!\d)/g;

function candidates(name: FieldName, text: string): string[] {
    if (MONEY.includes(name)) return [...text.matchAll(FIGURE)].map(([, open, sign, figure, close]) => (sign || (open && close) ? '-' : '') + figure);
    const textual = [...text.matchAll(TEXT_DATE)].map(([, day, word, year]) => `${day} ${word} ${year}`);
    return [...text.match(NUMERIC_DATE) ?? [], ...textual];
}

/** Whether this printed value is on the page, however the words were split into cells and lines. */
export function holds(lines: TextLine[], name: FieldName, value: string): boolean {
    const pages = new Map<number, string[][]>();
    for (const line of lines) pages.set(line.page, [...(pages.get(line.page) ?? []), line.cells.map(tidy).filter(Boolean)]);
    return [...pages.values()].some((rows) => onPage(rows, name, value));
}

function onPage(rows: string[][], name: FieldName, value: string): boolean {
    // Money keeps its cell and line breaks, so a quantity in its own cell is never the front of a figure.
    if (MONEY.includes(name)) return candidates(name, rows.map((r) => r.join(' | ')).join('\n')).some((c) => valueOf(name, c) === value);
    if (name === 'bankAccount') return accountOnPage(rows.flat(), value);
    const text = rows.map((r) => r.join(' ')).join(' ');
    if (DATES.includes(name)) return candidates(name, text).some((c) => valueOf(name, c) === value);
    if (name === 'currency') {
        const words = text.toUpperCase().replace(/\./g, '');
        // Not inside a longer word, and not a part code such as "RM-45".
        return (CURRENCIES[value] ?? []).some((alias) => new RegExp(`(?<![A-Z0-9-])${alias.replace(/\$/g, '\\$')}(?![A-Z]|-\\d)`).test(words));
    }
    // Whole words only: the words of the value, folded, must be exactly some run of the page's words.
    const target = fold(value);
    if (!target) return false;
    const words = text.split(' ').map(fold).filter(Boolean);
    return words.some((_, from) => {
        let joined = '';
        for (let to = from; to < words.length && target.startsWith(joined + words[to]); to++) {
            joined += words[to];
            if (joined === target) return true;
        }
        return false;
    });
}

/** A bank account is a whole run of digit groups ("5140 2277 0193"), never a part of a longer run. A run that fills the end
 * of one cell or line may carry on at the start of the next cell ("5140 2277" over "0193"), but only while it is still too short. */
function accountOnPage(cells: string[], value: string): boolean {
    const runs: { digits: string; cell: number; starts: boolean; ends: boolean }[] = [];
    cells.forEach((cell, c) => {
        for (const m of cell.matchAll(/\d+(?:[ -]\d+)*/g)) {
            const end = m.index + m[0].length;
            // A run inside a decimal figure ("1,311.66") is not an account.
            if (/\d[.,]$/.test(cell.slice(0, m.index)) || /^[.,]\d/.test(cell.slice(end))) continue;
            runs.push({ digits: m[0].replace(/\D/g, ''), cell: c, starts: m.index === 0, ends: end === cell.length });
        }
    });
    return runs.some((_, from) => {
        let joined = runs[from].digits;
        for (let to = from; ; to++) {
            if (joined === value) return true;
            const next = runs[to + 1];
            if (!next || joined.length >= value.length || !runs[to].ends || !next.starts || next.cell !== runs[to].cell + 1) return false;
            joined += next.digits;
        }
    });
}
