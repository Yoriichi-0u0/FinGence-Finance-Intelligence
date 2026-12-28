import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { NextRequest } from 'next/server';
import { needsYou } from '../../lib/demo/attention';
import { setAiCallSink } from '../../lib/ai-calls/index';
import { addDays, papersThrough, plantedIn, workingDay } from '../../lib/inbox/company';
import { latest, standing, type InboxView } from '../../lib/workspace/inbox';
import { monthEndGet } from '../../lib/server/agent/http';
import { savedPeriod } from '../../lib/server/agent/saved-period';
import { dailyMorning, LATEST_START_MS } from '../../lib/server/inbox/cron';
import { CLOSING_MS, LIFE_MS, lookAtMorning } from '../../lib/server/inbox/morning';
import { changeInbox, inbox, paper, type InboxDeps } from '../../lib/server/inbox/http';
import { changeFinPause, finWork } from '../../lib/server/workspace/fin-work';
import { listHistory } from '../../lib/server/workspace/history';
import { rpc } from '../../lib/server/workspace/store';
import { proxy } from '../../proxy';
import { agentWorld, post } from '../agent/world';
import { scriptedClaude, type Step } from '../agent/claude-script';

/** The inbox and the morning check, end to end against the real migrations. Only Claude's replies are scripted. */
let w: Awaited<ReturnType<typeof agentWorld>>;
beforeAll(async () => { w = await agentWorld(); }, 120_000);
beforeEach(async () => {
    vi.stubEnv('FINGENCE_CLAUDE_TASKS', 'assistant,review,month-end'); vi.stubEnv('VERCEL', '');
    setAiCallSink(async (call, caller, work) => { const r = await rpc('fingence_workspace_record_ai_call', { p_call: { ...call, ...caller, ...work } }, w.deps.store, w.deps.transport); if (!r.ok) throw Error(r.error); });
    await w.db.exec(`delete from fingence_workspace.fin_things; delete from fingence_workspace.fin_mornings; delete from fingence_workspace.inboxes; delete from fingence_workspace.ai_calls; delete from fingence_workspace.saved_runs where by_fin or business_id = 'DEMO-004';
        delete from fingence_workspace.fin_told; update fingence_workspace.organizations set fin_paused_at = null, fin_paused_by = null, processing_paused = false, ai_enabled = true`);
});
afterEach(() => { vi.unstubAllEnvs(); setAiCallSink(null); vi.restoreAllMocks(); });

const SECRET = 'a-long-secret-for-the-daily-call', usage = { input_tokens: 1000, output_tokens: 100 }, wrong: Step = { usage, content: [{ type: 'text', text: 'not an answer' }] };
/** Six in the morning in Malaysia on that day, which is still the evening before in UTC. */
const at = (day: string) => () => Date.parse(`${addDays(day, -1)}T22:05:00Z`);
const next = (day: string) => { let d = addDays(day, 1); while (workingDay(d) !== d) d = addDays(d, 1); return d; };
const get = (path: string, cookie?: string) => new Request(`http://localhost:3000${path}`, { headers: { host: 'localhost:3000', ...(cookie ? { cookie } : {}) } });
type More = Partial<InboxDeps> & { steps?: Parameters<typeof scriptedClaude>[0] };
const claude = (steps: Parameters<typeof scriptedClaude>[0] = [wrong, wrong, wrong]) => scriptedClaude(steps);
async function send(who: string | undefined, day: string, body: object, more: More = {}) { const c = claude(more.steps), r = await changeInbox(post('/api/workspace/inbox', who, body), { ...w.deps, now: at(day), client: c.client, sleep: async () => undefined, ...more }); return { status: r.status, body: await r.json() as InboxView & { code?: string }, sent: c.sent.length }; }
const look = (day: string, who = w.finance, more: More = {}) => send(who, day, { action: 'LOOK' }, more), turn = (on = true, who = w.admin) => send(who, '2027-01-04', { action: 'TURN', on });
async function daily(day: string, more: More & { secret?: string; auth?: string } = {}) { const c = claude(more.steps), r = await dailyMorning(new Request('http://localhost:3000/api/cron/morning', { headers: { authorization: more.auth ?? `Bearer ${SECRET}` } }), { ...w.deps, now: at(day), client: c.client, sleep: async () => undefined, secret: 'secret' in more ? more.secret : SECRET, ...(more.papers ? { papers: more.papers } : {}) }); return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() as { counts?: Record<string, number>; due?: number } : null, sent: c.sent.length }; }
const view = async (day: string, who = w.finance) => await (await inbox(get('/api/workspace/inbox', who), { ...w.deps, now: at(day) })).json() as InboxView;
const calls = async () => (await w.db.query<{ feature: string; by_itself: boolean; member_id: string | null; processing_id: string | null }>('select feature, by_itself, member_id, processing_id from fingence_workspace.ai_calls')).rows;
/** A morning after which nothing planted is left unsaid: every open record of that day counts as said. */
async function caughtUp(day: string) { await turn(); for (let d = day, n = 0; n < 4; n++) { const r = await daily(d); if (r.body?.counts?.QUIET) return d; d = next(d); } throw Error('never quiet'); }
const stranger = plantedIn('2027-02').find(p => p.kind === 'STRANGER')!, after = next(stranger.day);

