import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { ingestDocuments, interpretationsOf, INGESTION_SCOPE, type DocumentInput } from '../../lib/document-ingestion/ingest';
import { setAside } from '../../lib/document-ingestion/set-aside';
import { replayInterpreter } from '../../lib/interpretation/client';
import type { LayoutInterpreter, LayoutProposal } from '../../lib/interpretation/contracts';
import { readTable } from '../../lib/interpretation/evidence';
import { GATES, verifyProposal } from '../../lib/interpretation/gates';
import { wordsToTable, type Word } from '../../lib/interpretation/positioned';
import { decodeJobForm } from '../../lib/server/processing/jobs';

/**
 * Statements made by other people (#106). Many never print their currency, print an account number where FinGence looks
 * for a business ID, or leave a gap under the column headings. Each is settled without loosening a check on a figure:
 * the person says the currency, the code reads the account number, and the headings are found across the gap.
 */
const statement = (change: (lines: string[]) => string[] = l => l) => change([
    'BANK Z', 'ACCOUNT STATEMENT', 'Account,number,:,8633688652', 'Period,:,01/2026', 'Opening,amount,:,"1,000.00"', '',
    'DATE,DESCRIPTION,REFERENCE,AMOUNT,DC,BALANCE',
    '01/01/2026,CARD PURCHASE,3882968761,"100.00",DB,"900.00"', '14/01/2026,SALARY CREDIT,1786198485,"1,500.00",CR,"2,400.00"', '15/01/2026,ATM WITHDRAWAL,5061284531,"400.00",DB,"2,000.00"',
]).join('\n');
const proposal: LayoutProposal = {
    role: 'BANK_STATEMENT', headerLine: 6, representation: 'AMOUNT_AND_DIRECTION', directionTokens: { inflow: ['CR'], outflow: ['DB'] }, dateFormat: 'DD/MM/YYYY', numberFormat: 'COMMA_THOUSANDS_DOT_DECIMAL',
    columns: { recordId: null, date: 0, reference: 2, description: 1, counterparty: null, amount: 3, direction: 4, moneyIn: null, moneyOut: null, debit: null, credit: null, balance: 5, account: null, currency: null, businessId: null, businessName: null },
    scope: { businessId: null, businessName: null, currency: null, statementPeriod: { line: 3, literal: '01/2026' } }, rationale: '', unresolved: [],
};
const table = (text: string) => readTable(new TextEncoder().encode(text))!;
const judge = (text: string, statedCurrency?: string, p = proposal) => verifyProposal(table(text), p, { scope: INGESTION_SCOPE, extracted: 'PDF_TEXT', statedCurrency });
const failed = (v: ReturnType<typeof judge>) => v.checks.filter(k => !k.passed).map(k => `${k.id}: ${k.detail}`);

