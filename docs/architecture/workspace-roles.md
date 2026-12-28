# FinGence workspace: SAIC users only, three stacked roles

11 November 2026 (v2, replacing the 5 November v1 of organizations with Finance / Management / Admin). FinGence is for
SAIC users only. Processing is **autonomous**: every document is accepted or refused by the deterministic gates and every
run is recorded automatically; people act only around the processing.

| | Finance user | Admin | Superadmin |
| --- | --- | --- | --- |
| Process documents, use every finance page, export | ✅ | ✅ | ✅ |
| See and open every run the team has saved (v13) | ✅ | ✅ | ✅ |
| Delete a saved run | Own only | ✅ | ✅ |
| Take an open item, finish it with a note, give it back (v14) | Own only | ✅ | ✅ |
| Take over or reopen a teammate's item | ❌ | ✅ | ✅ |
| Invite, turn off or sign out Finance users, or make them a password reset code | ❌ | ✅ | ✅ |
| Pause or resume processing (with a reason everyone sees) | ❌ | ✅ | ✅ |
| See what Fin did, with time and cost, and pause what it does by itself (v19) | ✅ | ✅ | ✅ |
| Let Fin go on after a pause | Own pause only | ✅ | ✅ |
| See that a teammate asked the assistant something (never what) | ❌ | ✅ | ✅ |
| Operations: runs, each document's checks, failures and model receipts; who is signed in | ❌ | ✅ | ✅ |
| Add, change or remove Admins, or make them a password reset code | ❌ | ❌ | ✅ |
| Full audit trail; turn the AI on or off | ❌ | ❌ | ✅ |
| See API keys or provider settings | ❌ | ❌ | ❌ |

- **Stacked:** each role includes everything the one below it may do.
- **Below your own level only:** a person invites, changes, turns off or signs out only people below their own role, and
  gives only roles below their own. Nobody changes their own role. Superadmin is never granted in the app: only the owner
  bootstrap issues a Superadmin code, so no one can remove the last Superadmin from inside the app either.
- **One organization:** the database refuses a second one.
- **Sign-in required everywhere except the public page:** `/welcome` (since 18 December 2026) introduces FinGence and checks three fictional files in the visitor's browser. It opens no data route. `proxy.ts` sends a request without a
  session cookie to `/sign-in` (pages) or answers 401 (APIs); every data route then checks the session, role and
  organization in the database. Only `/sign-in`, `/join`, `/reset-password`, `/welcome`, its three
  sample files and the sign-in/join/reset-password/session/sign-out APIs are open.
- **AI switch:** when a Superadmin turns the AI off, `/api/ai/interpret` and `/api/ai/ask` answer 423 `AI_OFF`, and server
  jobs run with no model (known layouts by the rules; unfamiliar ones are set aside). Nothing is sent to the provider.
- **One pause for processing:** server processing jobs belong to the signed-in member's organization, and the workspace pause is
  the only one that stops them. Pausing Fin (v19) is another thing: it stops only AI work that nobody clicked for. The env-gated `/management` console is off whenever the workspace is on.

## Storage and enforcement

