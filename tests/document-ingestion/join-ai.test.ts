import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
vi.mock('server-only', () => ({}));
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { interpretationsOf } from '../../lib/document-ingestion/ingest';
import { runPayload, runPayloadSchema } from '../../lib/document-ingestion/run-payload';
import { replayRun } from '../../lib/history/replay';
import { setAside } from '../../lib/document-ingestion/set-aside';
import { MAX_NEW_LAYOUTS, MAX_SCANNED_PAGES, MAX_SCANS, refusalText } from '../../lib/document-ingestion/limits';
import type { LayoutInterpreter } from '../../lib/interpretation/contracts';
import type { Extractor } from '../../lib/interpretation/extract';
import { MAX_PDF_PAGES } from '../../lib/interpretation/pdf';
import { wire } from '../interpretation/proposals';
import { edit, figures, month, MONTHS, shuffled, type Side } from './monthly';
import { layoutCsv, layoutPdf, OPENING, openingOf, reader, readerOf, type Print } from './monthly-layouts';

/** Joining monthly files that AI has to read (step 3): the same result as the one-file version, or a refusal that says why. */
const Q1 = MONTHS.slice(0, 3), Q2 = Q1.slice(0, 2);
const csvs = (side: Side, list = Q1, p: Print = {}) => list.map(m => layoutCsv(side, m, m, p));
const run = (list: DocumentInput[], interpreter: LayoutInterpreter | null = reader()) => processDocuments(list, undefined, undefined, { interpreter });
const refused = async (list: DocumentInput[], interpreter?: LayoutInterpreter) => { const c = await run(list, interpreter); expect(c.status).toBe('QUARANTINED'); expect(c.outputs.totals).toBeNull(); expect(c.outputs.joined).toEqual([]); return c.outputs.notJoined; };
/** One month of a side printed differently from the others. */
const odd = (side: Side, k: number, p: Print, list = Q1) => list.map((m, i) => layoutCsv(side, m, m, i === k ? p : {}));
const swap = (d: DocumentInput, from: string | RegExp, to: string): DocumentInput => { const text = new TextDecoder().decode(d.bytes), out = text.replace(from, to); expect(out).not.toBe(text); return { ...d, bytes: new TextEncoder().encode(out) }; };

