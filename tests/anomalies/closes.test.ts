import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ usePathname: () => '/anomalies', useRouter: () => ({}) }));
vi.mock('server-only', () => ({}));
import { howItCloses, whatEndsIt, whyItStays, withExplained } from '../../lib/anomalies/explained';
import { contradictsItself } from '../../lib/anomalies/resolve';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type ProcessingContext } from '../../lib/demo/pipeline';
import { papersThrough } from '../../lib/inbox/company';
import { readFileSync } from 'node:fs';

/** How an open item gets closed. People who saw it for the first time asked whether it goes away by itself, so what it says has to be what happens. */
const ALONE = 'It closes by itself once the new ledger holds it.', DAY = '2027-02-25';
type Papers = { name: string; text: string }[];
const run = (papers: Papers) => processDocuments(papers.map(p => ({ name: p.name, bytes: new TextEncoder().encode(p.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const })));
const papers = papersThrough(DAY).map(({ name, text }) => ({ name, text }));
/** The books with this bank record entered as the bank has it. */
const entered = (id: string): Papers => {
    const [bank, , , , , date, , ref, , direction, amount, signed, payee] = papers[0].text.split('\n').find(l => l.startsWith(`${id},`))!.split(',');
    return papers.map((p, i) => i === 1 ? { ...p, text: `${p.text.trimEnd()}\nG-${bank},DEMO-004,${date},1000-BANK,MYR,${ref},Entered later,${payee},${direction === 'Credit' ? amount : '0.00'},${direction === 'Credit' ? '0.00' : amount},${signed},Entered later\n` } : p);
};
let c: ProcessingContext;
const { DemoModule } = await import('../../components/demo/modules'), { DemoProcessingProvider } = await import('../../components/demo/context');
const page = (view: 'anomalies' | 'reconciliation') => renderToStaticMarkup(createElement(DemoProcessingProvider as never, { enabled: false }, createElement(DemoModule as never, { view, context: c }))).replaceAll('&#x27;', "'");
beforeAll(async () => { c = await run(papers); });

describe('how an open item closes', () => {
    it('says that it closes by itself only where the entry in the books is all it takes, tried on every open record', async () => {
        const missing = needsYou(c).filter(r => r.bankRecordId && !c.outputs.anomalyResolution!.items.some(a => a.row.rowId === r.bankRecordId && (a.booked || a.disputed)) && !r.ledgerRecordIds.length);
        const seen = await Promise.all(missing.map(async r => { const now = await run(entered(r.bankRecordId!)); expect(now.status).not.toBe('QUARANTINED'); return { said: howItCloses(c, r), open: needsYou(now).some(x => x.bankRecordId === r.bankRecordId) }; }));
        for (const { said, open } of seen) expect(said === ALONE, said).toBe(!open);
        expect(new Set(seen.map(s => s.open))).toEqual(new Set([true, false]));
        for (const { said, open } of seen) if (open) expect(said).toMatch(/^It stays open until the books hold it and somebody who knows says that it is right/);
    }, 60_000);
    it('never finds a record booked and disputed at once, so each open one has one answer, in every state there is', async () => {
        const seen = new Set<string>();
        for (const day of ['2026-12-30', '2027-01-29', '2027-02-25', '2027-04-30']) {
            const at = day === DAY ? c : await run(papersThrough(day).map(({ name, text }) => ({ name, text }))), items = at.outputs.anomalyResolution!.items;
            for (const a of items) expect(!!a.booked && !!a.disputed, a.row.rowId).toBe(false);
            for (const r of needsYou(at)) {
                const a = items.find(x => x.row.rowId === r.bankRecordId), { books, reason, text } = whatEndsIt(at, r), odd = !!a && contradictsItself(a); expect(text).toMatch(/\.$/); expect(books).toBe(!a?.booked);
                seen.add(!r.bankRecordId ? 'books only' : a?.disputed ? 'disputed' : a?.booked ? 'booked' : a ? 'flagged and missing' : r.ledgerRecordIds.length ? 'unexplained' : 'missing');
                // What a sentence about the two amounts, or about the bank itself, has to say is not lost to the general one.
                if (!r.bankRecordId || a?.disputed || odd) expect(text).toBe(whyItStays(at, r));
                else if (!r.ledgerRecordIds.length || a?.booked) expect(text).toMatch(new RegExp(`^It stays open until ${[books && 'the books hold it', reason && 'somebody who knows says that it is right'].filter(Boolean).join(' and ')}`));
            }
        }
        for (const state of ['disputed', 'booked', 'flagged and missing', 'missing']) expect([...seen], state).toContain(state);
    }, 60_000);
    it('asks for a reason, and for nothing in the books, where both sides agree', () => {
        const agreed = needsYou(c).filter(r => c.outputs.anomalyResolution!.items.some(a => a.row.rowId === r.bankRecordId && a.booked)); expect(agreed.length).toBeGreaterThan(0);
        for (const r of agreed) { expect(howItCloses(c, r)).toMatch(/^It stays open until somebody who knows says that it is right/); expect(needsYou(withExplained(c, new Map([[r.bankRecordId!, { by: 'Ana', on: 'today' }]]))).some(x => x.bankRecordId === r.bankRecordId)).toBe(false); }
    });
    it('says what whyItStays says where the two sides differ or the bank contradicts itself, and never that it closes by itself', async () => {
        const differs = needsYou(c).filter(r => c.outputs.anomalyResolution!.items.some(a => a.row.rowId === r.bankRecordId && a.disputed)); expect(differs.length).toBeGreaterThan(0);
        for (const r of [...differs, { bankRecordId: null, ledgerRecordIds: ['x'] }]) expect(howItCloses(c, r)).toBe(whyItStays(c, r));
        const read = (n: string) => readFileSync(`public/demo/${n}`, 'utf8'), odd = await run(['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'].map((name, i) => ({ name, text: i ? read(name) : read(name).replace(/(\[credit\] HARTANAH[^\n]*?),Credit,2569\.94,2569\.94/, '$1,Debit,2569.94,-2569.94') })));
        const itself = odd.outputs.anomalyResolution!.items.filter(a => a.findings.some(f => f.ruleId === 'DIRECTION_CONFLICT')); expect(itself.length).toBeGreaterThan(0);
        for (const a of itself) expect(howItCloses(odd, { bankRecordId: a.row.rowId, ledgerRecordIds: [] })).toMatch(/contradicts itself/);
    }, 60_000);
    it('stands once with each open item on Anomalies and on Reconciliation, and not on Today, whose card says what to do', () => {
        const flagged = c.outputs.anomalyResolution!.items.filter(a => a.resolution === 'FLAGGED').map(a => howItCloses(c, { bankRecordId: a.row.rowId, ledgerRecordIds: [] })), html = page('anomalies'), times = (all: string, one: string) => all.split(one).length - 1;
        for (const said of new Set(flagged)) expect(times(html, said), said).toBe(flagged.filter(x => x === said).length);
        expect(page('reconciliation')).toContain(ALONE);
    });
});