describe('a document that never prints its currency', () => {
    it('is set aside with that as the only question', () => {
        const v = judge(statement());
        expect(v).toMatchObject({ decision: 'QUARANTINED', needs: 'CURRENCY' });
        expect(failed(v)).toEqual(['scope: currency not stated']);
    });
    it('is accepted once the person says it, and says who said so', () => {
        const v = judge(statement(), 'IDR');
        expect(failed(v)).toEqual([]);
        expect(v).toMatchObject({ decision: 'AUTO_ACCEPTED', needs: null, canonical: { rows: 3, net: '1000.00', businessId: '8633688652' } });
        expect(new TextDecoder().decode(v.canonical!.bytes)).toMatch(/,IDR,2026-01-01,/);
        expect(v.disclosures.join(' ')).toMatch(/does not print its currency; IDR was given by the person who processed it/);
    });
    it('is not asked about when something else is wrong as well', () => {
        expect(judge(statement(l => l.map(x => x.replace('01/2026', '02/2026')))).needs).toBeNull();
    });
    it.each([
        ['a code beside the table', (l: string[]) => [...l.slice(0, 5), 'All amounts in USD', ...l.slice(6)], 'USD'],
        ['a code few statements here use', (l: string[]) => [...l.slice(0, 5), 'Account currency AED', ...l.slice(6)], 'AED'],
        ['a symbol on an amount', (l: string[]) => l.map(x => x.replace('"100.00"', '"RM 100.00"')), 'MYR'],
    ])('refuses a choice that contradicts %s', (_, change, printed) => {
        const wrong = judge(statement(change), 'IDR');
        expect(wrong).toMatchObject({ decision: 'QUARANTINED', needs: 'CURRENCY' });
        expect(failed(wrong)).toEqual([`scope: IDR was given, but the document mentions ${printed}`]);
        expect(judge(statement(change), printed).decision).toBe('AUTO_ACCEPTED');
    });
    it('refuses a choice that contradicts a currency column the model did not mention', () => {
        const column = (l: string[]) => l.map((x, i) => i === 6 ? `${x},CCY` : i > 6 ? `${x},USD` : x);
        const wrong = judge(statement(column), 'IDR');
        expect(failed(wrong)).toEqual(['scope: IDR was given, but the document mentions USD']);
        expect(judge(statement(column), 'USD').decision).toBe('AUTO_ACCEPTED');
        // What a payment was for may name another currency without saying anything about the account.
        expect(judge(statement(l => l.map(x => x.replace('CARD PURCHASE', 'USD CARD PURCHASE'))), 'IDR').decision).toBe('AUTO_ACCEPTED');
    });
    it('takes a dollar sign as some dollar, and words that only look like a code as words', () => {
        const dollars = statement(l => l.map(x => x.replace('"100.00"', '"$100.00"')));
        expect(failed(judge(dollars, 'IDR'))).toEqual(['scope: IDR was given, but the document mentions a dollar sign']);
        expect(judge(dollars, 'SGD').decision).toBe('AUTO_ACCEPTED');
        expect(judge(statement(l => [...l.slice(0, 5), 'ALL ENTRIES ARE FINAL. TRY OUR APP. TOP RATES', ...l.slice(6)]), 'IDR').decision).toBe('AUTO_ACCEPTED');
    });
    it('that prints one after all keeps it: what a person says never replaces what is printed', () => {
        const p = structuredClone(proposal); p.scope.currency = { line: 5, literal: 'USD' };
        const v = judge(statement(l => [...l.slice(0, 5), 'Currency USD', ...l.slice(6)]), 'IDR', p);
        expect(new TextDecoder().decode(v.canonical!.bytes)).toMatch(/,USD,2026-01-01,/);
    });
    it.each([['SINGAPORE DOLLAR', 'SGD'], ['Ringgit Malaysia', 'MYR'], ['US dollars', 'USD'], ['Dollar', null], ['Singapore Dollar and US Dollar', null]])('reads the printed name "%s" as %s', (name, code) => {
        const p = structuredClone(proposal); p.scope.currency = { line: 5, literal: name };
        const v = judge(statement(l => [...l.slice(0, 5), `CURRENCY: ${name}`, ...l.slice(6)]), undefined, p);
        expect(v.decision).toBe(code ? 'AUTO_ACCEPTED' : 'QUARANTINED');
        if (code) expect(new TextDecoder().decode(v.canonical!.bytes)).toContain(`,${code},2026-01-01,`);
    });
    it('still fails when a figure was changed, whatever currency is given', () => {
        const v = judge(statement(l => l.map(x => x.replace('"1,500.00"', '"1,900.00"'))), 'IDR');
        expect(v).toMatchObject({ decision: 'QUARANTINED', needs: null });
        expect(failed(v)[0]).toMatch(/^balance/);
    });
    it('is answered once: the answer is replayed with the run, and the same answer gives the same records', async () => {
        const input: DocumentInput = { name: 'bank.csv', bytes: new TextEncoder().encode(statement()), provenance: 'USER_SUPPLIED' };
        const receipt = { provider: 'GROQ' as const, model: 'recorded-test', requestId: null, latencyMs: 0, inputTokens: null, outputTokens: null, estimatedUsd: null, mode: 'LIVE' as const };
        const interpreter: LayoutInterpreter = { async propose() { return { proposal, receipt }; } };
        const asked = (await ingestDocuments([input], { interpreter, scope: INGESTION_SCOPE })).documents;
        expect(asked[0]).toMatchObject({ decision: 'QUARANTINED', interpretation: { needs: 'CURRENCY' } });
        const answered = (await ingestDocuments([{ ...input, currency: 'IDR' }], { interpreter, scope: INGESTION_SCOPE })).documents;
        expect(answered[0]).toMatchObject({ decision: 'AUTO_ACCEPTED', interpretation: { statedCurrency: 'IDR' } });
        const replayed = (await ingestDocuments([input], { interpreter: replayInterpreter(JSON.parse(JSON.stringify(interpretationsOf(answered))), null), scope: INGESTION_SCOPE })).documents;
        expect(replayed[0].interpretation!.canonicalSha256).toBe(answered[0].interpretation!.canonicalSha256);
    });
    it('reaches the server with the document, as a real currency code only', async () => {
        const form = (currency: unknown) => { const f = new FormData(); f.append('manifest', JSON.stringify([{ name: 'a.csv', provenance: 'USER_SUPPLIED', currency }])); f.append('document', new Blob(['a,b']), 'a.csv'); return f; };
        expect(await decodeJobForm(form('IDR'))).toMatchObject([{ name: 'a.csv', currency: 'IDR' }]);
        for (const bad of ['Rupiah', 'idr', 'ZZZ', 5]) expect(await decodeJobForm(form(bad))).toMatchObject({ status: 400 });
    });
});