describe('turning the inbox on', () => {
    it('is for an Admin, everyone sees it, and doing it twice changes nothing', async () => {
        expect((await view('2027-01-04')).inbox).toBe(null); expect((await turn(true, w.finance)).status).toBe(403);
        const first = await turn(); expect(first.body.inbox).toMatchObject({ company: 'DEMO-004', by: 'admin@example.invalid', mine: true }); expect((await turn()).body.inbox).toEqual(first.body.inbox); expect((await view('2027-01-04')).inbox).toMatchObject({ mine: false });
        await turn(false); expect((await view('2027-01-04')).inbox).toBe(null);
        expect((await w.db.query<{ action: string }>(`select action from fingence_workspace.audit where action like 'inbox.%' order by id`)).rows.map(r => r.action)).toEqual(['inbox.on', 'inbox.off']);
    });
    it('without it nothing is looked at, by the daily call or by a click', async () => { expect(await daily('2027-01-05')).toMatchObject({ status: 200, body: { due: 0 }, sent: 0 }); expect(await look('2027-01-05')).toMatchObject({ status: 409, body: { code: 'INBOX_OFF' } }); });
    it('nobody without a session, from another site, or with another body', async () => {
        expect((await inbox(get('/api/workspace/inbox'), w.deps)).status).toBe(401); expect((await send(undefined, '2027-01-04', { action: 'LOOK' })).status).toBe(401);
        const cross = new Request('http://localhost:3000/api/workspace/inbox', { method: 'POST', headers: { host: 'localhost:3000', origin: 'https://evil.example', 'content-type': 'application/json', cookie: w.admin }, body: '{"action":"TURN","on":true}' }); expect((await changeInbox(cross, w.deps)).status).toBe(403);
        for (const body of [{}, { action: 'TURN' }, { action: 'LOOK', day: '2027-01-01' }, { action: 'USEFUL', id: 'x', useful: true }]) expect((await send(w.admin, '2027-01-04', body)).status).toBe(400);
    });
});

describe('the daily call', () => {
    it('has its own secret, and without one there is no such address', async () => {
        await turn(); for (const secret of [undefined, '', 'short']) expect((await daily('2027-01-05', { secret })).status).toBe(404);
        for (const auth of ['', 'Bearer ', `Bearer ${SECRET}x`, SECRET]) expect((await daily('2027-01-05', { auth })).status).toBe(401); expect(await calls()).toEqual([]); expect((await view('2027-01-05')).mornings).toEqual([]);
    });
    it('passes the sign-in gate, which every other address behind it does not', () => {
        vi.stubEnv('FINGENCE_WORKSPACE', '1'); vi.stubEnv('FINGENCE_INGESTION_STORE', '1'); vi.stubEnv('SUPABASE_URL', 'https://example-project.supabase.co'); vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_not_real');
        expect(proxy(new NextRequest('http://localhost:3000/api/cron/morning')).status).toBe(200); expect(proxy(new NextRequest('http://localhost:3000/api/cron/evening')).status).toBe(401); expect(proxy(new NextRequest('http://localhost:3000/api/workspace/inbox')).status).toBe(401);
    });
    it('looks once a day, however often it is called', async () => { await turn(); const first = await daily(after); expect(first.body).toMatchObject({ due: 1, counts: { FOUND: 1 } }); expect(await daily(after)).toMatchObject({ body: { due: 0 }, sent: 0 }); expect(await look(after)).toMatchObject({ status: 200, sent: 0 }); expect((await view(after)).mornings).toHaveLength(1); });
    it('two at the same moment look once', async () => { await turn(); const both = await Promise.all([daily(after), look(after)]); expect(both.filter(r => r.sent > 0)).toHaveLength(1); expect((await view(after)).mornings).toHaveLength(1); });
});

