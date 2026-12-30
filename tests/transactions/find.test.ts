import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { finder, foundLine, type Findable } from '../../lib/transactions/find';

const row = (over: Partial<Findable> = {}): Findable => ({ text: ['BANK-FY-0503', '[debit] BORNEO TIMBER SUPPLY INV 8841', 'Borneo Timber Supply', 'HGR9UFZZF6W3'], date: '2025-11-13', currency: 'MYR', signed: '-2497.04', ...over });
const finds = (query: string, over?: Partial<Findable>) => finder(query)(row(over));

describe('finding a record by what a person knows about it', () => {
    it('an empty search keeps every record', () => { expect(finds('')).toBe(true); expect(finds('   ')).toBe(true); });
    it('still finds by part of an identifier, a name, the words of the bank or a reference', () => {
        for (const q of ['BANK-FY-0503', '0503', 'borneo timber', 'Timber', 'imber', 'inv 8841', 'HGR9', 'f6w3', 'ufzz']) expect(finds(q), q).toBe(true);
        for (const q of ['showroom', '0504', 'HGR8']) expect(finds(q), q).toBe(false);
    });
    it('finds an amount as the page prints it, and as people type it', () => {
        for (const q of ['2,497.04', '2497.04', 'MYR 2,497.04', 'MYR -2,497.04', 'RM 2,497.04', 'RM2,497.04', 'myr2497.04', '-2497.04', '\u22122,497.04', '2,497', '2497', '2497.0']) expect(finds(q), q).toBe(true);
        for (const q of ['2,497.05', '497.04', '22,497.04', '+2,497.04', 'USD 2,497.04']) expect(finds(q), q).toBe(false);
    });
    it('a comma that groups thousands makes the ringgit whole, so 2,497 is not the start of 24,971', () => {
        expect(finds('2,497', { signed: '-24971.00' })).toBe(false); expect(finds('RM 2,497', { signed: '-2497000.00' })).toBe(false);
        // While somebody still types, the digits so far are enough.
        for (const q of ['2', '24', '249', '2,4', '2,49', '2497']) expect(finds(q), q).toBe(true);
    });
    it('a number after a date is a year only when it can be one, and else an amount', () => {
        for (const q of ['13 nov 2497', 'nov 13 2497', 'november 2497', '13 November 2025 2497']) expect(finds(q), q).toBe(true);
        for (const q of ['13 nov 2498', '14 nov 2497', '13 nov 2024']) expect(finds(q), q).toBe(false);
    });
    it('a comma between words is as good as a space', () => { for (const q of ['borneo,timber', 'supply,2497.04', '2,497.04,borneo', '13 nov,borneo']) expect(finds(q), q).toBe(true); });
    it('a sign asks for the direction', () => { expect(finds('+2,497.04', { signed: '2497.04' })).toBe(true); expect(finds('-2,497.04', { signed: '2497.04' })).toBe(false); });
    it('RM means ringgit only', () => expect(finds('RM 2,497.04', { currency: 'USD' })).toBe(false));
    it('finds a date as the page prints it, and as people write it', () => {
        for (const q of ['2025-11-13', '2025-11', '2025/11/13', '13 November 2025', '13 Nov 2025', '13 nov', '13th November 2025', 'November 13, 2025', 'Nov 13 2025', 'November 2025', 'nov 2025', 'November', '13-Nov-2025', '13/11/2025', '13/11/25', '13.11.2025', '13/11', '11/13/2025', '11/2025', '13 Nov 25', '2025', 'borneo 2025']) expect(finds(q), q).toBe(true);
        for (const q of ['2025-11-14', '14 November 2025', '13 October 2025', '13 November 2024', 'October 2025', '14/11/2025', '12/11', 'December', '10/2025', '11/2024', '13 Nov 24', '2024']) expect(finds(q), q).toBe(false);
    });
    it('reads the day before the month, as in Malaysia, when both ways are possible', () => {
        expect(finds('03/04/2025', { date: '2025-04-03' })).toBe(true);
        expect(finds('03/04/2025', { date: '2025-03-04' })).toBe(false);
    });
    it('a day of one digit is that day and no other', () => {
        expect(finds('1 November 2025', { date: '2025-11-01' })).toBe(true);
        expect(finds('1 November 2025', { date: '2025-11-11' })).toBe(false);
    });
    it('takes several things at once, in any order, and all of them must fit', () => {
        for (const q of ['borneo 2025-11-13', '13 Nov 2025 timber', 'timber borneo', 'borneo 2,497.04', '13 november 2,497.04', 'november 2,497.04', 'supply, 2497.04']) expect(finds(q), q).toBe(true);
        for (const q of ['borneo 2025-11-14', 'showroom 2025-11-13', 'borneo 2,497.05', '13 november 45.00']) expect(finds(q), q).toBe(false);
    });
    it('a month in the words of the bank counts too', () => expect(finds('october 2025', { text: ['BANK-1', 'RENT OCTOBER 2025', 'Landlord', 'R1'] })).toBe(true));
    it('a word that only starts like a month stays a word', () => { expect(finds('13 marble')).toBe(false); expect(finds('mar', { text: ['BANK-1', 'MARBLE WORKS', 'Marble Works', 'R1'] })).toBe(true); });
    it('a very short word has to start a word, so that "in" does not find every terminal', () => {
        expect(finds('settlement in', { text: ['B', 'CARD TERMINAL SETTLEMENT', 'X', 'R'] })).toBe(false);
        expect(finds('settlement in', { text: ['B', 'Settlement in transit', 'X', 'R'] })).toBe(true);
    });
});

