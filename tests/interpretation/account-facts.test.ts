import { describe, expect, it } from 'vitest';
import { printedAccounts } from '../../lib/interpretation/account-facts';

/** What counts as an account number above a table, and what does not. */
const above = (...rows: string[][]) => printedAccounts(rows, [], []);
describe('the account number a statement prints', () => {
    it.each([
        ['beside its label', [['Account', '****0003']], ['****0003']],
        ['in the same cell', [['Account No: 5120-3344-11']], ['5120334411']],
        ['after an empty cell', [['Account Number', '', '512033 4411']], ['5120334411']],
        ['in Malay, with the word before', [['No. Akaun', '5120334411']], ['5120334411']],
        ['in Malay, with the word after', [['Akaun Nombor: 5120334411 (Semasa)']], ['5120334411']],
        ['hidden with x', [['A/C No.', 'xxxx-xxxx-0003']], ['********0003']],
        ['the same number twice', [['Account', '****0003'], ['Account No.', '****0003']], ['****0003']],
        ['a labelled number wins over a loose one', [['Account', '9999999'], ['Account No.', '5120334411']], ['5120334411']],
    ] as const)('%s', (_, rows, found) => expect(above(...rows.map(r => [...r]))).toEqual(found));
    it.each([
        ['a name', [['Account holder', 'Rimba']]], ['a kind of account', [['Account', 'Current Account']]], ['a short number without a label for it', [['Account', '1000']]],
        ['a date', [['Account', '20250131']]], ['a date after the number', [['Account No. 5120334411 01/03/2026']]], ['two different numbers', [['Account No.', '5120334411'], ['Account No.', '5120334412']]],
        ['no label', [['5120334411']]], ['a count', [['Accounts', '1234567']]],
    ] as const)('not %s', (_, rows) => expect(above(...rows.map(r => [...r]))).toEqual([]));
    it('reads a column of account numbers only when nothing is printed above', () => {
        const body = [['1', '5120334411'], ['2', '5120334412']];
        expect(printedAccounts([], ['No', 'Account No.'], body)).toEqual(['5120334411', '5120334412']);
        expect(printedAccounts([['Account', '****0003']], ['No', 'Account No.'], body)).toEqual(['****0003']);
        expect(printedAccounts([], ['No', 'Account name'], body)).toEqual([]);
    });
});