describe('a year of monthly PDFs in layouts only AI can read', () => {
    let joined: ProcessingContext, whole: ProcessingContext, files: DocumentInput[];
    const ai = reader();
    beforeAll(async () => {
        files = await Promise.all((['bank', 'ledger'] as const).flatMap(s => MONTHS.map(m => layoutPdf(s, m, m, { balances: true }))));
        joined = await run(shuffled(files), ai);
        whole = await run([layoutCsv('bank', '2025-01', '2025-12'), layoutCsv('ledger', '2025-01', '2025-12', { balances: true })]);
    }, 120_000);

    it('gives every figure of the one-file version', () => {
        expect(whole.status).toBe('COMPLETED_WITH_EXCEPTIONS'); expect(whole.outputs.bank!.rows).toHaveLength(633);
        expect(figures(joined)).toEqual(figures(whole));
    });
    it('asks AI once for each layout, not once for each file, and says which file it was first read from', () => {
        expect(ai.asked).toEqual(['bank-2025-01.pdf', 'ledger-2025-01.pdf']);
        const later = joined.documents.filter(d => !ai.asked.includes(d.name));
        expect(later).toHaveLength(22);
        for (const d of later) {
            expect(d.interpretation).toMatchObject({ decision: 'AUTO_ACCEPTED', reusedFrom: `${d.role === 'BANK_STATEMENT' ? 'bank' : 'ledger'}-2025-01.pdf`, receipt: { mode: 'REPLAYED', requestId: null, latencyMs: 0, inputTokens: 0, outputTokens: 0, estimatedUsd: 0 } });
            // None of its lines went to the model, so the page does not say so.
            expect(d.reading!.aiLines).toEqual([]);
            // Every row went through every check again, this file's own arithmetic included.
            expect(d.interpretation!.checks.map(k => k.id)).toEqual(joined.documents.find(x => x.name === d.interpretation!.reusedFrom)!.interpretation!.checks.map(k => k.id));
            expect(d.interpretation!.disclosures[0]).toMatch(/^Its column headings are the same as in (?:bank|ledger)-2025-01\.pdf, so the layout AI read there was used and no new call was made\./);
        }
    });
    it('shows that each file closes where the next one opens', () => {
        const [bank, ledger] = joined.outputs.joined;
        expect(bank.checks.map(k => k.label)).toEqual(['Same business and currency', 'Same account', 'No overlap', 'No missing month', 'Balances carry over']);
        expect(bank.checks.at(-1)!.detail).toBe('All 11 changes from one file to the next agree to the cent: 50,000.00 at the start, 243,902.90 at the end');
        expect(bank.notes).toEqual(['The account number is partly hidden (****0003), so only the digits it shows were compared.']);
        expect(ledger.checks.map(k => k.detail)).toContain('1000 Bank - Current Account in all 12 files'); expect(ledger.checks).toHaveLength(5); expect(ledger.notes).toEqual([]);
    });
    it('checks each file against its own total, and names it', () => {
        const checks = joined.stages.find(s => s.id === 'VERIFY')!.checks.filter(k => /original document/.test(k.label));
        expect(checks).toHaveLength(24); expect(checks.every(k => k.passed)).toBe(true);
        expect(checks[0].label).toBe('bank-2025-01.pdf: verified records equal the original document');
        for (const s of joined.stages) expect(new Set(s.checks.map(k => k.id)).size).toBe(s.checks.length);
    });
    it('is the same run in any order, and opens again without AI and without a copy of the joined period', async () => {
        const again = await run([...files].reverse());
        expect(again.processingId).toBe(joined.processingId); expect(again.outputs).toEqual(joined.outputs);
        const bundle = JSON.parse(JSON.stringify({ interpretations: interpretationsOf(joined.documents) }));
        const opened = await replayRun(shuffled(files), bundle);
        expect(opened.processingId).toBe(joined.processingId); expect(opened.outputs).toEqual(joined.outputs);
        expect(opened.documents.map(d => d.reading!.aiLines)).toEqual(joined.documents.map(d => d.reading!.aiLines)); expect(joined.documents.filter(d => d.reading!.aiLines.length)).toHaveLength(2);
        expect(opened.documents.map(d => d.interpretation!.reusedFrom)).toEqual(joined.documents.map(d => d.interpretation!.reusedFrom));
        const stored = runPayload(joined);
        expect(runPayloadSchema.safeParse(stored).success).toBe(true);
        expect(stored.documents.every(d => d.records.length === joined.documents.find(x => x.name === d.name)!.rows)).toBe(true);
    }, 60_000);
});

