import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MonthEndReply } from '../../lib/fin/agent-wire';
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => undefined }) }));

/** The browser's side of the month-end check: asks the team first, pays once, and draws each ending as FinGence wrote it. */
const CHECKED: MonthEndReply = { status: 'CHECKED', left: 1, by: 'Claude Opus 5.5', switched: false, tools: ['needs_you'], lookups: 3, seconds: 41, items: [
    { item: 'bank:A', title: 'MYR 4,200.00 to Jalan Demo Properties, 14 March 2026', sentences: [[{ text: 'It is open.' }]], end: { kind: 'ASK', text: 'The invoice or receipt for MYR 4,200.00.' } },
    { item: 'bank:B', title: 'MYR 25.00 to Demo Bank, 15 March 2026', sentences: [[{ text: 'It is open too.' }]], end: { kind: 'COMPARE', text: 'Your books show it 2 times.' } }] };
const RUN = '11111111-1111-4111-8111-111111111111', now = async () => undefined;
let store: Map<string, string>, posted: number, looked: string[], kept: object | null, client: typeof import('../../lib/fin/month-end-client').monthEnd;
const load = async () => { vi.resetModules(); client = (await import('../../lib/fin/month-end-client')).monthEnd; };
beforeEach(async () => {
    store = new Map(); posted = 0; looked = []; kept = null;
    vi.stubGlobal('window', {}); vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') { posted++; return new Response(`${JSON.stringify({ type: 'step', tools: ['needs_you'] })}\n${JSON.stringify({ type: 'step', tools: ['transactions'] })}\n${JSON.stringify({ type: 'done', reply: CHECKED })}\n`); }
        if (url.includes('?run=')) { looked.push(url); return Response.json({ kept }); }
        return Response.json(url.includes('/history') ? { runs: [{ id: RUN, processingId: 'abc', filesKept: true }] } : { available: true });
    });
    await load();
});
afterEach(() => vi.unstubAllGlobals());

describe('the month-end check in the browser', () => {
    it('keeps each step apart, so the page can list them as they happen', async () => {
        const seen: string[] = []; client.on(() => { const s = client.of('abc'); if (s.status === 'RUNNING') seen.push(JSON.stringify(s.steps)); });
        await client.start('abc', null, now);
        expect(seen).toEqual(['[]', '[["needs_you"]]', '[["needs_you"],["transactions"]]']); expect(client.of('abc')).toEqual({ status: 'DONE', reply: CHECKED });
    });
    it('shows what a teammate already has, by itself or on a click, and pays nothing', async () => {
        kept = { reply: CHECKED, at: '2026-12-20T03:00:00Z', by: 'ana@example.invalid' };
        await client.look('abc', null);
        expect(client.of('abc')).toEqual({ status: 'DONE', reply: CHECKED, kept: { at: '2026-12-20T03:00:00Z', by: 'ana@example.invalid' } });
        store.clear(); await load(); await client.start('abc', null, now);
        expect(client.of('abc').status).toBe('DONE'); expect(posted).toBe(0);
        await load(); expect(client.of('abc')).toMatchObject({ kept: { by: 'ana@example.invalid' } });
    });
    it('looking starts nothing, and is done once for a run', async () => {
        await client.look('abc', null); await client.look('abc', null);
        expect([posted, looked.length, client.of('abc').status, client.wasStarted('abc')]).toEqual([0, 1, 'IDLE', false]);
    });
});

describe('the card', async () => {
    const { MonthEndCard } = await import('../../components/fin/month-end');
    const card = (state: object, open = 3, onStart: (() => void) | null = () => undefined) => renderToStaticMarkup(createElement(MonthEndCard, { state: state as never, name: 'Fin', open, onStart })).replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/\s+/g, ' ');
    it('says what it will do before it starts, and lists the steps while it works', () => {
        expect(card({ status: 'IDLE' })).toMatch(/changes nothing.*Check 3 open items/); expect(card({ status: 'IDLE' }, 1)).toMatch(/Check 1 open item\b(?!s)/);
        expect(card({ status: 'RUNNING', tools: [], steps: [['needs_you'], ['transactions']] })).toMatch(/going through 3 open items.*Looking at what needs a person.*Looking at the transactions/);
    });
    it('shows each item, what was found, its ending, and how many it did not cover', () => {
        const said = card({ status: 'DONE', reply: CHECKED });
        expect(said).toMatch(/Jalan Demo Properties.*It is open\..*Find: The invoice or receipt.*Demo Bank.*Your books show it 2 times/); expect(said).toMatch(/1 open item is not covered here/);
        expect(said).toMatch(/Nothing was settled or changed/);
    });
    it('says whose finding it is when the team already had it', () => {
        expect(card({ status: 'DONE', reply: CHECKED, kept: { at: '2026-12-20T03:00:00Z', by: 'ana@example.invalid' } })).toMatch(/Found on 20 December 2026, asked for by Ana\. FinGence checked every figure in it again/);
    });
    it('a failure leaves the items as they were and offers another try', () => {
        expect(card({ status: 'ENDED', note: 'It took too long.' })).toMatch(/It took too long\. The open items are the same as before\. Try again/);
    });
});
