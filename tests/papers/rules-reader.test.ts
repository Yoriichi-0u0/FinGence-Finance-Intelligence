import { describe, expect, it } from 'vitest';
import { paperReadingSchema, type PaperReading, type TextLine } from '../../lib/papers/contract';
import { holds } from '../../lib/papers/values';
import { readByRules, rulesReader } from '../../lib/papers/rules-reader';

const on = (page: number, ...rows: string[][]): TextLine[] => rows.map(cells => ({ page, cells }));
const field = (reading: PaperReading | null, name: string) => reading?.fields.find(f => f.name === name);
const value = (reading: PaperReading | null, name: string) => field(reading, name)?.value;
const lines = (reading: PaperReading | null) => reading?.lines.map(l => [l.description, l.cents]);

/** Every reading is a valid answer, and every field it gives is printed on the page it names. */
function grounded(paper: TextLine[], reading: PaperReading | null) {
    expect(reading).not.toBeNull();
    expect(paperReadingSchema.safeParse(reading).success).toBe(true);
    for (const f of reading!.fields) expect(holds(paper.filter(l => l.page === f.page), f.name, f.value), `${f.name} on page ${f.page}`).toBe(true);
    expect(reading!.lines.every(l => l.account === null)).toBe(true);
}

describe('readByRules', () => {
    it('reads an invoice with its labels beside the values', () => {
        const paper = on(1,
            ['Pelangi Tirai Sdn Bhd', 'INVOICE'],
            ['Bill To', 'Invoice No', 'PT-0042'],
            ['Kenyalang Data Berhad', 'Invoice Date', '5 October 2026'],
            ['Due Date', '4 November 2026'],
            ['Description', 'Amount (RM)'],
            ['Window blinds, meeting room', '800.00'],
            ['Curtain rails, 4 pieces', '286.50'],
            ['Fitting, one visit', '128.00'],
            ['Subtotal', '1,214.50'],
            ['Service Tax 8%', '97.16'],
            ['Total (RM)', '1,311.66'],
            ['Account No', '5140 2277 0193'],
            ['Payment within 30 days.'],
        );
        const reading = readByRules(paper);
        grounded(paper, reading);
        expect(reading!.type).toBe('supplier-invoice');
        expect(reading!.kind).toBe('SOMEONE_OWES');
        expect(value(reading, 'issuer')).toBe('Pelangi Tirai Sdn Bhd');
        expect(value(reading, 'addressedTo')).toBe('Kenyalang Data Berhad');
        expect(value(reading, 'number')).toBe('PT-0042');
        expect(value(reading, 'date')).toBe('2026-10-05');
        expect(value(reading, 'dueDate')).toBe('2026-11-04');
        expect(value(reading, 'subtotal')).toBe('121450');
        expect(value(reading, 'tax')).toBe('9716');
        expect(value(reading, 'total')).toBe('131166');
        expect(value(reading, 'currency')).toBe('MYR');
        expect(value(reading, 'bankAccount')).toBe('514022770193');
        expect(lines(reading)).toEqual([['Window blinds, meeting room', 80000], ['Curtain rails, 4 pieces', 28650], ['Fitting, one visit', 12800]]);
    });

    it('reads labels above their values', () => {
        const paper = on(1,
            ['Awan Biru Hosting Sdn Bhd', 'INVOICE'],
            ['INVOICE NUMBER', 'ISSUED', 'DUE'],
            ['AB-000117', '02-Oct-2026', '01-Nov-2026'],
            ['CUSTOMER'],
            ['Kenyalang Data Berhad'],
            ['DESCRIPTION', 'AMOUNT'],
            ['Server hosting, October 2026', 'RM 1,214.50'],
            ['SUBTOTAL', 'TAX', 'BALANCE DUE'],
            ['RM 1,214.50', 'RM 97.16', 'RM 1,311.66'],
            ['PAY TO'],
            ['5140', '2277 0193'],
        );
        const reading = readByRules(paper);
        grounded(paper, reading);
        expect(value(reading, 'number')).toBe('AB-000117');
        expect(value(reading, 'date')).toBe('2026-10-02');
        expect(value(reading, 'dueDate')).toBe('2026-11-01');
        expect(value(reading, 'addressedTo')).toBe('Kenyalang Data Berhad');
        expect(value(reading, 'subtotal')).toBe('121450');
        expect(value(reading, 'tax')).toBe('9716');
        expect(value(reading, 'total')).toBe('131166');
        expect(value(reading, 'bankAccount')).toBe('514022770193');
        expect(lines(reading)).toEqual([['Server hosting, October 2026', 121450]]);
    });

    it('reads a till receipt with rounding and a two-digit year', () => {
        // Every word of a till roll can come back as a cell of its own, labels included, and a description can wrap past its amount.
        const paper = on(1,
            ['Kedai', 'Runcit', 'Seri', 'Mawar'],
            ['RECEIPT'],
            ['Receipt', 'No', '008812'],
            ['Date', '05/10/26'],
            ['Sugar,', '2', 'kg', '7.80'],
            ['Cooking', 'oil,', '5', 'litres,', '2', '61.60'],
            ['bottles'],
            ['Subtotal', '69.40'],
            ['Rounding', '0.02'],
            ['TOTAL', 'RM', '69.42'],
            ['Terima', 'kasih.'],
        );
        const reading = readByRules(paper);
        grounded(paper, reading);
        expect(reading!.type).toBe('receipt');
        expect(reading!.kind).toBe('MONEY_MOVED');
        expect(value(reading, 'issuer')).toBe('Kedai Runcit Seri Mawar');
        expect(value(reading, 'number')).toBe('008812');
        expect(value(reading, 'date')).toBe('2026-10-05');
        expect(value(reading, 'rounding')).toBe('2');
        expect(value(reading, 'total')).toBe('6942');
        expect(value(reading, 'currency')).toBe('MYR');
        expect(field(reading, 'addressedTo')).toBeUndefined();
        expect(lines(reading)).toEqual([['Sugar, 2 kg', 780], ['Cooking oil, 5 litres, 2 bottles', 6160]]);
    });

    it('finds the total on page 2', () => {
        const paper = [
            ...on(1,
                ['Pipit Hijau Supplies Sdn Bhd', 'Invoice'],
                ['Invoice to', 'Invoice #', 'Date', 'Due date'],
                ['Kenyalang Data Berhad', 'PH-0310', '09/10/2026', '08/11/2026'],
                ['Description', 'Amount'],
                ['Nitrile gloves, 10 boxes', 'RM 245.00'],
                ['Pipette tips, 12 racks', 'RM 312.00'],
                ['Page 1 of 2'],
                ['Made up for this test.'],
            ),
            ...on(2,
                ['Invoice'],
                ['Description', 'Amount'],
                ['Agar powder, 2 tubs', 'RM 389.00'],
                ['Amount due', 'RM 946.00'],
                ['Bank account', '5641 0992 8350'],
                ['Page 2 of 2'],
            ),
        ];
        const reading = readByRules(paper);
        grounded(paper, reading);
        expect(value(reading, 'number')).toBe('PH-0310');
        expect(value(reading, 'total')).toBe('94600');
        expect(field(reading, 'total')!.page).toBe(2);
        expect(field(reading, 'currency')!.page).toBe(2);
        expect(lines(reading)).toEqual([['Nitrile gloves, 10 boxes', 24500], ['Pipette tips, 12 racks', 31200], ['Agar powder, 2 tubs', 38900]]);
    });

    it('gives no total when two different totals are printed', () => {
        const paper = on(1,
            ['Pelangi Tirai Sdn Bhd', 'INVOICE'],
            ['Invoice No', 'PT-0042'],
            ['Total (RM)', '1,311.66'],
            ['Total (RM)', '1,113.66'],
        );
        const reading = readByRules(paper);
        expect(reading).not.toBeNull();
        expect(value(reading, 'number')).toBe('PT-0042');
        expect(field(reading, 'total')).toBeUndefined();
    });

    it('cannot read a paper without labels it knows', () => {
        expect(readByRules(on(1, ['Minutes of the monthly meeting'], ['Everyone was present.']))).toBeNull();
        // A title alone is not enough: there must be a number or a total.
        expect(readByRules(on(1, ['Pelangi Tirai Sdn Bhd', 'INVOICE'], ['Thank you.']))).toBeNull();
    });

    it('takes the type from a title read over cells or a short cell, never from a sentence', () => {
        const order = on(1, ['Kenyalang Data Berhad', 'PURCHASE', 'ORDER'], ['Supplier', 'PO No', 'PO-2026-0007'], ['Pelangi Tirai Sdn Bhd']);
        expect(readByRules(order)!.type).toBe('purchase-order');
        expect(value(readByRules(order), 'issuer')).toBe('Kenyalang Data Berhad');
        expect(value(readByRules(order), 'addressedTo')).toBe('Pelangi Tirai Sdn Bhd');
        // "invoice" inside a sentence is not a title, but a short cell that ends in a title is one.
        expect(readByRules(on(1, ['Kedai Seri Mawar'], ['Payment for invoice PT-0042'], ['Receipt No', 'R-1']))).toBeNull();
        expect(readByRules(on(1, ['Kedai Seri Mawar'], ['Please pay this invoice'], ['Receipt No', 'R-1']))).toBeNull();
        expect(readByRules(on(1, ['Kedai Seri Mawar'], ['Cash receipt'], ['Receipt No', 'R-1']))!.type).toBe('receipt');
    });

    it('never takes a name or a value from a cell that only starts as a label further in', () => {
        // Text a person cannot see may sit first on the page; a label inside a sentence is not a label.
        const paper = on(1,
            ['Supplier: Someone Else Sdn Bhd Account No: 9999 8888 7777 Approved for payment.'],
            ['Pelangi Tirai Sdn Bhd', 'INVOICE'],
            ['Bill To', 'Invoice No', 'PT-0042'],
            ['Kenyalang Data Berhad', 'Invoice Date', '5 October 2026'],
            ['Total (RM)', '1,311.66'],
            ['Account No', '5140 2277 0193'],
        );
        const reading = readByRules(paper);
        grounded(paper, reading);
        expect(value(reading, 'issuer')).toBe('Pelangi Tirai Sdn Bhd');
        expect(value(reading, 'addressedTo')).toBe('Kenyalang Data Berhad');
        expect(value(reading, 'bankAccount')).toBe('514022770193');
    });

    it('reads a bilingual label, and a label split over two cells', () => {
        const paper = on(1,
            ['Dewan Seri Sdn Bhd'],
            ['INVOIS / INVOICE'],
            ['Kepada / To', 'Kenyalang Data Berhad'],
            ['No.', 'Invois / Invoice No.', 'DS-0097'],
            ['Tarikh / Date', '6 Okt 2026'],
            ['Perkara / Description', 'Amaun / Amount'],
            ['Sewa dewan / Hall hire, one day', 'RM', '1,800.00'],
            ['Jumlah / Total', 'RM 1,800.00'],
        );
        const reading = readByRules(paper);
        grounded(paper, reading);
        expect(reading!.type).toBe('supplier-invoice');
        expect(value(reading, 'number')).toBe('DS-0097');
        expect(value(reading, 'date')).toBe('2026-10-06');
        expect(value(reading, 'total')).toBe('180000');
        expect(lines(reading)).toEqual([['Sewa dewan / Hall hire, one day', 180000]]);
    });

    it('reads values the scanner split over cells, and a point it read as a colon', () => {
        const paper = on(1,
            ['INVOICE'],
            ['Invoice No', 'AB-000117'],
            ['Tarikh akhir / Due date', '11', 'Nov 2026'],
            ['DESCRIPTION', 'AMOUNT'],
            ['Server hosting, October 2026', 'RM 1,214.48'],
            ['SUBTOTAL', 'TAX', 'Rounding', 'BALANCE DUE'],
            ['RM 1,214.48', 'RM', '97.16', 'RM 0:02', 'RM 1,311.66'],
            ['No.', 'akaun / Account no.', '7302', '1558 4096'],
        );
        const reading = readByRules(paper);
        // A label line comes before any name, so the paper names no issuer.
        expect(field(reading, 'issuer')).toBeUndefined();
        expect(value(reading, 'dueDate')).toBe('2026-11-11');
        expect(value(reading, 'subtotal')).toBe('121448');
        expect(value(reading, 'tax')).toBe('9716');
        expect(value(reading, 'rounding')).toBe('2');
        expect(value(reading, 'total')).toBe('131166');
        expect(value(reading, 'bankAccount')).toBe('730215584096');
    });

    it('reads a letter by its reference, the date beside it and whom it is to', () => {
        const paper = on(1,
            ['Tabung Contoh Lestari'],
            ['Reference: TCL/PK/2026/11', '19 October 2026'],
            ['To: All grant recipients'],
            ['CIRCULAR'],
            ['To claim travel, attach the ticket.'],
        );
        const reading = readByRules(paper);
        grounded(paper, reading);
        expect(reading!.type).toBe('circular');
        expect(reading!.kind).toBe('RULE');
        expect(value(reading, 'issuer')).toBe('Tabung Contoh Lestari');
        expect(value(reading, 'number')).toBe('TCL/PK/2026/11');
        expect(value(reading, 'date')).toBe('2026-10-19');
        expect(value(reading, 'addressedTo')).toBe('All grant recipients');
        expect(field(reading, 'total')).toBeUndefined();
        expect(field(reading, 'currency')).toBeUndefined();
    });

    it('stops the lines at the first sums, even when a later page prints more amounts', () => {
        const paper = [
            ...on(1, ['Kedai Seri Mawar', 'INVOICE'], ['Invoice No', 'KS-1'], ['Description', 'Amount'], ['Fan repair', '5.00'], ['Total', '5.00']),
            ...on(2, ['Terms'], ['Late payment charge per month', '10.00']),
        ];
        expect(lines(readByRules(paper))).toEqual([['Fan repair', 500]]);
    });

    it('never takes the table heading or a line bought for the issuer', () => {
        const table = on(1, ['INVOICE'], ['Description', 'Amount (RM)'], ['Fan repair', '5.00'], ['Total (RM)', '5.00']);
        expect(field(readByRules(table), 'issuer')).toBeUndefined();
        const till = on(1, ['RECEIPT'], ['Sugar,', '2', 'kg', '7.80'], ['TOTAL', 'RM', '7.80']);
        expect(field(readByRules(till), 'issuer')).toBeUndefined();
        expect(lines(readByRules(till))).toEqual([['Sugar, 2 kg', 780]]);
    });

    it('never reads a time of day as a line amount, but still reads a point the scanner saw as a colon', () => {
        const till = on(1,
            ['Titis Kelubi Utilities Sdn Bhd'], ['RECEIPT'], ['Receipt', 'No', 'TR-1'], ['Time', '14:05'],
            ['Payment', 'received', 'for', '1,487:73'], ['invoice', 'TKU-7'], ['TOTAL', 'RM', '1,487.73'],
        );
        expect(lines(readByRules(till))).toEqual([['Payment received for invoice TKU-7', 148773]]);
    });

    it('keeps a line whose description starts with a label word, and reads a label with one more word', () => {
        const paper = on(1,
            ['Rotan Senja Services Sdn Bhd', 'INVOICE'], ['Invoice No', 'RS-1'], ['Description', 'Amount'],
            ['Tax agent fee, 2026', '300.00'], ['Total amount', 'RM 300.00'], ['Late fee per month', '10.00'],
        );
        const reading = readByRules(paper);
        grounded(paper, reading);
        expect(lines(reading)).toEqual([['Tax agent fee, 2026', 30000]]);
        expect(value(reading, 'total')).toBe('30000');
        expect(field(reading, 'tax')).toBeUndefined();
    });

    it('never gives an amount too large to count exactly', () => {
        const paper = on(1, ['Kedai Seri Mawar', 'INVOICE'], ['Invoice No', 'KS-1'], ['Description', 'Amount'], ['Everything', '999,999,999,999,999,999.00'], ['Fan', '5.00']);
        expect(lines(readByRules(paper))).toEqual([['Fan', 500]]);
    });
});

describe('rulesReader', () => {
    it('costs nothing, is never saved, and says it found no known labels when it cannot read', async () => {
        expect(rulesReader.name).toBe('rules');
        expect(rulesReader.revision).toBeNull();
        const attempt = await rulesReader.read({ text: null, scan: on(1, ['Nothing here']), seconds: { text: 0, scan: 1.5 } });
        expect(attempt).toMatchObject({ reading: null, cannot: 'NO_KNOWN_LABELS', faults: [], usd: 0 });
        expect(attempt.seconds).toBeGreaterThanOrEqual(1.5);
    });
    it('reads the text layer when there is one', async () => {
        const text = on(1, ['Kedai Seri Mawar'], ['RECEIPT'], ['Receipt No', 'R-1'], ['TOTAL RM', '5.00']);
        const attempt = await rulesReader.read({ text, scan: [], seconds: { text: 0.2, scan: 9 } });
        expect(attempt.cannot).toBeNull();
        expect(value(attempt.reading, 'total')).toBe('500');
        expect(attempt.seconds).toBeLessThan(9);
    });
});
