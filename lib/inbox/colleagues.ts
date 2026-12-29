/**
 * The people of the made-up company behind the inbox: an accounts clerk, a kitchen manager and a finance lead, who say something about a payment
 * over the following days, as people in an office do. They are as invented as the company. Like its papers, their words follow from the date alone:
 * no AI writes them, and nothing of them is ever stored, so nothing that counts what people did can count them.
 *
 * What they may not do holds by the way they are made: their mark is part of their name, so it stands wherever a name stands, also when Fin passes
 * their words on; they never call a payment normal; and once a real person has written about a payment they say nothing more about it.
 */
import { subjectOf } from '../fin/asks';
import { bankRecord, booksRecord, type Comment } from '../workspace/comments';
import { addDays, addMonths, COMPANY, plantedIn, workingDay, type Planted } from './company';

export const COLLEAGUES = ['Accounts clerk', 'Kitchen manager', 'Finance lead'] as const;
export type Colleague = (typeof COLLEAGUES)[number];
/** Their first day. Never move it back: what was said would change. */
export const COLLEAGUES_FROM = '2026-12-30';

const [CLERK, KITCHEN, LEAD] = COLLEAGUES;
/** `after`: working days after the first of them spoke, or the first morning whose papers hold what ends it. */
type Line = { who: Colleague; after: number | 'ENDS'; said: string };
/** What the kitchen needed them for, by what a newcomer calls itself. */
const FOR: Record<string, string> = {
    'Aircond Service': 'The cold room stopped working, and they came the same evening.', Signboards: 'They made the new menu board for the counter.', 'Kitchen Works': 'They repaired the drain behind the stove.',
    Consulting: 'They prepared us for the food safety check.', 'Equipment Hire': 'We hired warming trays from them for a wedding.', Renovation: 'They closed the hole in the wall of the store room.',
};
const forWhat = (payee: string) => Object.entries(FOR).find(([trade]) => payee.endsWith(trade))?.[1] ?? 'They did some work for the kitchen.';
/** Several ways to say it, in turn by month, so two cases of a kind do not read alike. */
const turn = <T,>(p: Planted, ...ways: T[]): T => ways[(+p.day.slice(0, 4) * 12 + +p.day.slice(5, 7)) % (ways.length * 2) >> 1];
const courier = (p: Planted) => p.payee.endsWith('Couriers');

function linesOf(p: Planted): Line[] {
    switch (p.kind) {
        case 'STRANGER': return [{ who: CLERK, after: 0, said: turn(p, 'This name is new to me. Does the kitchen know what it was for?', 'I have no paper for this one. Who ordered it?') }, { who: KITCHEN, after: 1, said: `${forWhat(p.payee)} The invoice must be somewhere here, I will look for it.` }, { who: CLERK, after: 4, said: turn(p, 'Still no invoice. I wrote to them again.', 'The kitchen cannot find the invoice. I asked them for a copy.') }];
        case 'BOOKED_LATE': return [{ who: KITCHEN, after: 0, said: forWhat(p.payee) }, { who: CLERK, after: 'ENDS', said: turn(p, 'The kitchen gave me the invoice. It is in the books now.', 'I found the invoice in the kitchen. It is in the books now.') }];
        case 'FAR_ABOVE': return [{ who: LEAD, after: 0, said: `This is far more than we usually pay ${p.payee}. Was it one large order?` }, { who: KITCHEN, after: 1, said: courier(p) ? turn(p, 'They drove for a wedding outside the town, many times in one day. I kept the slips.', 'They carried everything for the school holidays programme. I kept the slips.') : turn(p, 'Yes, one order for a wedding. The delivery note is on my desk.', 'We stocked up before the school holidays. I kept the delivery note.') }, { who: LEAD, after: 2, said: 'Then somebody please compare the amount with the invoice before we call it right.' }];
        case 'PAID_TWICE': return [{ who: CLERK, after: 0, said: turn(p, 'I think the same invoice was in the pile twice.', 'They sent this invoice by post and by email. I may have paid both.') }, { who: LEAD, after: 1, said: 'Please ask them to pay it back, and tell us here what they say.' }, { who: CLERK, after: 4, said: `I called ${p.payee}. They are looking at their account.` }];
        case 'PAID_BACK': return [{ who: CLERK, after: 0, said: `The same invoice was in the pile twice. I asked ${p.payee} to pay it back.` }, { who: CLERK, after: 'ENDS', said: 'The money is back, and I entered both.' }];
        case 'LOOKALIKE': return [{ who: LEAD, after: 0, said: 'Careful, this is not how our supplier writes its name. Please pay nothing more to it until we know.' }, { who: CLERK, after: 1, said: 'I called our supplier on the number we have always used. They will check whether it reached them.' }];
        case 'RENT_TWICE': return [{ who: CLERK, after: 0, said: 'I paid the rent by hand, and I think the standing order went out as well.' }, { who: LEAD, after: 1, said: `Please stop one of the two, and ask ${p.payee} for the second payment back.` }];
        case 'SENT_AGAIN': return [{ who: KITCHEN, after: 0, said: courier(p) ? 'They drove for us twice that week. I am not sure that it cost exactly the same.' : 'We did order more that week. I am not sure that it cost exactly the same.' }, { who: CLERK, after: 2, said: `I asked ${p.payee} for both invoices.` }];
        case 'SPLIT': return [{ who: LEAD, after: 0, said: 'Three payments to one seller within days. Was that one purchase?' }, { who: KITCHEN, after: 1, said: 'Yes, the new equipment for the kitchen. They asked for the money in three parts.' }, { who: LEAD, after: 3, said: 'Then the whole amount needed one approval. Who gave it?' }];
        case 'NOT_RECEIVED': return [{ who: CLERK, after: 0, said: `I entered it because ${p.payee} told me that they had paid. I have not seen it at the bank.` }, { who: CLERK, after: 2, said: 'They promised to send me the bank slip.' }];
        case 'UNKNOWN_RECEIPT': return [{ who: CLERK, after: 0, said: turn(p, 'Nobody told me about this money. Does anyone know them?', 'Who are they? I cannot find an invoice of ours for this.') }, { who: KITCHEN, after: 1, said: turn(p, 'They asked me for a quotation once. It may be a deposit, I have to look it up.', 'They tasted our menu some weeks ago. I do not remember that they ordered.') }];
        case 'RENT_ROSE': return [{ who: CLERK, after: 0, said: 'The books still have the old rent. Did we agree to a higher one?' }, { who: LEAD, after: 2, said: 'There is a letter about it. I will look for the date from which it counts.' }];
        default: return [];
    }
}