describe('what proves that it is one account', () => {
    it('a printed number on some files, and carried-over balances on the others', async () => {
        const c = await run([...odd('bank', 1, { account: null }), ...csvs('ledger')]);
        expect(c.outputs.notJoined).toBeNull();
        expect(c.outputs.joined[0].checks[1]).toMatchObject({ label: 'Same account', detail: '****0003 in 2 of 3 files. The other prints no number and is tied to them by the balance carried over.' });
    });
    it('balances alone, and says so', async () => {
        const c = await run([...csvs('bank', Q1, { account: null }), ...csvs('ledger')]);
        expect(c.outputs.joined[0].checks[1].detail).toBe('No file prints its number. Each one opens with the balance the one before it closed with.');
        expect(c.outputs.joined[0].notes).toEqual(['These files print no account number, so the balance carried over from file to file stands in for it.']);
    });
    it('a file in the standard layout beside PDFs of the same account', async () => {
        const pdf = await layoutPdf('bank', '2025-02'), third = await layoutPdf('bank', '2025-03');
        const c = await run([month('bank', '2025-01'), pdf, third, ...csvs('ledger')]);
        expect(c.outputs.notJoined).toBeNull();
        expect(c.outputs.joined[0].checks.at(-1)!.detail).toBe('1 of 2 changes from one file to the next could be compared, and it agrees to the cent');
        expect(c.outputs.joined[0].notes).toContain('bank-2025-01.csv prints no balance, so FinGence could not check that it closes where the next opens.');
    });
    it('a number hidden with x in one file and with * in another', async () => {
        const c = await run([edit(month('bank', '2025-01'), 'AccountNumber', 'xxxx-0003'), layoutCsv('bank', '2025-02'), ...csvs('ledger', Q2)]);
        expect(c.outputs.notJoined).toBeNull(); expect(c.outputs.joined[0].checks[1].detail).toBe('****0003 in all 2 files');
        expect(await refused([edit(month('bank', '2025-01'), 'AccountNumber', 'xxxx-4321'), layoutCsv('bank', '2025-02'), ...csvs('ledger', Q2)])).toMatchObject({ code: 'OTHER_ACCOUNT', why: 'bank-2025-01.csv is from the account ****4321, and bank-2025-02.csv is from the account ****0003.' });
    });
    it('a ledger in the standard layout beside ones that print the same account by its full name', async () => {
        const c = await run([...csvs('bank'), month('ledger', '2025-01'), await layoutPdf('ledger', '2025-02'), layoutCsv('ledger', '2025-03')]);
        expect(c.outputs.notJoined).toBeNull();
        const ledger = c.outputs.joined.find(j => j.side === 'LEDGER')!;
        expect(ledger.checks[1]).toMatchObject({ label: 'Same cash account', detail: '1000 Bank - Current Account in 2 of 3 files. The other is in the standard layout, which calls it 1000-BANK.' });
        expect(ledger.notes).toContain('The standard layout calls every cash account 1000-BANK, so only the start of the name, "1000 Bank", was compared.');
        // The standard layout also names a counter-account, so its categories say more; the money and the matches are the same.
        const printed = await run([...csvs('bank'), ...csvs('ledger')]);
        expect(c.outputs.totals).toEqual(printed.outputs.totals); expect(c.outputs.reconciliation!.counts).toEqual(printed.outputs.reconciliation!.counts);
    });
    it('printed opening and closing lines, where there is no running balance', async () => {
        const c = await run([...csvs('bank', Q1, { running: false, account: null }), ...csvs('ledger')]);
        expect(c.outputs.notJoined).toBeNull(); expect(c.outputs.joined[0].checks.at(-1)!.detail).toMatch(/^All 2 changes/);
    });
    it('a balance carried from page to page inside a file is not taken for its opening or closing balance', async () => {
        const paged = swap(layoutCsv('bank', '2025-02', '2025-02', { running: false }), /\n(12\/02\/2025)/, '\nBalance c/f,"1.11"\nBalance b/f,"1.11"\n$1');
        const c = await run([layoutCsv('bank', '2025-01'), paged, layoutCsv('bank', '2025-03'), ...csvs('ledger')]);
        expect(c.outputs.notJoined).toBeNull(); expect(c.outputs.joined[0].checks.at(-1)!.detail).toMatch(/^All 2 changes/);
    });
});

