import { describe, expect, it } from 'vitest';
import { dispositionOf } from '../../lib/anomalies/resolve';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments } from '../../lib/demo/pipeline';
import { papersThrough } from '../../lib/inbox/company';
import { jobResult } from '../../lib/processing/job-result';

/** A supplier pays back what was paid twice. The papers are the made-up caterer's, with these lines added at the end. */
type Line = { id: string; day: string; signed: string; memo: string; books?: false; /** The name the bank prints, where it is another one. */ prints?: string };
const PAYEE = 'Beras Demo Trading', who = 'DEMO-004,Bayu Demo Catering (Synthetic)', REFS: Record<string, string> = { one: 'QWERTYUPA2', two: 'QWERTYUPA3', back: 'QWERTYUPA4' };
const run = (lines: Line[]) => { const [bank, books, past] = papersThrough('2026-12-22'), side = (l: Line) => l.signed.startsWith('-') ? 'Debit' : 'Credit', abs = (l: Line) => l.signed.replace('-', '');
    bank.text += lines.map(l => `B-${l.id},${who},****0004,MYR,${l.day},${l.day.slice(0, 7)},${REFS[l.id]},[${side(l).toLowerCase()}] ${(l.prints ?? PAYEE).toUpperCase()} ${l.memo},${side(l)},${abs(l)},${l.signed},${PAYEE},${l.id}\n`).join('');
    books.text += lines.filter(l => l.books !== false).map(l => `G-${l.id},DEMO-004,${l.day},1000-BANK,MYR,${REFS[l.id]},${l.memo},${PAYEE},${side(l) === 'Credit' ? abs(l) : '0.00'},${side(l) === 'Debit' ? abs(l) : '0.00'},${l.signed},Ingredients\n`).join('');
    return processDocuments([bank, books, past].map(p => ({ name: p.name, bytes: new TextEncoder().encode(p.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }))); };
const one: Line = { id: 'one', day: '2026-12-03', signed: '-912.30', memo: 'RICE INV99871' }, two: Line = { ...one, id: 'two', day: '2026-12-07' }, back: Line = { id: 'back', day: '2026-12-15', signed: '912.30', memo: 'REFUND INV99871' };

describe('an invoice paid twice', () => {
    const open = async (lines: Line[]) => { const c = await run(lines); return { c, asks: needsYou(c).map(r => r.bankRecordId).filter(id => ['B-one', 'B-two', 'B-back'].includes(id!)), item: c.outputs.anomalyResolution!.items.find(a => a.row.rowId === 'B-two')! }; };
    it('waits for a person until the money is back, and then for nobody', async () => {
        expect((await open([one, two])).asks).toEqual(['B-two']); const { asks, item, c } = await open([one, two, back]); expect(asks).toEqual([]);
        expect(item.resolution).toBe('CORROBORATED_BY_BOOKS'); expect(item.summary).toContain('The same amount came back from Beras Demo Trading on 15 December 2026'); expect(dispositionOf(item)).toBe('Paid back in full, and in the books'); expect(c.outputs.anomalyResolution!.summary).toContain(', 1 paid back in full'); expect((jobResult(c).anomalies as { items: { rowId: string; returned?: unknown }[] }).items.find(i => i.rowId === 'B-two')!.returned).toEqual({ rowId: 'B-back', date: '2026-12-15' }); expect(c.outputs.resolution!.status).toMatch(/^BALANCED/);
    });
    it('is settled no sooner than a record with the same other finding and no second payment: what the books can confirm, they confirm in both', async () => {
        const other = { ...two, prints: 'Somebody Else' }, rules = (x: { findings: { ruleId: string }[] }) => x.findings.map(f => f.ruleId), odd = 'DESCRIPTION_COUNTERPARTY_MISMATCH';
        const alone = await open([other]); expect(rules(alone.item)).toEqual([odd]); expect(alone.item.resolution).toBe('CORROBORATED_BY_BOOKS'); expect(alone.asks).toEqual([]);
        expect((await open([{ ...other, books: false }])).asks).toEqual(['B-two']); expect((await open([one, other])).asks).toEqual(['B-two']);
        const back2 = await open([one, other, back]); expect(back2.asks).toEqual([]); expect(rules(back2.item)).toContain(odd); expect(rules(back2.item)).toContain('SAME_INVOICE_AGAIN');
    });
    it('goes on waiting while the books do not hold the money that came back', async () => { expect((await open([one, two, { ...back, books: false }])).asks).toContain('B-two'); });
    it('and money that comes back settles nothing else that stands out: a name one letter away stays', async () => {
        const c = await run([]), [bank, books, past] = papersThrough('2026-12-22'), like = (t: string, extra: string) => t + extra, name = 'Beras Demo Tarding'; expect(c.status).not.toBe('QUARANTINED');
        const b = like(bank.text, `B-two,${who},****0004,MYR,2026-12-07,2026-12,${REFS.two},[debit] ${name.toUpperCase()} RICE INV99871,Debit,912.30,-912.30,${name},two\nB-back,${who},****0004,MYR,2026-12-15,2026-12,${REFS.back},[credit] ${name.toUpperCase()} REFUND,Credit,912.30,912.30,${name},back\n`), l = like(books.text, `G-two,DEMO-004,2026-12-07,1000-BANK,MYR,${REFS.two},RICE INV99871,${name},0.00,912.30,-912.30,Ingredients\nG-back,DEMO-004,2026-12-15,1000-BANK,MYR,${REFS.back},REFUND,${name},912.30,0.00,912.30,Ingredients\n`);
        const changed = await processDocuments([[bank.name, b], [books.name, l], [past.name, past.text]].map(([n, t]) => ({ name: n, bytes: new TextEncoder().encode(t), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const }))); expect(needsYou(changed).map(r => r.bankRecordId)).toContain('B-two');
    });
});
