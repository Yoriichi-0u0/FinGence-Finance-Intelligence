import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { processingConfidence } from '../../lib/confidence';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { needsYou } from '../../lib/demo/attention';
import { runPayload, runPayloadSchema } from '../../lib/document-ingestion/run-payload';
import { replayRun } from '../../lib/history/replay';
import type { Extractor } from '../../lib/interpretation/extract';
import { textWorkbook } from '../interpretation/xlsx';
import { doc, edit, figures, month, months, MONTHS, part, shuffled, YEAR, type Side } from './monthly';

/** Joining separate monthly files (step 2): the same result as the full-year file, or a refusal that says why. */
const history = () => doc('history.csv', YEAR.history), full = () => [doc('bank.csv', YEAR.bank), doc('ledger.csv', YEAR.ledger)];
const year = () => [...months('bank'), ...months('ledger')];
const without = (side: Side, ...gone: string[]) => months(side, MONTHS.filter(m => !gone.includes(m)));
const run = (list: DocumentInput[]) => processDocuments(list);

describe('twelve monthly files a side', () => {
    let joined: ProcessingContext, whole: ProcessingContext;
    beforeAll(async () => { [joined, whole] = await Promise.all([run(shuffled([...year(), history()])), run([...full(), history()])]); }, 60_000);

    it('give every figure of the full-year file, in whatever order they are chosen', async () => {
        expect(whole.status).toBe('COMPLETED_WITH_EXCEPTIONS');
        expect(figures(joined)).toEqual(figures(whole));
        const again = await run([...months('ledger').reverse(), ...months('bank').reverse(), history()]);
        expect(again.processingId).toBe(joined.processingId);
        expect(again.outputs).toEqual(joined.outputs);
    }, 60_000);
    it('do so without a history as well', async () => {
        const [a, b] = await Promise.all([run(shuffled(year())), run(full())]);
        expect(figures(a)).toEqual(figures(b));
    }, 60_000);
    it('say what was joined, and what was checked and what could not be', () => {
        expect(whole.outputs.joined).toEqual([]); expect(whole.outputs.notJoined).toBeNull(); expect(joined.outputs.notJoined).toBeNull();
        expect(joined.outputs.joined.map(j => [j.side, j.files.length, j.months])).toEqual([['BANK', 12, MONTHS], ['LEDGER', 12, MONTHS]]);
        const [bank, ledger] = joined.outputs.joined;
        expect(bank.files[0]).toEqual({ name: 'bank-2025-01.csv', from: '2025-01-02', to: expect.stringMatching(/^2025-01-/), rows: joined.documents.find(d => d.name === 'bank-2025-01.csv')!.rows });
        expect(bank.checks.map(k => [k.label, k.passed])).toEqual([['Same business and currency', true], ['Same account', true], ['No overlap', true], ['No missing month', true]]);
        expect(ledger.checks.map(k => k.label)).toEqual(['Same business and currency', 'Same cash account', 'No overlap', 'No missing month']);
        // Not a check that passed: nothing was there to compare.
        expect(bank.notes).toEqual(['The account number is partly hidden (****0003), so only the digits it shows were compared.', 'These files print no balances, so FinGence could not check that one closes where the next opens.']);
        expect(joined.stages.find(s => s.id === 'IDENTIFY')!.summary).toBe('12 bank statements and 12 general ledgers identified, plus bank history.');
        expect(joined.stages.find(s => s.id === 'EXTRACT')!.checks.filter(k => k.id.startsWith('join-'))).toHaveLength(8);
    });
    it('keep every record beside its own file: evidence, the stored run and how it was read', () => {
        const byName = new Map(joined.documents.map(d => [d.name, d])), bank = joined.outputs.bank!;
        for (const m of MONTHS) {
            const d = byName.get(`bank-${m}.csv`)!;
            expect(d.periods).toEqual([m]);
            expect(d.reading!.records).toHaveLength(d.rows!);
            expect(d.reading!.records.every(r => bank.rows.find(x => x.recordId === r.id)!.date.startsWith(m))).toBe(true);
        }
        // Evidence points at the file and the line there; every row belongs to the joined source, as the suggestion rules require.
        for (const row of bank.rows) { const e = bank.evidence[row.evidenceIds[0]], d = joined.documents.find(x => x.sha256 === e.sourceId)!; expect(d.reading!.records.find(r => r.id === row.recordId)!.line).toBe(e.row - 1); expect(row.sourceId).toBe(bank.sourceId); }
        const stored = runPayload(joined);
        expect(runPayloadSchema.safeParse(stored).success).toBe(true);
        for (const d of stored.documents.filter(x => x.role !== 'BANK_HISTORY')) expect(d.records.every(r => d.name.includes(r.date.slice(0, 7)))).toBe(true);
        const ids = (role: string) => stored.documents.filter(d => d.role === role).flatMap(d => d.records.map(r => r.recordId)).sort();
        expect(ids('BANK_STATEMENT')).toEqual(bank.rows.map(r => r.recordId).sort());
        expect(ids('GENERAL_LEDGER')).toEqual(joined.outputs.ledger!.rows.map(r => r.recordId).sort());
        expect(processingConfidence(joined)).toEqual({ ...processingConfidence(whole), checks: expect.anything() });
    });
    it('open again from History as the same run', async () => {
        const again = await replayRun(shuffled([...year(), history()]), { interpretations: {} });
        expect(again.processingId).toBe(joined.processingId); expect(figures(again)).toEqual(figures(joined));
    }, 60_000);
});

