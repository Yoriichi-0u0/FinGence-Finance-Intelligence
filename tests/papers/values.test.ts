import { describe, expect, it } from 'vitest';
import { fold, holds, sameValue, valueOf } from '../../lib/papers/values';

it.each([
    ['date', '05/10/2026', '2026-10-05'], ['date', '05/10/26', '2026-10-05'], ['date', '14 October 2026', '2026-10-14'],
    ['date', '3 Okt 2026', '2026-10-03'], ['date', '31/02/2026', null], ['total', 'RM 1,311.66', '131166'], ['total', '1,311.6', null],
    ['total', '1.311,66', null], ['rounding', '-0.02', '-2'], ['rounding', '(0.02)', '-2'], ['currency', 'RM', 'MYR'],
    ['currency', 'Ringgit Malaysia', 'MYR'], ['currency', 'stars', null], ['bankAccount', 'Contoh Bank 5140 2277 0193', '514022770193'],
    ['issuer', '  Pelangi   Tirai ', 'Pelangi Tirai'],
] as const)('%s "%s" is %s', (name, quote, value) => expect(valueOf(name, quote)).toBe(value));

describe('valueOf beyond the plain cases', () => {
    it.each([
        ['date', '2026-10-05', '2026-10-05'], ['date', '05-10-2026', '2026-10-05'], ['date', '05.10.2026', '2026-10-05'],
        ['date', '05-Oct-2026', '2026-10-05'], ['date', '5 Oct 26', '2026-10-05'], ['date', 'soon', null],
        ['total', '1311.66', '131166'], ['total', 'RM1,311.66', '131166'], ['total', '1,311', null], ['total', '1,311.666', null],
        ['total', '0.00', '0'], ['discount', '-10.00', '-1000'],
        ['bankAccount', '12345', null], ['bankAccount', 'Acct 123456', '123456'],
        ['issuer', ' . - ', null], ['number', '', null], ['number', 'INV-0042', 'INV-0042'],
    ] as const)('%s "%s" is %s', (name, quote, value) => expect(valueOf(name, quote)).toBe(value));
});

describe('fold', () => {
    it('keeps lower case letters and digits only', () => expect(fold('Sdn. Bhd. #12')).toBe('sdnbhd12'));
});

it('compares names without their punctuation, and amounts exactly', () => {
    expect(sameValue('issuer', 'Pelangi Tirai Sdn. Bhd.', 'PELANGI TIRAI SDN BHD')).toBe(true);
    expect(sameValue('total', '131166', '131160')).toBe(false);
    expect(sameValue('date', '2026-10-05', '2026-10-05')).toBe(true);
    expect(sameValue('currency', 'MYR', 'myr')).toBe(false);
});

const page = (...rows: string[][]) => rows.map((cells) => ({ page: 1, cells }));

it('finds a value on the page however it is printed, and never a part of a longer figure', () => {
    const lines = [{ page: 1, cells: ['Total (RM)', '1,311.66'] }, { page: 1, cells: ['Dated', '5 Oct 2026'] }];
    expect(holds(lines, 'total', '131166')).toBe(true);
    expect(holds(lines, 'total', '31166')).toBe(false);
    expect(holds(lines, 'date', '2026-10-05')).toBe(true);
});

it('finds a value that a tilted photo split over two cells or two lines', () => {
    expect(holds([{ page: 1, cells: ['5 Oct', '2026'] }], 'date', '2026-10-05')).toBe(true);
    expect(holds([{ page: 1, cells: ['Pelangi Tirai'] }, { page: 1, cells: ['Services Sdn Bhd'] }], 'issuer', 'Pelangi Tirai Services Sdn Bhd')).toBe(true);
});

describe('holds on money', () => {
    it('reads thousands separators, plain figures and an RM touching the figure', () => {
        expect(holds(page(['RM1,311.66']), 'total', '131166')).toBe(true);
        expect(holds(page(['1311.66']), 'total', '131166')).toBe(true);
        expect(holds(page(['Total', 'RM 1,311.66']), 'total', '131166')).toBe(true);
    });
    it('finds a figure at the end of a sentence', () => {
        expect(holds(page(['Please pay 1,311.66.']), 'total', '131166')).toBe(true);
        expect(holds(page(['Pay 1,311.66, then rest']), 'total', '131166')).toBe(true);
    });
    it('keeps the sign: a negative figure is not the positive one', () => {
        expect(holds(page(['Rounding', '-0.02']), 'rounding', '-2')).toBe(true);
        expect(holds(page(['Rounding', '(0.02)']), 'rounding', '-2')).toBe(true);
        expect(holds(page(['Rounding', '-0.02']), 'rounding', '2')).toBe(false);
        expect(holds(page(['Rounding', '0.02']), 'rounding', '-2')).toBe(false);
    });
    it('never matches part of a longer figure', () => {
        expect(holds(page(['11,311.66']), 'total', '131166')).toBe(false);
        expect(holds(page(['1,311.66']), 'total', '1166')).toBe(false);
        expect(holds(page(['1,311.665']), 'total', '131166')).toBe(false);
        expect(holds(page(['1,311.66.5']), 'total', '131166')).toBe(false);
        expect(holds(page(['1.311,66']), 'total', '131166')).toBe(false);
    });
    it('does not find what is not there', () => expect(holds(page(['Total', '99.00']), 'total', '131166')).toBe(false));
});

