# FinGence: product requirements

What FinGence must do for a user, when each part counts as done, and what proves it. The reasons are in the [vision](VISION.md).

The last column names what proves each requirement. `tests/docs/product.test.ts` fails if a named file does not exist.

**Status:** describes the product as it stands on 25 December 2026. Each teammate still has to review the rows for their own area.

## What a user can do

| ID | Requirement | Done when | Proved by |
| --- | --- | --- | --- |
| FR-01 | Only invited SAIC members can use FinGence | Every page except sign-in, joining, a password reset and the public page needs a session. A member can sign in, sign out, change their own password, and choose a new one with a reset code if they forgot it | `tests/workspace/workspace.test.ts`, `tests/workspace/password-reset.test.ts` |
| FR-02 | Read a bank statement and a cash ledger without setup | CSV, Excel, PDF, scans and photos are accepted, up to 30 files of at most 4 MB each, where every sheet of an Excel file counts as one, with at most 8 scans or photos (20 scanned pages in all) and 8 layouts that are new to FinGence. On the live site, one run takes about 4.3 MB of files in all. A larger set is refused with the reason, never cut to size. Separate monthly files in any of these formats are joined when they are the same account with no overlap, no missing month and, where balances are printed, each one carried over to the next file. Otherwise they are refused with the reason. The documents are identified without labels | `docs/evaluation/automated-ingestion-evaluation.md` |
| FR-03 | Never show a figure that was not checked | A document that fails a check is set aside with its reason, and gives no figures | `tests/demo/pipeline.test.ts` |
| FR-04 | One bad row does not stop the run | In a CSV or Excel file with FinGence's own column names, a row that cannot be read is held back and listed with its line (the row in Excel) and reason. It is in no total. The same goes for a file with other headings, which AI reads, when no format FinGence knows can read the cell. A running balance then also says what an unreadable amount was. The file stops when over 10% of its rows are bad | `tests/demo/held-back.test.ts`, `tests/interpretation/workbook.test.ts`, `tests/interpretation/bad-rows.test.ts` |
| FR-05 | Show what was read beside the document | Every verified record points to its line in the document as supplied | `tests/document-ingestion/reading.test.ts` |
| FR-06 | Say how far the figures can be trusted | A percentage and a band (High, Check advised, Low) are shown, with what fell short | `tests/confidence/confidence.test.ts` |
| FR-07 | Open on the one thing to know | Today names what needs a person. It says everything is explained only when nothing is open | `tests/today/today.test.ts` |
| FR-08 | Explain every difference between bank and books | Each difference has a stated rule or is marked unexplained. Correcting entries are prepared, never posted | `tests/reconciliation/layer.test.ts` |
| FR-09 | Mark unusual payments without accusing anyone | A marked payment is checked against the books. Only what the books cannot confirm is left for a person | `tests/poc-anomalies/detector.test.ts` |
| FR-10 | Produce a management report | The verified report downloads as a PDF with the same figures as the pages | `tests/reporting/management-report.test.ts` |
| FR-11 | Write the report's commentary with AI | Code fills in and checks every figure in AI text. A section that fails shows FinGence's own summary | `tests/ai-report/ai-report.test.ts` |
| FR-12 | Answer questions about the run | Fin answers from verified records, points to the right page, and declines advice | `tests/fin/tools.test.ts` |
| FR-13 | Keep the team's earlier runs | Everyone signed in sees every run of the team, who processed it and which months are missing, and is told when someone already processed the same files. A run saved with its documents reopens with the same figures. Saved periods of one account that follow each other can be joined into one, without uploading them again. When storage is full, the run is kept without them, and History says that it cannot be reopened. The person who ran it, or an Admin, can delete it | `tests/workspace/history.test.ts`, `tests/history/team.test.ts` |
| FR-19 | Share the work on open items | One person at a time can take an open item, finish it with a note and give it back, and the whole team sees it. No figure changes | `tests/workspace/team-work.test.ts` |
| FR-20 | Go through every open item at month end | After a run is processed, Claude looks into up to five open items by itself, and into the rest at a click. Code decides how each one ends: what to compare, or the one paper to find. Nothing is settled or changed | `tests/agent/month-end.test.ts` |
| FR-14 | Plan the coming months | With enough verified history, a six-month cash plan is shown with its tested range. Without it, FinGence says the plan is not available | `tests/cash-forecast/plan.test.ts` |
| FR-21 | Show revenue ahead on its own | Forecasting shows how much of the planned cash in comes from customers, with how far earlier plans missed. It never exceeds the planned receipts | `tests/cash-forecast/revenue.test.ts` |
| FR-22 | Compare a budget or a management report | A table of month, category and amount stands beside the verified cash on Analytics and in the PDF, with what is better or worse and which reported figures differ. It changes no other figure, and a table with a bad row is not used | `tests/monthly-figures/figures.test.ts` |
| FR-23 | Point out spending that runs high | A category that cost clearly more in each of the last three months is named, apart from payments to check. A season that last year had too is not | `tests/anomalies/spending.test.ts` |
| FR-15 | Let Admins look after people | An Admin can invite, turn off and sign out Finance users, and make a reset code for one who forgot their password. Each code is shown once | `tests/workspace/workspace.test.ts` |
| FR-16 | Let Admins see how AI is used | Every AI call is listed with its feature, model, time and outcome, never its text or figures | `tests/ai-calls/guard.test.ts` |
| FR-24 | Let each person choose the AI model | The models that can do the work here are offered with a line on each. The chosen one answers, and is named. The amounts and checks do not change, and a model inside SAIC is never replaced by an outside one | `tests/ai-models/models.test.ts`, `tests/ai-models/choice.test.ts` |
| FR-25 | Watch what the team asks for | A sentence such as "Tell me if rent is ever above 3,500" becomes a rule that code applies to every period, shown in words with what it finds. A sentence no rule fits is kept as a note, and the page says that code cannot check it. Everyone sees all of them; a person removes their own, an Admin anyone's | `tests/fin/watch.test.ts`, `tests/workspace/told.test.ts` |
| FR-26 | Ask what only a person knows, and remember it | FinGence picks one open payment that nothing in the records explains and asks what it was for. The answer stands beside every later open payment to that payee, for the whole team, with who said it and when. Nothing is asked twice; an answer can be changed or removed, and never changes a figure or closes an item | `tests/fin/asks.test.ts`, `tests/workspace/answers.test.ts` |
| FR-17 | Explain itself | Help says what each page is for, what the words mean, what is kept and for how long, and what AI is sent. New users get first steps on Documents and Today | `tests/help/help.test.ts` |
| FR-18 | Introduce itself to outsiders | Without an account, a person sees what FinGence does and follows a fictional month in their own browser, from the documents to a PDF report. Nothing else opens without signing in | `tests/showcase/showcase.test.ts` |

