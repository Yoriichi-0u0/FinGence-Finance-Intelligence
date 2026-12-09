import { describe, expect, it } from 'vitest';
import { ACCOUNTS, ACCOUNT_CODES } from '../../lib/papers/chart';
import { KIND_OF, PAPER_TYPES, linesFor, paperReadingSchema } from '../../lib/papers/contract';

const reading = {
    kind: 'MONEY_MOVED', type: 'receipt',
    fields: [{ name: 'total', value: '131166', page: 1, quote: 'RM 1,311.66' }, { name: 'date', value: '2026-10-05', page: 1, quote: '5 Oct 2026' }],
    lines: [{ description: 'Curtain rail', cents: 131166, account: '5300' }, { description: 'Unsure', cents: -2, account: null }],
    refers: [{ type: 'purchase-order', number: 'PO-7' }],
};

describe('paperReadingSchema', () => {
    it('accepts a well formed reading', () => expect(paperReadingSchema.safeParse(reading).success).toBe(true));
    it('accepts any kind for the type other, and no fields at all', () => {
        expect(paperReadingSchema.safeParse({ ...reading, type: 'other', kind: 'REPORT', fields: [], lines: [], refers: [] }).success).toBe(true);
    });
    it('refuses a kind that does not belong to the type', () => {
        expect(paperReadingSchema.safeParse({ ...reading, type: 'supplier-invoice', kind: 'SOMEONE_OWES' }).success).toBe(true);
        expect(paperReadingSchema.safeParse({ ...reading, kind: 'REPORT' }).success).toBe(false);
        expect(paperReadingSchema.safeParse({ ...reading, type: 'supplier-invoice', kind: 'MONEY_MOVED' }).success).toBe(false);
    });
    it('refuses a repeated field', () => {
        const again = { name: 'total', value: '5', page: 1, quote: '0.05' };
        expect(paperReadingSchema.safeParse({ ...reading, fields: [...reading.fields, again] }).success).toBe(false);
    });
    it('refuses a fraction of a cent', () => {
        expect(paperReadingSchema.safeParse({ ...reading, lines: [{ description: 'x', cents: 10, account: null }] }).success).toBe(true);
        expect(paperReadingSchema.safeParse({ ...reading, lines: [{ description: 'x', cents: 10.5, account: null }] }).success).toBe(false);
    });
    it('refuses an unknown account, an unknown field name and a page below one', () => {
        expect(paperReadingSchema.safeParse({ ...reading, lines: [{ description: 'x', cents: 1, account: '9999' }] }).success).toBe(false);
        expect(paperReadingSchema.safeParse({ ...reading, fields: [{ name: 'colour', value: 'x', page: 1, quote: 'x' }] }).success).toBe(false);
        expect(paperReadingSchema.safeParse({ ...reading, fields: [{ name: 'total', value: '1', page: 0, quote: 'x' }] }).success).toBe(false);
    });
});

it('every type but other has a kind, and other comes last', () => {
    expect(PAPER_TYPES.at(-1)).toBe('other');
    expect([...PAPER_TYPES.slice(0, -1)].sort()).toEqual(Object.keys(KIND_OF).sort());
    expect(PAPER_TYPES).toHaveLength(20);
});
it('every account code is four digits and unique', () => {
    expect(ACCOUNTS.every((a) => /^\d{4}$/.test(a.code))).toBe(true);
    expect(new Set(ACCOUNTS.map((a) => a.code)).size).toBe(ACCOUNTS.length);
    expect(ACCOUNT_CODES).toEqual(ACCOUNTS.map((a) => a.code));
});
it('reads the scan only when there is no text layer', () => {
    const scan = [{ page: 1, cells: ['scan'] }], text = [{ page: 1, cells: ['text'] }];
    expect(linesFor({ text, scan, seconds: { text: 0, scan: 0 } })).toBe(text);
    expect(linesFor({ text: null, scan, seconds: { text: 0, scan: 0 } })).toBe(scan);
});