`supabase/sql/workspace-v1.sql`, then `supabase/sql/workspace-v2-saic.sql`, schema `fingence_workspace` in the
FinGence-Production Supabase project. Later parts have their own numbered files, in the order of the
[release guide](../product/RELEASE.md#database-changes). All of them up to v16 are applied (22 December 2026).

- **Not exposed:** RLS enabled and forced with no policies; the schema is revoked from `anon` and `authenticated`. Every
  read and write is a `SECURITY DEFINER` function that only the service role may execute.
- **Role checks in the database:** every function that acts for a person takes the SHA-256 of their session token and
  checks the role (`fingence_workspace.rank`) and organization itself, so a server bug cannot widen access.
- **Secrets never stored:** passwords hashed with scrypt on the server; session tokens and invitation codes are 256-bit
  random values, stored only as SHA-256.
- **Changing a password:** any member can change their own on `/account` (`workspace-v7-password.sql`). The current
  password is verified on the server and rate-limited; every other session of theirs ends, and the change is audited.
- **A forgotten password:** someone above the person makes a one-time reset code on `/team` (`workspace-v15-password-reset.sql`),
  and the person uses it on `/reset-password` with their email and a new password. 24 hours, once, stored only as SHA-256.
  Every refusal is the same answer. Both steps are audited, never the code or a password. An Admin who makes a code could
  also use it, so the audit trail, which Superadmins read, shows who made it and when it was used.
- **A Superadmin who forgot theirs:** nobody is above them, so the owner of the database makes the code (see
  [Owner codes](#owner-codes)). The app cannot: the function is outside the `public` schema, and the service role may not
  execute it. The audit trail shows it as made by "owner".
- **Testing checklist (removed 19 December 2026):** the page and its routes are gone. The answers members gave stay in
  `fingence_workspace.uat_results`, with the functions of `workspace-v8-uat.sql`, until the owner decides to delete them.
- **Assistant name:** each member may rename their assistant, Fin by default (`workspace-v9-assistant.sql`, one strict
  shape `{v, name}` checked in the browser, server and database; the database also refuses digits and symbols). Only the
  member reads or changes theirs. Not audited, like dashboard preferences.
  `workspace-v10-assistant-controls.sql` adds the controls beside the name (`{v: 2, name, tone, quiet, character,
  motion}`); a v1 row stays valid.
- **Sessions:** HttpOnly, SameSite=Lax cookie, Secure in production, 12 hours. A role change, turning access off or
  ending a session takes effect on the next request.
- **Attempts:** sign-in, join and password reset are limited to 10 a minute per client; sign-in also to 30 an hour per client for one email, and 300 an hour for that email from everywhere.
- **Audit:** joining, sign-in and sign-out, invitations, role and access changes, ended sessions, pause/resume of the processing and of Fin, and the
  AI switch are recorded with who did them.

## Server and pages

- `lib/server/workspace/store.ts`: configuration, roles and `atLeast`. On only with `FINGENCE_WORKSPACE=1` plus the
  ingestion store (`FINGENCE_INGESTION_STORE=1`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`).
- `lib/server/workspace/session.ts`: `caller()`, `requireRole(headers, minimum)`, `signedInMember()` and
  `processingGate()` (signed in, not paused, and with `{ ai: true }` the AI on).
- `lib/server/workspace/handlers.ts`: `/api/workspace/{session,sign-in,sign-out,join,reset-password,team,operations}` and
  `POST /api/ingestion/runs` (any signed-in member when the workspace is on).
- Pages: `/sign-in`, `/join`, `/reset-password`; `/team` and `/operations` for Admins and Superadmins (checked on the server). Each is a 404
  when the workspace is off.

## Technical log (v3)

`supabase/sql/workspace-v3-log.sql` adds three things:
- who submitted each server job;
- the organization and member on a finished job's ingestion run;
- `fingence_workspace.ai_calls`, AI-call metadata from `lib/ai-calls`, kept 90 days.

`fingence_workspace_log(token, since)` returns runs (with each document's method, model and checks, and a server job's stages), failed jobs and AI calls. Only Admins and Superadmins of the organization can read it, and never more than 90 days back. The page is `/log`; a Finance user, or someone viewing as one, does not see it.

Since v19 each AI call also says whether someone clicked for it (`by_itself`) and which piece of work it belongs to (`work_id`). `fingence_workspace_fin_work(token, since)` gives every member the same calls as one line for each piece of work, on `/fin`. A teammate's questions are left out for a Finance user.

## Member preferences: Customise dashboard (v4)

Not used by the app since 8 December 2026: Today replaced Overview and is the same for everyone. The table, functions and route below still exist, and so do the layouts people saved.

`supabase/sql/workspace-v4-preferences.sql` (needs v1 and v2 only) stores each member's Overview layout in
`fingence_workspace.preferences`, one row per member, removed with the member. The layout has one strict shape,
`{"v": 1, "cards": [{"id", "visible"}]}`, with only the known card IDs (`lib/dashboard/layout.ts`, `CARD_IDS`), each at most once.
The functions check it (`fingence_workspace.valid_dashboard`), and so does a CHECK constraint on the table.

- `fingence_workspace_preferences(token)` and `fingence_workspace_save_preferences(token, layout | null)`: any signed-in
  member, for themselves only. The member comes from the session token; no function takes a member ID. `null` resets to the default.
- RLS forced with no policies; only the service role executes the functions. Saves are personal and not audited.
- Route: `GET`/`PUT /api/workspace/preferences`. With the workspace off, the layout is kept in the browser (`localStorage`).
- The "Last processing runs" card reads `/api/workspace/log` and is offered only to Admins and above (and hidden when viewing as Finance).
- A new card needs a migration that replaces `valid_dashboard` with the new ID list.

## Owner codes

The first Superadmin, or another one:

```bash
node scripts/workspace-owner-code.mjs "SAIC" superadmin@example.com
```

The command writes a one-time Superadmin code to `.local/workspace/` and prints only its hash and the SQL to run as the
owner (`select public.fingence_workspace_bootstrap(...)`). The first run creates the SAIC organization; later runs reuse it.
Then open `/join` with the code and that email.

A Superadmin who forgot their password, or anyone's way back in after a restored backup, starting with a Superadmin:

```bash
node scripts/workspace-owner-code.mjs --reset superadmin@example.com
```

It writes a one-time reset code to `.local/workspace/` and prints one line to run in the Supabase SQL editor
(`select fingence_workspace.recover_superadmin(...)`). Then open `/reset-password` with the code and that email, within 24
hours. It works only for a Superadmin whose access is on. Delete the file afterwards.

## Locally

`node scripts/dev-store.mjs` (a fresh store folder) loads the same migrations; run the app with `FINGENCE_WORKSPACE=1` and
`FINGENCE_WORKSPACE_LOCAL_URL=http://127.0.0.1:<port>`, and call the bootstrap function on that store.

## Tests

`tests/workspace/workspace.test.ts` runs both migrations in PGlite through a PostgREST-shaped transport: joining and
sign-in, nothing public but `/welcome`, one organization, service-role-only grants, every role processing, each boundary of the role
ladder (server and database), session ending, access changes, pause and resume, and the AI switch.
`tests/workspace/proxy.test.ts` covers the sign-in proxy. `tests/workspace/preferences.test.ts` covers the v4 layouts:
per-member save, load and reset, unknown cards refused by the route, the function and the table, and no member reading another's layout.
