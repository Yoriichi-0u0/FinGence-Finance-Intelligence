import type { DocumentInput } from '../../lib/demo/pipeline';

/**
 * Small made-up runs full of what goes wrong between a bank and its books: a payment made or booked twice or three times, one against
 * several entries, another day, month or reference, a wrong amount or side, a record on one side only, rows that cannot be read, a month that
 * one document lacks, no payee, no history, another currency. The same seed always gives the same run. Every name is invented.
 */
export const STATES = ['SAME', 'DAYS', 'LATE', 'NEXT_MONTH', 'BOOKED_LATE', 'OTHER_REFERENCE', 'SEVERAL_ONE_REFERENCE', 'SEVERAL_OWN_REFERENCES', 'BOOKED_TWICE', 'BOOKED_THRICE', 'PAID_TWICE', 'PAID_THRICE', 'SHARED', 'SHARED_ONE_ENTRY', 'WRONG_AMOUNT', 'WRONG_SIDE', 'NOT_BOOKED', 'NOT_AT_BANK', 'NOT_AT_BANK_LAST_DAYS', 'CHARGE', 'BAD_BANK_ROW', 'BAD_BOOKS_ROW', 'REVERSED', 'NO_PAYEE'] as const;
export type State = typeof STATES[number];
function random(seed: number) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
type Row = { date: string; reference: string; text: string; who: string; cents: number; bad?: boolean };
const PAYEES = ['Alpha Demo Supplies', 'Beras Demo Trading', 'Cahaya Demo Power', 'Dapur Demo Kitchens', 'Ember Demo Gas', 'Falak Demo Printing'], day = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10), plain = (c: number) => `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, '0')}`;
export type Awkward = { documents: DocumentInput[]; states: State[]; months: number };
export function awkward(seed: number): Awkward {
    const r = random(seed), months = 1 + Math.floor(r() * 4), currency = ['MYR', 'SGD', 'USD', 'EUR'][Math.floor(r() * 4)], bank: Row[] = [], books: Row[] = [], states: State[] = []; let n = 100;
    const month = (m: number) => new Date(Date.UTC(2026, m, 1)).toISOString().slice(0, 7), length = (m: number) => new Date(Date.UTC(2026, m + 1, 0)).getUTCDate(), last = `${month(months - 1)}-${length(months - 1)}`;
    const put = (list: Row[], x: Row) => { if (x.date >= '2026-01-01' && x.date <= last) list.push(x); };
    for (let m = 0; m < months; m++) for (let i = 0; i < 14; i++) {
        // Half of them ordinary, so that a run is a business and not only its mistakes.
        const state: State = r() < .4 ? 'SAME' : STATES[Math.floor(r() * STATES.length)], who = PAYEES[Math.floor(r() * PAYEES.length)], cents = (r() < .7 ? -1 : 1) * (2_000 + Math.floor(r() * (r() < .3 ? 40 : 4000)) * 125), date = `${month(m)}-${String(1 + Math.floor(r() * length(m))).padStart(2, '0')}`, reference = `REF${++n}`;
        const row = (more: Partial<Row> = {}): Row => ({ date, reference, text: `Demo goods ${n}`, who, cents, ...more }), both = (b: Partial<Row> = {}, l: Partial<Row> = {}) => { put(bank, row(b)); put(books, row(l)); }, part = Math.trunc(cents / 3); states.push(state);
        if (state === 'SAME') both(); else if (state === 'DAYS') both({ date: day(date, 1 + Math.floor(r() * 2)) }); else if (state === 'LATE') both({ date: day(date, 3 + Math.floor(r() * 9)) }); else if (state === 'NEXT_MONTH') both({ date: day(date, 12 + Math.floor(r() * 25)) }); else if (state === 'BOOKED_LATE') both({}, { date: day(date, 3 + Math.floor(r() * 5)) });
        else if (state === 'OTHER_REFERENCE') both({ reference: `OWN${n}`, date: day(date, Math.floor(r() * 6)) });
        else if (state === 'SEVERAL_ONE_REFERENCE') { put(bank, row()); put(books, row({ cents: part })); put(books, row({ cents: cents - part })); }
        else if (state === 'SEVERAL_OWN_REFERENCES') { put(bank, row({ reference: `OWN${n}` })); put(books, row({ cents: part, reference: `P${n}A` })); put(books, row({ cents: part, reference: `P${n}B`, date: day(date, 1) })); put(books, row({ cents: cents - 2 * part, reference: `P${n}C` })); }
        else if (state === 'BOOKED_TWICE' || state === 'BOOKED_THRICE') { put(bank, row()); for (let k = 0; k < (state === 'BOOKED_TWICE' ? 2 : 3); k++) put(books, row({ date: day(date, k) })); }
        else if (state === 'PAID_TWICE' || state === 'PAID_THRICE') { put(books, row()); for (let k = 0; k < (state === 'PAID_TWICE' ? 2 : 3); k++) put(bank, row({ date: day(date, k) })); }
        else if (state === 'SHARED') { put(bank, row()); put(bank, row({ cents: cents * 2 })); put(books, row()); put(books, row({ cents: cents + 500 })); }
        else if (state === 'SHARED_ONE_ENTRY') { put(bank, row()); put(bank, row({ cents: cents + 700 })); put(books, row()); }
        else if (state === 'WRONG_AMOUNT') both({}, { cents: cents + (r() < .5 ? 90 : -1800) }); else if (state === 'WRONG_SIDE') both({}, { cents: -cents }); else if (state === 'NOT_BOOKED') put(bank, row()); else if (state === 'NOT_AT_BANK') put(books, row());
        else if (state === 'NOT_AT_BANK_LAST_DAYS') put(books, row({ date: day(last, -Math.floor(r() * 3)), cents: r() < .5 ? cents : Math.abs(cents), text: r() < .5 ? `Cheque 00${n}` : `Demo goods ${n}` }));
        else if (state === 'CHARGE') put(bank, row({ cents: -1000, text: 'Bank service charge', who: 'Demo Bank' })); else if (state === 'BAD_BANK_ROW') both({ bad: true }); else if (state === 'BAD_BOOKS_ROW') both({}, { bad: true });
        else if (state === 'REVERSED') { both(); put(bank, row({ cents: -cents, date: day(date, 2) })); if (r() < .5) put(books, row({ cents: -cents, date: day(date, 2) })); }
        else both({ who: '' }, { who: '' });
    }
    // Now and then a document lacks the first or the last month.
    const lacks = months > 1 && r() < .35 ? { side: r() < .5 ? bank : books, month: month(r() < .5 ? 0 : months - 1) } : null, kept = (list: Row[]) => list.filter(x => !(lacks?.side === list && x.date.startsWith(lacks.month))).sort((a, b) => a.date.localeCompare(b.date)), side = (c: number) => (c < 0 ? 'Debit' : 'Credit');
    const file = (name: string, head: string, lines: string[]): DocumentInput => ({ name, bytes: new TextEncoder().encode([head, ...lines].join('\n') + '\n'), provenance: 'USER_SUPPLIED' });
    const documents = [
        file('bank.csv', 'BankTransactionID,BusinessID,BusinessName,AccountNumber,Currency,ValueDate,StatementMonth,BankReference,BankDescription,BankDirection,BankAmountMYR,SignedCashMovementMYR,Counterparty,SourceTransactionID', kept(bank).map((x, i) => [`B-${i}`, 'AWK-1', 'Awkward Demo', '****0001', currency, x.bad ? x.date.replace(/\d\d$/, '99') : x.date, x.date.slice(0, 7), x.reference, x.text, side(x.cents), plain(Math.abs(x.cents)), plain(x.cents), x.who, `S-${i}`].join(','))),
        file('books.csv', 'LedgerEntryID,BusinessID,PostingDate,CashAccount,Currency,LedgerReference,LedgerMemo,Counterparty,CashAccountDebitMYR,CashAccountCreditMYR,SignedCashMovementMYR,CategoryLabel', kept(books).map((x, i) => [`G-${i}`, 'AWK-1', x.bad ? x.date.replace(/\d\d$/, '99') : x.date, '1000-BANK', currency, x.reference, x.text, x.who, x.cents > 0 ? plain(x.cents) : '0.00', x.cents < 0 ? plain(-x.cents) : '0.00', plain(x.cents), 'Operating costs'].join(','))),
    ];
    return { documents, states, months };
}
