#!/usr/bin/env node
// The owner's one-time codes for the hosted workspace (SAIC only), made WITHOUT printing them:
//   - a Superadmin invitation. The first run creates the SAIC organization; later runs reuse it. Superadmin is granted only this way;
//   - with --reset, a password reset code for a Superadmin, who has nobody above them to make one.
// The code is written to .local/workspace/ (git-ignored, mode 600); only its SHA-256 and the SQL to run are printed.
// Run that SQL as the project owner (Supabase SQL editor or the Supabase MCP). Then open the page the file names.
//
//   node scripts/workspace-owner-code.mjs "SAIC" superadmin@example.com
//   node scripts/workspace-owner-code.mjs --reset superadmin@example.com
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [name, given, ...rest] = process.argv.slice(2), email = given?.trim().toLowerCase();
if (!name || !email || rest.length || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Usage: node scripts/workspace-owner-code.mjs "SAIC" superadmin@example.com\n       node scripts/workspace-owner-code.mjs --reset superadmin@example.com');
    process.exit(2);
}
const reset = name === '--reset';
const code = randomBytes(32).toString('base64url');
const hash = createHash('sha256').update(code).digest('hex');
const dir = join('.local', 'workspace');
mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = join(dir, `${reset ? 'reset' : 'owner'}-code-${new Date().toISOString().slice(0, 10)}-${hash.slice(0, 8)}.txt`);
writeFileSync(file, reset
    ? `FinGence one-time password reset code\nSuperadmin email: ${email}\nCode: ${code}\n\nOpen <site>/reset-password, enter the code and the email above, and choose a new password. It works once, within 24 hours of running the SQL.\nDelete this file after use.\n`
    : `FinGence one-time Superadmin invitation\nOrganization: ${name}\nSuperadmin email: ${email}\nCode: ${code}\n\nOpen <site>/join, enter the code and the email above, and choose a password. It works once, within 72 hours.\nDelete this file after use.\n`, { mode: 0o600, flag: 'wx' });
const quote = (s) => `'${s.replaceAll("'", "''")}'`;
console.log(`Code written to ${file} (not printed).`);
console.log(`Run as the project owner:\n${reset ? `select fingence_workspace.recover_superadmin(${quote(email)}, '${hash}');` : `select public.fingence_workspace_bootstrap(${quote(name)}, ${quote(email)}, '${hash}');`}`);