describe('what is refused, in words a person can act on', () => {
    const closes = (m: string) => openingOf('bank', m);
    it('a transaction missing from a month: the balance does not carry over', async () => {
        const why = await refused([...odd('bank', 1, { change: r => r.slice(0, -1) }), ...csvs('ledger')]);
        expect(why).toMatchObject({ side: 'BANK', code: 'BALANCE', why: expect.stringMatching(/^bank-2025-02\.csv closes at [\d,.]+, but bank-2025-03\.csv opens at [\d,.]+\.$/), next: expect.stringMatching(/missing/) });
    });
    it('a second account: by its number, and by its balance where it prints none', async () => {
        expect(await refused([...odd('bank', 1, { account: '****4321' }), ...csvs('ledger')])).toMatchObject({ code: 'OTHER_ACCOUNT', why: 'bank-2025-02.csv is from the account ****4321, and the others are from ****0003.' });
        expect(await refused([...odd('bank', 1, { account: null, opening: 123_456n }), ...csvs('ledger')])).toMatchObject({ code: 'BALANCE' });
    });
    it('a second account when the account number is the only identity the files print', async () => {
        const own = (m: string, account: string) => layoutCsv('bank', m, m, { customer: null, accountLabel: 'Account Number', account });
        expect(await refused([own('2025-01', '5120-3344-11'), own('2025-02', '5120-3344-12'), ...csvs('ledger', Q2)])).toMatchObject({ code: 'OTHER_ACCOUNT', why: 'bank-2025-01.csv is from the account 5120334411, and bank-2025-02.csv is from the account 5120334412.' });
    });
    it('two cash accounts of the books, although both are read as one', async () => {
        expect(await refused([...csvs('bank'), ...odd('ledger', 2, { account: '1010 Bank - Savings Account' })])).toMatchObject({ side: 'LEDGER', code: 'OTHER_ACCOUNT', why: 'ledger-2025-03.csv is for the account 1010 Bank - Savings Account, and the others are for 1000 Bank - Current Account.' });
    });
    it('a ledger in the standard layout beside another cash account, or beside two', async () => {
        const [, second, third] = csvs('ledger'), first = month('ledger', '2025-01'), named = (m: string, account: string) => layoutCsv('ledger', m, m, { account });
        for (const other of ['1010 Bank - Savings Account', '10001 Bank', '1000 Bankers Clearing Bank']) expect(await refused([...csvs('bank', Q2), first, named('2025-02', other)])).toMatchObject({ side: 'LEDGER', code: 'OTHER_ACCOUNT', why: `ledger-2025-01.csv is for the account 1000-BANK, and ledger-2025-02.csv is for the account ${other}.` });
        // It fits either name, and never makes one account of the two.
        expect(await refused([...csvs('bank'), first, second, named('2025-03', '1000 Bank - Savings Account')])).toMatchObject({ side: 'LEDGER', code: 'OTHER_ACCOUNT' });
        // Two names that AI read are compared in full, as before.
        expect(await refused([...csvs('bank').slice(1), named('2025-02', '1000 Bank'), third])).toMatchObject({ side: 'LEDGER', code: 'OTHER_ACCOUNT' });
        // One that names no account needs a balance, and the standard layout prints none.
        const nameless = swap(layoutCsv('ledger', '2025-02', '2025-02', { account: null }), 'General Ledger Detail', 'General Ledger Detail - Bank');
        expect(await refused([...csvs('bank', Q2), first, nameless])).toMatchObject({ side: 'LEDGER', code: 'ACCOUNT_NOT_PRINTED' });
    });
    it('no number and no balance', async () => {
        expect(await refused([...odd('bank', 1, { account: null, balances: false }), ...csvs('ledger')])).toMatchObject({ code: 'ACCOUNT_NOT_PRINTED', why: 'bank-2025-02.csv does not print its account number, and no balance carried over from another file shows that it is the same account.' });
        expect(await refused([...csvs('bank'), ...odd('ledger', 0, { account: null }).map((d, i) => i ? d : swap(d, 'General Ledger Detail', 'General Ledger Detail - Bank'))])).toMatchObject({ side: 'LEDGER', code: 'ACCOUNT_NOT_PRINTED', why: 'ledger-2025-01.csv does not name its cash account, and no balance carried over from another file shows that it is the same account.' });
    });
    it('a balance of zero: two accounts can both be empty', async () => {
        const opening = OPENING - closes('2025-02');
        expect(await refused([layoutCsv('bank', '2025-01', '2025-01', { opening }), layoutCsv('bank', '2025-02', '2025-02', { opening: 0n, account: null }), ...csvs('ledger', Q2)])).toMatchObject({ code: 'ACCOUNT_NOT_PRINTED', why: 'bank-2025-02.csv does not print its account number, and a balance of zero does not show that it is the same account.' });
        // With the number printed on both, an empty account is no problem.
        const c = await run([layoutCsv('bank', '2025-01', '2025-01', { opening }), layoutCsv('bank', '2025-02', '2025-02', { opening: 0n }), ...csvs('ledger', Q2)]);
        expect(c.outputs.notJoined).toBeNull();
    });
    it('a file whose printed closing balance is not where its transactions end', async () => {
        const list = odd('bank', 1, { closing: 999n });
        expect(await refused([...list, ...csvs('ledger')])).toMatchObject({ code: 'BALANCE', why: expect.stringMatching(/^bank-2025-02\.csv prints a closing balance of 9\.99, but its transactions end at [\d,.]+\.$/) });
        // One file a side is judged as before: this is a check for joining only.
        expect((await run([list[1], layoutCsv('ledger', '2025-02')])).status).not.toBe('QUARANTINED');
    });
    it('a file AI could not read: it is named, with its own reason, and nothing is joined around it', async () => {
        const names = reader(e => e.fileName.includes('-02') ? { layout: { role: 'UNSUPPORTED' }, rationale: 'x', unresolved: [] } : wire(readerOf(e)));
        const other = swap(layoutCsv('bank', '2025-02'), 'Particulars', 'What it was');
        expect(await refused([layoutCsv('bank', '2025-01'), other, layoutCsv('bank', '2025-03'), ...csvs('ledger')], names)).toMatchObject({ code: 'NOT_READ', why: 'bank-2025-02.csv could not be read, so the months were not joined. It does not look like a bank statement or a cash ledger that FinGence can read.', next: expect.stringMatching(/^Check that it lists/) });
        const broken = swap(layoutCsv('bank', '2025-02'), '"57,681.44"', '"57,681.45"');
        expect(await refused([layoutCsv('bank', '2025-01'), broken, layoutCsv('bank', '2025-03'), ...csvs('ledger')])).toMatchObject({ code: 'NOT_READ', why: expect.stringMatching(/running balance does not follow/) });
    });
    it('a file that prints no currency asks for it', async () => {
        const none = (d: DocumentInput) => ({ ...d, bytes: new TextEncoder().encode(new TextDecoder().decode(d.bytes).replace(/Currency,.*\n/, '').replaceAll(' (RM)', '')) });
        const names = reader(e => { const p = readerOf({ ...e, head: e.head.map(l => ({ ...l, cells: l.cells.map(c => ['Withdrawal', 'Deposit', 'Balance'].includes(c) ? `${c} (RM)` : c) })) }); return wire(p); });
        const [first, ...others] = csvs('bank');
        expect(await refused([none(first), ...others, ...csvs('ledger')], names)).toMatchObject({ code: 'NOT_READ', why: 'bank-2025-01.csv never says which currency it is in, so the months were not joined.', next: 'Choose the currency, and FinGence checks it again.' });
        // When no month says it, every one asks the same single question, and AI was asked about the layout once.
        names.asked.length = 0;
        const all = await run([...csvs('bank').map(none), ...csvs('ledger')], names);
        expect(names.asked).toEqual(['bank-2025-01.csv', 'ledger-2025-01.csv']);
        expect(all.documents.slice(0, 3).map(d => setAside(d)?.asks)).toEqual(['CURRENCY', 'CURRENCY', 'CURRENCY']);
        const c = await run([...csvs('bank').map(d => ({ ...none(d), currency: 'MYR' })), ...csvs('ledger')], names);
        expect(c.outputs.notJoined).toBeNull(); expect(c.scope!.currency).toBe('MYR');
    });
});