describe('holds on other fields', () => {
    it('finds a date printed in another style, two digit years included', () => {
        expect(holds(page(['Date: 05/10/26']), 'date', '2026-10-05')).toBe(true);
        expect(holds(page(['Due 5th October, 2026.']), 'dueDate', '2026-10-05')).toBe(true);
        expect(holds(page(['105/10/2026']), 'date', '2026-10-05')).toBe(false);
    });
    it('finds a currency word and not a letter inside another word', () => {
        expect(holds(page(['Amount in Ringgit Malaysia']), 'currency', 'MYR')).toBe(true);
        expect(holds(page(['RM1,311.66']), 'currency', 'MYR')).toBe(true);
        expect(holds(page(['Form 12 of the farm']), 'currency', 'MYR')).toBe(false);
    });
    it('finds an account number grouped in any way, and never inside a longer one', () => {
        expect(holds(page(['Account', '5140 2277 0193']), 'bankAccount', '514022770193')).toBe(true);
        expect(holds(page(['5140-2277', '0193']), 'bankAccount', '514022770193')).toBe(true);
        expect(holds(page(['9 5140 2277 01934']), 'bankAccount', '514022770193')).toBe(false);
        expect(holds(page(['5140 2277 019']), 'bankAccount', '514022770193')).toBe(false);
    });
    it('finds a number as whole words and not inside a longer one', () => {
        expect(holds(page(['Invoice No.', 'INV-0042']), 'number', 'INV-0042')).toBe(true);
        expect(holds(page(['INV-', '0042']), 'number', 'INV-0042')).toBe(true);
        expect(holds(page(['INV-00421']), 'number', 'INV-0042')).toBe(false);
    });
    it('treats a value with no letters or digits as not on the page', () => {
        expect(holds(page(['- : .']), 'issuer', ' - ')).toBe(false);
        expect(holds(page(['text']), 'issuer', '')).toBe(false);
    });
});

describe('valueOf and holds on month words', () => {
    it('reads only real month names, English and Malay', () => {
        expect(valueOf('date', '3 Decoy 2026')).toBeNull();
        expect(valueOf('date', '3 Marketing 2026')).toBeNull();
        expect(valueOf('date', '3 Sept 2026')).toBe('2026-09-03');
        expect(valueOf('date', '3 Mei 2026')).toBe('2026-05-03');
        expect(valueOf('date', '3 Ogos 2026')).toBe('2026-08-03');
        expect(valueOf('date', '3 Disember 2026')).toBe('2026-12-03');
    });
    it('does not find a date in a word that only starts like a month', () => {
        expect(holds(page(['3 Marketing 2026']), 'date', '2026-03-03')).toBe(false);
    });
    it('does not take a quantity after a month word for a two digit year', () => {
        expect(holds(page(['5 Oct 12 pcs']), 'date', '2012-10-05')).toBe(false);
        expect(holds(page(['5 Oct', '2026']), 'date', '2026-10-05')).toBe(true);
    });
});

describe('holds says no to part of a longer figure', () => {
    it('a figure after a space in the same cell', () => expect(holds(page(['1 311.66']), 'total', '31166')).toBe(false));
    it('a rate is not an amount', () => {
        expect(holds(page(['SST 6.00%']), 'tax', '600')).toBe(false);
        expect(holds(page(['SST 6.00 %']), 'tax', '600')).toBe(false);
    });
    it('an account number inside a longer run of digits', () => {
        expect(holds(page(['1234 5140 2277 0193']), 'bankAccount', '514022770193')).toBe(false);
        expect(holds(page(['5140 2277 0193 4']), 'bankAccount', '514022770193')).toBe(false);
    });
    it('a currency inside a part code', () => expect(holds(page(['Item RM-45']), 'currency', 'MYR')).toBe(false));
});

describe('several figures in one cell', () => {
    it.each([
        ['1 311.66', '31166', false], ['1 311.66', '131166', false],
        ['180.00 360.00', '18000', true], ['180.00 360.00', '36000', true],
        ['10.00 20.00 30.00', '1000', true], ['10.00 20.00 30.00', '2000', true], ['10.00 20.00 30.00', '3000', true],
        ['Delivery 1 64.50 64.50', '6450', true],
        ['Invoice 2026 180.00', '18000', true],
        ['Delivery 1 180.00 180.00', '18000', true],
    ] as const)('"%s" holds %s: %s', (text, value, expected) => expect(holds(page([text]), 'total', value)).toBe(expected));
    it('an opening bracket takes a currency word only', () => {
        expect(holds(page(['(Net 100.00)']), 'total', '10000')).toBe(true);
        expect(holds(page(['(Net 100.00)']), 'total', '-10000')).toBe(false);
        expect(holds(page(['(RM 100.00)']), 'total', '-10000')).toBe(true);
    });
    it('reads a day with its ordinal ending', () => {
        expect(valueOf('date', '5th October 2026')).toBe('2026-10-05');
        expect(valueOf('date', '2nd Oct 2026')).toBe('2026-10-02');
        expect(valueOf('date', '5th Decoy 2026')).toBeNull();
    });
});

describe('holds still works on real pages', () => {
    it('a quantity in its own cell is not a thousands group', () => {
        expect(holds(page(['Delivery', '1', '180.00', '180.00']), 'subtotal', '18000')).toBe(true);
    });
    it('a line break ends a run of digits', () => {
        expect(holds(page(['Pay to', 'Contoh Bank 5140 2277 0193'], ['13 November 2026']), 'bankAccount', '514022770193')).toBe(true);
    });
    it('an account split over two lines', () => {
        expect(holds(page(['5140 2277'], ['0193']), 'bankAccount', '514022770193')).toBe(true);
    });
    it('brackets and an RM touching the figure', () => {
        expect(holds(page(['RM1,311.66']), 'total', '131166')).toBe(true);
        expect(holds(page(['(RM 0.02)']), 'rounding', '-2')).toBe(true);
    });
});
