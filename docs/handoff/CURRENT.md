# FinGence — current technical entrypoint

## The month-end check, and what Fin remembers — 20 December 2026

Claude goes through every open item of a run, and what it finds is kept for the team. **Off unless `FINGENCE_CLAUDE_TASKS` names `month-end`, which no deployment does yet.** Tried with the real Claude on 20 December 2026 on planted months. Keeping Fin's own review works as soon as `workspace-v14-team-memory.sql` is applied.

- **Task:** `checkMonthEnd` in `lib/server/agent/month-end.ts`, at `/api/ai/agent/month-end`, by a click only. One part for each item of `needsYou`, at most 12; the rest are counted as left. With nothing open, Claude is not asked.
- **Claude writes, code concludes.** A part must cite its own record and at least one other lookup. How the item ends (`endOf`) comes from the records: a pair that passed `check_match`, entries under the same reference that disagree, a record of the same amount on the other side that no rule tied to anything, or the one paper to find (`askFor`). When the rules prepared an entry for that bank record, the line warns not to enter both. Claude's words never decide it, and may not contradict it: a part that calls an open item settled (`overclaim`), or says that the books hold nothing where they hold entries under the same reference (`underSameReference`), is refused.
- **Kept findings** (`lib/server/agent/kept.ts`, table `fin_findings`): the reply, its lookups and a fingerprint of the facts each gave. `GET ?run=` rebuilds the period, runs the lookups again and shows the finding only when every fact is the same. Lookups into the team's other runs count only when the text cites them, so a finding that cites other runs is no longer shown once the team's list of runs changes. An incomplete result never replaces a fuller one that still holds. The reply waits at most ten seconds for this step, and `FIN_FINDING_NOT_KEPT` in the server log says when nothing was kept, and why. No model is asked.
- **Browser:** `lib/fin/run-task.ts` runs both tasks outside the pages. It first asks what the team already has, so the same documents are not paid for twice.
- **Tests:** `tests/agent/month-end.test.ts` plants five problems in the March sample, in memory, and holds the sentences the live runs got wrong, or rightly wrote and had refused.

## Who is handling what — 20 December 2026

One person at a time takes an open item, finishes it with a short note, and the whole team sees it.

- **`workspace-v14-team-memory.sql`** adds `item_work` and `fin_findings`, their functions, and both tables to the backup. Apply it after v13 and before the code. **v13 and v14 were applied to FinGence-Production on 22 December 2026,** after v15; the order of the three makes no difference. A backup from before v14 still restores (`scripts/backup-verify.mjs`).
- **The database decides** (`fingence_workspace_change_work`): a lock on the item first, then who may do what. An Admin can take over, free or reopen a teammate's item; a reopened one goes back to the person who finished it. One run holds at most 500. One whose holder has lost access is free for anyone. `choices` in `lib/workspace/work.ts` only says which buttons to show.
- **An item's name** is its bank record or first entry (`itemOf`), under the run's `processingId`, so every copy of a run shares it. It goes with the last saved run of those documents.
- **It changes no figure.** A payment marked as done is still open in the books, and Today's headline still says so. Never count `item_work` into `needsYou`.
- **Screens:** `Handling` (`components/workspace/handling.tsx`) stands under each tag on Today and beside each open item on Anomalies and Reconciliation. One list for the tab, read again on focus and every 30 seconds. The audit trail never holds the note. A note stays with the person who wrote it: whoever takes the item next starts without it.

## Saved runs belong to the team — 20 December 2026

The owner's decision: the finance team works together, so everyone sees what was already done. This replaces "saved runs per person" (12 November) for reading.

- **`workspace-v13-team.sql`** (functions only): every active member lists (`scope` `all`) and opens any run of their own organization, and each listed document carries its fingerprint. Deleting is unchanged: a run's owner, or an Admin. Apply it before the code.
- **What opens with it:** a teammate's documents (`savedDocument`), and Claude's work over a teammate's run (`savedPeriod`). Fin's `saved_runs` tool lists the team's periods, each set of documents once (`teamSavedRuns`). Matching suggestions are still only for the person whose run made them.
- **The work, not the runs:** `lib/history/team.ts` groups runs by business and currency, joins repeated runs of the same documents (`processingId`), and names the months missing between two that were processed. A run that was set aside never counts as done.
- **Screens:** History is the team's work. `TeamLatest` is Today before a run is open. `AlreadyDone` on Documents says when someone already processed exactly these files; it never stops anyone.

## A forgotten password — 20 December 2026

- **`workspace-v15-password-reset.sql`** needs v12 and nothing from v13 or v14. Apply it before the code: joining, the team page and the reset page call its functions.
- **Making a code:** `reset-code` in `teamChange`, for someone below one's own role whose access is on. It lasts 24 hours, works once, and a newer one ends it. Only its SHA-256 is kept, in `password_resets`.
- **Using it:** `/reset-password` → `resetPassword` (`lib/server/workspace/handlers.ts`) → `fingence_workspace_reset_password`. It needs the code and the person's own email. Every refusal is `RESET_UNAVAILABLE`, so it never says whether an email has an account. All their sessions end, and this browser gets a new one.
- **What ends a code early:** a change of access or role of the person or of whoever made it, because each row keeps both `version` numbers; and the person changing their password themselves.
- **Not in a backup,** like sessions and invitations, so `BACKUP_TABLES` is unchanged.
- **Joining asks for the email too.** A password manager saves the field before the password as the username, which was the code. The server refuses an email the invitation was not sent to, with the same answer as for an unknown code. Do not look up the email from the code: that would tell anyone holding it whose it is.
- **Pages open without a session:** `AUTH_PAGES` (`lib/workspace/auth-pages.ts`) is the one list for `proxy.ts`, the app shell and the session check.
- **A Superadmin has nobody above them,** so only the owner of the database makes their code: `node scripts/workspace-owner-code.mjs --reset <email>` writes it to a private file and prints one line for the Supabase SQL editor, `fingence_workspace.recover_superadmin`. Keep that function out of the `public` schema and away from `service_role`: the app must never be able to call it. Such a row has no `issued_by` and no `issuer_version`.
- **Applied to FinGence-Production on 22 December 2026,** before the deploy and before v13 and v14. `has_function_privilege('service_role', 'fingence_workspace.recover_superadmin(text, text)', 'execute')` was false there; check it again whenever v15 is applied.
- **Tests:** `tests/workspace/password-reset.test.ts`.

## Approving a match whose reference differs — 19 December 2026

Issue #112, the owner's decision. This replaces the approval rule in [the AI06 notes](../integration/ai06-review-only-policy.md).

- **`ai06-approve-reference-difference.sql`** (functions only): `fingence_gpt_website.approvable` holds the whole rule, and `review` asks it for both the button and the decision. Apply it before the code.
- **The rule:** every check on the money, the dates, the sources and the pair must pass. If the reference differs, FinGence's own rules must have matched these two to each other by amount (`REFERENCE_ONLY`), or left both unexplained. A record with a correcting entry or a link to another month stays refused.
- **The app's own gate** is `onlyReferenceDiffers` (`lib/gpt-evidence-view.ts`). A decision still changes no figure.
- **CI runs it:** `tests/reconciliation-persistence/approve-reference-difference.test.ts` uses a real server job, the restricted login and the API in an in-memory Postgres.

## Statements made by others — 19 December 2026

Issue #106. Results: [the evaluation](../evaluation/automated-ingestion-evaluation.md#after-the-fixes-19-dec-2026-the-same-35-documents).

- **Currency a person gives:** `DocumentInput.currency` → `GateOptions.statedCurrency`. `verifyProposal` sets `needs: 'CURRENCY'` only when that is the one thing missing, and never uses the answer against something printed. It is stored beside the proposal (`InterpretationResult.statedCurrency`), so replays, server jobs, saved runs and the assistant rebuild the same result.
- **Why a document was set aside:** `setAside` (`lib/document-ingestion/set-aside.ts`) has plain words for every check in `GATES`. A new check needs both; a test fails otherwise.
- **Tables:** `wordsToTable` joins headings above a gap and several lines of text under a transaction, only where the old reading left them apart.

## Alerts and backups — 19 December 2026

Issue #116. How to use them is in [the release guide](../product/RELEASE.md).

- **`workspace-v12-operations.sql`** (functions only): `fingence_workspace_backup` (Superadmin, one page of one listed table, never a password hash, session or invitation), `fingence_workspace_backup_done` and `fingence_workspace_health`. Apply it before the code.
- **Backup:** `downloadBackup` (`lib/server/workspace/backup.ts`) streams one JSON value a line. `BACKUP_TABLES` (`lib/workspace/backup-format.ts`) and the list in the SQL must stay the same; a new workspace table needs a line in both. `tests/workspace/backup.test.ts` restores a real one.
- **Live check:** `GET /api/health` is open to anyone and says only yes or no. `instrumentation.ts` counts failed requests by the hour.