describe('what can be joined', () => {
    it('files of different lengths, and one file on the other side', async () => {
        const [a, b] = await Promise.all([run([doc('q1.csv', part('bank', '2025-01', '2025-03')), month('bank', '2025-04'), doc('ledger.csv', part('ledger', '2025-01', '2025-04'))]),
            run([doc('bank.csv', part('bank', '2025-01', '2025-04')), doc('ledger.csv', part('ledger', '2025-01', '2025-04'))])]);
        expect(figures(a)).toEqual(figures(b)); expect(a.outputs.joined.map(j => j.side)).toEqual(['BANK']);
    });
    it('statements cut in the middle of a month', async () => {
        const c = await run([doc('a.csv', part('bank', '2025-01-01', '2025-02-14')), doc('b.csv', part('bank', '2025-02-15', '2025-03-31')), doc('ledger.csv', part('ledger', '2025-01', '2025-03'))]);
        expect(c.outputs.notJoined).toBeNull(); expect(c.scope!.months).toEqual(['2025-01', '2025-02', '2025-03']);
    });
    it('sheets of an Excel file in the standard layout', async () => {
        const c = await run([{ name: 'books.xlsx', bytes: textWorkbook([['Jan', part('bank', '2025-01')], ['Feb', part('bank', '2025-02')], ['L1', part('ledger', '2025-01')], ['L2', part('ledger', '2025-02')]]), provenance: 'USER_SUPPLIED' }]);
        expect(c.outputs.joined.map(j => j.files.length)).toEqual([2, 2]); expect(c.outputs.reconciliation).not.toBeNull();
    });
    it('a side that covers more months: the extra ones are reported, not compared', async () => {
        const c = await run([...months('bank', MONTHS.slice(0, 3)), ...months('ledger', MONTHS.slice(0, 2))]);
        expect(c.outputs.notReconciled).toMatchObject([{ side: 'BANK', period: '2025-03' }]);
    });
    it('files that number their records from one each month: the ID gains the day the file starts, everywhere it is used', async () => {
        const again = (side: Side, column: string) => months(side, MONTHS.slice(0, 3)).map(d => edit(d, column, (_, i) => `T-${i + 1}`));
        const [c, plain] = await Promise.all([run([...again('bank', 'BankTransactionID'), ...again('ledger', 'LedgerEntryID')]), run([...months('bank', MONTHS.slice(0, 3)), ...months('ledger', MONTHS.slice(0, 3))])]);
        const ids = c.outputs.bank!.rows.map(r => r.recordId);
        expect(new Set(ids).size).toBe(ids.length); expect(ids[0]).toBe('20250102.T-1'); expect(ids).toEqual(c.outputs.bankRows.map(r => r.rowId));
        expect(c.outputs.totals).toEqual(plain.outputs.totals);
        expect(c.outputs.resolution!.totals).toEqual(plain.outputs.resolution!.totals);
        expect(c.outputs.classification!.checks.every(k => k.passed)).toBe(true);
        const known = new Set(c.documents.flatMap(d => d.reading!.records.map(r => r.id)));
        for (const id of [...ids, ...c.outputs.ledger!.rows.map(r => r.recordId), ...needsYou(c).flatMap(x => [x.bankRecordId, ...x.ledgerRecordIds])]) if (id) expect(known.has(id)).toBe(true);
        expect(c.outputs.bank!.rows.every(r => c.outputs.bank!.evidence[r.evidenceIds[0]].recordId === r.recordId)).toBe(true);
    });
    it('a row that cannot be read is held back with its own file and line', async () => {
        const list = months('bank', MONTHS.slice(0, 3)), bad = edit(list[1], 'BankAmountMYR', (v, i) => i === 4 ? 'abc' : v);
        const c = await run([list[0], bad, list[2], ...months('ledger', MONTHS.slice(0, 3))]);
        expect(c.outputs.heldBack).toMatchObject([{ document: 'bank-2025-02.csv', side: 'BANK', line: 6 }]);
        expect(c.outputs.bank!.rows).toHaveLength(MONTHS.slice(0, 3).reduce((n, m) => n + part('bank', m).split('\n').length - 1, 0) - 1);
    });
    it('two files of one name keep their held-back rows apart', async () => {
        const bad = (m: string) => ({ ...edit(month('bank', m), 'BankAmountMYR', (v, i) => i === 4 ? 'abc' : v), name: 'statement.csv' });
        const c = await run([bad('2025-01'), bad('2025-02'), ...months('ledger', MONTHS.slice(0, 2))]);
        expect(c.outputs.heldBack.map(h => h.document)).toEqual(['statement.csv (bank statement, January 2025)', 'statement.csv (bank statement, February 2025)']);
    });
});

