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
| 14 | `workspace-v12-operations.sql` | Backups and the live check |
| 15 | `workspace-v13-team.sql` | Saved runs open to the whole team |
| 16 | `workspace-v14-team-memory.sql` | Who is handling which open item, and what Fin found |
| 17 | `workspace-v15-password-reset.sql` | Reset codes for a forgotten password, the owner's code for a Superadmin, and the email check when joining |
| 18 | `workspace-v16-monthly-files.sql` | Up to 30 documents in one run instead of 20 |
| 19 | `workspace-v17-fin-told.sql` | What the team told Fin: a goal, rules and notes |
| 20 | `workspace-v18-fin-answers.sql` | What Fin asked the team, and the answers |
| 21 | `workspace-v19-fin-work.sql` | What Fin did, and the pause for what it does by itself |
| 22 | `workspace-v20-inbox.sql` | The company inbox, and what Fin said each morning |
| 23 | `workspace-v21-notices.sql` | Notifications on a person's own device |
| 24 | `workspace-v22-comments.sql` | What the team says about a payment |

The AI matching suggestions have their own SQL and activation steps in `docs/integration/ai06-hosted-storage.md`.

## Switches

Features that are not ready stay off in Production through environment variables, which the owner sets in Vercel. A change to one needs a new deployment.

