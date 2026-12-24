import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { setAside } from '../../lib/document-ingestion/set-aside';

/** A bank history that FinGence recognised and then did not use says why. It never says that its layout is unknown. */
const file = (path: string, edit: (text: string) => string = t => t): DocumentInput => ({ name: path.split('/').at(-1)!, provenance: 'USER_SUPPLIED', bytes: new TextEncoder().encode(edit(readFileSync(`public/demo/${path}`, 'utf8'))) });
const MARCH = [file('demo-bank-statement-2026-03.csv'), file('demo-general-ledger-2026-03.csv')], HISTORY = 'demo-bank-history-2025-04-to-2026-03.csv';
const reason = async (history: DocumentInput) => {
    const c = await processDocuments([...MARCH, history]), d = c.documents.find(x => x.role === 'BANK_HISTORY')!;
    expect(d.decision).toBe('QUARANTINED'); expect(c.outputs.totals, 'the run goes on without it').not.toBeNull();
    return setAside(d)!;
};
const rows = (text: string, change: (row: string, i: number) => string | null) => text.trimEnd().split('\n').flatMap((r, i) => (i ? change(r, i) ?? [] : r)).join('\n') + '\n';

describe('why a bank history was set aside', () => {
    it('is used, with no reason, when it fits', async () => { const c = await processDocuments([...MARCH, file(HISTORY)]); expect(setAside(c.documents.find(d => d.role === 'BANK_HISTORY')!)).toBeNull(); });
    it('it does not match the statement: a transaction of the month is missing', async () => {
        let gone = false;
        const s = await reason(file(HISTORY, t => rows(t, r => { if (!gone && r.includes('2026-03-')) { gone = true; return null; } return r; })));
        expect(s.why).toBe('Its transactions do not match the bank statement for the same months.'); expect(s.next).toContain('same account');
    });
    it('it is of another business', async () => { expect((await reason(file('full-year/demo-bank-history-2024-01-to-2025-12-myr.csv'))).why).toBe('It is of another business, or in another currency, than the bank statement.'); });
    it('some of its rows cannot be read', async () => {
        expect((await reason(file(HISTORY, t => rows(t, (r, i) => (i === 3 ? r.replace(/\d{4}-\d{2}-\d{2}/g, '2025-04-99') : r))))).why).toBe('Some of its rows could not be read, and a bank history is used whole or not at all.');
    });
    it('it holds no transactions', async () => { expect((await reason(file(HISTORY, t => rows(t, () => null)))).why).toBe('It holds no transactions.'); });
});

describe('a CSV whose text cannot be read', () => {
    it('says so, and how to save it, instead of calling its layout unknown', async () => {
        // Excel's plain "CSV" on Windows writes letters such as é in one byte, which is not UTF-8.
        const [bank, ledger] = MARCH, text = new TextDecoder().decode(bank.bytes).replace('Rimba', 'Caf\u00e9'), old = { ...bank, bytes: Uint8Array.from(text, ch => ch.charCodeAt(0)) };
        const c = await processDocuments([old, ledger]), d = c.documents.find(x => x.name === bank.name)!;
        expect(d.decision).toBe('QUARANTINED');
        expect(setAside(d)).toMatchObject({ why: 'Its text could not be read, which often means that it was not saved as UTF-8.', next: 'Save it again as "CSV UTF-8" or as an Excel workbook, and process again.' });
    });
    it('is not said of an empty file, which holds nothing to read', async () => {
        const c = await processDocuments([{ ...MARCH[0], bytes: new Uint8Array() }, MARCH[1]]); expect(setAside(c.documents.find(x => x.name === MARCH[0].name)!)!.why).toBe('It is empty.');
    });
});
