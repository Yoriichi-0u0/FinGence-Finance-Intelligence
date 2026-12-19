# FinGence: release guide

How a change reaches SAIC, how to undo it, and what to watch. The rules for a pull request are in [CONTRIBUTING.md](../../CONTRIBUTING.md).

## How a change goes live

1. Work on a branch and open a pull request. Vercel builds a preview for it.
2. Continuous integration (CI) must pass. It runs the tests, lint, types, the server boundary, the database checks and the build.
3. Check the change against the Definition of Done, including the line in `CHANGELOG.md`.
4. If the change needs new SQL, apply it to Production first. See the next section.
5. The owner merges. **Merging to `main` publishes to Production.**
6. Check that CI passes on `main`, that the Vercel deployment succeeded, and that the changed page works while signed in.

## Database changes

**Apply the SQL before the code that needs it.** Code that calls a missing function fails for everyone, and sign-in is one of those calls.

- Add a new numbered file. Never edit one that has been applied.
- Keep the old functions, so that the version still running keeps working while the new one deploys.
- Name the file and its order in the pull request.
- Afterwards, check that row-level security is forced and that only the service role can run the functions.
- The Supabase project's own migration list says what is applied. The comment at the top of a file may be out of date.

Order for a new database:

| Order | File | Adds |
| --- | --- | --- |
| 1 | `ingestion-layer-v1.sql` | Verified ingestion runs |
| 2 | `processing-jobs-v1.sql` | Server jobs, their results and flagged items |
| 3 | `workspace-v1.sql` | Organization, members, sessions and audit |
| 4 | `workspace-v2-saic.sql` | The three SAIC roles |
| 5 | `workspace-v3-log.sql` | Technical log and AI-call records |
| 6 | `workspace-v4-preferences.sql` | Saved Overview layout (no longer used by the app) |
| 7 | `workspace-v5-dashboard-cards.sql` | Two more Overview cards (no longer used by the app) |
| 8 | `workspace-v6-saved-runs.sql` | History. Create its private storage bucket first |
| 9 | `workspace-v7-password.sql` | Changing your own password, and the sign-in check it needs |
| 10 | `workspace-v8-uat.sql` | Testing checklist answers (the checklist is gone from the app; the answers are kept) |
| 11 | `workspace-v9-assistant.sql` | Assistant name |
| 12 | `workspace-v10-assistant-controls.sql` | Assistant tone, quiet mode and motion |
| 13 | `workspace-v11-hardening.sql` | Tighter invitations, job reading and password hashes |

The AI matching suggestions have their own SQL and activation steps in `docs/integration/ai06-hosted-storage.md`.

## Switches

Features that are not ready stay off in Production through environment variables, which the owner sets in Vercel. A change to one needs a new deployment.

- `FINGENCE_WORKSPACE`: sign-in and roles.
- `FINGENCE_AI_GATEWAY`: AI reading and answers.
- `FINGENCE_CLAUDE_TASKS`: names the parts that Claude answers. Empty means none.
- `FINGENCE_GPT_SUGGESTIONS`: AI matching suggestions.
- `FINGENCE_ML_FORECAST`: the experimental forecast. It is never used on Vercel.

A Superadmin can also turn the AI off, and an Admin can pause processing, inside FinGence.

## If a release is broken

1. **Restore first.** In Vercel, roll Production back to the last deployment that worked. Vercel may then stop publishing new merges by itself, so check that when you are done.
2. **Then fix `main`.** Open a pull request that reverts the change. Never reset or force-push `main`.
3. **Leave the SQL in place.** Old functions are kept, so the previous version should keep working. Before rolling back past a migration, check its file for anything it drops.
4. If only the AI misbehaves, turn it off as a Superadmin. The rest of FinGence keeps working.

## What to watch

| Where | What it shows |
| --- | --- |
| GitHub checks on `main` | Whether the released code passes |
| Vercel deployments and runtime logs | Failed builds and server errors |
| Technical log (`/log`) | Each run, failed job and AI call |
| Operations (`/operations`) | The pause and AI switches, and who is signed in |
| History | Storage used. Saved files are capped at 900 MB and saved rows at 300 MB for each organization |

**Not in place yet:** alerts for server errors, scheduled backups and a written AI-quota plan. See [issue 116](https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/issues/116).

## Tagging a version

Move the **Unreleased** lines in `CHANGELOG.md` under the new version and its date, merge that, then tag `main` and publish a GitHub release with short notes for SAIC. See [issue 108](https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/issues/108).