describe('a morning', () => {
    it('without anything new makes no AI call, saves no run and says so', async () => {
        const quiet = await caughtUp('2027-02-01'), had = (await calls()).length, runs = (await w.db.query('select 1 from fingence_workspace.saved_runs where by_fin')).rows.length; let day = next(quiet);
        while (plantedIn('2027-02').some(p => p.day === workingDay(addDays(day, -1)))) day = next(day);
        const v = latest(await view(quiet)); expect(v.now).toMatchObject({ status: 'QUIET', things: [], run: null });
        const r = await daily(day); expect(r).toMatchObject({ body: { counts: { QUIET: 1 } }, sent: 0 }); expect(await calls()).toHaveLength(had); expect((await w.db.query('select 1 from fingence_workspace.saved_runs where by_fin')).rows).toHaveLength(runs);
    });
    it('looks at Friday\'s papers once, and what it said of them stands until Tuesday brings new ones', async () => {
        await turn(); const saturday = await daily('2027-02-06'); expect(saturday.body).toMatchObject({ counts: { FOUND: 1 } }); const had = (await calls()).length;
        for (const day of ['2027-02-07', '2027-02-08']) { expect(await daily(day)).toMatchObject({ body: { due: 0 }, sent: 0 }); expect((await look(day)).sent).toBe(0); const v = await view(day); expect(v.mornings).toHaveLength(1); expect(latest(v).now).toMatchObject({ day: '2027-02-06', through: '2027-02-05', status: 'FOUND' }); }
        expect(await calls()).toHaveLength(had); expect(latest(await view('2027-02-09')).now).toBe(null); expect((await daily('2027-02-09')).body).toMatchObject({ due: 1 });
    });
    it('that was cut off is not called at work for ever', async () => {
        await turn(); const org = (await w.db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id; await rpc('fingence_workspace_begin_morning', { p_org: org, p_member: null, p_day: after, p_through: stranger.day, p_business: 'DEMO-004' }, w.deps.store, w.deps.transport);
        expect((await view(after)).mornings[0]).toMatchObject({ status: 'RUNNING' }); expect(await look(after)).toMatchObject({ status: 409, body: { code: 'BUSY' } });
        await w.db.exec(`update fingence_workspace.fin_mornings set started_at = started_at - interval '11 minutes'`); expect((await view(after)).mornings[0]).toMatchObject({ status: 'FAILED', reason: 'CUT_OFF' }); expect((await look(after)).body.mornings[0]).toMatchObject({ status: 'FOUND' });
    });
    it('whose result could not be written down at once tries again, and pays the model only once', async () => {
        await turn(); let failed = 0; const shaky: typeof fetch = async (url, init) => String(url).endsWith('finish_morning') && failed++ < 2 ? new Response('', { status: 503 }) : w.deps.transport(url, init);
        const c = claude(), r = await dailyMorning(new Request('http://localhost:3000/api/cron/morning', { headers: { authorization: `Bearer ${SECRET}` } }), { ...w.deps, transport: shaky, now: at(after), client: c.client, sleep: async () => undefined, secret: SECRET }); expect(r.status).toBe(200); expect(failed).toBe(3); expect((await view(after)).mornings[0]).toMatchObject({ status: 'FOUND' }); expect(await daily(after)).toMatchObject({ sent: 0, body: { due: 0 } });
    });
    it('says at most three things, and the record it is about, what to do and the period behind it are there without any AI', async () => {
        await turn(); vi.stubEnv('FINGENCE_CLAUDE_TASKS', ''); const r = await daily(after); expect(r).toMatchObject({ body: { counts: { FOUND: 1 } }, sent: 0 });
        const m = (await view(after)).mornings[0]; expect(m.things.length).toBeLessThanOrEqual(3); const t = m.things.find(x => x.content.item === `bank:${stranger.bankId}`)!;
        expect(t.content).toMatchObject({ title: expect.stringContaining(stranger.payee), sentences: [], by: null, end: { kind: expect.stringMatching(/ASK|COMPARE/) } }); expect(m).toMatchObject({ byItself: true, by: null, through: stranger.day, run: expect.any(String), papers: papersThrough(stranger.day).map(p => p.name) });
        const period = await savedPeriod(new Headers({ host: 'localhost:3000', cookie: w.other }), m.run!, w.deps); expect(period.ok && needsYou(period.index.context).some(n => n.bankRecordId === stranger.bankId)).toBe(true);
    });
    it('says nothing twice, also when it was turned off and on again', async () => {
        await turn(); const seen: string[] = []; for (let d = '2027-02-01', n = 0; n < 12; d = next(d), n++) { await daily(d); if (n === 6) { await turn(false); await turn(); } }
        for (const m of (await view('2027-03-01')).mornings) seen.push(...m.things.map(t => t.content.title)); expect(seen.length).toBeGreaterThan(3); expect(new Set(seen).size).toBe(seen.length);
    });
    it('that missed some days catches up with what came in between', async () => { const quiet = await caughtUp('2027-02-01'); let late = quiet; while (late <= stranger.day) late = next(late); for (let i = 0; i < 2; i++) late = next(late); const all: string[] = []; for (let i = 0; i < 2; i++, late = next(late)) { await daily(late); all.push(...(await view(late)).mornings[0].things.map(t => t.content.item!)); } expect(all).toContain(`bank:${stranger.bankId}`); });
    it('notices when the books caught up', async () => {
        const late = [...plantedIn('2027-01'), ...plantedIn('2027-02'), ...plantedIn('2027-03'), ...plantedIn('2027-04')].filter(p => p.kind === 'BOOKED_LATE'); let settled = 0;
        for (const p of late) { await w.db.exec('delete from fingence_workspace.fin_things; delete from fingence_workspace.fin_mornings'); await turn(); await daily(next(p.day)); const item = `bank:${p.bankId}`, of = async (d: string) => (await view(d)).mornings.flatMap(m => m.things).find(t => t.content.item === item); if (!await of(next(p.day))) continue; await daily(next(p.booked!)); const t = await of(next(p.booked!)); if (t?.settledOn) { settled++; expect(t.settledOn).toBe(next(p.booked!)); } }
        expect(settled).toBeGreaterThan(0);
    });
    it('that breaks off says so, saves nothing, and can be tried again the same day', async () => {
        await turn(); vi.spyOn(console, 'error').mockImplementation(() => undefined);
        expect(await daily(after, { papers: () => { throw Error('gone'); } }).catch(() => 'threw')).not.toBe('threw');
        expect((await daily(after, { papers: () => [{ name: 'x.csv', text: 'nothing here\n' }] })).status).toBe(500); expect((await view(after)).mornings[0]).toMatchObject({ status: 'FAILED', reason: 'PAPERS_SET_ASIDE', things: [] }); expect(latest(await view(after)).now).toBe(null);
        expect((await daily(after)).body).toMatchObject({ counts: { FOUND: 1 } });
    });
});

describe('what the AI is asked', () => {
    it('only about the new records, as work that began by itself, and it is on the list of what Fin did', async () => {
        await turn(); const r = await daily(after); expect(r.sent).toBeGreaterThan(0); const rows = await calls(); expect(rows).toHaveLength(r.sent); expect(rows[0]).toMatchObject({ feature: 'fin-morning', by_itself: true, member_id: null, processing_id: expect.any(String) });
        const list = await (await finWork(get('/api/workspace/fin', w.finance), w.deps)).json() as { works: object[] }; expect(list.works).toMatchObject([{ feature: 'fin-morning', byItself: true, by: null, mine: false, business: 'Bayu Demo Catering (Synthetic)' }]);
    });
    it('nothing when AI is off: what code found is still said', async () => { await turn(); await w.db.exec('update fingence_workspace.organizations set ai_enabled = false'); expect(await daily(after)).toMatchObject({ sent: 0, body: { counts: { FOUND: 1 } } }); });
    it('with pause on nothing begins by itself, and a click still works', async () => {
        await turn(); await changeFinPause(post('/api/workspace/fin', w.other, { paused: true }), w.deps); expect(await daily(after)).toMatchObject({ sent: 0, body: { due: 0 } }); expect((await view(after)).mornings).toEqual([]);
        const r = await look(after); expect(r).toMatchObject({ status: 200 }); expect(r.sent).toBeGreaterThan(0); expect(r.body.mornings[0]).toMatchObject({ status: 'FOUND', byItself: false, mine: true }); expect((await calls()).every(c => c.by_itself === false)).toBe(true);
    });
    it('a pause in the middle stops the next call, and what code found is still said', async () => {
        await turn(); const r = await daily(after, { steps: [async () => { await changeFinPause(post('/api/workspace/fin', w.other, { paused: true }), w.deps); return { usage, content: [{ type: 'tool_use', id: 'c1', name: 'needs_you', input: {} }] }; }, wrong, wrong] });
        expect(r).toMatchObject({ sent: 1, body: { counts: { FOUND: 1 } } }); expect((await view(after)).mornings[0].things.every(t => t.content.sentences.length === 0 && t.content.end)).toBe(true);
    });
    it('processing that an Admin paused stops both', async () => { await turn(); await w.db.exec('update fingence_workspace.organizations set processing_paused = true'); expect((await daily(after)).body).toMatchObject({ due: 0 }); expect(await look(after)).toMatchObject({ status: 423, body: { code: 'PROCESSING_PAUSED' } }); });
    it('what passed its checks stands on the card, and whoever opens the period finds it done and pays nothing', async () => {
        await turn(); for (let d = '2027-02-01'; d < after; d = next(d)) await daily(d);
        await w.db.exec('delete from fingence_workspace.ai_calls'); let topic = '';
        const r = await daily(after, { steps: [
            sent => { const topics = (JSON.parse(String(sent.body.messages[0].content)) as { topics: string[] }).topics; expect(topics).toHaveLength(1); topic = topics[0]; return { usage, content: [{ type: 'tool_use', id: 'c1', name: 'needs_you', input: {} }] }; },
            { usage, content: [{ type: 'tool_use', id: 'c2', name: 'cash_summary', input: {} }] },
            sent => {
                const n = +topic.slice('item '.length), facts = [...JSON.stringify(sent.body.messages).matchAll(/\\*"id\\*":\\*"(F\d+)\\*",\\*"label\\*":\\*"([^"\\]+)/g)], id = (label: string) => facts.find(f => f[2].startsWith(label))![1], own = id(`Needs a person #${n}`), cash = facts.at(-1)![1];
                return { usage, content: [{ type: 'text', text: JSON.stringify({ kind: 'ANSWER', parts: [{ about: topic, sentences: [{ text: `{${own}.amount} is open, and net cash movement was {${cash}.net}.`, cites: [own, cash] }] }], links: [], nextStep: null }) }] };
            },
        ] });
        expect(r).toMatchObject({ sent: 3, body: { counts: { FOUND: 1 } } }); const m = (await view(after)).mornings[0]; expect(m.things).toMatchObject([{ content: { item: `bank:${stranger.bankId}`, by: expect.stringContaining('Claude') } }]); expect(m.things[0].content.sentences).toHaveLength(1);
        const kept = await (await monthEndGet(get(`/api/ai/agent/month-end?run=${m.run}`, w.other), w.deps)).json() as { kept: { by: string | null; reply: { items: { item: string }[] } } | null }; expect(kept.kept).toMatchObject({ by: null, reply: { items: [{ item: `bank:${stranger.bankId}` }] } });
    });
});

