#!/usr/bin/env node
/**
 * Proves that a FinGence backup can be restored: it builds an empty database on this computer from the migrations, puts every
 * row back, and checks the documents. Nothing is sent anywhere and nothing is printed but counts.
 *
 *   node scripts/backup-verify.mjs .local/backups/fingence-backup-2026-12-19.ndjson
 *
 * A restored member has no password: someone above them makes each one a reset code (workspace v15).
 */
import { createHash } from 'node:crypto';
import { createReadStream, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { PGlite } from '@electric-sql/pglite';

const SQL = join(import.meta.dirname, '..', 'supabase', 'sql');
/** The migrations a new database needs, in their order (docs/product/RELEASE.md). */
export const migrations = () => ['ingestion-layer-v1.sql', 'processing-jobs-v1.sql', ...readdirSync(SQL).filter(f => /^workspace-v\d+/.test(f)).sort((a, b) => parseInt(a.slice(11)) - parseInt(b.slice(11)))];
const FORMAT = 'fingence-backup-v1', NO_PASSWORD = 'restored-without-a-password-needs-an-invitation';
/** As in lib/workspace/backup-format.ts. */
const TABLES = ['organizations', 'members', 'audit', 'preferences', 'assistant_settings', 'uat_results', 'ai_calls', 'saved_files', 'saved_runs', 'item_work', 'fin_findings', 'fin_told', 'fin_answers', 'inboxes', 'fin_mornings', 'fin_things', 'payment_comments'];
/** Tables added since the first backups, version by version (workspace v14, v17, v18, v20): a file from before them names none of that version's, and still restores. */
const LATER = [['item_work', 'fin_findings'], ['fin_told'], ['fin_answers'], ['inboxes', 'fin_mornings', 'fin_things'], ['payment_comments']];

/** `lines`: the file's lines, as an array or a stream, so a large file is never held at once. Resolves to the counts, or throws with the reason the file cannot be trusted. */
export async function verifyBackup(lines) {
    const db = new PGlite(), links = [], documents = new Set();
    let at = null, end = null, n = 0;
    try {
        for await (const text of lines) {
            n++;
            let line;
            try { line = JSON.parse(text); } catch { throw new Error(`Line ${n} is not readable.`); }
            if (n === 1) {
                if (line.backup !== FORMAT) throw new Error('This is not a FinGence backup.');
                at = line.at;
                await db.exec('create role anon; create role authenticated; create role service_role;');
                for (const file of migrations()) await db.exec(readFileSync(join(SQL, file), 'utf8'));
            } else if (end) throw new Error('There is more after the ending.');
            else if (line.end) end = line.end;
            else if (line.document) {
                if (createHash('sha256').update(Buffer.from(line.base64, 'base64')).digest('hex') !== line.document) throw new Error('A document in the file is not the one it was saved as.');
                documents.add(line.document);
            } else await insert(db, line, links);
        }
        if (!end) throw new Error('The file was cut short: it has no ending.');
        for (const added of LATER) if (added.every(t => !(t in end))) for (const t of added) end[t] = 0;
        if (Object.keys(end).sort().join() !== [...TABLES, 'documents'].sort().join()) throw new Error('Its ending does not name the tables of a backup.');
        for (const [id, by, ai, fin] of links) await db.query('update fingence_workspace.organizations set paused_by = $2, ai_changed_by = $3, fin_paused_by = $4 where id = $1', [id, by, ai, fin]);
        const counts = {};
        for (const table of TABLES) counts[table] = (await db.query(`select count(*)::int n from fingence_workspace.${table}`)).rows[0].n;
        counts.documents = documents.size;
        for (const [name, count] of Object.entries(counts)) if (count !== end[name]) throw new Error(`${name}: ${count} restored, ${end[name]} expected.`);
        const missing = (await db.query(`select distinct d->>'sha256' sha from fingence_workspace.saved_runs r cross join jsonb_array_elements(r.documents) d where r.files_kept`)).rows.filter(r => !documents.has(r.sha));
        if (missing.length) throw new Error(`${missing.length} documents of saved runs are missing from the file.`);
        return { at, counts };
    } finally { await db.close(); }
}
async function insert(db, { table, row }, links) {
    if (!TABLES.includes(table)) throw new Error('The file names a table that is not part of a backup.');
    const full = table === 'members' ? { ...row, password_hash: NO_PASSWORD } : table === 'ai_calls' ? { ...row, job_id: null } : { ...row };
    // Three links of an organization point at members, who come after it, so they are put in at the end.
    if (table === 'organizations') { links.push([row.id, row.paused_by ?? null, row.ai_changed_by ?? null, row.fin_paused_by ?? null]); delete full.paused_by; delete full.ai_changed_by; delete full.fin_paused_by; }
    const columns = Object.keys(full).map(c => `"${c.replaceAll('"', '')}"`).join(', ');
    await db.query(`insert into fingence_workspace.${table} (${columns}) overriding system value select ${columns} from jsonb_populate_record(null::fingence_workspace.${table}, $1::jsonb)`, [JSON.stringify(full)]);
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
    const [path] = process.argv.slice(2);
    if (!path) { console.error('Usage: node scripts/backup-verify.mjs <backup file>'); process.exit(2); }
    try {
        const { at, counts } = await verifyBackup(createInterface({ input: createReadStream(path), crlfDelay: Infinity }));
        console.log(`The backup of ${at} restores completely:`);
        for (const [name, n] of Object.entries(counts)) console.log(`  ${name}: ${n}`);
    } catch (error) { console.error(`Not a good backup. ${error.message}`); process.exit(1); }
}