describe('trying a layout that AI already read', () => {
    it('only where the headings are the same: others are asked about', async () => {
        const ai = reader();
        const c = await run([...odd('bank', 1, { heading: h => h.map(x => x === 'Particulars' ? 'Narration' : x) }), ...csvs('ledger')], ai);
        expect(ai.asked).toEqual(['bank-2025-01.csv', 'bank-2025-02.csv', 'ledger-2025-01.csv']); expect(c.outputs.notJoined).toBeNull();
    });
    it('never carries the business or the period over: they must be printed in the same place on this file too', async () => {
        const ai = reader(), c = await run([layoutCsv('bank', '2025-01'), layoutCsv('bank', '2025-02', '2025-02', { customer: 'DEMO-0031' }), ...csvs('ledger', Q2)], ai);
        // DEMO-003 is part of DEMO-0031, and is not taken for it.
        expect(ai.asked).toContain('bank-2025-02.csv'); expect(c.outputs.notJoined).toMatchObject({ code: 'OTHER_BUSINESS', why: 'bank-2025-01.csv is for DEMO-003, and bank-2025-02.csv is for DEMO-0031.' });
        const wrong = swap(layoutCsv('bank', '2025-02'), /Period,.*/, 'Period,01/03/2025 to 31/03/2025');
        expect(await refused([layoutCsv('bank', '2025-01'), wrong, ...csvs('ledger', Q2)])).toMatchObject({ code: 'NOT_READ', why: expect.stringMatching(/which period it covers/) });
    });
    it('asks AI when a known layout does not pass the checks on this file', async () => {
        // The same headings, but this month's export writes its dates the other way round.
        const ai = reader(e => wire({ ...readerOf(e), ...(e.fileName === 'bank-2025-02.csv' ? { dateFormat: 'YYYY-MM-DD' as const } : {}) }));
        const february = layoutCsv('bank', '2025-02'), dated = { ...february, bytes: new TextEncoder().encode(new TextDecoder().decode(february.bytes).replace(/^(\d\d)\/(\d\d)\/(\d{4})/gm, '$3-$2-$1')) };
        const c = await run([layoutCsv('bank', '2025-01'), dated, ...csvs('ledger', Q2)], ai);
        expect(c.outputs.notJoined).toBeNull(); expect(ai.asked).toEqual(['bank-2025-01.csv', 'bank-2025-02.csv', 'ledger-2025-01.csv']);
        expect(figures(c)).toEqual(figures(await run([...csvs('bank', Q2), ...csvs('ledger', Q2)])));
    });
    it('keeps the receipt for the technical log: the model that read it, and no second call', async () => {
        const c = await run([...csvs('bank'), ...csvs('ledger')]);
        expect(runPayload(c).documents.map(d => d.receiptMode)).toEqual(['LIVE', 'REPLAYED', 'REPLAYED', 'LIVE', 'REPLAYED', 'REPLAYED']);
        expect(c.outputs.report!.limitations).toEqual(expect.arrayContaining([expect.stringMatching(/recorded-test on Groq/)]));
    });
});

