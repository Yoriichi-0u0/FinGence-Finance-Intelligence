# FinGence: product requirements

What FinGence must do for a user, when each part counts as done, and what proves it. The reasons are in the [vision](VISION.md).

**UAT-01 to UAT-11** are the tasks on the in-app Testing checklist (`lib/uat/tasks.ts`), in the same order. `tests/docs/product.test.ts` fails if a task has no requirement here.

**Status:** written from the product as it stands on 18 December 2026. Each teammate still has to review the rows for their own area.

## What a user can do

| ID | Requirement | Done when | Proved by |
| --- | --- | --- | --- |
| FR-01 | Only invited SAIC members can use FinGence | Every page except sign-in and joining needs a session. A member can sign in, sign out and change their own password | UAT-01, `tests/workspace/workspace.test.ts` |
| FR-02 | Read a bank statement and a cash ledger without setup | CSV, Excel, PDF, scans and photos are accepted, up to 6 files of at most 4 MB each. On the live site, one run takes about 4.3 MB of files in all, and a larger set is refused with the reason. The documents are identified without labels | UAT-02, UAT-09, `docs/evaluation/automated-ingestion-evaluation.md` |
| FR-03 | Never show a figure that was not checked | A document that fails a check is set aside with its reason, and gives no figures | UAT-09, `tests/demo/pipeline.test.ts` |
| FR-04 | One bad row does not stop the run | In a CSV file, a row that cannot be read is held back and listed with its line and reason. It is in no total. The file stops when over 10% of its rows are bad | `tests/demo/held-back.test.ts` |
| FR-05 | Show what was read beside the document | Every verified record points to its line in the document as supplied | UAT-02, `tests/document-ingestion/reading.test.ts` |
| FR-06 | Say how far the figures can be trusted | A percentage and a band (High, Check advised, Low) are shown, with what fell short | UAT-02, UAT-03, `tests/confidence/confidence.test.ts` |
| FR-07 | Open on the one thing to know | Today names what needs a person. It says everything is explained only when nothing is open | UAT-03, `tests/today/today.test.ts` |
| FR-08 | Explain every difference between bank and books | Each difference has a stated rule or is marked unexplained. Correcting entries are prepared, never posted | UAT-04, `tests/reconciliation/layer.test.ts` |
| FR-09 | Mark unusual payments without accusing anyone | A marked payment is checked against the books. Only what the books cannot confirm is left for a person | UAT-04, `tests/poc-anomalies/detector.test.ts` |
| FR-10 | Produce a management report | The verified report downloads as a PDF with the same figures as the pages | UAT-05, `tests/reporting/management-report.test.ts` |
| FR-11 | Write the report's commentary with AI | Code fills in and checks every figure in AI text. A section that fails shows FinGence's own summary | UAT-06, `tests/ai-report/ai-report.test.ts` |
| FR-12 | Answer questions about the run | Fin answers from verified records, points to the right page, and declines advice | UAT-07, `tests/fin/tools.test.ts` |
| FR-13 | Keep earlier runs | A run saved with its documents reopens with the same figures. When storage is full, the run is kept without them, and History says that it cannot be reopened. The person who ran it, or an Admin, can delete it | UAT-08, `tests/workspace/history.test.ts` |
| FR-14 | Plan the coming months | With enough verified history, a six-month cash plan is shown with its tested range. Without it, FinGence says the plan is not available | `tests/cash-forecast/plan.test.ts` |
| FR-15 | Let Admins look after people | An Admin can invite, turn off and sign out Finance users. An invitation code is shown once | UAT-11, `tests/workspace/workspace.test.ts` |
| FR-16 | Let Admins see how AI is used | Every AI call is listed with its feature, model, time and outcome, never its text or figures | UAT-11, `tests/ai-calls/guard.test.ts` |
| FR-17 | Explain itself | Help says what each page is for, what the words mean, what is kept and for how long, and what AI is sent. New users get first steps on Documents and Today | `tests/help/help.test.ts` |
| FR-18 | Introduce itself to outsiders | Without an account, a person sees what FinGence does and follows a fictional month in their own browser, from the documents to a PDF report. Nothing else opens without signing in | `tests/showcase/showcase.test.ts` |

## How it must behave

| ID | Requirement | Done when | Proved by |
| --- | --- | --- | --- |
| NR-01 | No wrong document is accepted | 0 false acceptances in every evaluation run. Any one fails the run | `docs/evaluation/automated-ingestion-evaluation.md` |
| NR-02 | Money is exact | Amounts are whole cents from reading to report. Nothing is rounded on the way | `tests/poc-reconciliation/matching.test.ts`, `tests/poc-insights/model.test.ts` |
| NR-03 | It works on a phone | Every place opens without sideways scrolling, and buttons are easy to tap | UAT-10 |
| NR-04 | It still works without AI | With AI off, known layouts process and every page shows FinGence's own wording. Unfamiliar layouts are set aside | `tests/interpretation/pipeline.test.ts` |
| NR-05 | Roles are checked on the server | Each data route checks the session, role and organization in the database | `tests/workspace/workspace.test.ts`, `docs/architecture/workspace-roles.md` |

## Known gaps

- **Documents made by others:** in the November external test, 0 of 11 valid documents were accepted, and none was accepted wrongly. See [issue 106](https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/issues/106).
- **Excel, PDF and scanned files:** one bad row still stops these, because the line number would not match the original.
- **Privacy:** the in-app notice is done. The retention rule, the deletion of verified records and SAIC's written approval are not. Until they are, use fictional or anonymised documents only. See [issue 110](https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/issues/110).
- **Security:** there has been no independent review yet. See [issue 111](https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence/issues/111).
