import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { CommentList } from '../../components/comments/comments';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { interpretationsOf } from '../../lib/document-ingestion/ingest';
import { savedRunPayload } from '../../lib/history/saved-run';
import { colleaguesSay } from '../../lib/inbox/colleagues';
import { papersThrough, plantedIn } from '../../lib/inbox/company';
import { saveRun } from '../../lib/server/history/save';
import { agentEnv, runAgentTool } from '../../lib/server/agent/tools';
import { savedPeriod } from '../../lib/server/agent/saved-period';
import { addComment, askAgain, commentsFor, listComments, removeComment } from '../../lib/server/workspace/comments';
import { knownFrom, teamKnows } from '../../lib/server/workspace/told';
import { explainedItems, readComments, recordNames, type Comment, type LatestComment } from '../../lib/workspace/comments';
import { withReasons, type InboxView } from '../../lib/workspace/inbox';
import { agentWorld, post } from '../agent/world';

/** The made-up colleagues beside real people: from the request to the real database and back. */
const NOW = Date.parse('2027-02-26T18:00:00+08:00'), DAY = '2027-02-26', ORIGIN = 'http://localhost:3000', stranger = plantedIn('2027-02').find(p => p.kind === 'STRANGER')!;
let w: Awaited<ReturnType<typeof agentWorld>>, run: string, org: string, deps: Awaited<ReturnType<typeof agentWorld>>['deps'] & { now: () => number };
beforeAll(async () => {
    w = await agentWorld(); deps = { ...w.deps, now: () => NOW }; org = (await w.db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id;
    const member = (await w.db.query<{ id: string }>(`select id::text from fingence_workspace.members where email = 'finance@example.invalid'`)).rows[0].id, docs = papersThrough(DAY).map((p): DocumentInput => ({ name: p.name, bytes: new TextEncoder().encode(p.text), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' })), c = await processDocuments(docs);
    const saved = await saveRun(org, member, await savedRunPayload(c, docs, { interpretations: interpretationsOf(c.documents) }, new Date(NOW).toISOString()), docs, w.deps); if ('error' in saved) throw Error(saved.error); run = saved.id;
}, 120_000);
beforeEach(async () => { await w.db.exec('delete from fingence_workspace.payment_comments'); });
type Body = { comments: Comment[]; latest: LatestComment[]; code?: string };
const get = (query: string, who?: string, method = 'GET') => new Request(`${ORIGIN}/api/workspace/comments${query}`, { method, headers: { host: 'localhost:3000', origin: ORIGIN, ...(who ? { cookie: who } : {}) } }), read = async (r: Response) => ({ status: r.status, body: await r.json() as Body });
const list = async (query = '?business=DEMO-004', who: string | undefined = w.other, d = deps) => read(await listComments(get(query, who), d)), made = (b: Body) => b.comments.filter(x => x.madeUp), on = (b: Body, bankId = stranger.bankId) => b.comments.filter(x => x.id.startsWith(`made-up:${bankId}:`));

describe('the made-up colleagues in the threads', () => {
    it('are read by everyone signed in, beside their own company only', async () => {
        const r = await list(); expect(r.status).toBe(200); expect(made(r.body)).toEqual(colleaguesSay(NOW)); expect(on(r.body)).toHaveLength(3); expect(made((await list('?business=DEMO-001')).body)).toEqual([]); expect((await read(await listComments(get('?business=DEMO-004'), deps))).status).toBe(401);
        expect(made((await list(undefined, undefined, { ...deps, now: () => Date.parse('2026-12-29T18:00:00+08:00') })).body)).toEqual([]);
    });
    it('are never stored, never among the last things the team said, and in nothing the database counts', async () => {
        await list(); await commentsFor({ organizationId: org }, 'DEMO-004', deps); expect((await w.db.query('select 1 from fingence_workspace.payment_comments')).rows).toEqual([]); expect((await list('')).body.latest).toEqual([]);
        expect(readComments([{ ...colleaguesSay(NOW)[0], madeUp: 'Accounts clerk' }])[0].madeUp).toBeUndefined();
    });
    it('leave the word to a person as soon as one has written about the payment, also in the answer to that person', async () => {
        const said = await read(await addComment(post('/api/workspace/comments', w.finance, { run, item: stranger.item, said: 'I found the invoice in the drawer.', normal: false }), deps)); expect(said.status).toBe(200); expect(made(said.body).length).toBeGreaterThan(10); const mine = said.body.comments.find(x => !x.madeUp)!; expect(mine.record).toBe(colleaguesSay(NOW).find(x => x.id.startsWith(`made-up:${stranger.bankId}:`))!.record);
        // Written before the last two of them spoke: those two never speak.
        await w.db.query(`update fingence_workspace.payment_comments set created_at = $1`, [new Date(Date.parse(colleaguesSay(NOW).find(x => x.id === `made-up:${stranger.bankId}:1`)!.at) + 60_000).toISOString()]); expect(on((await list()).body)).toHaveLength(1);
        const gone = await read(await removeComment(get(`?id=${mine.id}&business=DEMO-004`, w.finance, 'DELETE'), deps)); expect(gone.status).toBe(200); expect(gone.body.comments).toEqual(colleaguesSay(NOW));
    });
    it('cannot be removed or asked again, not even by an Admin, and the page offers neither', async () => {
        const one = colleaguesSay(NOW)[0]; expect((await read(await removeComment(get(`?id=${encodeURIComponent(one.id)}&business=DEMO-004`, w.admin, 'DELETE'), deps))).status).toBe(400); expect((await read(await askAgain(post('/api/workspace/comments', w.admin, { id: one.id }), deps))).status).toBe(400);
        const html = renderToStaticMarkup(createElement(CommentList, { all: true, list: [one], stays: null, name: 'Fin', admin: true, busy: false, onRemove: () => undefined, onAgain: () => undefined })); expect(html).not.toContain('<button'); expect(html.toLowerCase()).toContain('made up'); expect(html).toContain(one.madeUp);
    });
    it('settle nothing: every open item stays open, and every morning card stays', async () => {
        const p = await savedPeriod(new Headers({ host: 'localhost:3000', cookie: w.other }), run, deps); if (!p.ok) throw Error(p.code); const said = colleaguesSay(NOW); expect(explainedItems(p.index.context, said).size).toBe(0); expect(needsYou(p.index.context).some(r => r.bankRecordId === stranger.bankId)).toBe(true);
        const view = { mornings: [{ things: [{ id: 'a', kind: 'OPEN', settledOn: null, notUseful: false, content: { title: 'x', record: said[0].record, reason: true } }] }] } as unknown as InboxView; expect(withReasons(view, said)).toBe(view);
    });
    it('reach Fin with their mark, so its own sentence says that they are made up', async () => {
        const headers = new Headers({ host: 'localhost:3000', cookie: w.other }), p = await savedPeriod(headers, run, deps); if (!p.ok) throw Error(p.code); const known = await teamKnows(headers, deps, p.index.context), env = agentEnv(p, headers, deps, known.instructions, known.explained), ledger: never[] = [];
        const r = await runAgentTool(env, { name: 'team_answers', arguments: { about: stranger.payee } }, ledger); expect(r.ok && r.facts.length).toBe(3); expect(JSON.stringify(r)).toMatch(/Accounts clerk \(made up\)/); expect(JSON.stringify(r)).toMatch(/Kitchen manager \(made up\)/); expect(known.explained.size).toBe(0);
        // Nor is it called a teammate's word where Fin gives its source.
        expect(r.ok && r.facts.map(f => f.label)).toEqual(Array(3).fill('What a made-up colleague said'));
    });
    it('stand beside no payment of another company that happens to have the same ID, on the page or for Fin', async () => {
        const docs = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'].map((name): DocumentInput => ({ name, bytes: new TextEncoder().encode(readFileSync(join('public/demo', name), 'utf8').replace(/\bDEMO-001\b/g, 'DEMO-004')), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' })), c = await processDocuments(docs); expect(c.scope?.businessId).toBe('DEMO-004'); expect(needsYou(c).length).toBeGreaterThan(0);
        const said = colleaguesSay(Date.parse('2028-12-31T00:00:00Z')), records = new Set(recordNames(c).values()); expect(said.some(x => records.has(x.record))).toBe(false); expect(knownFrom([], [], c, said)).toBeNull();
    });
    it('take no room from what people said, however much they say', async () => {
        const p = await savedPeriod(new Headers({ host: 'localhost:3000', cookie: w.other }), run, deps); if (!p.ok) throw Error(p.code); const c = p.index.context, names = recordNames(c), made = colleaguesSay(NOW), records = [...new Set(made.map(x => x.record))].filter(r => [...names.values()].includes(r)), others = [...names].filter(([item, r]) => item.startsWith('bank:') && !records.includes(r)).slice(-26).map(([, r]) => r);
        const people = [records[0], ...others].map((record, i): Comment => ({ id: `real-${i}`, record, title: `t${i}`, said: `Said ${i}`, normal: false, by: 'ana@example.invalid', mine: false, at: '2027-02-25T01:00:00.000Z', again: null })), known = knownFrom([], [], c, [...people, ...made])!.answers.map(a => a.answer);
        for (const x of people) expect(known).toContain(x.said); const many = Array.from({ length: 9 }, () => made).flat().map((x, i) => ({ ...x, id: `${x.id}-${i}` })); expect(knownFrom([], [], c, many)!.answers.length).toBeLessThanOrEqual(20); for (const x of made.filter(x => x.record === records[0])) expect(known).toContain(x.said);
    });
});