describe('scans among the months', () => {
    /** A table as OCR leaves it, with one reference read two ways. */
    it('a reference read two ways is settled by the books in every file, and names the file it is in', async () => {
        // The books date one payment a month a day later: only its reference pairs it, so a misread one leaves it open.
        const files = csvs('bank'), refs: string[] = [];
        const books = Q1.map(m => layoutCsv('ledger', m, m, { change: rows => {
            const at = rows.findIndex(r => r.PostingDate.slice(8) > '09' && r.PostingDate.slice(8) < '20'), one = rows[at], late = `${one.PostingDate.slice(0, 8)}${+one.PostingDate.slice(8) + 1}`;
            refs.push(one.LedgerReference);
            return [...rows.slice(0, at), { ...one, PostingDate: late }, ...rows.slice(at + 1)].sort((x, y) => x.PostingDate.localeCompare(y.PostingDate));
        } }));
        const read = await run([...files, ...books]);
        expect(read.outputs.reconciliation!.counts.MATCH_DATE_SHIFT).toBe(3);
        const lines = files.map((d, i) => new TextDecoder().decode(d.bytes).split('\n').findIndex(l => l.includes(refs[i])));
        const scans = files.map((d, i): DocumentInput => ({ name: `scan-${i + 1}.jpg`, bytes: new Uint8Array([0xff, 0xd8, 0xff, i]), provenance: 'USER_SUPPLIED' }));
        const extract = (async (name: string, bytes: Uint8Array) => { const i = bytes[3]; return { bytes: swap(files[i], refs[i], `X${refs[i].slice(1)}`).bytes, source: { kind: 'OCR', file: name, fileSha256: String(i).repeat(64), pages: 1, confidence: 95, notes: [], disputes: [{ line: lines[i], column: 2, readings: [refs[i]] }] } }; }) as unknown as Extractor;
        const c = await processDocuments([...scans, ...books], undefined, undefined, { interpreter: reader(), extract });
        expect(c.outputs.notJoined).toBeNull();
        const settled = c.stages.find(s => s.id === 'RECONCILE')!.checks.find(k => k.id === 'ocr-references');
        for (const [i, r] of refs.entries()) { expect(settled!.detail).toContain(`scan-${i + 1}.jpg, `); expect(settled!.detail).toContain(r); expect(c.outputs.bank!.rows.some(x => x.reference === r)).toBe(true); }
        expect(c.outputs.totals).toEqual(read.outputs.totals);
    });
});