## How it must behave

| ID | Requirement | Done when | Proved by |
| --- | --- | --- | --- |
| NR-01 | No wrong document is accepted | 0 false acceptances in every evaluation run. Any one fails the run | `docs/evaluation/automated-ingestion-evaluation.md` |
| NR-02 | Money is exact | Amounts are whole cents from reading to report. Nothing is rounded on the way | `tests/poc-reconciliation/matching.test.ts`, `tests/poc-insights/model.test.ts` |
| NR-03 | It works on a phone | Every place opens without sideways scrolling, and buttons are easy to tap | Checked by hand at phone width before a release |
| NR-04 | It still works without AI | With AI off, known layouts process and every page shows FinGence's own wording. Unfamiliar layouts are set aside | `tests/interpretation/pipeline.test.ts` |
| NR-05 | Roles are checked on the server | Each data route checks the session, role and organization in the database | `tests/workspace/workspace.test.ts`, `docs/architecture/workspace-roles.md` |

## Known gaps

- **Documents made by others:** 10 of the 11 valid documents in the external test are now accepted, 9 of them after a person says which currency they are in, and none was accepted wrongly. FinGence was improved on those same documents, so new ones are the real test. Dates without a year, spaces inside amounts and statements in French are not supported.
- **PDF and scanned files:** one bad row still stops these, because it can mean a misread page.
- **Files with headings of their own:** a row whose money can be read is never set aside, so one without an ID, a reference or (in a statement) a description still stops the file.
- **An outside statement needs a ledger that names it:** the two are matched only when both give the same business ID. A statement that prints none uses its account number, so the ledger has to use that too.
- **No AI matching suggestions when AI had to read the bank statement's layout,** whatever its file type: those rows have no transaction ID, and the check on candidates reads the empty ones as duplicates. A ledger that AI had to read makes no difference.
- **Privacy:** fictional or anonymised documents only, recorded on 19 December 2026. This changes when SAIC approves real documents in writing, with a period for keeping them. Until then a saved run and its documents stay until the person deletes it on History. Its verified records, job results and log entries stay, with no automatic deletion. The notice on Help says the same.
- **Security:** reviewed by Claude Code on 19 December 2026, with its findings fixed, except one the owner accepted: no daily limit on Claude tasks ([the review](../security/review-2026-12-19.md)). There has been no audit by an outside firm.
- **SAIC's four criteria:** two are met on unseen made-up data, the forecast on 5 of 6 figures, and the report cycle still has to be timed with people ([results and test](../evaluation/success-criteria.md)).
- **Manual checks of the evaluation:** a person comparing a sample of accepted records with their documents, and timing manual entry, are both still to be done.