- `FINGENCE_WORKSPACE`: sign-in and roles.
- `FINGENCE_AI_GATEWAY`: AI reading and answers.
- `FINGENCE_CLAUDE_TASKS`: names the parts that Claude answers. Empty means none. Production has `assistant,review,report,month-end`.
- `FINGENCE_CLAUDE_SPEED`: `normal` turns off Claude's fast mode, which answers in half the time for twice the price. Unset means fast where the model has it. Opus 5.6 did not have it on 31 December 2026, so the setting changes nothing until Anthropic offers it.
- `FINGENCE_GB10_URL`: Qwen4 inside SAIC. It is never used on Vercel ([setup](../local/workspace.md#qwen4-on-the-gb10)).
- `FINGENCE_PROCESSING_JOBS`: processing on the server.
- `CRON_SECRET`: a long random text that Vercel sends with its two daily calls (`vercel.json`): the morning check, between 6 and 7 in the morning in Malaysia, and the notification of the day, between 8 and 9 on working days. Without it nobody can make those calls: Fin looks only when someone asks, and nobody is notified.
- `FINGENCE_PUSH_KEY`: the key that signs notifications, 64 hex digits from `openssl rand -hex 32`. For Production only, and never the same as another secret. Without it the card on Your account is not there and nothing is sent. Keep it: with another key, every device has to turn notifications on again.
- `FINGENCE_GPT_SUGGESTIONS`: AI matching suggestions.
- `FINGENCE_ML_FORECAST`: the experimental forecast. It is never used on Vercel.

A Superadmin can also turn the AI off, and an Admin can pause processing, inside FinGence. Anyone in the team can pause what Fin does by itself.

## If a release is broken

1. **Restore first.** In Vercel, roll Production back to the last deployment that worked. Vercel may then stop publishing new merges by itself, so check that when you are done.
2. **Then fix `main`.** Open a pull request that reverts the change. Never reset or force-push `main`.
3. **Leave the SQL in place.** Old functions are kept, so the previous version should keep working. Before rolling back past a migration, check its file for anything it drops.
4. If only what Fin does by itself misbehaves, pause it under What Fin did. If the AI misbehaves, turn it off as a Superadmin. The rest of FinGence keeps working.

## What to watch

| Where | What it shows |
| --- | --- |
| GitHub checks on `main` | Whether the released code passes |
| Vercel deployments and runtime logs | Failed builds and server errors |
| Technical log (`/log`) | Each run, failed job and AI call |
| Operations (`/operations`) | The pause and AI switches, and who is signed in |
| History | Storage used. Saved files are capped at 900 MB and saved rows at 300 MB for each organization |

## Alerts

`.github/workflows/live-check.yml` asks the live site every two hours. When something is wrong the run fails, and GitHub emails the person who last changed its schedule. `GET /api/health` answers yes or no for each part:

| Part | No means | Do this |
| --- | --- | --- |
| `database` | The workspace database does not answer, so nobody can sign in | Check the Supabase project. A free project pauses after a week without use |
| `counters` | The limit store does not answer, so sign-in and AI refuse | Check Upstash in the Vercel project |
| `errors` | A request failed on the server in the last three hours | Read the runtime logs in Vercel soon: the free plan keeps them for an hour |
| `storage` | Saved runs use 85% or more of their limit | Delete old runs in History |

GitHub turns a schedule off after 60 days without a change to the repository. Turn it on again under Actions.

## Backups

The free Supabase plan makes no backups that we can restore.

1. **Every week and before each release,** a Superadmin opens **Operations** and chooses **Download a backup**.
2. In Chrome and Edge, choose where to save it. The page says **Saved** only after it has read the file back. In other browsers, choose **Save the file** when it is ready.
3. Move the file to `.local/backups/`, or another private place. It holds saved documents and email addresses. Never commit it, and never put it in a shared folder.
4. Check that it restores: `node scripts/backup-verify.mjs .local/backups/<file>`. It rebuilds the database on your own computer, puts everything back and compares every document.

It holds the organization, members, saved runs, documents, logs and settings. It leaves out passwords, sessions, invitations and reset codes. After a restore everyone is still a member but has no password, so each person needs a reset code, not an invitation. Start with a Superadmin, whose code [the owner makes](../architecture/workspace-roles.md#owner-codes). They make codes for the Admins, and the Admins for everyone else. It also leaves out the verified records of past ingestion runs and the results of server jobs: opening a saved run works both out again.

To restore for real, create a new Supabase project, apply the SQL files in the order above, and put the rows and documents back the way `scripts/backup-verify.mjs` does. Nobody has had to do this yet.

## When AI runs out

Processing never needs AI for a layout FinGence knows, and every figure comes from code either way.

| Part | Runs on | When it runs out | What people see |
| --- | --- | --- | --- |
| Fin's answers | Claude | Claude's monthly credit ends, or Claude is down | Groq answers, then the fixed rules, and Fin says which |
| Fin's own review of a run | Claude | The same | "Claude cannot be reached right now". The rest of Today is complete |
| The month-end check | Claude | The same | It says that Claude cannot be reached. The open items stay listed |
| The AI report | Claude | The same | Groq writes it. If that fails too, each section shows FinGence's own summary |
| Reading an unfamiliar layout | Groq | Groq's daily limit | The document is set aside with the reason. Known layouts still work |
| Matching suggestions | Groq | The same | No suggestion. The reconciliation is complete without it |

- **Claude:** US$100 of credit a month from the owner's plan, on one key for Production only. It does not roll over, and nothing is billed beyond it while the account has no card. With Opus 5.6 at normal speed (31 December 2026, a local copy) a question comes to about US$0.01 to US$0.07, a review to US$0.09 to US$0.18, a report to US$0.18 to US$0.28 and a month-end check with planted mistakes to about US$0.14. The review and the first five items of the month-end check start by themselves. A newer Opus may have another price: FinGence then counts its requests without a cost until the price is in `lib/ai-calls/prices.ts`. The Technical log adds up the estimates.
- **Groq:** free, with a limit for each key each day. Five keys are used: two for reading and answers, the second taking over from the first, and one each for matching, the local chat and the report. Each network address may make 6 AI requests a minute and 30 a day, and everyone together 300 a day.
- **Before a demonstration:** check the Claude balance in its Console, and process the samples you will show once.
- **To stop all AI at once:** a Superadmin turns it off in Operations.

## Tagging a version

Do this at the end of each sprint, or before a demonstration.

1. In `CHANGELOG.md`, move the **Unreleased** lines under the new version and its date, and update the links at the bottom. Merge that.
2. Tag that commit on `main` as `vX.Y.Z`.
3. Publish a GitHub release for the tag, with short notes for SAIC in plain words: what is new, what changed, and what to do.
