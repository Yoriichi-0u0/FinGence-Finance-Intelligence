import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { setAiCallSink } from '../../lib/ai-calls/index';
import { AGENT_VERSION } from '../../lib/fin/agent-wire';
import { waitsForAReason } from '../../lib/anomalies/explained';
import { needsYou } from '../../lib/demo/attention';
import { papersThrough } from '../../lib/inbox/company';
import type { Fact } from '../../lib/grounded-qa/facts';
import { agentAnswer } from '../../lib/server/agent/http';
import { contentOf, keptReply, recheck } from '../../lib/server/agent/kept';
import { checkMonthEnd, endsAgain, notCovered } from '../../lib/server/agent/month-end';
import { agentEnv, runAgentTool, type AgentEnv } from '../../lib/server/agent/tools';
import { savedPeriod } from '../../lib/server/agent/saved-period';
import { lookAtMorning } from '../../lib/server/inbox/morning';
import { addComment, askAgain, commentsFor, listComments, removeComment } from '../../lib/server/workspace/comments';
import { knownFrom, teamKnows } from '../../lib/server/workspace/told';
import { recordNames, type Comment, type LatestComment } from '../../lib/workspace/comments';
import { itemOf } from '../../lib/workspace/work';
import { agentWorld, post } from '../agent/world';
import { scriptedClaude } from '../agent/claude-script';

