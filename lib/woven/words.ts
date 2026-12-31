/** What the cloth says in words: for a screen reader, under the months, and beside the stitch you point at. Pure. */
import { groupDigits } from '../poc-anomalies/format';
import { fromCents } from '../poc-anomalies/source';
import { KIND, STITCH_KINDS, type Side, type Stitch, type Woven } from './stitches';

const format = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
const monthAndYear = (month: string) => format(`${month}-01`, { month: 'long', year: 'numeric' });

/** How many entries correct the payments that have one, where that is another number: the entries are what somebody enters. */
export const byEntries = (w: Woven) => (w.counts.drafted && w.entries !== w.counts.drafted ? `, corrected by ${w.entries} ${w.entries === 1 ? 'entry' : 'entries'}` : '');

export function clothSummary(w: Woven): string {
    // One number, as `tally()` has it: a payment that both hold is on both sides, whatever the date.
    const from = monthAndYear(w.months[0]), to = monthAndYear(w.months.at(-1)!), both = w.counts.agrees + w.counts.dates;
    return [`${w.stitches.length} payments and receipts${from === to ? ` in ${from}` : `, ${from.slice(-4) === to.slice(-4) ? from.slice(0, -5) : from} to ${to}`}.`, ...(both ? [`On both sides: ${both}${w.counts.dates ? `, ${w.counts.dates} on different dates` : ''}.`] : []), ...STITCH_KINDS.filter(k => k !== 'agrees' && k !== 'dates' && w.counts[k]).map(k => `${KIND[k].title}: ${w.counts[k]}${k === 'drafted' ? byEntries(w) : ''}.`)].join(' ');
}

/** The month names for a cloth this wide: whole, short, or one letter. A single month also says its year. */
export function monthNames(months: string[], width: number): { month: string; text: string }[] {
    const room = width / months.length, style = room >= 72 ? 'long' : room >= 32 ? 'short' : 'narrow';
    return months.map(month => ({ month, text: months.length === 1 ? monthAndYear(month) : format(`${month}-01`, { month: style }).slice(0, style === 'short' ? 3 : undefined) }));
}

export type StitchWords = { payee: string; sides: string[]; kind: string; detail: string };
export function stitchWords(s: Stitch, currency: string): StitchWords {
    const side = (name: string, records: Side[]) => records.length
        ? records.map(r => `${name}: ${format(r.date, { day: 'numeric', month: 'long', year: 'numeric' })}, ${currency}\u00a0${groupDigits(fromCents(r.cents))}`)
        : [`${name}: ${s.kind === 'apart' ? 'this month is not covered' : 'no record'}`];
    const detail = s.kind === 'loose' && s.books.length ? `${s.bank ? 'The two sides differ' : 'The bank does not show it'}, and no rule explains why.` : KIND[s.kind].detail;
    return { payee: s.payee, sides: [...side('Bank', s.bank ? [s.bank] : []), ...side('Books', s.books)], kind: KIND[s.kind].title, detail };
}
/** The same facts as one run of sentences, for a screen reader. */
export function spoken(s: Stitch, currency: string): string {
    const w = stitchWords(s, currency);
    return `${[w.payee, ...w.sides, w.kind].join('. ')}. ${w.detail}`;
}