describe('how much one run reads', () => {
    const table = (i: number, same = false): DocumentInput => ({ name: `note-${String(i).padStart(2, '0')}.csv`, bytes: new TextEncoder().encode(`Remark,Number,Kind${same ? '' : i}\nNothing to read,${i},x\nNothing to read,${i},x\n`), provenance: 'USER_SUPPLIED' });
    const declines = () => reader(() => ({ layout: { role: 'UNSUPPORTED' }, rationale: '', unresolved: [] }));
    it('refuses more new layouts than it can ask about, before the first call', async () => {
        const ai = declines();
        await expect(run(Array.from({ length: MAX_NEW_LAYOUTS + 1 }, (_, i) => table(i)), ai)).rejects.toMatchObject({ code: 'TOO_MANY_LAYOUTS' }); expect(ai.asked).toEqual([]);
        await run(Array.from({ length: MAX_NEW_LAYOUTS }, (_, i) => table(i)), ai); expect(ai.asked).toHaveLength(MAX_NEW_LAYOUTS);
        expect(refusalText('TOO_MANY_LAYOUTS')).toMatch(/at most 8 different layouts/);
    });
    it('never asks more often than that, even when one layout keeps failing', async () => {
        const ai = declines(), c = await run(Array.from({ length: 12 }, (_, i) => table(i, true)), ai);
        expect(ai.asked).toHaveLength(MAX_NEW_LAYOUTS); expect(c.documents.at(-1)).toMatchObject({ decision: 'QUARANTINED', interpretation: { error: 'READ_LIMIT' }, reading: { aiLines: [] } });
    });
    it('counts scans and photos, not PDFs that hold their text', async () => {
        const scans = (n: number) => Array.from({ length: n }, (_, i): DocumentInput => ({ name: `${i}.jpg`, bytes: new Uint8Array([0xff, 0xd8, 0xff, i]), provenance: 'USER_SUPPLIED' }));
        let read = 0; const extract: Extractor = async () => { read++; return { error: 'unused' }; };
        await expect(processDocuments(scans(MAX_SCANS + 1), undefined, undefined, { extract })).rejects.toMatchObject({ code: 'TOO_MANY_SCANS' }); expect(read).toBe(0);
        await processDocuments(scans(MAX_SCANS), undefined, undefined, { extract }); expect(read).toBe(MAX_SCANS);
        expect(refusalText('TOO_MANY_SCANS')).toMatch(/at most 8 scans or photos/);
        // A PDF whose page holds a picture and no text is a scan too.
        const paper = new Uint8Array(readFileSync('public/demo/unfamiliar/bank-statement-march-2026-scan.pdf'));
        const list = Array.from({ length: MAX_SCANS + 1 }, (_, i): DocumentInput => ({ name: `${i}.pdf`, bytes: Uint8Array.from([...paper, 10 + i]), provenance: 'USER_SUPPLIED' }));
        read = 0; await expect(processDocuments(list, undefined, undefined, { extract })).rejects.toMatchObject({ code: 'TOO_MANY_SCANS' }); expect(read).toBe(0);
    });
    it('counts the pages of scanned PDFs, since each page takes as long as a photo', async () => {
        const scan = async (i: number, pages: number): Promise<DocumentInput> => { const pdf = await PDFDocument.create(); for (let n = 0; n < pages; n++) pdf.addPage([200 + i, 300]); return { name: `${i}.pdf`, bytes: await pdf.save(), provenance: 'USER_SUPPLIED' }; };
        let read = 0; const extract: Extractor = async () => { read++; return { error: 'unused' }; };
        const over = await Promise.all([scan(1, 12), scan(2, MAX_SCANNED_PAGES - 11)]), most = await Promise.all([scan(1, 12), scan(2, MAX_SCANNED_PAGES - 12)]);
        await expect(processDocuments(over, undefined, undefined, { extract })).rejects.toMatchObject({ code: 'TOO_MANY_SCANS' }); expect(read).toBe(0);
        await processDocuments(most, undefined, undefined, { extract }); expect(read).toBe(2);
        // The longest PDF that FinGence reads at all still fits.
        await processDocuments([await scan(3, MAX_PDF_PAGES)], undefined, undefined, { extract }); expect(read).toBe(3);
        expect(refusalText('TOO_MANY_SCANS')).toMatch(/20 scanned pages in all/);
    });
});