## Security follow-ups — 19 December 2026

Issue #111. The written review is [docs/security/review-2026-12-19.md](../security/review-2026-12-19.md).

- **`workspace-v11-hardening.sql`** (functions only): an Admin's invitations end with their access, a higher invitation cannot be replaced from below, a server job is read by its sender or an Admin (`viewer` in `getJob`), and `fingence_workspace_rehash_password`. Apply it before the code: the job route and sign-in call the new functions.
- **Passwords:** scrypt N=2^16, p=2, with the cost in the stored text. `needsRehash` marks the older ones, and `signIn` replaces them. `verifyPassword` always works out both costs, so timing says nothing about an account.
- **Browser OCR files** are copied to `public/ocr` by `scripts/ocr-assets.mjs` whenever Next starts or builds (`next.config.ts`), and are not in Git. `connect-src` names no outside host any more, except saved documents on the hosted app.

## No Testing checklist — 19 December 2026

Acceptance testing has ended (issue #105). `/uat`, `/api/workspace/uat`, `lib/uat` and their tests are gone. Help's known limits (`KNOWN_LIMITATIONS`) moved to `lib/help/content.ts`. The migration `workspace-v8-uat.sql`, its functions and the saved answers stay; deleting them needs the owner's decision.

## Claude writes the report's commentary — 19 December 2026

Step 8 of the agent plan, first part. **Off unless `FINGENCE_CLAUDE_TASKS` names `report`, which no deployment does yet.** Until then the AI report is written by Groq, section by section, as before.

- **Task:** `writeReport` in `lib/server/agent/report.ts`. One task for all five sections (`AI_REPORT_SECTIONS`), over the same tools, rules and checks as a question, at `/api/ai/agent/report`.
- **Each section has its subject** (`SUBJECT`): the outlook must rest on the cash plan, the reconciliation on the reconciliation, and so on. No record IDs (`namesARecord`, shared with the review).
- **What passed is kept.** A missing or failed section shows FinGence's own summary. The report's statements, notes and tables are code's, as before.
- **Browser:** `lib/ai-report/agent-writer.ts` turns the reply into the shape the report already draws. Groq takes over only when Claude could not be asked: not saved, not reachable, or the run could not be rebuilt. A refusal, a limit or a failed check is not asked of another model.
- **Not built yet from the plan:** the short commentary on the verified report (`report-commentary`) and the forecast note still do not use Claude.

## Fin reviews a run by itself — 19 December 2026

Step 7 of the agent plan, first part. After a run is processed, Claude decides what to look into, follows up with the read-only tools, and Today shows one to three findings. **Off unless `FINGENCE_CLAUDE_TASKS` names `review`, which no deployment does yet.**

- **Task:** `reviewPeriod` in `lib/server/agent/review.ts`. Same tools, rules and answer format as a question, so both share one cache. The job is in the first message.
- **What code insists on:** finding 1 rests on `needs_you`, the list Today shows, so an open payment cannot go unsaid; nothing may be called settled when it is not; each finding adds something; no record IDs, because Finance users are not shown them. These are in `findingCheck`, on top of every check an answer passes.
- **Two corrections, not one.** A review is longer than an answer, and each check names one fault at a time. If a finding still fails, it is left out and the card says so. Without finding 1 there is no review.
- **Route:** `/api/ai/agent/review` (`reviewRun` in `lib/server/agent/http.ts`) shares the gate, the saved-run rebuild and the stream with `/api/ai/agent`. A review has its own turn for each person, so a question can be asked meanwhile. No other AI steps in.
- **Browser:** `lib/fin/review-client.ts` starts it once for a run processed in this tab, and keeps the result in the tab. A run opened from History waits for a click. It carries on while the person reads another page. `components/fin/review.tsx` draws it.
- **Nothing is stored** on the server, and nothing is approved, posted or changed.
- **Not built yet from the plan:** stored notes, the morning check, standing instructions, and moving the match suggestions (`recon-suggest`) to Claude.

## One figure for next month — 19 December 2026

`nextMonth` in `lib/cash-forecast/next.ts` is the only source for next month's expected cash: the cash plan's first month, or the six-month average when there is no plan.

- **Who uses it.** `nextNet` (Documents), the stored summary (`outputs.report.forecast`, now with `from` and `range`), Finance Q&A (`QaFacts.next`), the grounded `forecast` lookup (`plannedMonth`, shared with the AI report) and the local Obsidian note. The PDF's outlook reads the same plan.
- **Where the average stays.** On Forecasting, labelled as the simple baseline for comparison. `outputs.forecast` is unchanged.
- **Keep it so.** `tests/cash-forecast/one-figure.test.ts` checks eight places on three samples, with a plan and without. A new place that states next month belongs there.
- **Saved runs.** A run opened again is recomputed, so its report now shows the plan's figure. `PIPELINE_VERSION` did not change: the processing ID comes from the documents.

## Limits and checks on the server — 19 December 2026

- **Sign-in attempts** (`attemptAllowed`, `lib/server/workspace/session.ts`): 10 a minute per client, 30 an hour per client for one email, 300 an hour for that email from everywhere.
- **Recording runs and server jobs** (`runRefusal`): 60 of each an hour for each person, answered with `TOO_MANY_RUNS`.
- **Saving a run from a browser** (`savedRunSchema`, `saveRun`): the bundle holds layout proposals only. A server job saves its own run, so a browser may not send a job or its readings. Sizes and file types are taken from the files.
- **Not set up is closed:** in a production build with `FINGENCE_WORKSPACE=1` and no working store, `proxy.ts` answers 503 everywhere.
- `tests/workspace/hardening.test.ts` covers all of these.

## Saved documents and the security policy — 19 December 2026

Opening a saved run fetches its documents from `/api/workspace/history/:id/document/:i`, which on the hosted app redirects to a 60-second signed link at Supabase Storage. `connect-src` must allow that address, or Open and Download report fail in the browser only.

- **One source.** `signedLinksAt` (`lib/server/files/store.ts`) gives the address: our bucket's signed links, nothing else of that project. `proxy.ts` adds it to the policy of every page, the sign-in page too, because moving on from it keeps its policy.
- **Why local runs never showed it.** The local store streams the bytes itself, so there is no redirect. `tests/security/saved-documents-csp.test.ts` checks the hosted address against the policy. A new outside address the browser must reach needs the same check.

## No example pages — 19 December 2026

The first design's pages and `lib/mock-data.ts` are gone, with the parts only they used. `DemoGate` now shows the run, "nothing processed yet", or, in a local mode without such a page, where to go instead. `tests/demo/no-example-figures.test.ts` keeps made-up figures out. The matching suggestions (#121) stay on the real Reconciliation page.

## The public page — 18 December 2026

`/welcome` is for people with no account. With sign-in on, `proxy.ts` sends a visitor from `/` there; any other page still goes to `/sign-in`.

- **What opened.** `/welcome` and the three files in `SAMPLE_FILES` (`lib/showcase/files.ts`), all fictional. No API, no other sample and no other page. `tests/showcase/showcase.test.ts` pins this.
- **The check is real.** The visitor's browser fetches the files and runs `processDocuments`. `readShowcase` (`lib/showcase/index.ts`) only reads the finished run, and each reason is the reconciliation's own sentence. No upload, AI, storage or API call.
- **The whole path.** Under the cloth, `components/showcase/journey.tsx` shows eight steps of the same run, from its files to the report. Answers come from the fixed rules (`answerQuestion`), and the PDF is the app's own, made in the browser.
- **The drawing.** `sheetsOf` (`lib/woven/sheets.ts`) splits the Today cloth into what each side holds. `strandsOf` was taken out of `layOut` for this, with the same output.
- **Outside the app.** `AppShell` returns the page alone, with no session check, menu or assistant.
- **Wording.** It names no customer and claims no endorsement, SAIC's included. Keep it so unless they agree in writing.

## Help and the privacy notice — 18 December 2026

`/help` is for everyone who can open FinGence, first in the account menu. Issue #107, and the in-app part of #110.

- **One source.** `lib/help/content.ts` holds the meanings, what is kept (`STORED`) and what AI is sent (`AI_SHARING`). The pages, confidence bands and definition, and known limits come from where the app already keeps them.
- **Keep it true.** `tests/help/help.test.ts` checks the notice against the SQL and the code that builds AI requests. A change to what is stored, who sees it, how long it stays or what a model is sent changes `lib/help/content.ts` in the same pull request.
- **What deleting a run leaves.** History deletes the saved run and its unused documents. The verified records (`fingence_ingestion`) and a server job's results (`fingence_processing`) stay, with no automatic deletion. The notice says so. A retention rule is still to be agreed with SAIC (#110).
- **Getting started.** `components/help/getting-started.tsx` shows on Documents and on an empty Today. Hiding it is remembered for each person in that browser (`localStorage`, keyed by a short fingerprint of the email), so it needs no migration and comes back on another device. Today shows its own three steps only once the card is hidden.
- **Not in the notice because they never run on the hosted app:** the ingestion experiments and finance chat PoC (`localAccessAllowed`), the Obsidian demo, and the local forecast model. Opening one there means adding it to `AI_SHARING`.

## Rows held back — 18 December 2026

A bank statement or ledger with a few unreadable rows is processed. Each such row is held back, listed, and left out of every total. Issue #191, part 2.

- **Rules.** The lenient readers hold back a row that breaks a rule, and give its line with the header as 1 and blank lines left out; the pipeline shows the line of the file, blank lines counted (`fileLines`):
  - `normalizeCashSourceLenient` in `lib/poc-reconciliation/engine.ts`;
  - `parseSourceLenient` in `lib/poc-anomalies/source.ts`;
  - `readLedgerIndependently` in `lib/held-back/ledger.ts`, the second ledger reader.
  The throwing readers and their server callers are unchanged. Spaces around an ID, date, currency, month, direction or amount hold the row back; around a description, reference or name they are ignored.
- **When the whole file still stops.**
  - It cannot be read as one document (encoding, header, mixed business or currency).
  - More than 10% of its rows are held back (`tooManyHeld`).
  - A row is held back in a document whose rows were rebuilt (a worksheet, a PDF, a scan or an AI layout), because its line is not the original's.
  - The two readers of a document hold back different lines (`heldLinesAgree`, checked in Verify).
- **Reconciliation.** `reconcile` receives the held lines. A record that a held line of the other document could be the partner of is unexplained, never "in transit", "not yet presented" or given a correcting entry. A readable amount must match, and a readable date must fall within the clearing windows. The reference never narrows it.
- **Where it shows.**
  - `outputs.heldBack` holds the rows. Documents lists them (`#held-back`) and its badge counts them.
  - Today has a note and a headline. Confidence is at most "Check advised".
  - The PDF, verified and AI reports say the totals exclude them (`heldBackNote`).
- **Balances.** No month-end balance is shown while a statement line is held back: the history's running balances include that row, and the totals do not. The forecast still uses the history.
- **History.** With a statement line held back, the history is accepted only when every accepted statement row is in it and every other row of those months is a held line by each field that was readable, one line for one row (`accountedByHeldRows`). A line with neither reference nor amount readable identifies nothing, so the history is set aside.
- **Stored jobs.** In memory a held row is a quarantine item of kind `ROW`. A job stores it as `DOCUMENT` with status `ROW_HELD_BACK`, so the flagged table needs no migration.
- **Not changed.** `PIPELINE_VERSION`: a bump would make every saved server run fail its re-check on reopening. The bank history is still read by the throwing reader.

## Five places — 9 December 2026

The menu is five places in a bar at the top (along the bottom on a phone), and Fin opens beside the page. **No address changed**, so every old link still opens the same page. The Data page is called **Documents** on screen and is still `/data`.

| Place | Pages |
|---|---|
| Today | `/` |
| Documents | `/data` |
| Books | `/reconciliation`, `/transactions` |
| Outlook | `/forecasting`, `/analytics`, `/anomalies` |
| Reports | `/reports`, and `/history` with the workspace on |

- **The list:** `lib/places/index.ts` is the only one. The bar, the phone tabs and the tabs on a page (`components/places.tsx`) all read it. To add a page, add it there.
- **Account menu** (`components/workspace/account-menu.tsx`): Team, Operations and Technical log for an Admin, the Testing checklist for everyone signed in, the theme, the account page and Sign out. It follows the role being viewed. It only decides what is listed: each page still checks access itself.
- **Counts:** Documents, Books and Outlook add up `attentionCounts`, so they show the same records as before, each once.
- **Company and period** in the bar lead to History when someone is signed in.
- **Fin:** from 1280 px wide it is a column and the page makes room; from 1024 px it lies over the page; below that it covers the screen and the page behind cannot be reached. `useFinOpen` in `components/fin/fin.tsx` says which.

## Today, the first page — 8 December 2026

`/` shows **Today** instead of Overview. Everyone sees the same page (owner's decision), so Customise dashboard is retired.

- **Facts:** `lib/today/index.ts` (`readToday`) is pure and concludes nothing of its own. What is open comes from `needsYou` in `lib/demo/attention.ts`, the cloth and its counts from `lib/woven`, entries and months from the reconciliation, the plan from `lib/cash-forecast`, and how far to trust the figures from `lib/confidence`.
- **Headline:** it says that everything is explained only when nothing is open, every month was compared, no document was set aside and confidence is high. The order of the other headlines is in the same file, and `tests/today/today.test.ts` covers each.
- **Page:** `components/demo/today.tsx`. The cloth (`components/woven/cloth.tsx`) hangs up to three open records as tags, which link to Anomalies or Reconciliation. Nothing on the page can be approved, signed or undone.
- **Cash line:** month-end balances and the six-month plan, or the running movement by day when there is no plan. Amounts stay exact cents and become plain numbers only to draw.
- **Adding to it:** give a new part its own `Part` in `components/demo/today.tsx`, with its facts in `lib/today`. Text written by AI must say so, and must keep its own gate.

## ML forecast challenger at 1, 4 and 6 months — 24 November 2026

The optional XGBoost challenger on `/forecasting` now forecasts 1, 4 and 6 months ahead with a picker, beside the unchanged baseline. Design, results and limits: [docs/architecture/ml-forecast-v1.md](../architecture/ml-forecast-v1.md).

- **Contract.** `ml-xgboost-forecast-v2`: the worker returns a six-month `path` and per-horizon `backtests`; `scoreMl` scores each horizon in exact cents against the same six-month mean (flat). The 1-month numbers are identical to before (golden test).
- **Test months.** With 12 months, 1, 4 and 6 months ahead are tested on 6, 3 and 1 month; fewer than 3 is shown as "Indicative only".
- **Unchanged.** Off by default (`FINGENCE_ML_FORECAST=1`), local Python only, never on Vercel, monthly totals only, 12 months minimum. The deterministic baseline and `forecast.ts` are not changed.

## Change your own password — 13 November 2026

- **Why.** Until now a password was set only when joining with an invitation code. The accounts the owner created for SAIC and Dr Sim came with passwords the team knows (#105, #111).
- **Where.** The account menu has "Your account and password", which opens `/account` (`components/workspace/account.tsx`). `POST /api/workspace/password` is `changePassword` in `lib/server/workspace/handlers.ts`.
- **Rules.**
  - The request must come from the same origin and from a signed-in member.
  - The current password is checked with scrypt and rate-limited like sign-in; a wrong one returns `WRONG_PASSWORD`.
  - The new password follows the joining rule (12 to 128 characters) and must differ from the current one.
  - The change is compare-and-set on the verified hash. Every other session of the member ends (reason `PASSWORD_CHANGED`); this one stays open.
  - The change is audited as `member.password_changed`, with no detail.
- **No racing sign-in keeps the old password.** Sign-in and joining open sessions through `fingence_workspace_open_session_checked`. It locks the member row and opens a session only while the verified hash is still current. So a sign-in that checked the old password either opens before the change (which then ends it) or is refused.
- **Look-alike passwords count as the same.** "Unchanged" compares NFKC-normalized passwords, as hashing does.
- **Data:** `supabase/sql/workspace-v7-password.sql` (needs v1 and v2): `fingence_workspace_change_password` and `fingence_workspace_open_session_checked`, both executable by the service role only, plus the new session end reason.
- **Applied to FinGence-Production on 13 Nov 2026,** before the deploy (migrations `fingence_workspace_v7_password` and `fingence_workspace_v7_open_session_checked`). The v1 `open_session` stays for older deployments and is no longer called.
- **Tests:** "changing your own password" in `tests/workspace/workspace.test.ts`.

## History: saved runs per person — 12 November 2026

- **What is saved.** Every completed run is saved for the person who ran it, until they (or an Admin) delete it. The owner decided this on 12 Nov. A saved run has three parts:
  - its documents, in a private Supabase Storage bucket (`FINGENCE_FILES_BUCKET`, default `fingence-documents`), stored once per organization by SHA-256;
  - a small restore bundle: the AI's accepted readings, OCR readings and the server job;
  - a summary: business, period, currency, confidence and the report summary.
- **Reopening** re-runs the same deterministic restore as a reload, from the documents and the bundle, with no model call. A server job is re-checked against its processing ID.
- **Data:** `supabase/sql/workspace-v6-saved-runs.sql`.
  - `saved_runs` and `saved_files`.
  - Functions: `plan_save` and `save_run` (the server passes the organization and member after checking the session); `history`, `saved_run` and `delete_run` (token-checked: own runs, or Admin and above).
  - Free-plan cap: 900 MB of files and 300 MB of rows per organization. Over it, the run is saved without its documents and cannot be reopened.
  - Deleting is audited (`run.deleted`) and removes documents no other saved run uses.
- **Code:**
  - server jobs save themselves (`lib/server/processing/jobs.ts`, which calls `lib/server/history/save.ts`);
  - browser runs post to `/api/workspace/history` (`components/demo/save-run.tsx`);
  - file store: `lib/server/files/store.ts` (Storage, or `.local/dev/files` locally);
  - routes: `/api/workspace/history[/:id[/document/:i]]`;
  - page: `/history` (`components/workspace/history.tsx`);
  - `openSaved` in `components/demo/context.tsx`, and a "Saved run" chip in the banner.
- **Production order:** create the private bucket, apply v6, then deploy.

## Customise dashboard — 11 November 2026, retired on 8 December 2026

**Retired:** Today replaced Overview and is the same for everyone, so the editor and its cards are gone from the app. The preferences route, the SQL functions and the saved layouts stay as they are, and nothing reads them. The rest of this section describes how it worked.

Each signed-in person can show, hide and reorder the Overview cards. The layout is saved per member and follows them to any device. See the "Member preferences" section of [docs/architecture/workspace-roles.md](../architecture/workspace-roles.md).

- **Cards:** the five original cards, in the original order by default. Three optional cards start hidden: largest counterparties, reconciliation summary, and last processing runs (Admin and above only, from the Technical log).
- **Editor:** "Customise dashboard" on Overview has a show/hide switch and Up/Down buttons for each card, all usable from the keyboard. The dashboard previews changes live; Done saves, Cancel discards, and Reset to default restores the default.
- **Data:** `supabase/sql/workspace-v4-preferences.sql`, one strict layout shape checked by the route, the function and the table (`lib/dashboard/layout.ts`). **Applied to FinGence-Production on 12 Nov 2026** (migration `fingence_workspace_v4_preferences`, on the owner's go-ahead), and verified there: RLS is forced, only the service role may execute the functions, and an unknown card is refused. With the workspace off, the layout is kept in the browser.
- **Locally:** `scripts/dev-store.mjs` applies v4 on every start.

## Claude groundwork for the assistant — 17 December 2026

**Off unless `FINGENCE_CLAUDE_TASKS` names `assistant`.** Production has named it since 19 December 2026, with the owner's own key; Preview has neither.

- **Saved periods on the server:** `lib/server/agent/saved-period.ts` rebuilds a saved run from its stored documents, with the reader's own permissions. Tests compare every tool's result with what the browser gives.
- **Client:** `askClaude` in `lib/server/ai/claude.ts`. See [ai-calls.md](../ai-integration/ai-calls.md).
- **Task loop:** `runAgent` and `askAgent` in `lib/server/agent/`, with 23 read-only tools, at most 12 requests or 240 seconds.
- **Fin:** `/api/ai/agent` (`lib/server/agent/http.ts`) takes a saved run's ID and the question, rebuilds the period and streams the lookups, then the checked answer. `lib/fin/agent-client.ts` decides who answers when Claude does not: the Groq path only when Claude is unavailable or cannot read the run, otherwise the fixed rules. With the setting off, Fin works exactly as before.
- **Needs:** the workspace on, a signed-in member, and a run saved to History with its documents. One question at a time for each person.
- **The two local chats** (`finance-chat`) use the same loop and checks, each with one lookup of its own: the finance chatbot (`pnpm poc:groq`) reads totals and counts from its open source (`lib/server/poc-finance-qa/claude-chat.ts`), and the notes chat (`pnpm demo:groq`) quotes whole lines of the local notes (`lib/server/obsidian-demo/claude-chat.ts`). Their Groq path keeps its review before sending, and takes over only when Claude is unavailable. The hosted finance chat (`docs/integration/finance-chat-hosted.md`) is not built.
- **Question filter:** `openCheck` in `lib/fin/question-filter.ts` lets through what a tool can answer, including the categories a period's books use. `preCheck` is unchanged and still guards the Groq path.
- **What needs a person:** the `needs_you` tool gives the same list as Today (`needsYou` in `lib/demo/attention.ts`). An answer about what is open must cite it, or the check `CHECK_OPEN_ITEMS` stops it.
- **Answer check:** `checkAnswer` in `lib/fin/answer.ts`. Code fills in every figure.

## Technical log and the AI-call door — 11 November 2026

- **The door.** Every AI model call goes through `withAiCall` in `lib/ai-calls/`. It records metadata only: feature, model, key name, tokens, cost, time, outcome and who. The strict contract (`lib/ai-calls/contract.ts`) rejects anything else.
  - Wired in: `structuredCompletion` (layout reading, Finance Q&A, report commentary) and both ingestion experiments.
  - `tests/ai-calls/guard.test.ts` fails the build for a direct provider call.
  - The teammate guide is `docs/ai-integration/ai-calls.md`, with a paste-in prompt for their AI assistants. `AGENTS.md` points to it.
- **Who.** Routes set the caller with `runAsCaller(aiCaller(principal), …)`; server jobs record their member.
- **Data:** `supabase/sql/workspace-v3-log.sql`.
  - `jobs.member_id`.
  - Finished jobs stamp their ingestion run with the organization and member; before this, hosted runs never reached Operations.
  - `fingence_workspace.ai_calls`, kept 90 days.
  - `fingence_workspace_log`, Admin and above.
  - It must be applied on Production **before** this code deploys: a job submitted by a signed-in member calls the four-argument `fingence_processing_create_job`.
- **Page:** `/log`, "Technical log", in the account menu. It has 7-day tiles, AI calls per day, a plain-language timeline with run and call detail, filters for feature, person, AI only and problems, and a CSV export. Operations keeps the controls; its Runs list moved here.
- **Locally:** without a database, calls go to `.local/ai-calls/YYYY-MM-DD.jsonl`. `scripts/dev-store.mjs` applies v3 on every start.

## Optional ML forecast challenger (MLForecast + XGBoost) — 7 November 2026

`/forecasting` can show an experimental XGBoost forecast beside the unchanged deterministic baseline. Contract, setup and the demo-data result: [docs/architecture/ml-forecast-v1.md](../architecture/ml-forecast-v1.md).

- **Off by default:** needs `FINGENCE_ML_FORECAST=1` and the local Python runtime in `requirements-ml.txt`; never enabled on Vercel. Without it the route is 404 and the page is as before.
- **Never the primary forecast:** the baseline stays primary; both are scored in exact cents on the same months, and the challenger inherits all baseline refusals. Needs 12 consecutive months.
- **Boundary:** only monthly totals in integer cents reach the worker (`scripts/ml_forecast.py`); its result is schema-validated twice and rejected unless its months line up with the baseline's.

## Document evidence view — 6 November 2026

On the Documents page, each processed document can be shown side by side with what FinGence read from it. See [docs/architecture/document-evidence-view-v1.md](../architecture/document-evidence-view-v1.md).
- **Left:** the PDF pages, photo or table, with every read cell coloured by its field.
- **Right:** the verified records, each linked to its source line.
- The lines the AI model was shown are marked, and so are the cells where the OCR passes disagreed.
- Built from `ProcessedDocument.reading` and `ExtractedSource.geometry`. Processing results and IDs are unchanged.

## Server processing jobs, stored results and the Management console — 5 November 2026

Checkpoint 10 (#78). Processing can run as server jobs; the contract is [docs/architecture/server-processing-v1.md](../architecture/server-processing-v1.md).

- **Jobs:** `POST /api/processing/jobs` answers 202 with a job ID and runs the unchanged pipeline after the response (`lib/server/processing/jobs.ts`). The AI layout reader is called in-process from the shared budget (`lib/server/ai/interpret.ts`), and PDFs and scans are read on the server.
- **Stored results:** a finished job stores, in one transaction, its ingestion run (verified records), its reconciliation and anomaly results and every flagged item (`lib/processing/job-result.ts`, schema `fingence_processing`, `supabase/sql/processing-jobs-v1.sql`). Uploaded documents are never stored.
- **Re-check:** the browser re-runs the pipeline on the same documents with the job's accepted readings and must reach the job's processing ID, or nothing is shown.
- **Management console:** `/management` lists jobs and flagged items and pauses or resumes processing; a pause refuses new jobs with 423 and the reason Finance users see.
- **Hosted PDFs and scans:** the job route's function includes the files pdf.js and tesseract.js load at run time (`outputFileTracingIncludes`); `pnpm check:job-trace` proves the traced files alone read a PDF and a scan.
- **Off by default:** without `FINGENCE_PROCESSING_JOBS=1` the app is the browser-only demo exactly as before. Locally, `node scripts/dev-store.mjs` runs the same migrations in PGlite. Not applied to Production: the migration and the Vercel switches are owner decisions, and the console has no sign-in until #74.

## Several months and any currency end to end; anomalies resolved autonomously — 5 November 2026

`/data` now processes several months and any one stated currency through every stage (checkpoint 9, #78). The contract is [docs/architecture/multi-period-processing-v1.md](../architecture/multi-period-processing-v1.md).

- **Scope:** `scope.period` is a month or a `YYYY-MM/YYYY-MM` range, and `scope.months` lists the statement months.
- **Reconciliation:** every month both documents cover is reconciled (`outputs.periods`), with a combined whole-run snapshot (`outputs.reconciliation`). Months only one side covers are reported (`outputs.notReconciled`).
- **Anomalies:** every anomaly candidate is checked against the books (`lib/anomalies/resolve.ts`). A record the ledger also shows is confirmed; only one the books cannot confirm is flagged to the technical team.
- **Samples:**
  - The March MYR sample keeps its figures and now completes with nothing flagged.
  - A new quarter sample (DEMO-002, January–March 2026, SGD; `scripts/generate-quarter-documents.mjs`) shows timing differences clearing across months and one flagged payment.

## Workspace: SAIC users only, three stacked roles — 11 November 2026

The hosted workspace is in [docs/architecture/workspace-roles.md](../architecture/workspace-roles.md): Supabase schema `fingence_workspace` (`supabase/sql/workspace-v1.sql`, then `workspace-v2-saic.sql`), `lib/server/workspace/*` and `proxy.ts`.

- **Roles:** Finance user < Admin < Superadmin, each including the one below; each manages only people below their own role. Management (Technical) is retired.
- **SAIC only:** one organization, sign-in required for every page and API. Since 18 December the public page (above) is the one exception.
- **Admin:** `/team` (Finance users) and `/operations` (runs, checks, model receipts, sessions, pause). **Superadmin:** also Admins, the audit trail and the AI switch.
- **Switch:** on with `FINGENCE_WORKSPACE=1`; v2 is not yet applied to Production.
- **Replaces:** the env-gated `/management` console (off when the workspace is on). The local-only M5 `/admin` and `/enroll` are unchanged.

## Reconciliation layer v1 — 4 November 2026

The reconciliation layer is `lib/reconciliation/reconcile.ts` (`reconcile`): verified bank and cash-ledger records in, a fully resolved reconciliation out. Its contract is [docs/architecture/reconciliation-layer-v1.md](../architecture/reconciliation-layer-v1.md).

It is **autonomous** and has no review queue. Each month goes through the unchanged matcher. The layer then links one transaction recorded on different days or in different months, and gives every exception one resolution:

- matched late or by amount;
- a timing difference, cleared or still open;
- a balanced correcting entry, prepared and never posted;
- unexplained, which is the only outcome flagged, and is flagged to the technical team.

The layer accepts several months and any one currency; since 5 November the `/data` pipeline uses that scope too (see the entry above). On the March sample its snapshot and statement are unchanged. All 9 exceptions are resolved, 6 correcting entries are prepared, and 0 items are unexplained. The Reconciliation page shows "What FinGence did" in plain language.

## Ingestion layer v1 — 5 November 2026

The ingestion layer is `lib/document-ingestion/ingest.ts` (`ingestDocuments`): documents in, verified records out. Its contract is
[docs/architecture/ingestion-layer-v1.md](../architecture/ingestion-layer-v1.md).

- **Formats:** CSV, XLSX, text PDF, scanned PDF and images. Real-statement layouts are handled, and the ingestion scope accepts several months and any stated currency.
- **Durable store:** Supabase FinGence-Production, schema `fingence_ingestion` (`supabase/sql/ingestion-layer-v1.sql`), through `POST /api/ingestion/runs`. It needs `FINGENCE_INGESTION_STORE=1`, `SUPABASE_URL` and `SUPABASE_SECRET_KEY`.
- **Evaluation (6 Nov 2026, run 5):** [docs/evaluation/automated-ingestion-evaluation.md](../evaluation/automated-ingestion-evaluation.md). Targets were fixed before the run. 0 false acceptances in 96 scored documents; all 2,570 accepted records exact; 11/11 invalid documents refused. The held-out layouts reached 12/24 digital accepted, under the 80% target; the causes and remedies are listed there.
- **Benchmark:** see [docs/integration/ingestion-benchmark.md](../integration/ingestion-benchmark.md). Full rerun 5 Nov 2026 (run 4): 67 documents, 0 false acceptances. All 24 generated digital documents and all 10 FinGence samples were accepted exactly. Quarantines that remain are OCR digit misreads and AgamiAI statements whose own balances break. For OCR only, a currency code with one wrong-case letter ("UsD") is read as its ISO code and disclosed.

## AI M3: PDF statements and scans — 4 November 2026

`/data` ingests CSV, XLSX, PDF (text or scanned) and PNG/JPEG:

- `lib/interpretation/extract.ts` reads text PDFs through pdf.js, and scans and images by OCR in the browser (tesseract.js, two passes);
- `positioned.ts` places the words into a table by geometry alone;
- an extracted document always goes through the AI proposal and the gates, plus the date-order and arithmetic-anchor gates;
- `verifyWithDisputes` may resolve a figure the two OCR passes disagree on. It searches one-cell and two-cell corrections every time, and accepts only when every passing choice gives the same dates and signed amounts.
- The arithmetic anchor for an extracted document (tightened 5 Nov 2026 after Codex review):
  - each stated total is bound to the side it names, by the column it sits under or by its label read for the document's role (a bank's debit is money out, a ledger's debit is money in);
  - a running balance confirms the first amount only together with a stated opening balance.

Groq calls alternate between `GROQ_API_KEY` and `GROQ_API_KEY2` (#70); the second key adds capacity only when it is from a different Groq organization, since limits are per organization. See the M1 runbook section "PDF statements and scans".

## Proposed bank reconciliation statement — 4 November 2026

`lib/poc-reconciliation/statement.ts` (`buildStatement`, exposed as `ProcessingContext.outputs.statement`) classifies every open
exception by a stated deterministic rule:

- deposit in transit;
- unpresented cheque;
- bank charge, receipt or payment not in the ledger;
- ledger amount error (with a transposition hint);
- duplicate ledger posting;
- reference-only;
- otherwise UNEXPLAINED.

Each item goes on the bank or ledger side, and three identities are proven: the exceptions' effects equal the difference,
each record is listed once, and adjusted bank − adjusted ledger = unexplained. Matcher outcomes are unchanged and nothing is
cleared or posted. On the Phase 1 sample both adjusted movements are MYR 29,644.41, with MYR 0.00 unexplained. The statement is
shown on Reconciliation and in Reports.

## AI management commentary on Reports — 4 November 2026

With the gateway on, Reports offers an AI-written commentary, built in `lib/grounded-qa/commentary.ts`:

- FinGence runs fixed queries over the verified records;
- one M2 answer-stage call words up to five sentences;
- the M2 `verifyAnswer` gates fill every figure or withhold the text.

The deterministic summary is unchanged. See the [M2 runbook](../integration/fingence2-ai-m2-grounded-qa.md).

## FinGence 2.0 AI M3 step 1: Excel workbooks — 4 November 2026

`/data` accepts `.xlsx` files. Each worksheet holding a table becomes one document, converted to text deterministically by
`lib/interpretation/workbook.ts`:

- verbatim text;
- stored number digits, at Excel's 15-significant-digit precision;
- ISO dates;
- blocks padded as in a CSV export.

It then goes through the unchanged exact-signature, M1 interpreter and gate path. `ProcessedDocument.source` records the
workbook's SHA-256, worksheet number and conversion notes. Sample: `public/demo/unfamiliar/rimba-demo-kitchen-march-2026.xlsx`.
Details are in the [M1 runbook, "Excel workbooks"](../integration/fingence2-ai-m1-layout-interpretation.md).

## FinGence 2.0 AI M2 grounded financial Q&A — 2 November 2026 (in progress)

[M2 architecture](../architecture/fingence2-ai-m2-grounded-qa.md) and [runbook](../integration/fingence2-ai-m2-grounded-qa.md),
branch `claude/fingence2-ai-m2-grounded-qa` stacked on M1 `ef18819`. `/ask` gains an "AI-assisted (verified)"
mode only when the M1 gateway is available. The model plans catalogue-bound deterministic queries
(`lib/grounded-qa/tools.ts`) and writes answers whose figures are placeholders filled from verified facts;
`lib/grounded-qa/gates.ts` withholds anything else, and the rule-based answerer stays the default and fallback.
`/api/ai/ask` shares M1's switch, budget and request bounds (`lib/server/ai/{groq,request,grounded-qa}.ts`).

## FinGence 2.0 AI M1 layout interpretation — 2 November 2026

[AI roadmap and model selection](../architecture/fingence2-ai-roadmap.md) and the
[M1 runbook](../integration/fingence2-ai-m1-layout-interpretation.md). Groq `openai/gpt-oss-120b`
proposes the layout of unfamiliar bank statements and cash-account ledgers (strict JSON schema;
it never supplies amounts). `lib/interpretation/gates.ts` accepts a proposal only when every row of the
original bytes re-derives it; the canonical Phase 1 pipeline then runs unchanged. The role, a signed
column's convention and a ledger's cash account must be stated by the document's content, never taken on
the model's word or from the file name. The model emits the v2 union contract (`modelProposalSchema`);
`parseProposal` flattens it (legacy flat proposals still accepted for replays). The gateway `/api/ai/interpret` is 404 unless `FINGENCE_AI_GATEWAY=1` and
`GROQ_API_KEY` are set, and on Vercel also a durable budget store (`FINGENCE_AI_BUDGET_REST_URL`/`_TOKEN`,
`lib/server/ai/budget.ts`: per-client, global and daily-USD limits, fail-closed); without it the app is
exactly Phase 1. Production enablement is an owner decision.

## FinGence 2.0 Phase 1 connected synthetic demo — 1 November 2026

[Phase 1 runbook](../integration/fingence2-phase1-demo.md): hosted and plain `pnpm dev` open with
no sign-in. `/data` processes a bank statement + cash-account ledger (+ optional bank history) in
the browser in one action; Overview (now Today), Transactions, Reconciliation, Analytics, Anomalies,
Forecasting, Reports and `/ask` read the same verified processing context. Shared pure engine
`lib/poc-reconciliation/engine.ts` (server wrappers unchanged in behaviour). Local authenticated
stacks are unchanged; the C1 page is at `/data/c1`. Phase 2/3 contracts:
[processing architecture](../architecture/fingence2-processing-architecture.md). Still 69 probes.

## Issue #49 combined Finance demonstration — 31 October 2026

[Combined review and Q&A walkthrough](../integration/poc-review-qa-integration.md) retains both
reviewed histories, connects source-pair-bound human review metadata read-only to Finance Q&A,
and preserves original matcher outcomes/figures and management PDF. Explained never means
matched or cleared. Rule-based, no live AI; local synthetic only; **69 Production probes**.


## Issue #45 local exception annotations — 31 October 2026

[Finance reconciliation review](../integration/poc-reconciliation-review.md) adds persistent
Open/Investigating/Explained/Escalated annotations with explanations, history and optimistic
conflicts. Original matcher statuses, counts, source evidence and financial JSON stay immutable.
This is optional human exception review, not routine ingestion mapping or financial approval.
Local Finance only; separate annotation aggregates are available for future composition.

## Issue #46 Finance questions — 31 October 2026

[Finance questions runbook](../integration/poc-finance-questions.md): under `pnpm poc:dev`,
`/finance-questions` answers eight fixed intents (totals, cash movement, bank−ledger difference,
matches, records to review, anomaly candidates, monthly history, cash baseline) from the
selected Finance-authorized upload, with source SHA, scope and evidence links. Rule-based, not
live AI; profit/ratio/advice/fraud/cause questions are refused. Typed narration contract only
(`lib/poc-finance-qa/narration.ts`); no provider call. Local synthetic only; the branch originally had 67 probes; the combined candidate has 69.

## Issue #38 integrated Saturday PoC — 31 October 2026

[Two-journey integration walkthrough](../integration/poc-saturday-integration.md) combines
source-backed Transactions/Analytics and the measured cash forecast above the PR #35 fallback.
Shared source/business selection links the actual uploaded data across views. March-only
forecasting remains unavailable; full-file reconciliation cannot inherit the March bank SHA.
All six original forecasting commits are retained. Local synthetic only; 63 Production probes.

## Issue #36 source-backed PoC views — 31 October 2026

[Uploaded-source Transactions and Analytics](../integration/poc-source-insights.md) adds
read-only Finance-scoped source exploration, exact monthly cash movement, observed trends
and source-bound anomaly/reconciliation context. It reuses existing uploaded bytes and
M3/M5 access controls. No new accounting classification, forecast, live inference or hosted
financial access is enabled. The older M3/Production page branches remain intact.

## Issue #37 cash forecast — 31 October 2026

[Cash forecast runbook](../integration/poc-cash-forecast.md): under `pnpm poc:dev`, `/forecasting`
replaces the mock with a deterministic six-month-mean baseline over the Finance-uploaded source,
with rolling-origin WAPE/MAE backtests (pooled receipts 18.01%, payments 9.81%, net 52.85% —
worse than last month's 46.90%). Bank receipts/payments only; not AI, revenue or a cash flow
statement. GET-only, Finance-only, audited; without the PoC the page shows the current run (the illustrative page went on 19 December 2026).

## Issue #34 combined local PoC — 31 October 2026

[Combined financial intelligence runbook](../integration/poc-combined-financial-intelligence.md)
is the current entrypoint for reconciliation → anomalies → combined PDF/JSON on one local
server/database/Finance session. The optional report reader is now wired with exact bank SHA
and tenant/business/period/currency matching. Older branch-specific "not wired" statements
below are historical. March-only input yields 14 anomaly candidates; 9 applies to the March
selection from the full 6,000-row input. Production remains isolated.

## Issue #30 local PoC addition — 31 October 2026

The additive bank/GL source contract, authenticated local API and demonstration instructions
are in [poc-reconciliation.md](../integration/poc-reconciliation.md). The authoritative shared
type is `FinancePoCReconciliationV1` in `lib/poc-reconciliation/contracts.ts`. This deterministic
synthetic source-pair path does not replace C1/V2 records or enable hosted financial APIs.
All older dated status statements below retain their historical meaning.

Updated 27 October 2026. Start here before editing or consuming this repository.
This guide describes the source introduced by [PR #4](https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/pull/4),
including Increments 01–03B. Check that PR and the actual checkout for merge/CI state;
check the Vercel deployment's source SHA before claiming a hosted release. Dated status
statements elsewhere are historical; they do not override this guide or the actual code.

## PoC anomaly review and management report (31 October 2026, issue #31)

[Anomaly review and report](../integration/poc-anomaly-review-report.md): on the local M5 stack,
`/anomalies` replaces the mock with transparent rules over a Finance-uploaded synthetic source CSV,
explicit audited review decisions, and a downloadable PDF/JSON management report. Reconciliation is
quoted only from a `FinancePoCReconciliationV1` snapshot (Codex, #30); until wired it reads unavailable.

## M5 development checkpoint (31 October 2026)

[Local tenant administration](../integration/v2-m5-tenant-administration.md) adds `/admin`
and `/enroll` (`pnpm m5:dev`): OS-owner organization bootstrap with a one-time Admin code,
Admin-issued single-use enrollment into inactive memberships, role/activation changes,
session revocation, account suspension separate from membership, and an organization audit.
Suspension is enforced by the shared session resolver; legacy M3 management delegates to M5.
Local only; no hosted identity, Production users or audit migration.

## M4 development checkpoint (30 October 2026)

[The M4 provider boundary and evaluation](../integration/v2-m4-model-boundary.md) connect
recorded controls and a separately authorized one-shot Groq CLI to the same M2 verification,
V2 persistence and M3 consumers. The browser remains RECORDED_TEST; no M4 live inference
has run. Durable dispatch uncertainty, shared quotas and source/tenant-bound authorization
remain fail closed. This is a stacked development checkpoint, not a hosted activation.

## M3 development checkpoint (30 October 2026)

[The connected M3 consumers](../integration/v2-m3-financial-consumers.md) now present
one tenant-owned verified V2 selection in the actual local Transactions, Analytics
and Reports pages, with exact source calculations, chart/date grouping, downloadable
JSON and deterministic sourced answers. Local scoped management implements the three
roles; hosted identity, economic publication and live inference remain disabled.
This is a stacked feature checkpoint, not a main/Production release.

## M2 development checkpoint (30 October 2026)

The local-only V2 tenant financial pipeline is documented in
[the M2 runbook](../integration/v2-m2-tenant-financial-pipeline.md). Its `/ai-ingestion`
workspace connects actual extraction and independent verification to owned V2 persistence,
exact source calculations, JSON export and deterministic questions. Interpretation is
explicitly SIMULATED; live inference and financial publication remain disabled. This
section describes the feature branch, not a merged or hosted release.

## What is available

- **Stable deterministic path:** CSV/XLSX → reviewed mapping/conventions → validation →
  normalized VALID/WARNING records → C1 projection → actual analytics on the Data page.
  Reprocessing uses C2 fresh execution context and replaces that dataset's previous result.
- **Experimental local V2:** CSV/XLSX/PDF/PNG/JPEG → evidence → proposed financial rules →
  deterministic materialization → independent verification. Source availability on `main`
  does **not** enable hosted AI. The experimental pages and their APIs deny production.
- **Backend/security:** grouped persistence, scoped read composition and audit storage are
  server modules verified locally. See [P2 local integration](../integration/p2-backend-security.md).
  Production identity/membership, tenant ownership, hosted persistence and client accounting
  approval remain incomplete. Do not expose financial endpoints without those boundaries.
- **V2-I1 local integration:** [experimental automated processing and persistence](../integration/v2-i1-local.md)
  joins V2 verification to a disposable local database. It does not make results eligible
  for production financial publication or provide real application authentication.
- One genuine Groq request has been executed. It produced six correct mappings but null
  conventions and incorrect context references: zero accepted, two unresolved rows.
  03B refined instructions offline; improved live accuracy remains unmeasured.

## Product naming

The product name is **FinGence** (Finance + Intelligence), including browser metadata,
navigation, logos and report mastheads. The package identifier is `fingence-finance-intelligence`.
Current URL: [fingence-financeintelligence.vercel.app](https://fingence-financeintelligence.vercel.app/).
The old [finsight-financeintelligence.vercel.app](https://finsight-financeintelligence.vercel.app/)
remains a production alias; it is a legacy hostname, not the current product name.
The academic project title remains **Finance Intelligence: AI-Driven Financial Analysis and
Automated Reporting**. Historical FinSight release text/identifiers are retained as evidence.
Compatibility names such as `FINSIGHT_*` environment/test variables and the existing database
`application_name` are technical identifiers, not a second product name; do not rename them
incidentally and break callers or operational tracing.

## Stable C1/C2: use the public ingestion module

Import from [`lib/ingestion/index.ts`](../../lib/ingestion/index.ts). It exports:

| Exact exports | Responsibility |
| --- | --- |
| `inspectFile`, `createDataset`, `isDuplicateFile`, `sanitizeFilename`, `READER_LIMITS` | Existing bounded CSV/XLSX readers and file/dataset identity |
| `profileDataset` | Source profiling; no accounting approval |
| `suggestMapping`, `overrideMapping`, `approveMapping`, `mappingErrors` | Deterministic suggestions and explicit review |
| `ingestDataset(dataset, mapping, options, context)` | Caller-supplied context; authoritative validation/normalization |
| `ingestDatasetRun(dataset, mapping, options, providers?)` | C2: one fresh ID/time pair for each attempted execution |
| `consolidate(results)` | Existing retained-result replacement/order; not reconciliation |
| `createAcceptedDataPayload(results)` | Pure C1 projection; no execution, ID/time generation or persistence |
| `canonicalCSV`, `rejectedCSV`, `evidenceJSON` | Existing serializers; full evidence JSON is not the C1 API payload |

All models/defaults are exported from [`models.ts`](../../lib/ingestion/models.ts).
Primary types: `Dataset`, `ColumnMapping`, `IngestionOptions`, `IngestionContext`,
`IngestionResult`, `CanonicalTransaction`, `Provenance`, `ValidationIssue`, `QualitySummary`.
C2's `IngestionRunProviders` has optional `idFactory` and `now` functions. Failed attempts
may consume context but store no result. Inspection, projection and exports generate none.

C1's exact types are in [`accepted-data.ts`](../../lib/ingestion/accepted-data.ts):
`AcceptedDataPayload`, `AcceptedDataset`, `AcceptedDatasetSummary`, `AcceptedTransaction`,
`AcceptedWarning`. Supported schema/ruleset are deliberately pinned to **0.1 / 0.1**.
The complete field contract is [here](../ingestion/accepted-data-contract.md); do not redefine it.
The smallest actual C1 JSON, from `createAcceptedDataPayload([])`, is:

```json
{"schema_version":"0.1","ruleset_version":"0.1","datasets":[]}
```

For nonempty data each dataset has `dataset_id`, `source_system`, `source_file`,
`source_sheet`, `file_sha256`, `ingestion_batch_id`, `ingested_at`, `normalized`, `summary`.
Rows retain exact canonical financial/date fields, row identity, statuses, warning scalars
and approved transformations. `derived_ledger_net`, raw/staging/candidate records, mapping
options and rejected evidence are deliberately absent. See the executable
[C1 example](../../examples/ingestion/accepted-data.ts) and
[team analytics example](../../examples/integration/team-reuse.ts).

TypeScript types are not external JSON validation or authorization. C1 consumes trusted
engine-produced `IngestionResult[]`; backend APIs must enforce their own trust boundary.

## Experimental V2: reuse these exact entrypoints

| Path / exports | Version / purpose |
| --- | --- |
| [`contracts.ts`](../../lib/ai-ingestion/contracts.ts), `extractDocument` in [`extract.ts`](../../lib/ai-ingestion/extract.ts) | Increment01 `v2-evidence-0.1`, `v2-blueprint-0.1`, `v2-result-0.1`; preserved earlier path |
| [`increment-02/contracts.ts`](../../lib/ai-ingestion/increment-02/contracts.ts) | `SemanticEvidence` (`v2-evidence-0.2`), `semanticBlueprintSchema` (`v2-blueprint-0.2`), `SemanticVerification` (`v2-verification-0.2`) |
| [`extractSemanticEvidence(input, filename)`](../../lib/ai-ingestion/increment-02/extract.ts) | Current shared four-format extraction; original cells and source page/sheet/row/region coordinates |
| [`terminologyRegistry`, `POLICY_VERSION`](../../lib/ai-ingestion/increment-02/registry.ts) | Policy `experimental-financial-terminology-0.2`; synthetic, not client-approved accounting policy |
| [`planSchema`, `requestPlanSchema`, `prepareRequest`, `materializePlan`](../../lib/ai-ingestion/increment-03/plan.ts) | `v2-plan-0.3`, prompt `rule-guidance-0.3b`; source-derived header/context IDs; exact source-value binding |
| [`verifySemanticBlueprint(bundle, input, origin?)`](../../lib/ai-ingestion/increment-02/verify.ts) | Independent evidence/policy/coverage/financial authority; model confidence grants no acceptance |
| [`createSemanticTemplate`, `rebindSemanticTemplate`](../../lib/ai-ingestion/increment-02/reuse.ts) | Only verified nonempty blueprints; fresh evidence is rechecked; reuse is not inference |
| [`processLiveDocument03`, `Run03`](../../lib/server/ai-ingestion/increment-03/service.ts) | Server-only `v2-run-0.3` orchestration; registered synthetic bytes only |
| [`GroqProvider03`, `OllamaProvider03`, `Receipt03`](../../lib/server/ai-ingestion/increment-03/providers.ts) | Explicit provider origin, bounded dispatch/usage, no automatic retry/fallback |

`POLICY_VERSION` is defined in `increment-02/contracts.ts` and consumed by the registry.
Zod schemas validate the declared proposal structure. `requestPlanSchema(evidence)` produces
the narrower per-source ID constraints; `prepareRequest` generates its JSON Schema.
Those checks are separate from financial verification. Do not create competing schema copies.

Complete synthetic input/output examples are retained in the [original 03 evaluation traces](../ai-ingestion/increment-03/evidence/traces/heldout/01.json).
The [actual failed proposal](../../tests/fixtures/ai-ingestion-03/first-live-failed-proposal.json)
is schema-valid `v2-plan-0.3` with `conventions: null`; materialization must still stop.
An **excerpt**, not a complete run object, for unavailable inference is:

```json
{"version":"v2-run-0.3","mode":"NOT_EXECUTED","promptRevision":"rule-guidance-0.3b","proposal":null,"blueprint":null,"verification":null,"receipt":null}
```

`LIVE_GROQ`, `LIVE_OLLAMA`, `RECORDED_TEST` and blueprint reuse remain distinct. The earlier
`LIVE_OPENAI` seam is preserved, not evidence of an executed OpenAI experiment. The seen
h01 case cannot be counted as independent generalization evidence. Evaluation labels and
recorded proposals stay outside runtime inference inputs; never send the full workbook/oracle.

## Record meaning and financial invariants

| Path | Accepted | Rejected | Unresolved |
| --- | --- | --- | --- |
| Stable ingestion/C1 | VALID + WARNING; warnings survive projection | Kept in `records`/evidence; never C1 `normalized` | No new C1 status; resolve choices before approved execution |
| Experimental semantic V2 | `verification.accepted`: machine-verified experimental records, VALID/WARNING | `verification.rejected`: known validation failures with evidence/issues | `verification.unresolved`: unsupported/ambiguous interpretation, coverage, assumptions or evidence; not silently accepted or rejected |

V2 document decisions (`VERIFIED`, `PARTIAL`, `NEEDS_REVIEW`, `REJECTED`) are not C1 row
statuses. A rejected proposal can leave all observed rows unresolved rather than rejected.
`FinancialValues` deliberately omits full canonical provenance and ledger net; it is not a
`CanonicalTransaction`. Never cast it to one.

Money and identifiers remain exact **strings**, including leading zeros. Transaction,
posting and canonical dates retain separate meanings. Preserve monetary basis, literal
source sign/direction, currency origin and approved transformations. Bank movements are
not general-ledger sides, revenue/expense or universal cash flow. Do not calculate complete
ledger totals without reviewed interpretation metadata; show unavailable/partial status.

`source_row_id` is lineage, `ingestion_batch_id` is execution identity, backend IDs are
persistence identity, and economic/reconciliation identity is downstream. None substitutes
for another. PDF/image coordinates must remain actual page/box evidence, never invented rows.

## Local runtime and provider boundary

Node **24.x**, pnpm **11.19.0**; pinned Next.js **16.4.1**. CSV/XLSX reuse the existing
TypeScript readers. PDF (digital/scanned) and PNG/JPEG use the local Python **3.12**
Docling/RapidOCR worker and existing model cache; dependencies are pinned in
[`requirements-ai.in`](../../requirements-ai.in) / [`requirements-ai-lock.txt`](../../requirements-ai-lock.txt).
Bounded experimental limits are documented in [03 architecture](../ai-ingestion/increment-03/architecture.md).
Windows/WSL instructions are [here](../ai-ingestion/increment-03/windows.md); execution there is not claimed.

`/ai-ingestion`, `/ai-ingestion/live`, `/ai-ingestion/developer` and corresponding
`/api/ai-ingestion`, `/api/ai-ingestion/live`, `/api/ai-ingestion/developer-replay` are
local-development experiments. Production/Vercel must deny them even if enable flags exist.
Local guards require development mode, local flags, loopback/same-origin access and no VERCEL
environment. These are PoC isolation controls, not complete authentication/RBAC.

Do not introduce keys, environment files, quota ledgers or private runs into Git/client
bundles/deployment traces. Existing ignore/trace exclusions cover those files and test/docs
labels. Local CLI defaults disable dispatch and do not load credentials. A usable key is
not dispatch authorization. Groq is fixed to `openai/gpt-oss-20b`, strict output, zero SDK
retries, with durable conservative quota accounting; no paid fallback is authorized.
Both temporary keys were revoked. Follow the [unexecuted second-request protocol](../ai-ingestion/increment-03/second-experiment-03b.md)
only after fresh secure-setup and dispatch authorization. Do not create credentials or pull models.

## Ownership and reusable integration recipes

**Chia:** deterministic ingestion/C1/C2 and experimental evidence/rules/materialization/verifier.
Review changes to these boundaries through their source/tests; do not recreate the pipeline.

**Celester:** backend/API, permanent IDs, persistence lifecycle, grouped atomic attempts and
supersession. Current server recipe (actual service, not a public API):

```ts
import { createGroupedPersistenceService } from "./lib/server/persistence/grouped";
// database is a server-owned TransactionDatabase; attempt_id is allocated before the transaction.
const receipt = await createGroupedPersistenceService(database)
  .persistGroupedAttempt({ attempt_id, results }); // full trusted IngestionResult[], NOT C1 or V2
```

Keep all datasets atomic, per-source batch/filename provenance, COMPLETED_EMPTY children and
unknown-COMMIT investigation. Never retry an uncertain attempt automatically. Existing
[grouped tests](../../tests/integration/grouped-consultation.test.ts) and
[schema migrations](../../supabase/sql/c3b1-grouped-persistence-upgrade.sql) are the authority.
Hosted schema migration is separately authorized; this merge performs none. Future external
C1 input requires a reviewed backend DTO/validator/mapper, not reconstructing raw evidence.

**Frederick:** use `analyzeAcceptedDataPayload(payload, warningPolicy, reviewedConventions?)`
from [`accepted-data-adapter.ts`](../../lib/analytics/accepted-data-adapter.ts), or preserve
`analyzeIngestionResults(results, warningPolicy)` for trusted full results. The executable
[team example](../../examples/integration/team-reuse.ts) uses the actual C1 producer.
WARNING include/exclude is explicit. Ledger interpretation requires dataset-specific
DEBIT_MINUS_CREDIT approval metadata; unavailable values remain null, not fabricated canonical fields.

**Jason:** verified authentication/membership, authorization, backend trust boundary and
protected audit service. Reuse the existing server-only policy/audit helpers:

```ts
import { authorize } from "./lib/server/security/authorization";
const decision = authorize(principal, "financial_record.read", resource);
// principal/resource must be server-resolved, not browser-supplied claims.
// Enforce denial, then construct an allowlisted event via createSecurityAuditEvent
// and send it to Jason's protected sink. Calling the helper alone does not persist an audit.
```

See [authorization tests](../../tests/security/authorization.test.ts) and
[`audit.ts`](../../lib/server/security/audit.ts). Log actions/relevant IDs, not full financial
contents, raw errors or tokens. Do not expose an unauthenticated persistence/inference endpoint.
The [P2 composition](../integration/p2-backend-security.md) requires caller-supplied trusted
identity, membership, ownership, audit database and cursor-key dependencies. Its synthetic
test resolvers do not implement production authentication or authorization.

**Izzat:** consume agreed backend/API reporting DTOs, or the typed in-memory analytics view
from [the team example](../../examples/integration/team-reuse.ts) when explicitly building a
local demonstration. Keep warning indicators and source drill-down. The illustrative
pages went on 19 December 2026; never bring example values back beside processed data. AI reporting output/eligibility remains a separate contract.

Teammate feature branches can contain newer unpublished-to-main interfaces. Inspect their
actual commits before integration; this guide does not merge or certify them. Resolve
compatibility in narrow owner-coordinated changes, preserving contribution attribution.

## Missing V2-to-C1 bridge — not implemented

No exported adapter turns `SemanticVerification.accepted` into C1 or backend transactions.
No example performs such a cast. A separate versioned integration milestone must establish:

1. Supported evidence/policy/schema compatibility and an actual trusted verification result;
   no RECORDED_TEST data may masquerade as live or client-approved output.
2. Complete, truthful dataset/file/worksheet/row/page/region lineage. C1 cannot carry all PDF/image
   geometry today; do not invent `source_row_number`, worksheet or original cells to satisfy types.
3. Fresh execution identity, batch/time/source metadata and identity/reprocessing policy without
   substituting source hashes for backend or economic IDs.
4. A reviewed conversion from nullable experimental financial values to required canonical
   invariants, preserving exact money/IDs/dates, monetary/currency basis, warnings and transformations.
5. Explicit accepted/rejected/unresolved separation, policy/approval evidence, coverage accounting,
   and no silent defaults, reinterpretation or clearing of unknown financial fields.
6. Independent backend validation/security, retention and atomicity; real producer-to-consumer
   tests, negative/fabrication cases, byte/value fidelity and no input mutation.

Any canonical/provenance/financial-policy change is **REQUIRES TECHNICAL REVIEW**. Do not
silently bump schema/ruleset 0.1 or cast V2 records into `IngestionResult` to bypass this gap.

## Verification and known limits

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm lint
pnpm typecheck
pnpm check:server-boundary
pnpm build
pnpm audit --json
node --conditions=react-server scripts/ai-increment-03.mjs doctor
node --conditions=react-server scripts/ai-increment-03.mjs evaluate
node --conditions=react-server scripts/ai-increment-03.mjs evaluate --regression
```

Set the existing `FINGENCE_AI_PYTHON` and optional `FINSIGHT_WORKBOOK_PATH` for configured
OCR/6,000-row local verification; keep the academic workbook outside Git. Fixture locations:
`public/samples/ingestion` (26 source rows, 23 accepted); `public/samples/ai-ingestion*`
(four-format synthetic sources); `tests/fixtures/ai-ingestion*` (evaluation-only labels);
`tests/integration/fixtures.ts` (real producer setup). Never rewrite fixture bytes to pass tests.

03B measured 547 passing / 8 skipped with local OCR/workbook configured. Native PostgreSQL
was unavailable; no hosted tests are implied. New handoff examples have their own tests.
Extraction was 87/87 fields on eight original holdout documents, 242/276 on 26 regression
documents. These are not LLM-interpretation accuracy. Six larger regression requests exceed
the conservative quota and remain blocked. Intermittent bounded extraction failures and
the standalone XLSX WORKBOOK_CONTENT/u8 issue remain documented; do not equate a passing
configured Vitest workbook test with a standalone-runtime fix.

The last 03B audit was nonzero: 0 critical, 4 high, 7 moderate, 1 low. Recheck current audit;
do not suppress findings. See [03B evidence](../ai-ingestion/increment-03/verification-03b.md),
[stable contracts](../ingestion/architecture.md), and dated release reports for actual execution evidence.

## Paste into a coding assistant

> Read AGENTS.md and docs/handoff/CURRENT.md before editing. Inspect the actual exported
> interfaces, ownership and tests in this checkout. Reuse the existing ingestion/C1/C2,
> analytics and V2 evidence/materializer/verifier modules instead of rebuilding them.
> Preserve exact money/identifier/date/provenance semantics and owner boundaries. Never cast
> experimental AI records directly into C1 accepted data, IngestionResult or backend transactions.
> Keep independent verification authoritative; no expected-answer injection or recorded/live
> substitution. No provider credentials, live dispatch, paid fallback, hosted migration or
> production-setting changes without specific authorization. Make narrow, testable commits;
> report actual tests, skips and missing contracts. Dated status documents are historical.