describe('what the team told Fin', () => {
    it('is looked for every morning without a model, and says who asked', async () => {
        const quiet = await caughtUp('2027-02-01'); await w.db.exec('delete from fingence_workspace.ai_calls'); await rpc('fingence_workspace_tell', { p_token_hash: (await w.db.query<{ t: string }>(`select token_hash t from fingence_workspace.sessions s join fingence_workspace.members m on m.id = s.member_id where m.email = 'other@example.invalid' and s.ended_at is null limit 1`)).rows[0].t, p_kind: 'RULE', p_said: 'Tell me about payments over 100', p_rule: { kind: 'PAYMENT', who: { by: 'ANYONE' }, direction: 'OUT', side: 'ABOVE', amount: '100.00' } }, w.deps.store, w.deps.transport);
        let day = next(quiet), found: InboxView['mornings'][number] | undefined; for (let i = 0; i < 4 && !found?.things.some(t => t.kind === 'WATCH'); i++, day = next(day)) { await daily(day); found = (await view(day)).mornings[0]; }
        expect(found!.things.find(t => t.kind === 'WATCH')!.content).toMatchObject({ title: 'Any payment is above MYR 100.00', asked: { said: 'Tell me about payments over 100', by: 'other@example.invalid' }, end: null, by: null }); expect(JSON.stringify((await w.db.query('select content from fingence_workspace.fin_things')).rows)).not.toMatch(/Tell me about|other@example/);
        // The sentence is kept in one place, so taking it back takes it from every card too.
        await w.db.exec('delete from fingence_workspace.fin_told'); expect((await view(day)).mornings.flatMap(m => m.things).find(t => t.kind === 'WATCH')!.content).toMatchObject({ title: 'Any payment is above MYR 100.00', asked: null }); if (found!.things.every(t => t.kind === 'WATCH')) expect(await calls()).toEqual([]);
    });
});

