import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { quietBytes } from '../fixtures/quiet';
import { join } from 'node:path';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Papa from 'papaparse';
import { attentionCounts } from '../../lib/demo/attention';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { papersThrough } from '../../lib/inbox/company';
import { signedDigits } from '../../lib/poc-anomalies/format';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));
const { DemoProcessingProvider } = await import('../../components/demo/context');
const { DemoModule, isReady } = await import('../../components/demo/modules');
const { money } = await import('../../components/demo/shared');

const doc = (path: string): DocumentInput => ({ name: path.split('/').at(-1)!, bytes: quietBytes(readFileSync(join('public/demo', path))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
const Provider = DemoProcessingProvider as (props: { enabled: boolean; children?: ReactNode }) => ReactNode;
const text = (child: ReactNode) => renderToStaticMarkup(createElement(Provider, { enabled: true }, child)).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('Signal ledger on the results pages', () => {
    it('Anomalies leads with what is flagged, and with the money at stake where there are several; what the books settled steps back', async () => {
        const c = await processDocuments(['demo-bank-statement-2026-q1-sgd.csv', 'demo-general-ledger-2026-q1-sgd.csv'].map(n => doc(`quarter/${n}`)));
        if (!isReady(c)) throw Error('sample did not process');
        // One alone has its amount on its card, so a total would say it twice.
        const only = c.outputs.anomalyResolution!, alone = only.items.filter(x => x.resolution === 'FLAGGED'), first = text(createElement(DemoModule, { view: 'anomalies', context: c }));
        expect(alone).toHaveLength(1); expect(first).not.toContain('Money at stake'); expect(first).toContain('1 needs you'); expect(first).toContain(`${c.scope.currency} ${signedDigits(alone[0].row.signedAmount)}`);
        const ar = { ...only, flagged: 2, items: [...only.items, { ...alone[0], row: { ...alone[0].row, rowId: 'BANK-X', signedAmount: '-100.50' } }] }, page = text(createElement(DemoModule, { view: 'anomalies', context: { ...c, outputs: { ...c.outputs, anomalyResolution: ar } } }));
        const flagged = ar.items.filter(x => x.resolution === 'FLAGGED');
        const stake = flagged.reduce((t, x) => t + Math.abs(Math.round(Number(x.row.signedAmount) * 100)), 0);
        expect(page).toContain(`Money at stake ${money(c.scope.currency, (stake / 100).toFixed(2))}`);
        expect(page).toContain(`${ar.flagged} need you`);
        const settled = `${ar.corroborated} more looked unusual and ${ar.corroborated === 1 ? 'is' : 'are'} in your books`; expect(page).toContain(settled); expect(page.indexOf(`${ar.flagged} need you`)).toBeLessThan(page.indexOf(settled));
    });

    it('with nothing flagged, Anomalies has no money at stake and no Needs you', async () => {
        const c = await processDocuments([doc('demo-bank-statement-2026-03.csv'), doc('demo-general-ledger-2026-03.csv')]);
        if (!isReady(c)) throw Error('sample did not process');
        const page = text(createElement(DemoModule, { view: 'anomalies', context: c }));
        expect(c.outputs.anomalyResolution!.flagged).toBe(0);
        expect(page).not.toContain('Money at stake');
        expect(page).not.toMatch(/\d needs? you/i);
    });

    it('Reconciliation draws bank and books as two sides with their figures, and lists a month nobody could reconcile under Needs you', async () => {
        const ledger = readFileSync(join('public/demo/quarter', 'demo-general-ledger-2026-q1-sgd.csv'), 'utf8').split('\n').filter((l, i) => i === 0 || !l.includes(',2026-03-')).join('\n');
        const c = await processDocuments([doc('quarter/demo-bank-statement-2026-q1-sgd.csv'), { name: 'demo-general-ledger-2026-q1-sgd.csv', bytes: new TextEncoder().encode(ledger), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }]);
        if (!isReady(c)) throw Error('sample did not process');
        const html = renderToStaticMarkup(createElement(Provider, { enabled: true }, createElement(DemoModule, { view: 'reconciliation', context: c })));
        const page = text(createElement(DemoModule, { view: 'reconciliation', context: c }));
        expect(html).toContain('aria-label="Bank and books"');
        expect(page).toContain(`Your bank, net movement ${money(c.scope.currency, c.outputs.reconciliation!.cashMovement.bank)}`);
        expect(c.outputs.notReconciled.length).toBeGreaterThan(0);
        expect(page).toContain(`Needs you`);
        expect(page).toMatch(new RegExp(`${c.outputs.notReconciled.length} months? not reconciled`));
        expect(html).toContain('href="#not-reconciled"');
    });

    it('Today, Reconciliation and Anomalies agree on what needs you in the full year: one payment', async () => {
        const c = await processDocuments(['demo-bank-statement-2025-fy-myr.csv', 'demo-general-ledger-2025-fy-myr.csv', 'demo-bank-history-2024-01-to-2025-12-myr.csv'].map(n => doc(`full-year/${n}`)));
        if (!isReady(c)) throw Error('sample did not process');
        const view = (name: 'today' | 'reconciliation' | 'anomalies', context = c) => text(createElement(DemoModule, { view: name, context }));
        const today = view('today'), reconciliation = view('reconciliation');
        expect(today).toContain('One payment has no explanation');
        expect(today.match(/See details/g)).toHaveLength(1);
        expect(today).toContain('17 entries to enter');
        expect(today).not.toContain('not explained');
        expect(view('anomalies')).toContain('1 needs you'); expect(view('anomalies')).not.toContain('Money at stake');
        // The menu counts it on Anomalies, so the card here says that it is there too.
        expect(attentionCounts(c)).toMatchObject({ anomalies: 1, reconciliation: 0 }); expect(reconciliation).toContain('Needs you 1 bank record with no known purpose'); expect(reconciliation).toContain('Find out what it was for. Also on Anomalies.'); expect(reconciliation).not.toMatch(/Needs you · \d/);
        // The difference itself is explained by the prepared entry; what nobody knows is the payment's purpose.
        expect(reconciliation).toMatch(/1 bank record with no known purpose MYR 7,450\.00\./);
        expect(reconciliation).not.toContain('not explained');
        expect(reconciliation).toContain('615 on both sides some across two months 17 corrected by a ready entry 2 not at the bank yet 1 needs you');
        expect(reconciliation).not.toContain('Nothing needs your attention');
        // The open payment is listed on its own, before the seventeen corrections that need nobody.
        const open = reconciliation.indexOf('Needs you: what was this for? 1'), settled = reconciliation.indexOf('Ready to enter (17)');
        expect(open).toBeGreaterThan(0); expect(settled).toBeGreaterThan(open);
        expect(reconciliation.slice(open, settled)).toContain('MYR 7,450.00 left the bank');

        // The same payment when nothing about it is unusual: still one, now from Reconciliation.
        const calm = { ...c, outputs: { ...c.outputs, anomalyResolution: { ...c.outputs.anomalyResolution!, items: [], flagged: 0 } } } as typeof c;
        expect(view('today', calm)).toContain('One payment has no explanation');
        expect(view('today', calm)).toMatch(/Kilat Demo Trading MYR −7,450\.00/);
        expect(view('today', calm).match(/See details/g)).toHaveLength(1);
        expect(view('today', calm)).not.toContain('not explained');
    });

    it('Reconciliation says the same number in its card and its drawing, and where the ones that the menu counts elsewhere are', async () => {
        const c = await processDocuments(papersThrough('2026-12-25').map(f => ({ name: f.name, bytes: new TextEncoder().encode(f.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' as const })));
        if (!isReady(c)) throw Error('sample did not process');
        const page = text(createElement(DemoModule, { view: 'reconciliation', context: c })); expect(attentionCounts(c).reconciliation).toBe(1);
        expect(page).toContain('Needs you 3 bank records with no known purpose'); expect(page).toContain('2 also on Anomalies.'); expect(page).toContain('3 need you');
    });

    it('Reconciliation says nothing needs you when the books name everything', async () => {
        const c = await processDocuments([doc('demo-bank-statement-2026-03.csv'), doc('demo-general-ledger-2026-03.csv')]);
        if (!isReady(c)) throw Error('sample did not process');
        const page = text(createElement(DemoModule, { view: 'reconciliation', context: c }));
        expect(page).not.toMatch(/\d needs? you/);
        expect(page).toContain('Nothing here needs your attention');
        expect(page).not.toContain('nothing says what');
        expect(page).toContain('under Sales receipts, like all 8 receipts from GrabFood Marketplace Payout that match your books');
    });

    it('Reconciliation says that a row was left out, and never that nothing needs you then', async () => {
        const bank = readFileSync('public/demo/demo-bank-statement-2026-03.csv', 'utf8').split('\n').map(l => (l.startsWith('BANK-DEMO-0057,') ? l.replace(',Debit,18.50,', ',Debit,abc,') : l)).join('\n');
        const c = await processDocuments([{ name: 'demo-bank-statement-2026-03.csv', bytes: new TextEncoder().encode(bank), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' }, doc('demo-general-ledger-2026-03.csv')]);
        if (!isReady(c)) throw Error('sample did not process');
        expect(c.outputs.heldBack).toHaveLength(1); const page = text(createElement(DemoModule, { view: 'reconciliation', context: c })); expect(page).toContain(c.outputs.resolution!.summary.replace(/\s+/g, ' ').trim()); expect(page).not.toContain('Nothing here needs');
    });
    it('Reconciliation keeps its summary when a check of its own failed, and never says that nothing needs you then', async () => {
        const c = await processDocuments([doc('demo-bank-statement-2026-03.csv'), doc('demo-general-ledger-2026-03.csv')]); if (!isReady(c)) throw Error('sample did not process');
        const failed = { ...c, outputs: { ...c.outputs, resolution: { ...c.outputs.resolution!, status: 'CHECKS_FAILED' as const, summary: 'FinGence stopped: its own checks did not agree.' } } }, page = text(createElement(DemoModule, { view: 'reconciliation', context: failed }));
        expect(page).toContain('FinGence stopped: its own checks did not agree.'); expect(page).not.toContain('Nothing here needs'); expect(page).not.toContain('FinGence prepared, they agree');
    });

    it('Forecasting says why there is no cash plan when no categories were read from the books, and shows no plan of zeros', async () => {
        // The March books with their CategoryLabel column left empty, as when a ledger has no category column at all.
        const raw = Papa.parse<Record<string, string>>(readFileSync(join('public/demo', 'demo-general-ledger-2026-03.csv'), 'utf8'), { header: true, skipEmptyLines: 'greedy' }).data;
        const bare: DocumentInput = { name: 'demo-general-ledger-2026-03.csv', bytes: new TextEncoder().encode(Papa.unparse(raw.map(r => ({ ...r, CategoryLabel: '' })))), provenance: 'USER_SUPPLIED' };
        const c = await processDocuments([doc('demo-bank-statement-2026-03.csv'), bare, doc('demo-bank-history-2025-04-to-2026-03.csv')]);
        if (!isReady(c)) throw Error('sample did not process');
        const f = c.outputs.forecast.forecast, page = text(createElement(DemoModule, { view: 'forecasting', context: c }));
        if (f.status !== 'AVAILABLE') throw Error('the twelve-month history has a six-month average');
        expect(page).toContain("No cash plan by category The cash plan is built category by category and needs your books' categories; none were read from the books for this run.");
        expect(page).toContain(`Expected net ${money(c.scope.currency, f.net)}`);
        expect(page).not.toContain('Tested accuracy');
        expect(page).not.toContain('±100');
    });
});