/** So many working days later. Nobody is in the office on New Year's Day. */
const later = (day: string, n: number) => { let d = day; for (let i = 0; i < n; i++) do d = addDays(d, 1); while (workingDay(d) !== d || d.endsWith('-01-01')); return d; };
/** Some time in office hours in Malaysia, later in the day for a later line. */
function timeOn(day: string, seed: string, n: number): string { let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0; const minutes = 9 * 60 + 10 + n * 150 + h % 140; return new Date(Date.parse(`${day}T00:00:00+08:00`) + minutes * 60_000).toISOString(); }
const money = (cents: number) => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
const longDate = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A planted payment in the words of the page (`titleOf` in lib/server/agent/month-end.ts). */
export function inWords(p: Planted): string {
    const onBank = p.item.startsWith('bank:'), size = Number(money(p.cents)).toLocaleString('en-US', { minimumFractionDigits: 2 }), date = longDate(onBank ? p.day : p.posted);
    return onBank ? `MYR ${size} ${p.out ? 'to' : 'from'} ${p.payee}, ${date}` : `MYR ${size} ${p.out ? 'out' : 'in'}, “${p.memo}”, ${date}, in the books only`;
}
/** `nth`: which one of its month it is. Nothing here may depend on what else is listed, or words would move to other days when a month joins or leaves. */
function sayOn(p: Planted, nth: number): Comment[] {
    const lines = linesOf(p);
    if (!lines.length) return [];
    // Fin says it the next morning, also on a Saturday; they speak from the next working day on. What it said before their first day, they take up in turn.
    const next = later(p.day, 1), first = next >= COLLEAGUES_FROM ? next : later(COLLEAGUES_FROM, nth % 3), onBank = p.item.startsWith('bank:'), date = onBank ? p.day : p.posted, title = inWords(p);
    const record = onBank ? `${bankRecord({ date, signedAmount: `${p.out ? '-' : ''}${money(p.cents)}`, subject: subjectOf({ direction: p.out ? 'Debit' : 'Credit', counterparty: p.payee, description: '' })! })}|1` : `${booksRecord({ date, signedCents: `${p.out ? '-' : ''}${p.cents}`, description: p.memo })}|1`;
    return lines.map((l, n): Comment => { const held = p.ends ? later(p.ends, 1) : first, ends = held > first ? held : first, id = `made-up:${p.bankId}:${n + 1}`; return { id, record, title, said: l.said, normal: false, by: `${l.who} (made up)`, madeUp: l.who, mine: false, at: timeOn(l.after === 'ENDS' ? ends : later(first, l.after), id, n), again: null }; });
}
/** What they say about the payments of a month, now or later. It never changes, so it is worked out once: the page asks every half minute. */
const months = new Map<string, readonly Comment[]>();
function saidOn(ym: string): readonly Comment[] { let had = months.get(ym); if (!had) months.set(ym, had = plantedIn(ym).flatMap(sayOn)); return had; }
/** Everything they have said by now, the oldest first. None of it ever leaves: an older run and what Fin quoted keep their words. */
export function colleaguesSay(now: number): Comment[] {
    const today = new Date(now + 8 * 3_600_000).toISOString().slice(0, 7), until = new Date(now).toISOString();
    const listed: string[] = []; for (let m = addMonths(COLLEAGUES_FROM, -1); m <= today; m = addMonths(m, 1)) listed.push(m);
    return listed.flatMap(saidOn).filter(x => x.at <= until).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}
/** What people said about the payments of a business, and for the made-up company what its people said. */
export function withColleagues(business: string, said: Comment[], now: number): Comment[] {
    if (business !== COMPANY.id) return said;
    const first = new Map<string, string>(); for (const x of said) { const had = first.get(x.record); if (!had || Date.parse(x.at) < Date.parse(had)) first.set(x.record, x.at); }
    return [...said, ...colleaguesSay(now).filter(x => { const by = first.get(x.record); return !by || Date.parse(x.at) < Date.parse(by); })];
}