describe('a month that was cut off is never joined as a whole one', () => {
    const cut = (d: DocumentInput, cells: number): DocumentInput => { const lines = new TextDecoder().decode(d.bytes).trimEnd().split('\n'), at = lines.length - 15; return { ...d, bytes: new TextEncoder().encode([...lines.slice(0, at), lines[at].split(',').slice(0, cells).join(',')].join('\n')) }; };
    it.each(['bank', 'ledger'] as const)('%s', async side => {
        for (const cells of [1, 2, 3, 4]) { const list = [...csvs('bank', Q2), ...csvs('ledger', Q2)], i = side === 'bank' ? 0 : 2; list[i] = cut(list[i], cells); const c = await run(list); expect([cells, c.status, c.outputs.totals]).toEqual([cells, 'QUARANTINED', null]); }
    });
});

describe('a bad row at the edge of a month never hides that payments are missing there', () => {
    /** The month's transactions as cells, without any printed balance outside the table. */
    const change = (d: DocumentInput, f: (rows: string[][]) => string[][]): DocumentInput => {
        const lines = new TextDecoder().decode(d.bytes).split('\n').filter(l => !/^(Opening|Closing) balance/.test(l)), rows = lines.filter(l => /^\d\d\//.test(l)), at = lines.indexOf(rows[0]);
        const cells = rows.map(l => [...l.matchAll(/("[^"]*"|[^",]*)(?:,|$)/g)].map(m => m[1]).slice(0, 8)); lines.splice(at, rows.length, ...f(cells).map(r => r.join(',')));
        return { ...d, bytes: new TextEncoder().encode(lines.join('\n')) };
    };
    const joinedWith = async (first: (r: string[][]) => string[][], second: (r: string[][]) => string[][]) => { const [a, b] = csvs('bank', Q2), c = await run([change(a, first), change(b, second), ...csvs('ledger', Q2)]); return c; };
    const same = (r: string[][]) => r, undated = (r: string[]) => ['31 March?', ...r.slice(1)], unread = (r: string[], balance: string) => { const x = [...r]; x[x[5] ? 5 : 6] = 'see slip'; x[7] = balance; return x; };
    it('whole months with a bad row there still join', async () => {
        for (const [first, second] of [[same, (r: string[][]) => [undated(r[0]), ...r.slice(1)]], [(r: string[][]) => [...r.slice(0, -1), undated(r.at(-1)!)], same]] as const) {
            const c = await joinedWith(first, second); expect(c.status).not.toBe('QUARANTINED'); expect(c.outputs.joined[0].checks.map(k => k.label)).toContain('Balances carry over'); expect(c.outputs.heldBack).toHaveLength(1);
        }
    });
    it('payments missing before the first row, or before the last one, are refused', async () => {
        for (const [first, second] of [
            [same, (r: string[][]) => [undated(r[3]), ...r.slice(4)]], [same, (r: string[][]) => [unread(r[3], r[3][7]), ...r.slice(4)]],
            [(r: string[][]) => [...r.slice(0, -3), undated(r.at(-1)!)], same], [(r: string[][]) => [...r.slice(0, -3), unread(r.at(-1)!, '')], same],
        ]) { const c = await joinedWith(first, second); expect([c.status, c.outputs.totals]).toEqual(['QUARANTINED', null]); }
    });
    it('says that the bad row hides the balance', async () => {
        const c = await joinedWith(same, r => [unread(r[0], r[0][7]), ...r.slice(1)]);
        expect(c.outputs.notJoined?.why).toBe('bank-2025-02.csv has a row at its start that cannot be read, so the balance it opens with is not known.');
    });
});
