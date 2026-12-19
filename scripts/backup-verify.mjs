#!/usr/bin/env node
/**
 * Proves that a FinGence backup can be restored: it builds an empty database on this computer from the migrations, puts every
 * row back, and checks the documents. Nothing is sent anywhere and nothing is printed but counts.
 *
 *   node scripts/backup-verify.mjs .local/backups/fingence-backup-2026-12-19.ndjson
 *
 * A restored member has no password: an Admin or the owner gives each one a new invitation.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

const SQL = join(import.meta.dirname, '..', 'supabase', 'sql');
/** The migrations a new database needs, in their order (docs/product/RELEASE.md). */
export const migrations = () => ['ingestion-layer-v1.sql', 'processing-jobs-v1.sql', ...readdirSync(SQL).filter(f => /^workspace-v\d+/.test(f)).sort((a, b) => parseInt(a.slice(11)) - parseInt(b.slice(11)))];
const FORMAT = 'fingence-backup-v1', NO_PASSWORD = 'restored-without-a-password-needs-an-invitation';

/** Resolves to the counts, or throws with the reason the file cannot be trusted. */
export async function verifyBackup(text) {
    const lines = text.trimEnd().split('\n').map((line, n) => { try { return JSON.parse(line); } catch { throw new Error(`Line ${n + 1} is not readable.`); } });
    if (lines[0]?.backup !== FORMAT) throw new Error('This is not a FinGence backup.');
    const end = lines.at(-1)?.end;
    if (!end) throw new Error('The file was cut short: it has no ending.');
    const db = new PGlite(), tables = {};
    try {
        await db.exec('create role anon; create role authenticated; create role service_role;');
        for (const file of migrations()) await db.exec(readFileSync(join(SQL, file), 'utf8'));
        for (const { table, row } of lines.filter(l => l.table)) {
            if (!/^[a-z_]+$/.test(table)) throw new Error('The file names a table that cannot exist.');
            const full = table === 'members' ? { ...row, password_hash: NO_PASSWORD } : table === 'ai_calls' ? { ...row, job_id: null } : row;
            // Two links point at rows that come later or are not part of a backup, so they are left out of the first pass.
            const { paused_by, ai_changed_by, ...plain } = full, value = JSON.stringify(table === 'organizations' ? plain : full), columns = Object.keys(table === 'organizations' ? plain : full).map(c => `"${c.replaceAll('"', '')}"`).join(', ');
            await db.query(`insert into fingence_workspace.${table} (${columns}) overriding system value select ${columns} from jsonb_populate_record(null::fingence_workspace.${table}, $1::jsonb)`, [value]);
            if (table === 'organizations') tables.links = [...(tables.links ?? []), [row.id, paused_by ?? null, ai_changed_by ?? null]];
        }
        for (const [id, by, ai] of tables.links ?? []) await db.query('update fingence_workspace.organizations set paused_by = $2, ai_changed_by = $3 where id = $1', [id, by, ai]);
        const counts = {};
        for (const table of Object.keys(end).filter(t => t !== 'documents')) counts[table] = (await db.query(`select count(*)::int n from fingence_workspace.${table}`)).rows[0].n;
        const documents = new Set();
        for (const l of lines.filter(x => x.document)) {
            if (createHash('sha256').update(Buffer.from(l.base64, 'base64')).digest('hex') !== l.document) throw new Error('A document in the file is not the one it was saved as.');
            documents.add(l.document);
        }
        counts.documents = documents.size;
        for (const [name, n] of Object.entries(end)) if (counts[name] !== n) throw new Error(`${name}: ${counts[name]} restored, ${n} expected.`);
        const missing = (await db.query(`select distinct d->>'sha256' sha from fingence_workspace.saved_runs r cross join jsonb_array_elements(r.documents) d where r.files_kept`)).rows.filter(r => !documents.has(r.sha));
        if (missing.length) throw new Error(`${missing.length} documents of saved runs are missing from the file.`);
        return { at: lines[0].at, counts };
    } finally { await db.close(); }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
    const [path] = process.argv.slice(2);
    if (!path) { console.error('Usage: node scripts/backup-verify.mjs <backup file>'); process.exit(2); }
    try {
        const { at, counts } = await verifyBackup(readFileSync(path, 'utf8'));
        console.log(`The backup of ${at} restores completely:`);
        for (const [name, n] of Object.entries(counts)) console.log(`  ${name}: ${n}`);
    } catch (error) { console.error(`Not a good backup. ${error.message}`); process.exit(1); }
}