describe('what the team does with it', () => {
    it('anyone may say that something was of no use, and take that back; it is then not among what stands', async () => {
        await turn(); await daily(after); const v = await view(after), id = v.mornings[0].things[0].id, count = standing(v.mornings[0]).length;
        const said = await send(w.other, after, { action: 'USEFUL', id, useful: false }); expect(said.body.mornings[0].things.find(t => t.id === id)!.notUseful).toBe(true); expect(standing(said.body.mornings[0])).toHaveLength(count - 1);
        expect((await send(w.finance, after, { action: 'USEFUL', id, useful: true })).body.mornings[0].things.find(t => t.id === id)!.notUseful).toBe(false); expect((await send(w.finance, after, { action: 'USEFUL', id: '00000000-0000-4000-8000-000000000000', useful: true })).status).toBe(404);
    });
    it('its run belongs to nobody: History says Fin, and when an Admin deletes it the card stays without a link', async () => {
        await turn(); await daily(after); const history = await (await listHistory(get('/api/workspace/history?scope=all', w.finance), w.deps)).json() as { runs: { id: string; byFin: boolean; mine: boolean; by: string | null }[] }, run = (await view(after)).mornings[0].run!;
        expect(history.runs.find(r => r.id === run)).toMatchObject({ byFin: true, mine: false, by: null }); expect(history.runs.filter(r => r.byFin)).toHaveLength(1);
        await w.db.query('delete from fingence_workspace.saved_runs where id = $1', [run]); expect((await view(after)).mornings[0]).toMatchObject({ run: null, status: 'FOUND' });
    });
    it('a paper can be read by a member, of a day the inbox has reached, and no other', async () => {
        await turn(); await daily(after); const name = papersThrough(stranger.day)[0].name, ask = (through: string, n: string, who?: string) => paper(get(`/api/workspace/inbox/paper?through=${through}&name=${encodeURIComponent(n)}`, who), { ...w.deps, now: at(after) });
        const r = await ask(stranger.day, name, w.other); expect(r.status).toBe(200); expect(await r.text()).toBe(papersThrough(stranger.day)[0].text); expect((await ask(stranger.day, name)).status).toBe(401);
        for (const [t, n] of [['2027-09-01', papersThrough('2027-09-01')[0].name], [stranger.day, 'other.csv'], ['nonsense', name], ['', '']]) expect((await ask(t, n, w.other)).status).toBe(404);
    });
});