/** Comments on a payment, from the request to the real migrations and back, and what Fin does with them. */
let w: Awaited<ReturnType<typeof agentWorld>>, organizationId: string;
beforeAll(async () => { w = await agentWorld(); organizationId = (await w.db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id; }, 120_000);
beforeEach(async () => { await w.db.exec(`delete from fingence_workspace.payment_comments; delete from fingence_workspace.audit where action like 'comment.%'`); });
afterEach(() => { setAiCallSink(null); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
const BIG = 'bank:BANK-DEMO-0035', ORIGIN = 'http://localhost:3000', get = (query: string, who?: string, method = 'GET') => new Request(`${ORIGIN}/api/workspace/comments${query}`, { method, headers: { host: 'localhost:3000', origin: ORIGIN, ...(who ? { cookie: who } : {}) } });
type Body = { comments: Comment[]; latest: LatestComment[]; code?: string };
async function say(who: string | undefined, said: string, { item = BIG, run = w.march.run, normal = false, more = {} } = {}) { const r = await addComment(post('/api/workspace/comments', who, { run, item, said, normal, ...more }), w.deps); return { status: r.status, body: await r.json() as Body }; }
const list = async (who?: string, query = '?business=DEMO-001') => { const r = await listComments(get(query, who), w.deps); return { status: r.status, body: await r.json() as Body }; }, remove = async (who: string, id: string) => { const r = await removeComment(get(`?id=${id}`, who, 'DELETE'), w.deps); return { status: r.status, body: await r.json() as Body }; };
const headers = (cookie: string) => new Headers({ host: 'localhost:3000', cookie }), rentOf = async () => { const p = await savedPeriod(headers(w.finance), w.open.run, w.deps); if (!p.ok) throw Error(p.code); return itemOf(needsYou(p.index.context).find(r => r.reconciliation)!); };

describe('writing a comment', () => {
    it('everyone reads it, with who said it and which payment, and more than one person writes', async () => {
        const first = await say(w.finance, '  It is for the wedding in April.  '); expect(first.status).toBe(200); expect(first.body.comments[0]).toMatchObject({ said: 'It is for the wedding in April.', title: 'MYR 6,850.00 to Borneo Fresh Supplies, 18 March 2026', by: 'finance@example.invalid', mine: true, normal: false });
        await say(w.other, 'I asked them for the invoice.'); const seen = await list(w.other); expect(seen.body.comments.map(c => [c.by, c.mine])).toEqual([['other@example.invalid', true], ['finance@example.invalid', false]]); expect(new Set(seen.body.comments.map(c => c.record)).size).toBe(1);
    });
    it('stands beside the same payment in another run of it', async () => { await say(w.finance, 'Seen.'); const p = await savedPeriod(headers(w.other), w.open.run, w.deps); if (!p.ok) throw Error(p.code); expect((await list(w.other)).body.comments[0].record).toBe(recordNames(p.index.context).get(BIG)); });
    it('needs a session, this site, an open payment of that run, and words', async () => {
        expect((await say(undefined, 'Hello')).status).toBe(401); expect((await list()).status).toBe(401); const cross = new Request(`${ORIGIN}/api/workspace/comments`, { method: 'POST', headers: { host: 'localhost:3000', origin: 'https://evil.example', 'content-type': 'application/json', cookie: w.finance }, body: JSON.stringify({ run: w.march.run, item: BIG, said: 'Hello', normal: false }) }); expect((await addComment(cross, w.deps)).status).toBe(403);
        for (const item of ['bank:BANK-DEMO-0001', 'bank:made-up', 'books:nothing']) expect((await say(w.finance, 'Hello', { item })).status, item).toBe(404); expect((await say(w.finance, 'Hello', { run: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
        for (const said of ['', ' x ', 'y'.repeat(501)]) expect((await say(w.finance, said)).status).toBe(400); expect((await say(w.finance, 'Hello', { more: { title: 'made up' } })).status).toBe(400); expect((await list(w.finance)).body.comments).toEqual([]);
    });
    it('a second tap is not a second comment, and there is an end to them', async () => { await say(w.finance, 'Once.'); await say(w.finance, 'Once.'); expect((await list(w.finance)).body.comments).toHaveLength(1); await w.db.exec(`insert into fingence_workspace.payment_comments (organization_id, business, record, title, said) select organization_id, business, record, title, 'n' || g from fingence_workspace.payment_comments, generate_series(1, 49) g`); expect((await say(w.finance, 'One more.')).status).toBe(429); });
    it('is removed by its writer or an Admin, words and all', async () => { const { id } = (await say(w.finance, 'Secret words here')).body.comments[0]; expect((await remove(w.other, id)).status).toBe(403);
        await w.db.exec(`update fingence_workspace.members set active = false where email = 'finance@example.invalid'`); expect((await remove(w.other, id)).status).toBe(403); await w.db.exec(`update fingence_workspace.members set active = true`); expect((await remove(w.admin, id)).body.comments).toEqual([]); expect((await remove(w.finance, id)).status).toBe(404); const all = await w.db.query<{ t: string }>(`select string_agg(a::text, ' ') t from fingence_workspace.audit a where action like 'comment.%'`); expect(all.rows[0].t).toMatch(/comment\.added.*comment\.removed/s); expect(all.rows[0].t).not.toContain('Secret'); });
    it('the last ones are listed with the run they open', async () => { await say(w.finance, 'First.'); await say(w.other, 'Second.'); const r = await list(w.admin, ''); expect(r.body.latest.map(c => [c.said, c.run, c.business])).toEqual([['Second.', w.march.run, 'DEMO-001'], ['First.', w.march.run, 'DEMO-001']]); });
});

describe('"this is normal"', () => {
    it('is taken where bank and books agree, and refused where the books do not hold it', async () => { expect((await say(w.finance, 'Agreed with the supplier.', { normal: true })).status).toBe(200); const no = await say(w.finance, 'Wrongly flagged', { run: w.open.run, item: await rentOf(), normal: true }); expect([no.status, no.body.code]).toEqual([409, 'NOT_NORMAL']); expect((await say(w.finance, 'Wrongly flagged', { run: w.open.run, item: await rentOf() })).status).toBe(200); });
    it('anyone may ask again: the words stay, every reason stops counting, and who asked is named', async () => {
        await say(w.finance, 'Yearly order.', { normal: true }); await say(w.admin, 'I saw the contract.', { normal: true }); await say(w.finance, 'Just a remark.'); const all = (await list(w.other)).body.comments, again = async (who: string | undefined, id: unknown) => { const r = await askAgain(post('/api/workspace/comments', who, { id }), w.deps); return { status: r.status, body: await r.json() as Body }; };
        expect((await again(undefined, all[0].id)).status).toBe(401); expect((await again(w.other, 'x')).status).toBe(400); expect((await again(w.other, '00000000-0000-4000-8000-000000000000')).status).toBe(404); const now = await again(w.other, all.find(x => x.said === 'Yearly order.')!.id); expect(now.status).toBe(200);
        expect(now.body.comments.map(x => [x.said, x.normal, x.again?.by ?? null, x.again?.mine ?? null]).sort()).toEqual([['I saw the contract.', true, 'other@example.invalid', true], ['Just a remark.', false, null, null], ['Yearly order.', true, 'other@example.invalid', true]]);
        expect((await say(w.finance, 'The contract is in the drawer.', { normal: true })).body.comments.filter(x => x.normal && !x.again)).toHaveLength(1);
        // The same reason again, right after someone asked: it counts, and is no second tap.
        await again(w.other, now.body.comments[0].id); expect((await say(w.finance, 'The contract is in the drawer.', { normal: true })).body.comments.filter(x => x.normal && !x.again)).toHaveLength(1);
    });
    it('Fin answers without it, and knows who said so', async () => {
        vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'assistant'); vi.stubEnv('VERCEL', ''); for (const k of ['FINGENCE_AI_BUDGET_REST_URL', 'UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL']) vi.stubEnv(k, ''); setAiCallSink(async () => undefined); await say(w.other, 'Yearly rice order.', { normal: true });
        const usage = { input_tokens: 10, output_tokens: 10 }, c = scriptedClaude([{ usage, content: [{ type: 'tool_use', id: 't1', name: 'needs_you', input: {} }, { type: 'tool_use', id: 't2', name: 'team_answers', input: { about: 'Borneo Fresh Supplies' } }] }, { usage, content: [{ type: 'text', text: 'x' }] }] as never);
        const r = await agentAnswer(post('/api/ai/agent', w.finance, { version: AGENT_VERSION, run: w.march.run, processingId: w.march.processingId, name: 'Fin', tone: 'concise', page: '/', turns: [{ role: 'user', text: 'What should I check first?' }] }), { ...w.deps, client: c.client, sleep: async () => undefined }); await r.text().catch(() => ''); const seen = JSON.stringify(c.sent); expect(seen).toContain('Yearly rice order.'); expect(seen).toMatch(/A comment on MYR 6,850\.00/); expect(seen).toMatch(/\\"needYou\\"[^}]*\\"0\\"|needYou[^0-9]{1,40}0/);
    });
    it('reaches Fin also for an entry that only the books have, and for a payment without a payee, by the payment\'s own words', async () => {
        const p = await savedPeriod(headers(w.finance), w.march.run, w.deps); if (!p.ok) throw Error(p.code); const c = p.index.context, names = recordNames(c), entry = c.outputs.reconciliation!.rows.ledger[0], row = c.outputs.bankRows[0], nameless = { ...c, outputs: { ...c.outputs, bankRows: c.outputs.bankRows.map(r => r === row ? { ...r, counterparty: '' } : r) } };
        const about = (record: string, title: string): Comment => ({ id: title, record, title, said: 'It is the deposit.', normal: false, by: 'ben@example.invalid', mine: false, at: '2026-12-28T01:00:00Z', again: null });
        expect(knownFrom([], [], c, [about(names.get(`books:${entry.recordId}`)!, 'MYR 9.00 in the books')])!.answers).toMatchObject([{ about: 'MYR 9.00 in the books', answer: 'It is the deposit.', by: 'Ben' }]);
        expect(knownFrom([], [], nameless, [about(recordNames(nameless).get(`bank:${row.rowId}`)!, 'MYR 8.00, 1 March')])!.answers).toMatchObject([{ about: 'MYR 8.00, 1 March' }]);
    });
    it('Fin\'s review counts it no more, and one kept from before no longer holds', async () => {
        const p = await savedPeriod(headers(w.finance), w.march.run, w.deps); if (!p.ok) throw Error(p.code); const keptNow = async () => (await (await keptReply(new Request(`${ORIGIN}/`, { headers: { host: 'localhost:3000', cookie: w.finance } }), w.march.run, 'REVIEW', w.deps)).json()) as { kept: unknown; stale?: boolean };
        const facts: Fact[] = [], r = await runAgentTool(agentEnv(p, headers(w.finance), w.deps), { name: 'needs_you', arguments: {} }, facts); if (!r.ok) throw Error('no');
        await w.db.query(`insert into fingence_workspace.fin_findings (organization_id, processing_id, kind, content) values ($1, $2, 'REVIEW', $3) on conflict (organization_id, processing_id, kind) do update set content = excluded.content`, [organizationId, w.march.processingId, JSON.stringify(contentOf({ status: 'REVIEWED' }, [{ name: 'needs_you', arguments: {}, facts: r.facts }] as never, []))]);
        expect((await keptNow()).kept).not.toBeNull(); await say(w.other, 'Seen.'); expect((await keptNow()).kept).not.toBeNull();
        const { id } = (await say(w.other, 'Yearly order.', { normal: true })).body.comments[0]; expect(await keptNow()).toMatchObject({ kept: null, stale: true });
        await askAgain(post('/api/workspace/comments', w.finance, { id }), w.deps); expect((await keptNow()).kept).not.toBeNull(); await w.db.exec(`delete from fingence_workspace.fin_findings where kind = 'REVIEW'`);
    });
    it('reaches Fin by name, three to a payment, and nothing about a payment of another period', async () => {
        for (const said of ['One.', 'Two.', 'Three.', 'Four.']) await say(w.finance, said); await w.db.exec(`update fingence_workspace.payment_comments set created_at = created_at + (case said when 'One.' then 1 when 'Two.' then 2 when 'Three.' then 3 else 4 end) * interval '1 minute'`); await w.db.exec(`insert into fingence_workspace.payment_comments (organization_id, business, record, title, said) select organization_id, business, 'bank|2020-01-01|-1.00|payee:x|1', 'x of old', 'Old.' from fingence_workspace.payment_comments limit 1`);
        const p = await savedPeriod(headers(w.other), w.march.run, w.deps); if (!p.ok) throw Error(p.code); const known = await teamKnows(headers(w.other), w.deps, p.index.context); expect(known.instructions!.answers.map(a => a.answer)).toEqual(['Two.', 'Three.', 'Four.']); const c = p.index.context, names = recordNames(c), many = c.outputs.bankRows.slice(0, 12).flatMap(r => [1, 2, 3].map((n): Comment => ({ id: `${r.rowId} ${n}`, record: names.get(`bank:${r.rowId}`)!, title: 'x of y', said: `${n}`, normal: false, by: null, mine: false, at: `2026-12-28T0${n}:00:00Z`, again: null }))); expect(knownFrom([], [], c, many.slice(1))!.answers).toHaveLength(30); expect(known.instructions!.answers[0]).toMatchObject({ about: 'Borneo Fresh Supplies', by: 'Finance' });
    });
});

describe('the morning check', () => {
    it('does not raise what someone explained, also when it was said in another run', async () => {
        await w.db.exec(`delete from fingence_workspace.inboxes; insert into fingence_workspace.inboxes (organization_id, company) select id, 'DEMO-004' from fingence_workspace.organizations`); const papers = () => papersThrough('2026-12-25'), look = async () => { await w.db.exec('delete from fingence_workspace.fin_things; delete from fingence_workspace.fin_mornings'); expect(await lookAtMorning({ organizationId, member: null }, '2026-12-28', { ...w.deps, papers })).toEqual({ status: 'FOUND' }); return (await w.db.query<{ title: string; open: number }>(`select t.content->>'title' title, d.still_open open from fingence_workspace.fin_things t join fingence_workspace.fin_mornings d on d.id = t.morning_id order by t.place`)).rows; };
        const before = await look(); expect(before.map(b => b.title)).toContain('MYR 7,603.43 to Beras Demo Trading, 10 December 2026'); const [{ id }] = (await w.db.query<{ id: string }>(`select run_id::text id from fingence_workspace.fin_mornings`)).rows;
        expect((await say(w.finance, 'The yearly rice contract.', { run: id, item: 'bank:B-BAYU-202612-0018', normal: true })).status).toBe(200); const after = await look(); expect(after.map(a => a.title)).not.toContain('MYR 7,603.43 to Beras Demo Trading, 10 December 2026'); expect(after[0].open).toBe(before[0].open - 1); expect((await commentsFor({ organizationId }, 'DEMO-004', w.deps))[0].mine).toBe(false);
    });
    it('keeps the payment\'s own name on its card, the one a comment on it gets', async () => {
        await w.db.exec(`delete from fingence_workspace.inboxes; insert into fingence_workspace.inboxes (organization_id, company) select id, 'DEMO-004' from fingence_workspace.organizations; delete from fingence_workspace.fin_things; delete from fingence_workspace.fin_mornings`); await lookAtMorning({ organizationId, member: null }, '2026-12-28', { ...w.deps, papers: () => papersThrough('2026-12-25') });
        const cards = (await w.db.query<{ item: string; record: string; run: string; reason: boolean }>(`select t.content->>'item' item, t.content->>'record' record, (t.content->>'reason')::boolean reason, d.run_id::text run from fingence_workspace.fin_things t join fingence_workspace.fin_mornings d on d.id = t.morning_id where t.kind = 'OPEN' order by t.place`)).rows, [card] = cards, p = await savedPeriod(headers(w.finance), card.run, w.deps); if (!p.ok) throw Error(p.code);
        expect(cards.map(x => x.reason)).toEqual(cards.map(x => waitsForAReason(p.index.context, x.item.slice('bank:'.length)))); expect(new Set(cards.map(x => x.reason)).size).toBe(2);
        expect(card.record).toMatch(/^bank\|/); expect((await say(w.finance, 'Seen.', { run: card.run, item: card.item })).body.comments[0].record).toBe(card.record);
    });
});

describe('what is kept for the team', () => {
    const envNow = async () => { const p = await savedPeriod(headers(w.finance), w.march.run, w.deps); if (!p.ok) throw Error(p.code); const k = await teamKnows(headers(w.finance), w.deps, p.index.context); return agentEnv(p, headers(w.finance), w.deps, k.instructions, k.explained); }, look = async (env: AgentEnv) => { const facts: Fact[] = []; await runAgentTool(env, { name: 'needs_you', arguments: {} }, facts); const at = facts.length, r = await runAgentTool(env, { name: 'team_answers', arguments: { about: 'Borneo Fresh Supplies' } }, facts); if (!r.ok) throw Error('no'); return { word: facts[at] ?? r.facts[0], calls: [{ name: 'team_answers', arguments: { about: 'Borneo Fresh Supplies' }, facts: r.facts }] }; };
    it('stands when a teammate writes something else, and not when the words it passed on are gone', async () => {
        await say(w.finance, 'I asked for the invoice.'); const { word, calls } = await look(await envNow()), kept = contentOf({ status: 'CHECKED' }, calls as never, [word.id]); expect(JSON.stringify(word)).toContain('I asked for the invoice.'); const fresh = { ...kept, calls: kept.calls.map(c => ({ ...c })) };
        // The kept finding numbers its facts from its own first lookup.
        fresh.cited = ['F1']; expect(await recheck(await envNow(), fresh)).not.toBeNull(); await say(w.other, 'Seen, thanks.'); const still = await recheck(await envNow(), fresh); expect(JSON.stringify(still!.facts[0])).toContain('I asked for the invoice.');
        await remove(w.finance, (await list(w.finance)).body.comments.find(c => c.said === 'I asked for the invoice.')!.id); expect(await recheck(await envNow(), fresh)).toBeNull();
    });
    it('the month-end check leaves out what someone explained, and goes through it again when someone asks', async () => {
        const open = async () => { const env = await envNow(); return { left: notCovered(env.index, [], env.explained).left, run: (await checkMonthEnd(env, { client: scriptedClaude([]).client, sleep: async () => undefined })).status, shown: (endsAgain(env.index, { items: [{ item: BIG }] }, [], env.explained) as { items: unknown[]; left: number }) }; };
        const before = await open(); expect([before.left, before.shown.items.length, before.shown.left]).toEqual([1, 1, 0]); const { id } = (await say(w.other, 'Yearly order.', { normal: true })).body.comments[0]; const after = await open(); expect([after.left, after.run, after.shown.items.length, after.shown.left]).toEqual([0, 'NOTHING_OPEN', 0, 0]);
        await askAgain(post('/api/workspace/comments', w.finance, { id }), w.deps); expect((await open()).left).toBe(1);
    });
});

describe('the database', () => {
    it('is for the server alone, and takes the file twice', async () => {
        const [r] = (await w.db.query<{ open: boolean; rls: boolean }>(`select bool_or(has_table_privilege(x.r, 'fingence_workspace.payment_comments', 'select')) open, (select relrowsecurity and relforcerowsecurity from pg_class where oid = 'fingence_workspace.payment_comments'::regclass) rls from (values ('anon'), ('authenticated')) x(r)`)).rows; expect(r).toEqual({ open: false, rls: true });
        const f = (await w.db.query<{ other: boolean; server: boolean }>(`select has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute') other, has_function_privilege('service_role', oid, 'execute') server from pg_proc where proname like 'fingence_workspace%comment%' or proname = 'fingence_workspace_ask_again'`)).rows; expect(f).toHaveLength(6); for (const x of f) expect(x).toEqual({ other: false, server: true });
        await say(w.finance, 'Still here.'); await w.db.exec(readFileSync('supabase/sql/workspace-v22-comments.sql', 'utf8')); expect((await list(w.finance)).body.comments).toHaveLength(1);
    });
});
