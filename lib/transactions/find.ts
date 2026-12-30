/**
 * Finding a record on Transactions by whatever a person knows about it: a name, a reference, the amount, the date, or
 * several of them at once. Everything that was typed has to fit. Nothing here changes a figure; it only chooses rows.
 */
export type Findable = { text: string[]; date: string; currency: string; signed: string };
type Test = (row: Findable, text: string) => boolean;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** 1 to 12 for a month's name or its first three letters or more, else 0. */
const monthOf = (word: string) => word.length < 3 ? 0 : word === 'sept' ? 9 : MONTHS.findIndex(m => m.startsWith(word)) + 1;
const two = (n: number) => String(n).padStart(2, '0');
const isDay = (n: number) => n >= 1 && n <= 31, isMonth = (n: number) => n >= 1 && n <= 12;

/** The dates in a search, each taken out of it, so that what is left is words and amounts. */
function takeDates(query: string) {
    const tests: Test[] = [];
    let rest = query;
    const take = (pattern: RegExp, read: (...parts: string[]) => { y?: string; m: number; d?: number } | null) => {
        rest = rest.replace(pattern, (raw: string, ...parts: string[]) => {
            const date = read(...parts);
            if (!date || !isMonth(date.m) || date.d !== undefined && !isDay(date.d)) return raw;
            const year = date.y && (date.y.length === 2 ? `20${date.y}` : date.y), said = raw.trim();
            // "Rent October" may be paid in November, so the bank's own words count as well.
            tests.push((r, text) => (!year || r.date.slice(0, 4) === year) && r.date.slice(5, 7) === two(date.m) && (date.d === undefined || r.date.slice(8, 10) === two(date.d)) || text.includes(said));
            return ' ';
        });
    };
    // No part of a longer number or word: "march 45.00" is a month and an amount, and so is "march 2497", which is no year.
    const from = '(?<![\\w/.-])', to = '(?![\\w/-]|[.,]\\d)', nth = '(?:st|nd|rd|th)?', year = '(?:19|20)\\d{2}';
    take(new RegExp(`${from}(\\d{4})/(\\d{1,2})/(\\d{1,2})${to}`, 'g'), (y, m, d) => ({ y, m: +m, d: +d }));
    // The day comes first, as in Malaysia, unless only the other way is a date.
    take(new RegExp(`${from}(\\d{1,2})([/.-])(\\d{1,2})\\2(\\d{4}|\\d{2})${to}`, 'g'), (a, _, b, y) => isMonth(+b) ? { y, m: +b, d: +a } : { y, m: +a, d: +b });
    take(new RegExp(`${from}(\\d{1,2})/(\\d{4})${to}`, 'g'), (m, y) => ({ y, m: +m }));
    take(new RegExp(`${from}(\\d{1,2})/(\\d{1,2})${to}`, 'g'), (d, m) => ({ m: +m, d: +d }));
    take(new RegExp(`${from}(\\d{1,2})${nth}[\\s-]+([a-z]{3,9})\\.?(?:,?[\\s-]+(${year}|\\d{2}))?${to}`, 'g'), (d, m, y) => ({ y, m: monthOf(m), d: +d }));
    take(new RegExp(`${from}([a-z]{3,9})\\.?\\s+(\\d{1,2})${nth}(?:,?\\s+(${year}))?${to}`, 'g'), (m, d, y) => ({ y, m: monthOf(m), d: +d }));
    take(new RegExp(`${from}([a-z]{3,9})\\.?\\s+(${year})${to}`, 'g'), (m, y) => ({ y, m: monthOf(m) }));
    take(new RegExp(`${from}(${MONTHS.join('|')})${to}`, 'g'), m => ({ m: monthOf(m) }));
    return { tests, rest };
}

const isCurrency = (word: string, r: Findable) => word === r.currency.toLowerCase() || word === 'rm' && r.currency === 'MYR';
/** An amount as printed or typed: with or without currency, sign, commas and cents. */
const AMOUNT = /^([a-z]{2,3})?([-+])?([a-z]{2,3})?(\d{1,3}(?:,\d{1,3})*|\d+)(\.\d{0,2})?$/;

function wordTest(word: string): Test {
    const amount = AMOUNT.exec(word);
    if (amount) {
        const [, before, sign, after, whole, cents = ''] = amount, currency = before ?? after, digits = whole!.replaceAll(',', '') + cents, all = !cents && /,\d{3}$/.test(whole!) ? `${digits}.` : digits;
        return (r, text) => {
            const out = r.signed.startsWith('-'), plain = r.signed.replace('-', '');
            if ((!currency || isCurrency(currency, r)) && (!sign || (sign === '-') === out) && (cents.length === 3 ? plain === digits : plain.startsWith(all))) return true;
            return !sign && (text.includes(word) || r.date.startsWith(`${word}-`));
        };
    }
    // One or two letters have to start a word: "in" is in every "terminal".
    if (/^[a-z]{1,2}$/.test(word)) { const starts = new RegExp(`(?<![a-z0-9])${word}`); return (r, text) => isCurrency(word, r) || starts.test(text); }
    return (r, text) => isCurrency(word, r) || r.date.startsWith(word) || text.includes(word);
}

/** A test for one search: true for the rows that fit everything typed. */
export function finder(query: string): (row: Findable) => boolean {
    const { tests, rest } = takeDates(query.toLowerCase().replaceAll('\u2212', '-').replace(/\s+/g, ' ').trim());
    // A comma inside a number groups its thousands. Any other one stands between two things.
    const all = [...tests, ...rest.replace(/,(?!\d)|(?<!\d),|;/g, ' ').split(' ').filter(Boolean).map(wordTest)];
    return row => { if (!all.length) return true; const text = row.text.join('\n').toLowerCase(); return all.every(test => test(row, text)); };
}

export type Side = 'bank' | 'ledger';
/** What the page says under the search, and the words on the button to the other document when that one has records too. */
export function foundLine({ side, here, there, narrowed }: { side: Side; here: number; there: number; narrowed: boolean }): { say: string; show: string | null } {
    const records = (n: number) => `${n} record${n === 1 ? '' : 's'}`, other = side === 'bank' ? 'The general ledger' : 'The bank statement', show = there ? there === 1 ? 'Show it' : 'Show them' : null;
    if (!here && !there) return { say: `No record fits. Try fewer words, or ${narrowed ? 'set Direction to All' : 'only the amount or the date'}.`, show };
    if (!here) return { say: `Not ${side === 'bank' ? 'on the bank statement' : 'in the general ledger'}. ${other} has ${records(there)}.`, show };
    return { say: [`${records(here)} found.`, here > 20 ? 'Add a date or an amount to find one.' : '', there ? `${other} has ${there} as well.` : ''].filter(Boolean).join(' '), show };
}
