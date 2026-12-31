import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { setAiCallSink, type AiCall } from '../../lib/ai-calls/index';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type DocumentInput, type ProcessingContext } from '../../lib/demo/pipeline';
import { interpretationsOf } from '../../lib/document-ingestion/ingest';
import { MONTH_END_VERSION, REVIEW_VERSION, type MonthEndReply, type ReviewReply } from '../../lib/fin/agent-wire';
import { groundingIndex } from '../../lib/grounded-qa/tools';
import { savedRunPayload } from '../../lib/history/saved-run';
import { monthEndGet, monthEndRun, reviewGet, reviewRun } from '../../lib/server/agent/http';
import { aboutOf, checkMonthEnd, endOf, notCovered, titleOf } from '../../lib/server/agent/month-end';
import { itemOf } from '../../lib/workspace/work';
import { memoryFiles } from '../../lib/server/files/store';
import { saveRun } from '../../lib/server/history/save';
import * as h from '../../lib/server/workspace/handlers';
import { newSecret, secretHash, type Store } from '../../lib/server/workspace/store';
import { rpcTransport, workspaceDatabase } from '../workspace/db';
import { quiet } from '../fixtures/quiet';
import { scriptedClaude, type Sent, type Step } from './claude-script';

/**
 * The month-end check over months with a planted problem: every open item is gone through, code decides how each one ends, the
 * totals are never touched, and what was found is kept for the team and checked again before it is shown. Only Claude is scripted.
 */