describe('the account number stands in for a business ID', () => {
    const refused = (change: (l: string[]) => string[]) => failed(judge(statement(change), 'IDR'));
    it('only when the document prints exactly one', () => {
        expect(refused(l => l.map(x => x.replace('Account,number,:,8633688652', 'Account No. 2161-2777-1657')))).toEqual([]);
        expect(refused(l => l.map(x => x.replace('Account,number,:,8633688652', 'Account,number,:,')))).toEqual(['scope: business ID not stated']);
        expect(refused(l => [...l.slice(0, 5), 'Account number 5550001112', ...l.slice(6)])).toEqual(['scope: business ID not stated']);
    });
});

describe('column headings above a gap', () => {
    const w = (text: string, x0: number, y: number, page = 1): Word => ({ text, x0, x1: x0 + text.length * 5, y0: y, y1: y + 10, page });
    const csv = (words: Word[]) => new TextDecoder().decode(wordsToTable(words).bytes).trim().split('\n');
    // Enough close lines that the normal line distance is 14, so 40 is a gap.
    const letterhead = Array.from({ length: 6 }, (_, i) => w(`Letter line ${'abcdef'[i]}`, 0, i * 14));
    const headings = ['Date', 'Description', 'Withdrawal', 'Deposit', 'Balance'].map((h, i) => w(h, i * 100, 120));
    const rows = [['01/01/2025', 'Paynow', '', '10.00', '110.00'], ['02/01/2025', 'Fee', '5.00', '', '105.00']].flatMap((r, n) => r.flatMap((v, i) => v ? [w(v, i * 100, 240 + n * 14)] : []));
    it('still head the table, so an empty cell stays empty', () => {
        expect(csv([...letterhead, ...headings, w('Balance Brought Forward', 0, 180), w('100.00', 400, 180), ...rows]).slice(-4))
            .toEqual(['Date,Description,Withdrawal,Deposit,Balance', 'Balance Brought Forward,,,,100.00', '01/01/2025,Paynow,,10.00,110.00', '02/01/2025,Fee,5.00,,105.00']);
    });
    it('are not looked for across another table or page', () => {
        const other = ['Product', 'Rate', 'Fee'].map((h, i) => w(h, i * 100, 180));
        expect(csv([...letterhead, ...headings, ...other, ...rows])).toContain('01/01/2025,Paynow,10.00,110.00');
        expect(csv([...letterhead, ...headings, ...rows.map(r => ({ ...r, page: 2 }))])).toContain('01/01/2025,Paynow,10.00,110.00');
    });
});

describe('several lines of text under each transaction', () => {
    const w = (text: string, x0: number, y: number): Word => ({ text, x0, x1: x0 + text.length * 5, y0: y, y1: y + 10, page: 1 });
    const csv = (words: Word[]) => new TextDecoder().decode(wordsToTable(words).bytes).trim().split('\n');
    const head = ['Date', 'Description', 'Out', 'Balance'].map((h, i) => w(h, i * 120, 0));
    const at = (cells: string[], line: number) => cells.flatMap((v, i) => v ? [w(v, i * 120, line * 14)] : []);
    it('belong to the transaction above them', () => {
        expect(csv([...head, ...at(['01/01/2025', 'Paynow', '10.00', '90.00'], 1), ...at(['', 'PAYNOW TO A'], 2), ...at(['', 'TO: Shop'], 3), ...at(['', 'OTHER'], 4), ...at(['02/01/2025', 'Fee', '5.00', '85.00'], 5), ...at(['', 'Monthly'], 6)]))
            .toEqual(['Date,Description,Out,Balance', '01/01/2025,Paynow PAYNOW TO A TO: Shop OTHER,10.00,90.00', '02/01/2025,Fee Monthly,5.00,85.00']);
    });
    it('do not draw in the notes under the last transaction', () => {
        const last = csv([...head, ...at(['01/01/2025', 'Paynow', '10.00', '90.00'], 1), ...at(['', 'PAYNOW TO A'], 2), ...at(['', 'TO: Shop'], 3), ...at(['', 'OTHER'], 4), ...at(['02/01/2025', 'Fee', '5.00', '85.00'], 5), ...at(['', 'Monthly'], 6), ...at(['', 'This statement'], 7), ...at(['', 'needs no signature'], 8)]);
        expect(last.slice(2)).toEqual(['02/01/2025,Fee Monthly,5.00,85.00', ',This statement,,', ',needs no signature,,']);
    });
    it('are not assumed because of a footnote under the last transaction', () => {
        expect(csv([...head, ...at(['01/01/2025', 'Transfer', '10.00', '90.00'], 1), ...at(['', 'to'], 2), ...at(['', 'Kedai'], 3), ...at(['02/01/2025', 'A', '5.00', '85.00'], 4), ...at(['', 'This is'], 5), ...at(['', 'a computer-generated'], 6), ...at(['', 'statement'], 7)]).slice(0, 3))
            .toEqual(['Date,Description,Out,Balance', '01/01/2025,Transfer to,10.00,90.00', '02/01/2025,Kedai A This is,5.00,85.00']);
    });
    it('are still shared between neighbours when one line above and one below belong to the date between them', () => {
        expect(csv([...head, ...at(['', 'Transfer to'], 1), ...at(['01/01/2025', '', '10.00', '90.00'], 2), ...at(['', 'Kedai A'], 3), ...at(['02/01/2025', 'Fee', '5.00', '85.00'], 5)]))
            .toEqual(['Date,Description,Out,Balance', '01/01/2025,Transfer to Kedai A,10.00,90.00', '02/01/2025,Fee,5.00,85.00']);
    });
});

