import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { needsYou } from '../../lib/demo/attention';
import { processDocuments, type DocumentInput } from '../../lib/demo/pipeline';
import { interpretationsOf } from '../../lib/document-ingestion/ingest';
import { savedRunPayload } from '../../lib/history/saved-run';
import { memoryFiles } from '../../lib/server/files/store';
import { saveRun } from '../../lib/server/history/save';
import * as h from '../../lib/server/workspace/handlers';
import { newSecret, secretHash, type Store } from '../../lib/server/workspace/store';
import { rpcTransport, workspaceDatabase } from '../workspace/db';

/** A real workspace in a local database for tests of Claude's tasks: two Finance users and an Admin, and two saved runs of the first. */
export type SavedRun = { run: string; processingId: string };
const ORIGIN = 'http://localhost:3000', MARCH = ['demo-bank-statement-2026-03.csv', 'demo-general-ledger-2026-03.csv', 'demo-bank-history-2025-04-to-2026-03.csv'];
export const post = (path: string, cookie: string | undefined, body: unknown) => new Request(`${ORIGIN}${path}`, { method: 'POST', headers: { host: 'localhost:3000', origin: ORIGIN, 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const doc = (name: string, edit: (text: string) => string = t => t): DocumentInput => ({ name, bytes: new TextEncoder().encode(edit(readFileSync(join('public/demo', name), 'utf8'))), provenance: 'PUBLIC_SYNTHETIC_SAMPLE' });

export async function agentWorld() {
    const store: Store = { url: 'https://example-project.supabase.co', key: 'sb_secret_not_real' }, files = memoryFiles(), db: PGlite = await workspaceDatabase(), transport = rpcTransport(db), hdeps = { store, transport, attempts: async () => true };
    const redeem = async (code: string) => (await h.join(post('/api/workspace/join', undefined, { code, password: 'correct horse battery' }), hdeps)).headers.get('set-cookie')!.split(';')[0];
    const invite = async (by: string, email: string, role: string) => (await (await h.teamChange(post('/api/workspace/team', by, { action: 'invite', email, role }), hdeps)).json()).code as string;
    const code = newSecret();
    await db.query('select public.fingence_workspace_bootstrap($1, $2, $3)', ['SAIC', 'super@example.invalid', secretHash(code)]);
    const superadmin = await redeem(code), admin = await redeem(await invite(superadmin, 'admin@example.invalid', 'ADMIN'));
    const finance = await redeem(await invite(admin, 'finance@example.invalid', 'FINANCE')), other = await redeem(await invite(admin, 'other@example.invalid', 'FINANCE'));
    const organization = (await db.query<{ id: string }>('select id::text from fingence_workspace.organizations')).rows[0].id;
    const member = (await db.query<{ id: string }>(`select id::text from fingence_workspace.members where email = 'finance@example.invalid'`)).rows[0].id;
    const save = async (documents: DocumentInput[], at: string) => {
        const c = await processDocuments(documents), saved = await saveRun(organization, member, await savedRunPayload(c, documents, { interpretations: interpretationsOf(c.documents) }, at), documents, { store, transport, files });
        if ('error' in saved) throw Error(saved.error);
        return { run: saved.id, processingId: c.processingId, needYou: needsYou(c).length };
    };
    const march = await save(MARCH.map(n => doc(n)), '2026-12-17T03:00:00.000Z');
    // The same month with the rent missing from the books: one payment no rule can explain.
    const open = await save([doc(MARCH[0]), doc(MARCH[1], t => t.split('\n').filter(l => !/JALAN DEMO PROPERTIES/i.test(l)).join('\n')), doc(MARCH[2])], '2026-12-17T04:00:00.000Z');
    const id = ({ run, processingId }: SavedRun): SavedRun => ({ run, processingId });
    return { db, deps: { store, transport, files }, finance, other, admin, march: id(march), open: id(open), needYou: { march: march.needYou, open: open.needYou } };
}