describe('the full-year sample', () => {
    const [head, ...lines] = readFileSync('public/demo/full-year/demo-bank-statement-2025-fy-myr.csv', 'utf8').trim().split(/\r?\n/).map(l => l.split(','));
    const at = (l: string[], name: string) => l[head!.indexOf(name)]!;
    const rows = lines.map((l): Findable => ({ text: [at(l, 'BankTransactionID'), at(l, 'BankDescription'), at(l, 'Counterparty'), at(l, 'BankReference')], date: at(l, 'ValueDate'), currency: at(l, 'Currency'), signed: at(l, head!.find(h => /^Signed/.test(h))!) }));
    it('every record is found by its amount, and with its date there are at most two left', () => {
        expect(rows.length).toBe(633);
        for (const r of rows) {
            const amount = r.signed.replace('-', '');
            // A monthly rent has the same amount twelve times, so only the date makes it one.
            expect(rows.filter(finder(amount)), amount).toContain(r);
            const both = rows.filter(finder(`${r.date} ${amount}`)); expect(both, r.date).toContain(r); expect(both.length, r.date).toBeLessThanOrEqual(2);
        }
    });
});

describe('what the page says about a search', () => {
    it('says how many, and offers the other document when it has some', () => {
        expect(foundLine({ side: 'bank', here: 1, there: 0, narrowed: false })).toEqual({ say: '1 record found.', show: null });
        expect(foundLine({ side: 'bank', here: 3, there: 2, narrowed: false })).toEqual({ say: '3 records found. The general ledger has 2 as well.', show: 'Show them' });
    });
    it('a record that only the other document has is one tap away', () => {
        expect(foundLine({ side: 'bank', here: 0, there: 1, narrowed: false })).toEqual({ say: 'Not on the bank statement. The general ledger has 1 record.', show: 'Show it' });
        expect(foundLine({ side: 'ledger', here: 0, there: 4, narrowed: false })).toEqual({ say: 'Not in the general ledger. The bank statement has 4 records.', show: 'Show them' });
    });
    it('a long list says how to make it short', () => expect(foundLine({ side: 'bank', here: 241, there: 0, narrowed: false }).say).toBe('241 records found. Add a date or an amount to find one.'));
    it('nothing found says what to try, and mentions the direction when it is set', () => {
        expect(foundLine({ side: 'bank', here: 0, there: 0, narrowed: false }).say).toBe('No record fits. Try fewer words, or only the amount or the date.');
        expect(foundLine({ side: 'bank', here: 0, there: 0, narrowed: true }).say).toBe('No record fits. Try fewer words, or set Direction to All.');
    });
});