describe('why a document was set aside', () => {
    const doc = (over: object) => ({ name: 'a.pdf', decision: 'QUARANTINED', reason: '', interpretation: null, source: null, ...over }) as unknown as Parameters<typeof setAside>[0];
    const gate = (id: string) => doc({ interpretation: { needs: null, error: null, checks: [{ id, label: '', passed: false, detail: '' }] } });
    it('has plain words and a next step for every check there is', () => {
        const said = GATES.map(id => setAside(gate(id))!);
        for (const [i, s] of said.entries()) {
            expect(s.why, GATES[i]).toMatch(/^[A-Z].{20,220}\.$/); expect(s.next, GATES[i]).toMatch(/^[A-Z].{15,220}\.$/);
            expect(`${s.why} ${s.next}`, GATES[i]).not.toMatch(/quarantin|proposal|schema|deterministic|gate|SHA|—/i);
        }
        expect(new Set(said.map(s => s.why)).size).toBeGreaterThan(12);
    });
    it('names every check the judge can fail', async () => {
        const source = (await import('node:fs')).readFileSync('lib/interpretation/gates.ts', 'utf8');
        const used = [...source.matchAll(/\bgate\('([a-z-]+)'/g)].map(m => m[1]);
        expect([...new Set(used)].sort()).toEqual([...GATES].sort());
    });
    it('is said the same way beside the document itself', async () => {
        const { createElement } = await import('react'), { renderToStaticMarkup } = await import('react-dom/server'), { DocumentEvidence } = await import('../../components/demo/document-evidence');
        const input: DocumentInput = { name: 'bank.csv', bytes: new TextEncoder().encode(statement()), provenance: 'USER_SUPPLIED' };
        const receipt = { provider: 'GROQ' as const, model: 'recorded-test', requestId: null, latencyMs: 0, inputTokens: null, outputTokens: null, estimatedUsd: null, mode: 'LIVE' as const };
        const { processDocuments } = await import('../../lib/demo/pipeline'), context = await processDocuments([input], undefined, undefined, { interpreter: { async propose() { return { proposal, receipt }; } } });
        const html = renderToStaticMarkup(createElement(DocumentEvidence, { context, inputs: [input] }));
        expect(html).toContain('it never says which currency it is in');
        expect(html).not.toMatch(/quarantined|AI layout proposal/);
    });
    it('asks for the currency, and says nothing about an accepted document', () => {
        expect(setAside(doc({ interpretation: { needs: 'CURRENCY', error: null, checks: [{ id: 'scope', passed: false, detail: 'currency not stated' }] } }))).toMatchObject({ asks: 'CURRENCY' });
        expect(setAside(doc({ decision: 'AUTO_ACCEPTED' }))).toBeNull();
    });
    it('explains a document no AI could read, and one that is not a statement', () => {
        expect(setAside(doc({ interpretation: { needs: null, error: 'RATE_LIMITED', checks: [] } }))!.next).toMatch(/Wait a minute/);
        expect(setAside(doc({ reason: 'Not read: No readable text was found.' }))!.why).toMatch(/could not read any text/);
        expect(setAside(doc({ reason: 'Contains evaluation or ground-truth columns; never accepted as a source document.' }))!.why).toBeTruthy();
    });
});