describe('when something goes wrong', () => {
    it('a check has time to finish at its slowest, and the model gets only what is left', async () => {
        const life = (route: string) => Number(/maxDuration = (\d+)/.exec(readFileSync(route, 'utf8'))![1]) * 1_000; for (const route of ['app/api/cron/morning/route.ts', 'app/api/workspace/inbox/route.ts']) expect(life(route)).toBe(LIFE_MS);
        // 15 seconds for a call to the database and 30 for a file: to begin, to plan, three files, to save the run. Then closing.
        expect(LATEST_START_MS + 15_000 + 15_000 + 3 * 30_000 + 15_000 + CLOSING_MS - 15_000).toBeLessThanOrEqual(LIFE_MS);
        await turn(); const c = claude(), org = (await w.db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id;
        expect(await lookAtMorning({ organizationId: org, member: null }, after, { ...w.deps, client: c.client, sleep: async () => undefined, until: Date.now() + CLOSING_MS + 5_000 })).toEqual({ status: 'FOUND' }); expect(c.sent).toEqual([]); expect((await view(after)).mornings[0].things.every(t => t.content.end)).toBe(true);
    });
    const answers = (fn: string, reply: () => Response): typeof fetch => async (url, init) => String(url).endsWith(fn) ? reply() : w.deps.transport(url, init);
    const daemon = async (transport: typeof fetch) => { const c = claude(); return (await dailyMorning(new Request('http://localhost:3000/api/cron/morning', { headers: { authorization: `Bearer ${SECRET}` } }), { ...w.deps, transport, now: at(after), client: c.client, sleep: async () => undefined, secret: SECRET })).status; };
    it('stored rows this version cannot read are a refusal, never a crash', async () => {
        await turn(); const transport = answers('workspace_inbox', () => Response.json({ inbox: null, mornings: [{ id: 1 }] })), d = { ...w.deps, transport, now: at(after) }; vi.spyOn(console, 'error').mockImplementation(() => undefined);
        for (const r of [await inbox(get('/api/workspace/inbox', w.finance), d), await paper(get(`/api/workspace/inbox/paper?through=${stranger.day}&name=x`, w.finance), d)]) { expect(r.status).toBe(503); expect(await r.json()).toEqual({ code: 'WORKSPACE_UNAVAILABLE' }); }
    });
    it('an inbox turned off, or papers a teammate took, a moment earlier are no failure of the daily call; a morning left out is', async () => {
        await turn(); for (const error of ['INBOX_OFF', 'NOT_YOURS', 'ALREADY_LOOKED', 'BUSY']) expect(await daemon(answers('begin_morning', () => Response.json({ error })))).toBe(200); expect(await daemon(answers('begin_morning', () => Response.json({ error: 'UNKNOWN_ORGANIZATION' })))).toBe(500);
    });
    it('a person is told what is true: not that the database is down when a teammate was quicker or their access ended', async () => {
        await turn(); expect((await look(after, w.finance, { transport: answers('begin_morning', () => Response.json({ error: 'MEMBER_MISMATCH' })) })).body).toEqual({ code: 'FORBIDDEN' });
        const r = await look(after, w.finance, { transport: answers('finish_morning', () => Response.json({ error: 'NOT_YOURS' })) }); expect(r.status).toBe(200); expect(r.body.inbox).not.toBe(null);
    });
    it('what was paid for is never thrown away for a fault on the way: the run and the model\'s work are kept', async () => {
        await turn(); vi.spyOn(console, 'error').mockImplementation(() => undefined); const r = await daily(after, { steps: [() => { throw Error('broken on the way'); }] }); expect(r.body).toMatchObject({ counts: { FOUND: 1 } }); expect((await w.db.query('select 1 from fingence_workspace.saved_runs where by_fin')).rows).toHaveLength(1);
        const m = (await view(after)).mornings[0]; expect(m.things.length).toBeGreaterThan(0); expect(m.things.every(t => t.content.end)).toBe(true);
    });
    it('a morning whose every find was said already, a moment earlier, says nothing new and not "0 new things"', async () => {
        await turn(); await daily(after); const said = (await w.db.query<{ key: string }>('select key from fingence_workspace.fin_things')).rows.map(r => r.key), org = (await w.db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id, day = next(after);
        const b = await rpc<{ id: string; startedAt: string }>('fingence_workspace_begin_morning', { p_org: org, p_member: null, p_day: day, p_through: after, p_business: 'DEMO-004' }, w.deps.store, w.deps.transport); if (!b.ok) throw Error(b.error);
        const things = said.map(key => ({ kind: 'OPEN', key, day: stranger.day, content: { title: 'x', sentences: [], by: null, end: null, item: null, told: null } })); await rpc('fingence_workspace_finish_morning', { p_id: b.value.id, p_started: b.value.startedAt, p_result: { status: 'FOUND', papers: [], stillOpen: 1, things } }, w.deps.store, w.deps.transport);
        const v = await view(day); expect(v.mornings[0]).toMatchObject({ status: 'QUIET', things: [] }); expect(v.mornings[1].things).toHaveLength(said.length);
    });
    it('a card too long to keep loses its sentences, and the others and the morning stand', async () => {
        await turn(); const org = (await w.db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id, b = await rpc<{ id: string; startedAt: string }>('fingence_workspace_begin_morning', { p_org: org, p_member: null, p_day: after, p_through: stranger.day, p_business: 'DEMO-004' }, w.deps.store, w.deps.transport); if (!b.ok) throw Error(b.error);
        const long = Array.from({ length: 4000 }, (_, i) => `word${i * 7919 % 100003}`).join(' '), card = (n: number, text: string) => ({ kind: 'OPEN', key: `open:DEMO-004:bank:y${n}`, day: stranger.day, content: { title: `Card ${n}`, sentences: [[{ text }]], by: 'Claude Opus 5.5', end: { kind: 'ASK', text: 'The invoice.' }, item: null, told: null } });
        expect(await rpc('fingence_workspace_finish_morning', { p_id: b.value.id, p_started: b.value.startedAt, p_result: { status: 'FOUND', papers: [], things: [card(1, long), card(2, 'Short.')] } }, w.deps.store, w.deps.transport)).toMatchObject({ ok: true });
        expect((await view(after)).mornings[0].things.map(t => t.content)).toMatchObject([{ title: 'Card 1', sentences: [], by: null, end: { text: 'The invoice.' } }, { title: 'Card 2', sentences: [[{ text: 'Short.' }]], by: 'Claude Opus 5.5' }]);
    });
    it('more than three things sent at once are cut to three by the database too, and counted', async () => {
        await turn(); const org = (await w.db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id, b = await rpc<{ id: string; startedAt: string }>('fingence_workspace_begin_morning', { p_org: org, p_member: null, p_day: after, p_through: stranger.day, p_business: 'DEMO-004' }, w.deps.store, w.deps.transport); if (!b.ok) throw Error(b.error);
        const content = { title: 'x', sentences: [], by: null, end: null, item: null, told: null }, things = [1, 2, 3, 4, 5].map(n => ({ kind: 'OPEN', key: `open:DEMO-004:bank:x${n}`, day: stranger.day, content }));
        expect(await rpc('fingence_workspace_finish_morning', { p_id: b.value.id, p_started: b.value.startedAt, p_result: { status: 'FOUND', papers: [], more: 1, things } }, w.deps.store, w.deps.transport)).toMatchObject({ ok: true }); const m = (await view(after)).mornings[0]; expect(m.things).toHaveLength(3); expect(m.more).toBe(3);
    });
});

describe('the database', () => {
    it('lets only the service role call the new functions, and nobody read the tables', async () => {
        for (const fn of ['fin_may(uuid)', 'inbox(text)', 'set_inbox(text, boolean, text)', 'mornings_due(date)', 'begin_morning(uuid, uuid, date, date, text)', 'finish_morning(uuid, timestamptz, jsonb)', 'thing_useful(text, uuid, boolean)', 'plan_save(uuid, uuid, jsonb)', 'save_run(uuid, uuid, jsonb)', 'save_finding(uuid, uuid, text, text, jsonb, timestamptz)'])
            expect((await w.db.query(`select has_function_privilege('anon', 'public.fingence_workspace_${fn}', 'execute') a, has_function_privilege('authenticated', 'public.fingence_workspace_${fn}', 'execute') p, has_function_privilege('service_role', 'public.fingence_workspace_${fn}', 'execute') s`)).rows[0]).toEqual({ a: false, p: false, s: true });
        for (const t of ['inboxes', 'fin_mornings', 'fin_things']) expect((await w.db.query(`select relrowsecurity r, relforcerowsecurity f, has_table_privilege('authenticated', oid, 'select') p from pg_class where oid = 'fingence_workspace.${t}'::regclass`)).rows[0]).toEqual({ r: true, f: true, p: false });
    });
    it('a morning that was given up and taken again is not written over by the first', async () => {
        await turn(); const org = (await w.db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id, begin = () => rpc<{ id: string; startedAt: string }>('fingence_workspace_begin_morning', { p_org: org, p_member: null, p_day: after, p_through: stranger.day, p_business: 'DEMO-004' }, w.deps.store, w.deps.transport), end = (b: { id: string; startedAt: string }) => rpc('fingence_workspace_finish_morning', { p_id: b.id, p_started: b.startedAt, p_result: { status: 'QUIET', papers: [] } }, w.deps.store, w.deps.transport);
        const first = await begin(); expect(await begin()).toEqual({ ok: false, error: 'BUSY' }); await w.db.exec(`update fingence_workspace.fin_mornings set started_at = started_at - interval '11 minutes'`); await new Promise(r => setTimeout(r, 5)); const second = await begin(); if (!first.ok || !second.ok) throw Error('not begun');
        expect(await end(first.value)).toEqual({ ok: false, error: 'NOT_YOURS' }); expect((await end(second.value)).ok).toBe(true); expect(await begin()).toEqual({ ok: false, error: 'ALREADY_LOOKED' });
    });
});