describe('what is refused, in words a person can act on', () => {
    const books = () => months('ledger'), feb = MONTHS.slice(0, 3);
    const three = (change: (d: DocumentInput) => DocumentInput) => { const [a, b, c] = months('bank', feb); return [a, change(b), c, ...months('ledger', feb)]; };
    it.each([
        ['a month missing from the bank', 'GAP', () => [...without('bank', '2025-07'), ...books()], 'July 2025 is missing from the bank statements.', /^Add it/],
        ['a month missing from the books', 'GAP', () => [...months('bank'), ...without('ledger', '2025-07')], 'July 2025 is missing from the ledgers.', /^Add it/],
        ['months missing from both', 'GAP', () => [...without('bank', '2025-05', '2025-07'), ...without('ledger', '2025-05', '2025-07')], 'May 2025 and July 2025 are missing from the bank statements.', /^Add them/],
        ['a second account of the same business', 'OTHER_ACCOUNT', () => three(d => edit(d, 'AccountNumber', '****4321')), 'bank-2025-02.csv is from the account ****4321, and the others are from ****0003.', /one account/],
        ['a statement without an account number', 'ACCOUNT_NOT_PRINTED', () => three(d => edit(d, 'AccountNumber', '')), 'bank-2025-02.csv does not print its account number, so nothing shows that it is the same account.', /account number/],
        ['another business', 'OTHER_BUSINESS', () => three(d => edit(d, 'BusinessID', 'OTHER-1')), 'bank-2025-02.csv is for OTHER-1, and the others are for DEMO-003.', /one business/],
        ['another currency', 'OTHER_CURRENCY', () => three(d => edit(d, 'Currency', 'SGD')), 'bank-2025-02.csv is in SGD, and the others are in MYR.', /one currency/],
        ['a month that two files hold', 'OVERLAP', () => [...months('bank', feb), doc('extra.csv', part('bank', '2025-02-10', '2025-02-20')), ...months('ledger', feb)], /^bank-2025-02\.csv \(.+\) and extra\.csv \(.+\) cover the same days\.$/, /Remove one/],
        ['the very same file twice', 'SAME_FILE', () => [...months('bank', feb), { ...month('bank', '2025-02'), name: 'copy.csv' }, ...months('ledger', feb)], 'bank-2025-02.csv and copy.csv are the same file.', /Remove one/],
        ['a file no reader knows among them', 'NOT_READ', () => [...months('bank', feb), doc('march.csv', 'Remark,Number\nNothing,1'), ...months('ledger', feb)], 'march.csv could not be read, so the months were not joined.', /Remove it/],
        ['a file with too many bad rows', 'NOT_READ', () => three(d => edit(d, 'BankAmountMYR', 'abc')), 'bank-2025-02.csv could not be read, so the months were not joined.', /Correct it/],
    ] as const)('%s', async (_, code, files, why, next) => {
        const c = await run(files());
        expect(c.status).toBe('QUARANTINED'); expect(c.outputs.reconciliation).toBeNull(); expect(c.outputs.totals).toBeNull(); expect(c.outputs.report).toBeNull();
        expect(c.outputs.notJoined).toMatchObject({ code, why: typeof why === 'string' ? why : expect.stringMatching(why), next: expect.stringMatching(next) });
        expect(c.quarantine).toContainEqual(expect.objectContaining({ kind: 'DOCUMENT', status: `NOT_JOINED_${code}`, reason: c.outputs.notJoined!.why }));
        expect(c.stages.at(-1)!.decision).toBe('QUARANTINED'); expect(c.stages.at(-1)!.checks.some(k => !k.passed)).toBe(true);
    }, 60_000);
    it.each([
        ['two files that differ: each is named', () => [month('bank', '2025-01'), edit(month('bank', '2025-02'), 'Currency', 'SGD')], 'bank-2025-01.csv is in MYR, and bank-2025-02.csv is in SGD.'],
        ['three that all differ: no majority is claimed', () => [month('bank', '2025-01'), edit(month('bank', '2025-02'), 'Currency', 'SGD'), edit(month('bank', '2025-03'), 'Currency', 'USD')], 'The bank statements are in more than one currency: MYR (1 file), SGD (1 file) and USD (1 file).'],
        ['two and two', () => MONTHS.slice(0, 4).map((m, i) => i % 2 ? edit(month('bank', m), 'AccountNumber', '****4321') : month('bank', m)), 'The bank statements are from more than one account: ****0003 (2 files) and ****4321 (2 files).'],
        ['businesses, two against one of each', () => MONTHS.slice(0, 4).map((m, i) => i > 1 ? edit(month('bank', m), 'BusinessID', `OTHER-${i}`) : month('bank', m)), 'The bank statements are for more than one business: DEMO-003 (2 files), OTHER-2 (1 file) and OTHER-3 (1 file).'],
    ] as const)('%s', async (_, bank, why) => {
        expect((await run([...bank(), ...months('ledger', MONTHS.slice(0, 4))])).outputs.notJoined!.why).toBe(why);
    });
    it('one row with too few cells is held back, and never read as a missing account number', async () => {
        const [head, first, ...rest] = part('bank', '2025-02').split('\n'), short = doc('feb.csv', [head, first, 'BANK-X,DEMO-003', ...rest].join('\n'));
        const c = await run([month('bank', '2025-01'), short, ...months('ledger', MONTHS.slice(0, 2))]);
        expect(c.outputs.notJoined).toBeNull(); expect(c.outputs.heldBack).toMatchObject([{ document: 'feb.csv', line: 3, reason: 'wrong number of cells' }]);
    });
    it('a file with headings only is named, and nothing crashes', async () => {
        const c = await run([month('bank', '2025-01'), doc('empty.csv', YEAR.bank.split('\n')[0]), ...months('ledger', MONTHS.slice(0, 2))]);
        expect(c.outputs.notJoined).toMatchObject({ code: 'NOT_READ', why: 'empty.csv could not be read, so the months were not joined.' });
    });
    it('a PDF or scan never counts as a standard file, even when its table has the standard headings', async () => {
        const pdf: DocumentInput = { name: 'feb.pdf', bytes: new TextEncoder().encode('%PDF-1.4 synthetic'), provenance: 'USER_SUPPLIED' };
        const extract = (async () => ({ bytes: month('bank', '2025-02').bytes, source: { kind: 'PDF_TEXT', fileSha256: 'a'.repeat(64), pages: 1, notes: [] } })) as unknown as Extractor;
        const c = await processDocuments([month('bank', '2025-01'), pdf, ...months('ledger', MONTHS.slice(0, 2))], undefined, undefined, { extract });
        expect(c.status).toBe('QUARANTINED'); expect(c.outputs.notJoined).toMatchObject({ code: 'NOT_READ', why: 'feb.pdf could not be read, so the months were not joined.' });
    });
    it('more rows than one source may hold', async () => {
        const wide = (m: string) => { const [head, row] = part('bank', m).split('\n'); return doc(`${m}.csv`, [head, ...Array.from({ length: 1_800 }, (_, i) => row.replace(/^[^,]+/, `W-${m}-${i}`))].join('\n')); };
        const c = await run([...MONTHS.slice(0, 3).map(wide), ...months('ledger', MONTHS.slice(0, 3))]);
        expect(c.outputs.notJoined).toMatchObject({ code: 'TOO_MANY_ROWS', why: 'Together the bank statements hold 5,400 transactions, and one run takes at most 5,000.' });
    });
});
