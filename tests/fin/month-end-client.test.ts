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
let bodies: { part?: string }[], answer: () => Response, store: Map<string, string>, posted: number, looked: string[], kept: object | null, stale: boolean, saved: boolean, client: typeof import('../../lib/fin/month-end-client').monthEnd, partOf: typeof import('../../lib/fin/month-end-client').partOnClick;
const load = async () => { vi.resetModules(); ({ monthEnd: client, partOnClick: partOf } = await import('../../lib/fin/month-end-client')); };
beforeEach(async () => {
    bodies = []; answer = () => new Response(`${JSON.stringify({ type: 'step', tools: ['needs_you'] })}\n${JSON.stringify({ type: 'step', tools: ['transactions'] })}\n${JSON.stringify({ type: 'done', reply: CHECKED })}\n`);
    store = new Map(); posted = 0; looked = []; kept = null; stale = false; saved = true;
    vi.stubGlobal('window', {}); vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') { posted++; bodies.push(JSON.parse(String(init.body))); return answer(); }
        if (url.includes('?run=')) { looked.push(url); return Response.json({ kept, ...(stale ? { stale } : {}) }); }
        return Response.json(url.includes('/history') ? { runs: saved ? [{ id: RUN, processingId: 'abc', filesKept: true }] : [] } : { available: true });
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
        kept = { reply: CHECKED, at: '2026-12-20T03:00:00Z', by: 'ana@example.invalid', mine: false };
        await client.look('abc', null);
        expect(client.of('abc')).toEqual({ status: 'DONE', reply: CHECKED, kept: { at: '2026-12-20T03:00:00Z', by: 'ana@example.invalid', mine: false } });
        store.clear(); await load(); await client.start('abc', null, now);
        expect(client.of('abc').status).toBe('DONE'); expect(posted).toBe(0);
        await load(); expect(client.of('abc')).toMatchObject({ kept: { by: 'ana@example.invalid' } });
    });
    it('keeps looking while a run that has just finished is still being saved', async () => {
        vi.useFakeTimers({ now: 0 }); saved = false; kept = { reply: CHECKED, at: '2026-12-20T03:00:00Z', by: 'ana@example.invalid', mine: false };
        await client.look('abc', null, async ms => { vi.setSystemTime(Date.now() + ms); saved = true; });
        expect(client.of('abc').status).toBe('DONE'); expect(posted).toBe(0);
        // One that is never saved is given up on, and looked for again the next time the page asks.
        await load(); store.clear(); saved = false; await client.look('abc', null, async ms => { vi.setSystemTime(Date.now() + ms); });
        expect([client.of('abc').status, looked.length]).toEqual(['IDLE', 1]);
        saved = true; await client.look('abc', null, async ms => { vi.setSystemTime(Date.now() + ms); }); expect(client.of('abc').status).toBe('DONE');
        vi.useRealTimers();
    });
    it('a copy kept in the tab is checked with the server after a reload: replaced by a newer one, dropped when a fact behind it changed', async () => {
        await client.start('abc', null, now); await load(); expect(client.of('abc')).toEqual({ status: 'DONE', reply: CHECKED });
        const newer = { ...CHECKED, left: 0 }; kept = { reply: newer, at: '2026-12-20T05:00:00Z', by: 'ben@example.invalid', mine: false };
        await client.look('abc', null); expect(client.of('abc')).toMatchObject({ reply: { left: 0 }, kept: { by: 'ben@example.invalid' } });
        await load(); kept = null; stale = true; await client.look('abc', null); expect(client.of('abc').status).toBe('IDLE');
        await load(); expect(client.of('abc').status).toBe('IDLE');
    });
    it('a result paid for here stays when the server never kept it, but a teammate\'s that is gone does not', async () => {
        await client.start('abc', null, now); await load(); await client.look('abc', null); expect(client.of('abc').status).toBe('DONE');
        store.clear(); await load(); kept = { reply: CHECKED, at: '2026-12-20T03:00:00Z', by: 'ana@example.invalid', mine: false }; await client.look('abc', null);
        await load(); kept = null; await client.look('abc', null); expect(client.of('abc').status).toBe('IDLE');
    });
    const ALL: MonthEndReply = { ...CHECKED, left: 0, items: [...CHECKED.items, { ...CHECKED.items[0], item: 'bank:C' }] };
    const says = (reply: object) => () => new Response(`${JSON.stringify({ type: 'done', reply })}\n`), TEAM = { at: '2026-12-20T03:00:00Z', by: 'ana@example.invalid', mine: false };
    it('says which part it asks for: the first few by itself, the rest by a click', async () => {
        await client.start('abc', null, now, 'FIRST'); await client.start('abc', null, now, 'REST'); await client.start('abc', null, now);
        expect(bodies.map(b => b.part)).toEqual(['FIRST', 'REST', undefined]);
    });
    it('the rest is asked for although the team has the first few, which stay on the page meanwhile', async () => {
        kept = { reply: CHECKED, ...TEAM }; await client.look('abc', null); answer = says(ALL);
        const seen: unknown[] = []; client.on(() => { const s = client.of('abc'); seen.push(s.status === 'RUNNING' ? s.shown : s.status); });
        await client.start('abc', null, now, 'REST');
        expect(posted).toBe(1); expect(seen).toEqual([CHECKED, 'DONE']); expect(client.of('abc')).toEqual({ status: 'DONE', reply: ALL });
    });
    it('but not when a teammate had it looked into in the meantime', async () => {
        kept = { reply: CHECKED, ...TEAM }; await client.look('abc', null); kept = { reply: ALL, ...TEAM };
        await client.start('abc', null, now, 'REST'); expect(posted).toBe(0); expect(client.of('abc')).toMatchObject({ status: 'DONE', reply: { left: 0 } });
    });
    it('when the rest fails, the first few are still there, with the reason', async () => {
        kept = { reply: CHECKED, ...TEAM }; await client.look('abc', null); answer = says({ status: 'STOPPED', reason: 'UNAVAILABLE', code: 'HTTP_402' });
        await client.start('abc', null, now, 'REST');
        expect(client.of('abc')).toMatchObject({ status: 'DONE', reply: CHECKED, kept: { by: 'ana@example.invalid' }, note: expect.stringMatching(/cannot be reached/) });
        await load(); expect(client.of('abc')).toMatchObject({ status: 'DONE', reply: { left: 1 } }); expect(client.of('abc')).not.toHaveProperty('note');
    });
    it('trying again asks for no more than what failed: the first few stay the first few', async () => {
        expect(partOf(client.of('abc'))).toBeUndefined();
        answer = says({ status: 'STOPPED', reason: 'UNAVAILABLE', code: 'HTTP_402' });
        await client.start('abc', null, now, 'FIRST'); expect([client.of('abc').status, partOf(client.of('abc'))]).toEqual(['ENDED', 'FIRST']);
        answer = says(CHECKED); await client.start('abc', null, now, partOf(client.of('abc'))); expect(bodies.map(b => b.part)).toEqual(['FIRST', 'FIRST']); expect(partOf(client.of('abc'))).toBe('REST');
        // A whole check that a person asked for is tried again as a whole.
        store.clear(); await load(); answer = says({ status: 'STOPPED', reason: 'LIMIT', code: 'TIME_LIMIT' }); await client.start('abc', null, now); expect([client.of('abc').status, partOf(client.of('abc'))]).toEqual(['ENDED', undefined]);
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
        expect(card({ status: 'DONE', reply: CHECKED, kept: { at: '2026-12-20T03:00:00Z', by: 'ana@example.invalid', mine: true } })).toMatch(/Found on 20 December 2026, asked for by you\. FinGence/);
        expect(card({ status: 'DONE', reply: CHECKED, kept: { at: '2026-12-20T03:00:00Z', by: 'ana@example.invalid', mine: false } })).toMatch(/Found on 20 December 2026, asked for by Ana\. FinGence checked every figure in it again/);
    });
    it('says how far it goes when there are more than it takes on by itself, and offers the rest', () => {
        const five = { ...CHECKED, left: 3, more: 3 }, steps = { tools: [], steps: [] };
        expect(card({ status: 'RUNNING', part: 'FIRST', ...steps }, 8)).toMatch(/going through the first 5 of 8 open items/); expect(card({ status: 'RUNNING', part: 'FIRST', ...steps }, 5)).toMatch(/going through 5 open items/);
        expect(card({ status: 'DONE', reply: five }, 5)).toMatch(/3 open items are not covered here.*Check the other 3/); expect(card({ status: 'DONE', reply: { ...five, left: 1, more: 1 } }, 3)).toMatch(/Check the last one/);
        // Past what the list can hold, or with AI turned off, there is nothing to press.
        expect(card({ status: 'DONE', reply: { ...five, more: 0 } })).not.toMatch(/Check the/); expect(card({ status: 'DONE', reply: five }, 5, null)).not.toMatch(/Check the/); expect(card({ status: 'DONE', reply: CHECKED })).not.toMatch(/Check the/);
        const rest = card({ status: 'RUNNING', part: 'REST', ...steps, shown: five }, 5); expect(rest).toMatch(/going through the other 3.*Jalan Demo Properties/); expect(rest).not.toMatch(/Check the/);
        expect(card({ status: 'DONE', reply: five, note: 'Claude cannot be reached right now.' }, 5)).toMatch(/Claude cannot be reached right now\. .*Check the other 3/);
    });
    it('a failure leaves the items as they were and offers another try', () => {
        expect(card({ status: 'ENDED', note: 'It took too long.' })).toMatch(/It took too long\. The open items are the same as before\. Try again/);
    });
});