const ORIGIN = 'http://localhost:3000', store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' }, files = memoryFiles();
const read = (name: string) => quiet(readFileSync(`public/demo/${name}`, 'utf8'));
const BANK = read('demo-bank-statement-2026-03.csv'), BOOKS = read('demo-general-ledger-2026-03.csv'), HISTORY = read('demo-bank-history-2025-04-to-2026-03.csv');
const RENT = BOOKS.split('\n').find(l => /JALAN DEMO PROPERTIES/i.test(l))!, REF = RENT.split(',')[5];
const doc = (name: string, text: string): DocumentInput => ({ name, bytes: new TextEncoder().encode(text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });
/** The rent under another reference and another name: with the same name the rules link it by themselves (tests/reconciliation/other-reference.test.ts). */
const elsewhere = (line: string) => line.replace(REF, 'ZZ9988776655').replace(/JALAN DEMO PROPERTIES/gi, 'JD Lettings');
/** The March rent, MYR 4,200.00 on 14 March, gone wrong in five ways, and how FinGence must end each of its open items. */
const PLANTED: Record<string, { books: string; ends: RegExp[] }> = {
    'missing from the books': { books: BOOKS.split('\n').filter(l => l !== RENT).join('\n'), ends: [/^The invoice or receipt for MYR 4,200\.00, paid to Jalan Demo Properties on 14 March 2026\.$/] },
    'typed with two digits swapped': { books: BOOKS.replace(RENT, RENT.replaceAll('4200.00', '4020.00')), ends: [/^Your books show MYR 4,020\.00 under the same reference, on 14 March 2026\. Check which is right/] },
    'booked twice': { books: BOOKS.replace(RENT, `${RENT}\n${RENT.replace(/^[^,]+/, 'GL-TWICE-1')}`), ends: [/^Your books show it 2 times under the same reference, on 14 March 2026\. Keep one/] },
    'booked as money in': { books: BOOKS.replace(RENT, RENT.replace('0.00,4200.00,-4200.00', '4200.00,0.00,4200.00')), ends: [/^Your books show MYR 4,200\.00 as money in under the same reference/] },
    'booked five days late under another reference': { books: BOOKS.replace(RENT, elsewhere(RENT.replace('2026-03-14', '2026-03-19'))), ends: [/^Your books show the same amount on 19 March 2026, under another reference/, /^The bank shows the same amount on 14 March 2026, under another reference/] },
};
/** So many more entries only the books have, none like another: each one is an open item. */
const withMore = (n: number) => BOOKS.replace(RENT, [RENT, ...Array.from({ length: n }, (_, i) => RENT.replace(/^[^,]+/, `GL-MORE-${i + 1}`).replaceAll('4200.00', `${31 + i}7.${10 + i}`).replace(REF, `ZZ77${i}665${i}21`).replace(/JALAN DEMO PROPERTIES/gi, `Vendor ${'ABCDEFGHIJKLMN'[i]} Works`))].join('\n'));
type Saved = { run: string; processingId: string; c: ProcessingContext };
let db: PGlite, transport: typeof fetch, finance: string, teammate: string, clean: Saved, seven: Saved, fourteen: Saved, planted: Record<string, Saved>, log: AiCall[] = [];
const post = (path: string, cookie: string | undefined, body: unknown) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { host: 'localhost:3000', origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const deps = () => ({ store, transport, files });

beforeAll(async () => {
    db = await workspaceDatabase(); transport = rpcTransport(db);
    const hdeps = { store, transport, attempts: async () => true }, code = newSecret();
    const redeem = async (c: string) => (await h.join(post('/api/workspace/join', undefined, { code: c, password: 'correct horse battery' }), hdeps)).headers.get('set-cookie')!.split(';')[0];
    const invite = async (by: string, email: string, role: string) => redeem((await (await h.teamChange(post('/api/workspace/team', by, { action: 'invite', email, role }), hdeps)).json()).code as string);
    await db.query('select public.fingence_workspace_bootstrap($1, $2, $3)', ['SAIC', 'super@example.invalid', secretHash(code)]);
    const admin = await invite(await redeem(code), 'admin@example.invalid', 'ADMIN');
    finance = await invite(admin, 'finance@example.invalid', 'FINANCE'); teammate = await invite(admin, 'teammate@example.invalid', 'FINANCE');
    const id = async (sql: string) => (await db.query<{ id: string }>(sql)).rows[0].id, organization = await id('select id::text from fingence_workspace.organizations'), member = await id(`select id::text from fingence_workspace.members where email = 'finance@example.invalid'`);
    const save = async (books: string): Promise<Saved> => {
        const documents = [doc('bank.csv', BANK), doc('books.csv', books), doc('history.csv', HISTORY)], c = await processDocuments(documents), saved = await saveRun(organization, member, await savedRunPayload(c, documents, { interpretations: interpretationsOf(c.documents) }, '2026-12-20T03:00:00.000Z'), documents, { store, transport, files });
        if ('error' in saved) throw Error(saved.error);
        return { run: saved.id, processingId: c.processingId, c };
    };
    clean = await save(BOOKS); seven = await save(withMore(7)); fourteen = await save(withMore(14)); planted = {};
    for (const [name, p] of Object.entries(PLANTED)) planted[name] = await save(p.books);
}, 60_000);
beforeEach(() => { vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'review,month-end'); vi.stubEnv('VERCEL', ''); for (const k of ['FINGENCE_AI_BUDGET_REST_URL', 'UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL']) vi.stubEnv(k, ''); log = []; setAiCallSink(async call => { log.push(call); }); });
afterEach(() => { setAiCallSink(null); vi.unstubAllEnvs(); });

const usage = { input_tokens: 100, output_tokens: 20 };
const look = (...calls: [name: string, input?: object][]): Step => ({ usage, content: calls.map(([name, input], i) => ({ type: 'tool_use', id: `call_${name}_${i}`, name, input: input ?? {} })) });
type Said = [about: string, text: string, cites: string[]];
const say = (...parts: Said[]): Step => ({ usage, content: [{ type: 'text', text: JSON.stringify({ kind: 'ANSWER', parts: parts.map(([about, text, cites]) => ({ about, sentences: [{ text, cites }] })), links: [], nextStep: null }) }] });
/** needs_you gives F1 (the list) and one fact an item; the cash totals come after them. */
const honest = (n: number) => Array.from({ length: n }, (_, i): Said => [`item ${i + 1}`, `{F${i + 2}.amount} on {F${i + 2}.date} is open, and the net cash movement in {F${n + 2}.period} was {F${n + 2}.net}.`, [`F${i + 2}`, `F${n + 2}`]]);
const check = (script: ReturnType<typeof scriptedClaude>, s: { run: string; processingId: string }, cookie: string | undefined = finance, part?: 'FIRST' | 'REST') => monthEndRun(post('/api/ai/agent/month-end', cookie, { version: MONTH_END_VERSION, run: s.run, processingId: s.processingId, ...(part ? { part } : {}) }), { ...deps(), client: script.client, sleep: async () => undefined });
const last = async <R>(r: Response) => (JSON.parse((await r.text()).trim().split('\n').at(-1)!) as { reply: R }).reply;
const checked = async (r: Response) => { const reply = await last<MonthEndReply>(r); if (reply.status !== 'CHECKED') throw Error(JSON.stringify(reply)); return reply; };
const again = async (get: typeof monthEndGet, run: string, cookie = teammate, d = deps()) => (await (await get(new Request(`${ORIGIN}/x?run=${run}`, { headers: { host: 'localhost:3000', cookie } }), d)).json()).kept as { reply: object; at: string; by: string; mine: boolean } | null;
const LIST: [string] = ['needs_you'], CASH: [string] = ['cash_summary'];

describe('every open item is gone through', () => {
    for (const [name, { ends }] of Object.entries(PLANTED)) it(`the rent ${name}`, async () => {
        const s = planted[name], open = needsYou(s.c), before = JSON.stringify(s.c.outputs, (_, v) => typeof v === 'bigint' ? String(v) : v);
        expect(open).toHaveLength(ends.length);
        const reply = await checked(await check(scriptedClaude([look(LIST, CASH), say(...honest(open.length))]), s));
        expect(reply).toMatchObject({ left: 0, by: 'Claude Opus 5.6', lookups: 2 });
        reply.items.forEach((item, i) => { expect(item.end.text).toMatch(ends[i]); expect(item.title).toMatch(/^MYR 4,200\.00 (to |out, “Shoplot rent”, )/); });
        // Nothing the check does reaches a figure, or what FinGence calls open.
        expect(JSON.stringify(s.c.outputs, (_, v) => typeof v === 'bigint' ? String(v) : v)).toBe(before);
        expect(JSON.stringify(reply.items.map(i => [i.title, i.sentences, i.end]))).not.toMatch(/BANK-|GL-/);
    });
    it('asked about one record alone, finds it also far down the list, and leaves the rest alone', async () => {
        const index = groundingIndex(fourteen.c)!, open = needsYou(fourteen.c), n = open.length; expect(n).toBeGreaterThan(12); expect(n).toBeLessThan(20);
        const env = { index, instructions: null, opened: new Set<string>(), otherRuns: async () => null, openRun: async () => ({ ok: false as const, status: 409, code: 'X', reason: 'x' }) };
        const script = scriptedClaude([look(LIST, CASH), say([`item ${n}`, `{F${n + 1}.amount} is open, and net cash movement was {F${n + 2}.net}.`, [`F${n + 1}`, `F${n + 2}`]])]), r = await checkMonthEnd(env, { client: script.client, sleep: async () => undefined, only: [itemOf(open[n - 1])], feature: 'fin-morning' });
        expect(JSON.parse(script.sent[0].body.messages[0].content as string)).toMatchObject({ topics: [`item ${n}`] }); expect(r).toMatchObject({ status: 'CHECKED', items: [{ item: itemOf(open[n - 1]) }] }); expect(log.map(c => c.feature)).toEqual(['fin-morning', 'fin-morning']);
    });
    it('asks Claude nothing when nothing is open', async () => {
        const script = scriptedClaude([]);
        expect(await last(await check(script, clean))).toEqual({ status: 'NOTHING_OPEN' });
        expect(script.sent).toEqual([]); expect(log).toEqual([]);
    });
    it('tells Claude each item, and is on the Technical log under its own name', async () => {
        const script = scriptedClaude([look(LIST, CASH), say(...honest(2))]);
        await checked(await check(script, planted['booked five days late under another reference']));
        expect(JSON.parse((script.sent[0] as Sent).body.messages[0].content as string)).toMatchObject({ topics: ['item 1', 'item 2'] });
        expect(log.map(l => l.feature)).toEqual(['fin-month-end', 'fin-month-end']);
    });
});

describe('what Fin starts by itself has a limit, and a click goes on from there', () => {
    /** Items from..to of n open ones, when `before` facts were there already: the list, one fact an item, then the cash totals. */
    const some = (n: number, from: number, to: number, before = 0) => Array.from({ length: to - from + 1 }, (_, i): Said => { const f = before + from + i + 1, cash = before + n + 2; return [`item ${from + i}`, `{F${f}.amount} on {F${f}.date} is open, and the net cash movement in {F${cash}.period} was {F${cash}.net}.`, [`F${f}`, `F${cash}`]]; });
    const topics = (script: ReturnType<typeof scriptedClaude>) => (JSON.parse((script.sent[0] as Sent).body.messages[0].content as string) as { topics: string[] }).topics;
    const forget = () => db.query('delete from fingence_workspace.fin_findings where processing_id = $1', [seven.processingId]);
    const first = async () => { const script = scriptedClaude([look(LIST, CASH), say(...some(7, 1, 5))]); return { script, reply: await checked(await check(script, seven, finance, 'FIRST')) }; };
    beforeEach(forget);
    it('looks into the first five of seven, and says that two can still be looked into', async () => {
        const { script, reply } = await first();
        expect(topics(script)).toEqual(['item 1', 'item 2', 'item 3', 'item 4', 'item 5']);
        expect([reply.items.length, reply.left, reply.more]).toEqual([5, 2, 2]);
        expect((await again(monthEndGet, seven.run))?.reply).toMatchObject({ left: 2, more: 2 });
    });
    it('takes on all of them when there are no more than five', async () => {
        const two = planted['booked five days late under another reference'], script = scriptedClaude([look(LIST, CASH), say(...honest(2))]);
        expect(await checked(await check(script, two, finance, 'FIRST'))).toMatchObject({ left: 0, more: 0 }); expect(topics(script)).toHaveLength(2);
    });
    it('a teammate\'s click asks only about the other two, and all seven are kept as one finding that still holds', async () => {
        const { reply: before } = await first(), script = scriptedClaude([look(LIST, CASH), say(...some(7, 6, 7, 9))]), reply = await checked(await check(script, seven, teammate, 'REST'));
        expect(topics(script)).toEqual(['item 6', 'item 7']); expect(script.sent).toHaveLength(2);
        expect([reply.items.length, reply.left, reply.more, reply.lookups]).toEqual([7, 0, 0, before.lookups + 2]);
        expect(reply.items.slice(0, 5)).toEqual(before.items); expect(reply.items.map(i => i.item)).toEqual(needsYou(seven.c).map(itemOf));
        expect((await again(monthEndGet, seven.run))?.reply).toEqual(JSON.parse(JSON.stringify(reply)));
        // Once more asks nobody, and gives what is there.
        const none = scriptedClaude([]); expect(await checked(await check(none, seven, finance, 'REST'))).toMatchObject({ left: 0, items: { length: 7 } }); expect(none.sent).toEqual([]);
    });
    it('an item left out in the middle comes back in its own place', async () => {
        const but = some(7, 1, 5).filter(x => x[0] !== 'item 2'), without = say(...but);
        expect((await checked(await check(scriptedClaude([look(LIST, CASH), without, without, without]), seven, finance, 'FIRST'))).items).toHaveLength(4);
        const script = scriptedClaude([look(LIST, CASH), say(...some(7, 2, 2, 9), ...some(7, 6, 7, 9))]), reply = await checked(await check(script, seven, finance, 'REST'));
        expect(topics(script)).toEqual(['item 2', 'item 6', 'item 7']); expect(reply.items.map(i => i.item)).toEqual(needsYou(seven.c).map(itemOf));
    });
    it('when the rest does not work out, the first five stay as they were', async () => {
        const { reply } = await first();
        expect(await last<MonthEndReply>(await check(scriptedClaude([{ status: 402 }]), seven, finance, 'REST'))).toMatchObject({ status: 'STOPPED', reason: 'UNAVAILABLE' });
        expect((await again(monthEndGet, seven.run))?.reply).toEqual(JSON.parse(JSON.stringify(reply)));
    });
    it('starts from the beginning when nothing is kept', async () => {
        const script = scriptedClaude([look(LIST, CASH), say(...some(7, 1, 7))]);
        expect(await checked(await check(script, seven, finance, 'REST'))).toMatchObject({ left: 0, items: { length: 7 } }); expect(topics(script)).toHaveLength(7);
    });
    it('past the twelve that the list can hold, the others are left and not offered', async () => {
        expect(await checked(await check(scriptedClaude([look(LIST, CASH), say(...some(14, 1, 12))]), fourteen))).toMatchObject({ left: 2, more: 0, items: { length: 12 } });
        // What someone explained takes nobody's place: the last ones move up, and keep their number in the list.
        const index = groundingIndex(fourteen.c)!, items = needsYou(fourteen.c).map(itemOf), explained = new Set(items.slice(0, 3)); expect(notCovered(index, [], explained)).toEqual({ left: 11, more: 11 }); expect(notCovered(index, items.slice(3, 12), explained)).toEqual({ left: 2, more: 2 }); expect(notCovered(index, [], new Set([items[0]]))).toEqual({ left: 13, more: 12 });
        const script = scriptedClaude([]); await checkMonthEnd({ index, instructions: null, explained, opened: new Set(), otherRuns: async () => null, openRun: async () => ({ ok: false, status: 409, code: 'NOT_HERE', reason: 'x' }) }, { client: script.client, sleep: async () => undefined }).catch(() => undefined); expect(topics(script)).toEqual(Array.from({ length: 11 }, (_, i) => `item ${i + 4}`)); expect(JSON.stringify(script.sent[0])).toContain('Go through the listed topics only');
    });
    it('takes no other limit from a browser', async () => { expect((await check(scriptedClaude([]), seven, finance, 'ALL' as never)).status).toBe(400); });
});

describe('what it may say about an item', () => {
    const s = () => planted['missing from the books'], problem = (script: ReturnType<typeof scriptedClaude>) => JSON.stringify(script.sent[2].body.messages.at(-1));
    it('must be about that item, rest on a lookup besides the list, and hold no record ID', async () => {
        const good = honest(1)[0], cases: [Said, RegExp][] = [
            [['item 1', 'Net cash movement in {F3.period} was {F3.net}.', ['F3']], /must cite the fact labelled/],
            [['item 1', '{F2.amount} on {F2.date} is open.', ['F2']], /cites only the list/],
            [['item 1', '{F2.recordId} is open, and the net cash movement was {F3.net}.', ['F2', 'F3']], /record's ID/],
        ];
        for (const [bad, why] of cases) { const script = scriptedClaude([look(LIST, CASH), say(bad), say(good)]); expect((await checked(await check(script, s()))).items).toHaveLength(1); expect(problem(script)).toMatch(why); }
    });
    it('an item Claude leaves out is asked for again, and counted as left when it never comes', async () => {
        const two = planted['booked five days late under another reference'], one = honest(2).slice(0, 1), script = scriptedClaude([look(LIST, CASH), say(...one), say(...one), say(...one)]);
        expect(await checked(await check(script, two))).toMatchObject({ left: 1, items: [{ end: { kind: 'COMPARE' } }] });
        expect(problem(script)).toMatch(/no part about .{1,3}item 2/);
    });
    it('how an item ends comes from the records, whatever Claude writes', async () => {
        // Claude tested a pair that does not pass, so there is still only the paper to ask for.
        const bank = needsYou(s().c)[0].bankRecordId!, entry = s().c.outputs.reconciliation!.rows.ledger[0].recordId;
        const script = scriptedClaude([look(LIST, CASH, ['check_match', { bankRecordId: bank, ledgerRecordId: entry }]), say(honest(1)[0])]);
        expect((await checked(await check(script, s()))).items[0].end.kind).toBe('ASK');
    });
    it('a pair is offered only when it is the only one that passed every test', () => {
        const { c } = s(), index = groundingIndex(c)!, r = needsYou(c)[0], [x, y] = c.outputs.reconciliation!.rows.ledger;
        const test = (id: string, failed: number) => ({ id: 'F9', query: 1, label: `Test of ${r.bankRecordId} with ${id}`, primary: 'verdict', fields: { failedChecks: { kind: 'COUNT' as const, n: failed } }, sources: [{ kind: 'BANK_ROW' as const, id: r.bankRecordId! }, { kind: 'LEDGER_ROW' as const, id }] });
        expect(endOf(index, r, [test(x.recordId, 0)])).toMatchObject({ kind: 'COMPARE', text: expect.stringMatching(/passes every test/) });
        expect(endOf(index, r, [test(x.recordId, 1)]).kind).toBe('ASK');
        expect(endOf(index, r, [test(x.recordId, 0), test(y.recordId, 0)]).kind).toBe('ASK');
    });
});

describe('it never says more than the records do', () => {
    const s = () => planted['missing from the books'];
    it('an item is called matched, settled or explained only when a pair for it passed every test', async () => {
        const bank = needsYou(s().c)[0].bankRecordId!, entry = s().c.outputs.reconciliation!.rows.ledger[0].recordId, good = honest(1)[0];
        const steps = () => look(LIST, CASH, ['check_match', { bankRecordId: bank, ledgerRecordId: entry }]);
        for (const claim of ['This is already matched in the books', 'The books settle this payment', 'This payment is explained by the books', 'It is the same payment as one in the books', 'A record in the books passes every test for it', 'It has been reconciled', 'It was cleared in the books', 'This payment has cleared', 'The books clear it']) {
            const script = scriptedClaude([steps(), say(['item 1', `${claim}: {F2.amount}, {F4}.`, ['F2', 'F4']]), say(good)]);
            expect((await checked(await check(script, s()))).items[0].sentences.flat().map(x => 'text' in x ? x.text : '').join(''), claim).not.toContain(claim);
        }
    });
    it('but it may say that nothing matched', async () => {
        for (const said of ['No record in the books matches {F2.amount}, and net cash movement was {F3.net}.', 'Nothing in the books explains {F2.amount}, and net cash movement was {F3.net}.']) {
            const script = scriptedClaude([look(LIST, CASH), say(['item 1', said, ['F2', 'F3']])]);
            expect((await checked(await check(script, s()))).items, said).toHaveLength(1);
        }
    });
    it('and "clear" or "passed through" in their everyday sense claim nothing', async () => {
        for (const said of ['It is clear from the statement that {F2.amount} is open, and net cash movement was {F3.net}.', '{F2.amount} passed through the bank and is open, and net cash movement was {F3.net}.']) {
            const script = scriptedClaude([look(LIST, CASH), say(['item 1', said, ['F2', 'F3']])]);
            expect((await checked(await check(script, s()))).items, said).toHaveLength(1);
        }
    });
    it('entries under one reference are called repeated only when each is the same amount', async () => {
        const two = (a: string, b: string) => BOOKS.replace(RENT, [a, b].map((v, i) => RENT.replace(/^[^,]+/, `GL-PART-${i}`).replaceAll('4200.00', v)).join('\n'));
        const ends = async (a: string, b: string) => { const c = await processDocuments([doc('bank.csv', BANK), doc('books.csv', two(a, b)), doc('history.csv', HISTORY)]), index = groundingIndex(c)!; return needsYou(c).map(r => endOf(index, r, []).text); };
        expect((await ends('4200.00', '4200.00')).join()).toMatch(/it 2 times/);
        // Entries that add up to the bank's amount exactly are settled by the rules; asked about anyway, the words still fit.
        const exact = await processDocuments([doc('bank.csv', BANK), doc('books.csv', two('4000.00', '200.00')), doc('history.csv', HISTORY)]), rent = exact.outputs.resolution!.periods[0].items.find(i => i.category === 'ENTRIES_ADD_UP')!;
        expect(needsYou(exact)).toEqual([]);
        const split = [endOf(groundingIndex(exact)!, { reason: 'UNEXPLAINED', bankRecordId: rent.bankRecordId, ledgerRecordIds: [], cents: 420000n, reconciliation: 'UNEXPLAINED' }, []).text], wrong = await ends('4000.00', '150.00');
        expect(split.join()).not.toMatch(/2 times|Keep one/); expect(wrong.join()).not.toMatch(/2 times|Keep one/);
        expect(split.join()).toMatch(/2 entries under the same reference that add up to the same amount/); expect(wrong.join()).toMatch(/2 entries under the same reference that add up to MYR 4,150\.00/);
    });
});

describe('what the live runs of 20 December 2026 taught', () => {
    const said = (r: { items: { sentences: ({ text: string } | { value: string })[][] }[] }) => r.items.map(i => i.sentences.map(x => x.map(y => 'text' in y ? y.text : y.value).join('')).join(' ')).join(' | ');
    it('never says that the books hold nothing when they hold entries under the same reference, and shows Claude those entries', async () => {
        for (const name of ['typed with two digits swapped', 'booked twice', 'booked as money in']) {
            const s = planted[name], rowId = needsYou(s.c)[0].bankRecordId!;
            for (const claim of ['nothing in the books records it', 'the books do not show it', 'the books don\'t show it', 'it is missing from the books', 'there is no entry for it in the books']) {
                const script = scriptedClaude([look(LIST, CASH, ['anomaly_detail', { rowId }]), say(['item 1', `{F2.amount} is open and ${claim}, while net cash movement was {F3.net}.`, ['F2', 'F3']]), say(honest(1)[0])]);
                expect(said(await checked(await check(script, s))), `${name}: ${claim}`).not.toContain(claim);
                expect(JSON.stringify(script.sent[2].body.messages.at(-1))).toMatch(/under the same reference/);
                expect(JSON.stringify(script.sent[1].body.messages)).toMatch(/In the books under the same reference #1/);
            }
        }
        // Where the books really hold nothing, it may say so.
        const s = planted['missing from the books'], script = scriptedClaude([look(LIST, CASH), say(['item 1', '{F2.amount} is open and the books do not show it, while net cash movement was {F3.net}.', ['F2', 'F3']])]);
        expect(said(await checked(await check(script, s)))).toContain('the books do not show it');
    });
    it('accepts what Claude rightly wrote and the first checks refused', async () => {
        const s = planted['typed with two digits swapped'], rowId = needsYou(s.c)[0].bankRecordId!, entry = s.c.outputs.reconciliation!.rows.ledger.find(x => x.reference === REF)!.recordId;
        // F2 the open record, F3 the cash, F4 the unusual record, F5 the entry under the same reference, F6 the tested pair.
        const steps = () => look(LIST, CASH, ['anomaly_detail', { rowId }], ['check_match', { bankRecordId: rowId, ledgerRecordId: entry }]);
        for (const [text, cites] of [
            ['This is a payment of {F2.amount} on {F2.date}, and the books do not confirm it: net cash movement was {F3.net}.', ['F2', 'F3']],
            ['{F2.amount} is open, and the books hold an entry under the same reference for {F5.amount}; when tested as a pair they do not pass, as {F6.failedBecause}.', ['F2', 'F5', 'F6']],
            ['{F2.amount} on {F2.date} is open, and the latest payment is this same payment, while net cash movement was {F3.net}.', ['F2', 'F3']],
        ] as [string, string[]][]) {
            const script = scriptedClaude([steps(), say(['item 1', text, cites])]);
            expect((await checked(await check(script, s))).items, text).toHaveLength(1);
        }
    });
    it('"the books do not confirm it" stays refused for a record the books do confirm', async () => {
        const s = planted['missing from the books'], settled = s.c.outputs.anomalyResolution!.items.find(a => a.resolution !== 'FLAGGED')!, claim = 'The books do not confirm';
        const script = scriptedClaude([look(LIST, CASH, ['anomaly_detail', { rowId: settled.row.rowId }]), say(['item 1', `{F2.amount} is open. ${claim} {F4.amount} either.`, ['F2', 'F4']]), say(honest(1)[0])]);
        expect(said(await checked(await check(script, s)))).not.toContain(claim);
    });
    it('keeps each item to three sentences', async () => {
        const four = (n: number): Step => ({ usage, content: [{ type: 'text', text: JSON.stringify({ kind: 'ANSWER', parts: [{ about: 'item 1', sentences: Array.from({ length: n }, () => ({ text: '{F2.amount} is open, and net cash movement was {F3.net}.', cites: ['F2', 'F3'] })) }], links: [], nextStep: null }) }] });
        const script = scriptedClaude([look(LIST, CASH), four(4), four(3)]);
        expect((await checked(await check(script, planted['missing from the books']))).items[0].sentences).toHaveLength(3);
        expect(JSON.stringify(script.sent[2].body.messages.at(-1))).toMatch(/at most three sentences/);
    });
    it('asks for the payroll summary, not an invoice, when the bank calls it payroll', async () => {
        const pay = BOOKS.split('\n').find(l => /Payroll/.test(l))!, c = await processDocuments([doc('bank.csv', BANK), doc('books.csv', BOOKS.split('\n').filter(l => l !== pay).join('\n')), doc('history.csv', HISTORY)]);
        const r = needsYou(c).find(x => x.cents === 940537n)!;
        expect(endOf(groundingIndex(c)!, r, []).text).toBe('The payroll summary or payslips for MYR 9,405.37, paid to Staff Payroll on 7 March 2026.');
    });
    it('points from an entry in the books to the same payment in the bank, also when the rules prepared an entry for it, and warns not to enter both', async () => {
        // A regular supplier: the rules know its account, so the bank payment needs nobody and only the entry in the books is open.
        const cells = BOOKS.split('\n').map(l => l.split(',')), ends: string[] = [];
        for (const c of cells.filter(x => /Selangor Hardware|Kuching Packaging/i.test(x[7] ?? '') && x[2] > '2026-03-05' && x[2] < '2026-03-20')) {
            const moved = [...c]; moved[5] = 'ZZ1234509876'; moved[7] = `${c[7]} (branch)`; moved[2] = `2026-03-${Number(c[2].slice(8)) + 6}`;
            const run = await processDocuments([doc('bank.csv', BANK), doc('books.csv', BOOKS.replace(c.join(','), moved.join(','))), doc('history.csv', HISTORY)]), open = needsYou(run), r = open.find(x => x.ledgerRecordIds.includes(c[0]) && !x.bankRecordId);
            // Only where the bank holds exactly this amount: one of the sample's payments differs by a few cents, and that is another story.
            if (r && open.length === 1 && run.outputs.reconciliation!.rows.bank.some(x => x.signedCents === String(Math.round(Number(c[10]) * 100)))) ends.push(endOf(groundingIndex(run)!, r, []).text);
        }
        expect(ends.length).toBeGreaterThan(1);
        for (const e of ends) expect(e).toMatch(/^The bank shows the same amount on \d+ March 2026, under another reference\. FinGence prepared an entry for the bank record, so do not add it if they are the same\.$/);
    });
    it('names an entry that is only in the books by its own words, and allows that no cash moved', async () => {
        const c = await processDocuments([doc('bank.csv', BANK), doc('books.csv', `${BOOKS.trimEnd()}\nGL-EXTRA-1,DEMO-001,2026-03-10,1000-BANK,MYR,ZZ5555555555,Year-end translation entry,,0.00,77.23,-77.23,Other`), doc('history.csv', HISTORY)]);
        const r = needsYou(c).find(x => x.ledgerRecordIds.includes('GL-EXTRA-1'))!;
        expect(endOf(groundingIndex(c)!, r, []).text).toBe('The bank slip or statement line for MYR 77.23, which the books show on 10 March 2026 and the bank does not, or what shows that no cash moved.');
        expect(titleOf(aboutOf(groundingIndex(c)!, r), r)).toBe('MYR 77.23 out, “Year-end translation entry”, 10 March 2026, in the books only');
    });
    it('when the bank is the side with the copies, it says to check the statement first, not to keep one in the books', () => {
        const { c } = planted['missing from the books'], rows = c.outputs.reconciliation!.rows, entry = rows.ledger.find(l => rows.bank.filter(b => b.reference === l.reference && b.signedCents === l.signedCents).length === 1 && rows.ledger.filter(x => x.reference === l.reference).length === 1)!;
        const paid = rows.bank.find(b => b.reference === entry.reference)!, r = { ...needsYou(c)[0], bankRecordId: null, ledgerRecordIds: [entry.recordId] } as unknown as Parameters<typeof endOf>[1];
        const end = (...bank: typeof rows.bank) => endOf(groundingIndex({ ...c, outputs: { ...c.outputs, reconciliation: { ...c.outputs.reconciliation!, rows: { ...rows, bank: [...rows.bank.filter(b => b !== paid), ...bank] } } } })!, r, [], []).text;
        const other = { ...paid, recordId: 'BANK-OTHER', signedCents: String(BigInt(paid.signedCents) * 3n) };
        expect(end(paid, { ...paid, recordId: 'BANK-TWICE' })).toMatch(/^The bank shows it 2 times under the same reference, on .+\. Check the bank statement, and whether one is missing from your books\.$/);
        expect(end(paid, other)).toMatch(/^The bank shows 2 entries under the same reference that add up to MYR .+\. Check the bank statement, then correct your books\.$/);
        expect(end(other)).toMatch(/^The bank shows MYR .+ under the same reference, on .+\. Check the bank statement, then correct your books\.$/);
    });
    it('a pair of the same amount in opposite directions is not said to differ in amount', async () => {
        const s = planted['booked as money in'], bank = needsYou(s.c)[0].bankRecordId!, entry = s.c.outputs.reconciliation!.rows.ledger.find(x => x.reference === REF)!.recordId;
        const script = scriptedClaude([look(LIST, CASH, ['check_match', { bankRecordId: bank, ledgerRecordId: entry }]), say(honest(1)[0])]);
        await checked(await check(script, s));
        const shown = JSON.stringify(script.sent[1].body.messages);
        expect(shown).toMatch(/one is money in and the other is money out/); expect(shown).not.toMatch(/the amounts differ/);
    });
});

describe('what a teammate told Fin about the payee', () => {
    const s = () => planted['missing from the books'], ABOUT = 'Jalan Demo Properties', WORD = 'The new rent for the shop, all settled';
    const tell = (subject = 'payee:jalan demo properties', words = WORD) => db.query(`insert into fingence_workspace.fin_answers (organization_id, business, kind, direction, subject, question, answer, member_id) select m.organization_id, 'DEMO-001', 'PURPOSE', 'OUT', $1, 'What was it for?', $2, m.id from fingence_workspace.members m where m.email = 'teammate@example.invalid'`, [subject, words]);
    const PASSED_ON = '{F4.toldBy} told Fin on {F4.toldOn}: “{F4.answer}”.', sentences = (...list: [text: string, cites: string[]][]): Step => ({ usage, content: [{ type: 'text', text: JSON.stringify({ kind: 'ANSWER', parts: [{ about: 'item 1', sentences: list.map(([text, cites]) => ({ text, cites })) }], links: [], nextStep: null }) }] });
    const withWord = () => scriptedClaude([look(LIST, CASH, ['team_answers', { about: ABOUT }]), sentences(['{F2.amount} on {F2.date} is open in {F3.period}.', ['F2', 'F3']], [PASSED_ON, ['F4']])]);
    const forget = () => db.query('delete from fingence_workspace.fin_answers');
    afterEach(async () => { await forget(); await db.query('delete from fingence_workspace.fin_findings where processing_id = $1', [s().processingId]); });
    it('is passed on as that person\'s word, and the item ends as it did before', async () => {
        await tell(); const reply = await checked(await check(withWord(), s()));
        expect(reply.items[0].sentences.flat().map(x => 'text' in x ? x.text : x.value).join('')).toContain(`Teammate told Fin on `); expect(JSON.stringify(reply.items[0].sentences)).toContain(WORD);
        expect(reply).toMatchObject({ left: 0 }); expect(reply.items[0].end.text).toMatch(PLANTED['missing from the books'].ends[0]); expect(needsYou(s().c)).toHaveLength(1);
    });
    it('is no look into the record: a part that cites only it is sent back', async () => {
        await tell(); const only = sentences(['{F2.amount} on {F2.date} is open.', ['F2']], [PASSED_ON, ['F4']]);
        expect(await last<MonthEndReply>(await check(scriptedClaude([look(LIST, CASH, ['team_answers', { about: ABOUT }]), only, only, only]), s()))).toMatchObject({ status: 'STOPPED' });
    });
    it('nor is a look that found nobody said anything', async () => {
        const none = say(['item 1', '{F2.amount} on {F2.date} is open. {F4.status}', ['F2', 'F4']]);
        expect(await last<MonthEndReply>(await check(scriptedClaude([look(LIST, CASH, ['team_answers', { about: ABOUT }]), none, none, none]), s()))).toMatchObject({ status: 'STOPPED' });
    });
    it('a finding that passes it on goes once it is changed, and stays when someone answers about another payee', async () => {
        await tell(); await checked(await check(withWord(), s())); expect(await again(monthEndGet, s().run)).not.toBeNull();
        await tell('payee:sarawak energy', 'Electricity'); expect(await again(monthEndGet, s().run)).not.toBeNull();
        await db.query(`update fingence_workspace.fin_answers set answer = 'A deposit' where subject like '%jalan%'`); expect(await again(monthEndGet, s().run)).toBeNull();
    });
});

describe('what was found is kept for the team', () => {
    const s = () => planted['missing from the books'];
    it('a teammate reads the same words without Claude being asked again', async () => {
        const reply = await checked(await check(scriptedClaude([look(LIST, CASH), say(...honest(1))]), s())); log = [];
        const kept = await again(monthEndGet, s().run);
        expect(kept).toMatchObject({ by: 'finance@example.invalid', reply: JSON.parse(JSON.stringify(reply)) }); expect(log).toEqual([]);
        // The person who asked reads that it was them.
        expect(kept?.mine).toBe(false); expect(await again(monthEndGet, s().run, finance)).toMatchObject({ by: 'finance@example.invalid', mine: true });
        // Reading it needs no AI and no setting: a Superadmin may have turned Claude off since.
        vi.stubEnv('FINGENCE_CLAUDE_TASKS', ''); expect(await again(monthEndGet, s().run)).not.toBeNull();
    });
    it('Fin\'s own review is kept the same way, apart from it', async () => {
        const script = scriptedClaude([look(LIST), say(['finding 1', '{F1.needYou} record needs you, for {F1.total}.', ['F1']])]);
        const reply = await last<ReviewReply>(await reviewRun(post('/api/ai/agent/review', finance, { version: REVIEW_VERSION, run: s().run, processingId: s().processingId }), { ...deps(), client: script.client, sleep: async () => undefined }));
        expect(reply.status).toBe('REVIEWED'); expect((await again(reviewGet, s().run))?.reply).toEqual(JSON.parse(JSON.stringify(reply)));
        expect(await (await reviewGet(new Request(`${ORIGIN}/x?run=${clean.run}`, { headers: { host: 'localhost:3000', cookie: teammate } }), deps())).json()).toEqual({ kept: null });
    });
    it('is not shown once a fact behind it is different, or was changed in the store', async () => {
        await checked(await check(scriptedClaude([look(LIST, CASH), say(...honest(1))]), s()));
        const change = (path: string, to: string) => db.query(`update fingence_workspace.fin_findings set content = jsonb_set(content, $1::text[], $2::jsonb) where kind = 'MONTH_END' and processing_id = $3`, [path, to, s().processingId]);
        const { rows: [was] } = await db.query<{ content: { calls: { sum: string }[] } }>(`select content from fingence_workspace.fin_findings where kind = 'MONTH_END' and processing_id = $1`, [s().processingId]);
        for (const [path, to] of [['{calls,1,sum}', JSON.stringify('0'.repeat(64))], ['{calls,0,facts}', '1'], ['{version}', '"older"'], ['{cited}', '["F99"]']]) {
            await change(path, to); expect(await again(monthEndGet, s().run), path).toBeNull();
            expect(await (await monthEndGet(new Request(`${ORIGIN}/x?run=${s().run}`, { headers: { host: 'localhost:3000', cookie: teammate } }), deps())).json(), path).toEqual({ kept: null, stale: true });
            await db.query(`update fingence_workspace.fin_findings set content = $1::jsonb where kind = 'MONTH_END' and processing_id = $2`, [JSON.stringify(was.content), s().processingId]);
        }
        expect(await again(monthEndGet, s().run)).not.toBeNull();
    });
    it('a new run by a teammate does not hide it, unless it spoke about the team\'s other runs', async () => {
        const word = (more: string) => [['item 1', `{F2.amount} on {F2.date} is open${more}.`, ['F2', ...(more ? [more.match(/F\d+/)![0]] : [])]]] as Said[];
        // The list of other runs comes first, so the facts after it would change their numbers if its places were not kept.
        const other = planted['booked twice'], n = Object.keys(PLANTED).length + 2; // and the two months with many open items
        const reply = await checked(await check(scriptedClaude([look(LIST, ['saved_runs'], CASH), say(...word(`, and the net cash movement was {F${3 + n}.net}`))]), s()));
        expect(reply.items).toHaveLength(1);
        await db.query('delete from fingence_workspace.saved_runs where id = $1', [other.run]);
        expect(await again(monthEndGet, s().run)).not.toBeNull();
    });
    it('how each item ends is worked out again from the records, so an old line is never shown', async () => {
        await checked(await check(scriptedClaude([look(LIST, CASH), say(...honest(1))]), s()));
        await db.query(`update fingence_workspace.fin_findings set content = jsonb_set(jsonb_set(content, '{reply,items,0,end,text}', '"An older line."'), '{reply,items,0,title}', '"An older title"') where kind = 'MONTH_END' and processing_id = $1`, [s().processingId]);
        const item = ((await again(monthEndGet, s().run))!.reply as { items: { title: string; end: { text: string } }[] }).items[0];
        expect(item.end.text).toMatch(/^The invoice or receipt for MYR 4,200\.00/); expect(item.title).toMatch(/^MYR 4,200\.00 to Jalan/);
        await db.query(`update fingence_workspace.fin_findings set content = jsonb_set(content, '{reply,items,0,item}', '"bank:GONE"') where kind = 'MONTH_END' and processing_id = $1`, [s().processingId]);
        expect(await again(monthEndGet, s().run)).toBeNull();
        await checked(await check(scriptedClaude([look(LIST, CASH), say(...honest(1))]), s()));
    });
    it('an incomplete check never replaces a fuller one that still holds, but does replace one that does not', async () => {
        const two = planted['booked five days late under another reference'], one = honest(2).slice(0, 1), items = async () => ((await again(monthEndGet, two.run))?.reply as { items: unknown[] } | undefined)?.items.length;
        const full = () => scriptedClaude([look(LIST, CASH), say(...honest(2))]), half = () => scriptedClaude([look(LIST, CASH), say(...one), say(...one), say(...one)]);
        await checked(await check(full(), two));
        // The person who ran it still sees what they got.
        expect(await checked(await check(half(), two, teammate))).toMatchObject({ left: 1 }); expect(await items()).toBe(2);
        await db.query(`update fingence_workspace.fin_findings set content = jsonb_set(content, '{calls,1,sum}', '"changed"') where kind = 'MONTH_END' and processing_id = $1`, [two.processingId]);
        await checked(await check(half(), two, teammate)); expect(await items()).toBe(1);
        await checked(await check(full(), two)); expect(await items()).toBe(2);
    });
    it('nor one that a teammate kept while the incomplete one was being checked', async () => {
        const two = planted['booked five days late under another reference'], one = honest(2).slice(0, 1), row = `kind = 'MONTH_END' and processing_id = $1`;
        await checked(await check(scriptedClaude([look(LIST, CASH), say(...honest(2))]), two));
        const { rows: [was] } = await db.query<{ content: object }>(`select content from fingence_workspace.fin_findings where ${row}`, [two.processingId]);
        await db.query(`update fingence_workspace.fin_findings set content = jsonb_set(content, '{calls,1,sum}', '"changed"') where ${row}`, [two.processingId]);
        const between: typeof fetch = async (url, init) => {
            if (String(url).endsWith('fingence_workspace_save_finding')) await db.query(`update fingence_workspace.fin_findings set content = $2::jsonb, created_at = now() + interval '1 second' where ${row}`, [two.processingId, JSON.stringify(was.content)]);
            return transport(url, init);
        };
        const script = scriptedClaude([look(LIST, CASH), say(...one), say(...one), say(...one)]), said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        expect(await checked(await monthEndRun(post('/api/ai/agent/month-end', teammate, { version: MONTH_END_VERSION, run: two.run, processingId: two.processingId }), { ...deps(), transport: between, client: script.client, sleep: async () => undefined }))).toMatchObject({ left: 1 });
        // Nothing was written, and the server log says so.
        expect(said.mock.calls).toEqual([[JSON.stringify({ event: 'FIN_FINDING_NOT_KEPT', kind: 'MONTH_END', reason: 'NEWER_KEPT' })]]); said.mockRestore();
        expect((await again(monthEndGet, two.run))?.reply).toMatchObject({ left: 0, items: [{}, {}] });
    });
    it('the same for Fin\'s own review: one with a finding left out does not replace a complete one', async () => {
        const review = async (...steps: Step[]) => last<ReviewReply>(await reviewRun(post('/api/ai/agent/review', finance, { version: REVIEW_VERSION, run: clean.run, processingId: clean.processingId }), { ...deps(), client: scriptedClaude(steps).client, sleep: async () => undefined }));
        const first: Said = ['finding 1', 'For {F1.period}, {F1.needYou} records need you.', ['F1']], bad: Said = ['finding 2', 'Net cash movement was MYR 100.00.', ['F2']];
        expect(await review(look(LIST, CASH), say(first, ['finding 2', 'Net cash movement was {F2.net}.', ['F2']]))).toMatchObject({ partial: false });
        expect(await review(look(LIST, CASH), say(first, bad), say(first, bad), say(first, bad))).toMatchObject({ partial: true });
        expect((await again(reviewGet, clean.run))?.reply).toMatchObject({ partial: false, findings: [{}, {}] });
    });
    it('one that could not be kept is still shown, and the server log says so without its content', async () => {
        const said = vi.spyOn(console, 'error').mockImplementation(() => undefined), broken: typeof fetch = async (url, init) => String(url).endsWith('fingence_workspace_save_finding') ? new Response('{}', { status: 500 }) : transport(url, init);
        const script = scriptedClaude([look(LIST, CASH), say(...honest(1))]);
        await checked(await monthEndRun(post('/api/ai/agent/month-end', finance, { version: MONTH_END_VERSION, run: s().run, processingId: s().processingId }), { ...deps(), transport: broken, client: script.client, sleep: async () => undefined }));
        expect(said.mock.calls).toEqual([[JSON.stringify({ event: 'FIN_FINDING_NOT_KEPT', kind: 'MONTH_END', reason: 'STORE_HTTP_500' })]]);
        said.mockRestore();
    });
    it('a store that does not answer never holds back what was paid for', async () => {
        const said = vi.spyOn(console, 'error').mockImplementation(() => undefined), stuck: typeof fetch = (url, init) => String(url).endsWith('fingence_workspace_save_finding') ? new Promise(() => undefined) : transport(url, init);
        const script = scriptedClaude([look(LIST, CASH), say(...honest(1))]), started = Date.now();
        const reply = await checked(await monthEndRun(post('/api/ai/agent/month-end', finance, { version: MONTH_END_VERSION, run: s().run, processingId: s().processingId }), { ...deps(), transport: stuck, client: script.client, sleep: async () => undefined, keepMs: 50 }));
        expect(reply.status).toBe('CHECKED'); expect(Date.now() - started).toBeLessThan(5_000);
        expect(said.mock.calls).toEqual([[JSON.stringify({ event: 'FIN_FINDING_NOT_KEPT', kind: 'MONTH_END', reason: 'SLOW' })]]); said.mockRestore();
    }, 10_000);
    it('only for someone signed in to the organization', async () => {
        expect((await monthEndGet(new Request(`${ORIGIN}/x?run=${s().run}`), deps())).status).toBe(401);
        expect(await again(monthEndGet, 'not-an-id')).toBeNull();
        expect(await again(monthEndGet, '00000000-0000-4000-8000-000000000001')).toBeNull();
    });
});

describe('who may start it, and when', () => {
    it('is off unless the setting names it, and refuses a stranger and another period', async () => {
        const s = planted['missing from the books'], script = scriptedClaude([]), available = async () => (await (await monthEndGet(new Request(`${ORIGIN}/x`), deps())).json()).available;
        expect(await available()).toBe(true);
        expect((await check(script, s, '')).status).toBe(401);
        expect((await check(script, { ...s, processingId: 'a'.repeat(64) })).status).toBe(409);
        for (const tasks of ['', 'assistant,review,report']) { vi.stubEnv('FINGENCE_CLAUDE_TASKS', tasks); expect([await available(), (await check(script, s)).status]).toEqual([false, 404]); }
        expect(script.sent).toEqual([]);
    });
});
