# FinGence: how it works today

The technical entrypoint, for people and coding assistants. It describes what runs on the live site, by topic; dates say when a part arrived. Last checked on 22 December 2026.

- **What it is for, what it must do, how a change goes live:** [vision](../product/VISION.md), [requirements](../product/PRD.md), [release guide](../product/RELEASE.md).
- **All documents:** [the index](../README.md). What changed, version by version: [the changelog](../../CHANGELOG.md).

**The path of a run.** Documents are read and checked (`lib/document-ingestion`), the bank is compared with the books (`lib/reconciliation`), anything unusual is checked against the books (`lib/anomalies`), and the cash plan, the pages and the reports read that one result (`lib/demo/pipeline.ts`). Claude and Groq may propose a layout or write words. Code fills in and checks every figure.

## Reading documents

### Ingestion layer

The ingestion layer is `lib/document-ingestion/ingest.ts` (`ingestDocuments`): documents in, verified records out. Its contract is
[docs/architecture/ingestion-layer-v1.md](../architecture/ingestion-layer-v1.md).

- **Formats:** CSV, XLSX, text PDF, scanned PDF and images. Real-statement layouts are handled, and the ingestion scope accepts several months and any stated currency.
- **Durable store:** Supabase FinGence-Production, schema `fingence_ingestion` (`supabase/sql/ingestion-layer-v1.sql`), through `POST /api/ingestion/runs`. It needs `FINGENCE_INGESTION_STORE=1`, `SUPABASE_URL` and `SUPABASE_SECRET_KEY`.
- **Evaluation (6 Nov 2026, run 5):** [docs/evaluation/automated-ingestion-evaluation.md](../evaluation/automated-ingestion-evaluation.md). Targets were fixed before the run. 0 false acceptances in 96 scored documents; all 2,570 accepted records exact; 11/11 invalid documents refused. The held-out layouts reached 12/24 digital accepted, under the 80% target; the causes and remedies are listed there.
- **Benchmark:** see [docs/integration/ingestion-benchmark.md](../integration/ingestion-benchmark.md). Full rerun 5 Nov 2026 (run 4): 67 documents, 0 false acceptances. All 24 generated digital documents and all 10 FinGence samples were accepted exactly. Quarantines that remain are OCR digit misreads and AgamiAI statements whose own balances break. For OCR only, a currency code with one wrong-case letter ("UsD") is read as its ISO code and disclosed.

### Unfamiliar layouts: AI proposes, code accepts

The full description is in the
[layout reading guide](../integration/fingence2-ai-m1-layout-interpretation.md). Groq `openai/gpt-oss-120b`
proposes the layout of unfamiliar bank statements and cash-account ledgers (strict JSON schema;
it never supplies amounts). `lib/interpretation/gates.ts` accepts a proposal only when every row of the
original bytes re-derives it; the canonical Phase 1 pipeline then runs unchanged. The role, a signed
column's convention and a ledger's cash account must be stated by the document's content, never taken on
the model's word or from the file name. The model emits the v2 union contract (`modelProposalSchema`);
`parseProposal` flattens it (legacy flat proposals still accepted for replays). The gateway `/api/ai/interpret` is 404 unless `FINGENCE_AI_GATEWAY=1` and
`GROQ_API_KEY` are set, and on Vercel also a durable budget store (`FINGENCE_AI_BUDGET_REST_URL`/`_TOKEN`,
`lib/server/ai/budget.ts`: per-client, global and daily-USD limits, fail-closed). It is on in Production.
Without it, unfamiliar layouts are set aside.

### Excel workbooks

`/data` accepts `.xlsx` files. Each worksheet holding a table becomes one document, converted to text deterministically by
`lib/interpretation/workbook.ts`:

- verbatim text;
- stored number digits, at Excel's 15-significant-digit precision;
- ISO dates;
- blocks padded as in a CSV export.

It then goes through the unchanged exact-signature, M1 interpreter and gate path. `ProcessedDocument.source` records the
workbook's SHA-256, worksheet number and conversion notes. Sample: `public/demo/unfamiliar/rimba-demo-kitchen-march-2026.xlsx`.
Details are in the [layout reading guide, "Excel workbooks"](../integration/fingence2-ai-m1-layout-interpretation.md).

### PDF statements and scans

`/data` ingests CSV, XLSX, PDF (text or scanned) and PNG/JPEG:

- `lib/interpretation/extract.ts` reads text PDFs through pdf.js, and scans and images by OCR in the browser (tesseract.js, two passes);
- `positioned.ts` places the words into a table by geometry alone;
- an extracted document always goes through the AI proposal and the gates, plus the date-order and arithmetic-anchor gates;
- `verifyWithDisputes` may resolve a figure the two OCR passes disagree on. It searches one-cell and two-cell corrections every time, and accepts only when every passing choice gives the same dates and signed amounts.
- The arithmetic anchor for an extracted document (tightened 5 Nov 2026 after Codex review):
  - each stated total is bound to the side it names, by the column it sits under or by its label read for the document's role (a bank's debit is money out, a ledger's debit is money in);
  - a running balance confirms the first amount only together with a stated opening balance.

Groq calls alternate between `GROQ_API_KEY` and `GROQ_API_KEY2` (#70); the second key adds capacity only when it is from a different Groq organization, since limits are per organization. See "PDF statements and scans" in the layout reading guide.

### Statements made by others

Issue #106. Results: [the evaluation](../evaluation/automated-ingestion-evaluation.md#after-the-fixes-19-dec-2026-the-same-35-documents).

- **Currency a person gives:** `DocumentInput.currency` → `GateOptions.statedCurrency`. `verifyProposal` sets `needs: 'CURRENCY'` only when that is the one thing missing, and never uses the answer against something printed. It is stored beside the proposal (`InterpretationResult.statedCurrency`), so replays, server jobs, saved runs and the assistant rebuild the same result.
- **Why a document was set aside:** `setAside` (`lib/document-ingestion/set-aside.ts`) has plain words for every check in `GATES`. A new check needs both; a test fails otherwise.
- **Tables:** `wordsToTable` joins headings above a gap and several lines of text under a transaction, only where the old reading left them apart.

### Rows held back

A bank statement or ledger with a few unreadable rows is processed. Each such row is held back, listed, and left out of every total. Issue #191, part 2.

- **Rules.** The lenient readers hold back a row that breaks a rule, and give its line with the header as 1 and blank lines left out; the pipeline shows the line of the file, blank lines counted (`fileLines`):
  - `normalizeCashSourceLenient` in `lib/poc-reconciliation/engine.ts`;
  - `parseSourceLenient` in `lib/poc-anomalies/source.ts`;
  - `readLedgerIndependently` in `lib/held-back/ledger.ts`, the second ledger reader.
  The throwing readers and their server callers are unchanged. Spaces around an ID, date, currency, month, direction or amount hold the row back; around a description, reference or name they are ignored.
- **When the whole file still stops.**
  - It cannot be read as one document (encoding, header, mixed business or currency).
  - More than 10% of its rows are held back (`tooManyHeld`).
  - A row is held back in a document whose rows were rebuilt (a PDF or a scan), because its line is not the original's and a bad row can mean a misread page.
  - AI had to read the layout, and the bad row can mean that the layout is wrong (next section).
  - The two readers of a document hold back different lines (`heldLinesAgree`, checked in Verify).
- **Excel.** A worksheet with FinGence's own column names follows the CSV rule since 27 December 2026. `expandWorkbook` writes row n of the worksheet as line n, so the line shown is the row in Excel. Under those names only, it also writes an amount that Excel stores as 4200 as 4200.00, and the first of March in `StatementMonth` as 2026-03 (`asOwnColumn`). Before, such a file stopped completely. Nothing is rounded: a third decimal holds the row back. A formula or an error cell such as #REF! still stops the whole workbook, with its reason.
- **Reconciliation.** `reconcile` receives the held lines. A record that a held line of the other document could be the partner of is unexplained, never "in transit", "not yet presented" or given a correcting entry. A readable amount must match, and a readable date must fall within the clearing windows. The reference never narrows it.
- **Where it shows.**
  - `outputs.heldBack` holds the rows. Documents lists them (`#held-back`) and its badge counts them.
  - Today has a note and a headline. Confidence is at most "Check advised".
  - The PDF, verified and AI reports say the totals exclude them (`heldBackNote`).
- **Balances.** No month-end balance is shown while a statement line is held back: the history's running balances include that row, and the totals do not. The forecast still uses the history.
- **History.** With a statement line held back, the history is accepted only when every accepted statement row is in it and every other row of those months is a held line by each field that was readable, one line for one row (`accountedByHeldRows`). A line with neither reference nor amount readable identifies nothing, so the history is set aside.
- **Stored jobs.** In memory a held row is a quarantine item of kind `ROW`. A job stores it as `DOCUMENT` with status `ROW_HELD_BACK`, so the flagged table needs no migration.
- **Not changed.** `PIPELINE_VERSION`: a bump would make every saved server run fail its re-check on reopening. The bank history is still read by the throwing reader.

### Which row stops a file that AI read

`badRows` in `lib/interpretation/bad-rows.ts` goes through the rows of a table under the layout AI proposed, and says for each bad one which check it fails and why. When one row in ten or fewer fail a check, the check carries the first of them (`GateCheck.row`), and the page names it (`rowStops` in `set-aside.ts`). With more, it is the layout, and the general sentence stays. `layout: true` marks a row that another known format does read: then the proposal may be wrong and not the row. PDFs and scans get no row number, because their rows were put together by FinGence.

### One currency in a file that AI read

The `scope` check in `verifyProposal` takes the currency from what the document states. Since 28 December 2026 the figures must agree with it, whether or not the layout mentions the column: a currency column known by its heading (`currencyColumns`), a mark beside an amount or a balance ("USD 500.00", "$500.00"), and the headings of the money columns ("Amount (USD)"). Any other currency stops the file, and the first such row is named. Several values in a business ID column stop it too. "Original Currency", "Foreign Currency" and a transaction currency beside a transaction amount are about a purchase abroad, and the words of a transaction may name any currency. Before, such rows were added up in the currency of the document without a word. Tests: `tests/interpretation/one-currency.test.ts`.

### Rows held back in a file that AI read

In a CSV or Excel file, `verifyProposal` leaves the bad rows out instead of stopping, and every other row passes every check it passed before.

- **When.** At most one row in ten is bad, and no bad row shows a fault marked `layout: true`: something that can be read, so that the layout may be wrong and not the row. That is a cell written like a number or a date in another format, known or not; an unknown word for money in or out; a missing, repeated or unusable ID, reference or description; and a missing date in a row that shows a date in another column. A second fault in the same row counts too. The bad rows must also agree with the others on currency, business and account, also in a column that only its heading names (`CURRENCY_HEADING`, `BUSINESS_HEADING`).
- **Without a running balance** (every ledger so far) nothing in the file proves what is missing, so an amount that cannot be read stays unknown. The file then also stops when a row has money on both sides, has more cells than the table, or has no amount but a number in a column the layout does not use for words, and when it may have been cut off (below).
- **The proof, with a running balance.** `followBalance` walks over all rows, the bad ones included, from the printed opening balance to the printed closing one. Where every amount is known, each balance must be reached exactly, or the file stops.
- **What a bad row was worth.** One missing amount between two known balances is worked out. Next to it, a readable amount in another bad row proves nothing, so then only the sum is known, and the reason says so. A row whose cells have shifted must show the amount that is worked out for it, if it shows any.
- **A file that was cut off.** When the file ends inside its last row, more rows may be missing, so it stops, unless a printed closing balance is reached. Past the last balance, a closing balance proves an amount only when it stands under the table, or when the row itself shows that amount.
- **An amount that no balance confirms** (a bad first or last row, with no balance printed before or after it) is shown as unknown, also when it can be read. The balance it leads to is kept for joining months, so a wrong one still shows. When a bad row hides that balance, the files are not joined (`hidden` in `account-facts.ts`).
- **A row without money** is a record only when its balance equals the one above it (for the first row, the printed opening balance). Otherwise its amount is missing.
- **First and last rows.** A row there that lost its date, or was cut off, is a bad row, not a title or a footer (`damaged` in `gates.ts`). Subtotals and dated notes are left out as before. Until 27 December 2026 such a row was left out with only a note. Where it cannot be held back, it now stops the file.
- **Where it goes.** `canonical.held`, then `InterpretationRecord.heldBack`, then `outputs.heldBack`, by its row in the file. The canonical form holds only the kept rows.
- **The exam.** `tests/interpretation/bad-rows-exam.ts` spoils rows at random and compares every figure with the known answer, under right and wrong layouts, with two faults in a row, and with the file cut off. `bad-rows-traps.test.ts` holds the files a review got a wrong figure through with.

### The document beside what was read

On the Documents page, each processed document is shown side by side with what FinGence read from it, open at once. See [docs/architecture/document-evidence-view-v1.md](../architecture/document-evidence-view-v1.md).
- **Left:** the PDF pages, photo or table, with every read cell coloured by its field.
- **Right:** the verified records, each linked to its source line.
- The lines the AI model was shown are marked, and so are the cells where the OCR passes disagreed.
- Built from `ProcessedDocument.reading` and `ExtractedSource.geometry`. Processing results and IDs are unchanged.

### Joining monthly files

Separate monthly bank statements and ledgers, chosen together or already in History, become one longer period with the figures of the full-year file. The contract is [docs/architecture/joining-monthly-files-v1.md](../architecture/joining-monthly-files-v1.md).

- **Code:** `lib/document-ingestion/join.ts`. Each file is read and checked on its own first; only rows are joined, so every record keeps its file and line.
- **Refused by default:** another account, business or currency, a file or days twice, a missing month, a balance that does not carry over, or a file that could not be read. `outputs.notJoined` holds the reason a person reads, `outputs.joined` what was checked.
- **Files that AI reads join too** (PDFs, scans, photos, other layouts). `lib/interpretation/account-facts.ts` keeps the account number, the ledger's account name and the balances each file prints; `lib/interpretation/reuse.ts` tries a layout AI already read on the next file, so a year from one bank needs one call for each side. Not yet tried with a live AI call on monthly files; the tests use a stand-in for the model.
- **Months already in History:** `POST /api/processing/join` takes run IDs only. `lib/server/history/join-saved.ts` rebuilds each run from its stored documents, then sends all the files through the same pipeline and saves a normal run. It never calls AI or OCR, and the GPT matching suggestions do not run. The single runs stay.
  - **Screens:** `components/workspace/join-months.tsx` holds the offer (History, Documents) and the note beside prepared entries (Reconciliation, verified report), so nothing is booked twice. `lib/history/join.ts` decides what to offer, `lib/history/earlier.ts` brings the team's notes along.
  - **Keep:** a place that lists prepared entries shows `BookedTwice`. `tests/history/booked-twice.test.ts` holds both pages to it.
- **One file a side is untouched:** same result, same processing ID.

### Several months and any currency

`/data` now processes several months and any one stated currency through every stage (checkpoint 9, #78). The contract is [docs/architecture/multi-period-processing-v1.md](../architecture/multi-period-processing-v1.md).

- **Scope:** `scope.period` is a month or a `YYYY-MM/YYYY-MM` range, and `scope.months` lists the statement months.
- **Payments the books cannot settle** (24 December, wider since 30 December, `lib/anomalies/patterns.ts`, `paymentPatterns`): an invoice paid twice is usually booked twice, so the books are no answer. Each payment is compared with what the same payee was paid before, from the bank history and the statement:
  - the same invoice again; a once-a-month payment made twice within 10 days, or 20 where it is owed on a fixed day, such as rent; the same amount again, within a week or, exact to the sen, within five weeks, to a payee whose amounts hardly repeat; a first payment to a name one letter away from a known supplier; five times the most seen paid to that payee (the owner's choice), or two and a half times where that payee was paid twelve times or more and always about the same; a first payment of a round sum above the usual, or of any sum among the largest tenth, where nothing says what was bought; three or more near-equal payments within days, also below a payee's usual sums when all three are just under one round sum.
  - A supplier's number is read in whatever way it is written (`papersIn`: "T-80134", "2025/7972", "080180"), and two different numbers are two payments. `EMPTY` holds the words that say nothing about what was bought, such as "commission", "as instructed" or "loan".
  - What ends by itself: a payment made twice whose whole amount came back from the payee within 14 days, once the books hold both (`returned`, `paidBack`). The money must say what it is: it names the invoice that was paid, or it is called a refund and no other payment of that amount could be meant. A plain receipt settles nothing, and if the same amount goes out again within a week, the question stays. A name, an amount or a stranger that stands out is not settled by money coming back.
  - What does not count: money that came back, parts of an invoice, account, telephone and voucher numbers, two people with names alike, salaries, taxes and insurance where no invoice is sent. A bare word such as "tax" or "commission" silences nothing.
  - What it cannot see: the same round amount twice without an invoice number, an unnumbered repeat to a payee with standard prices or below the middle payment of the business (the second 1,684.20 in the year sample is one; its prepared entry asks for a check instead, see below), a monthly payment made twice more than 10 days apart, a stranger who writes a believable purpose, two and a half to five times the most where amounts jump about, a slipped decimal on a payee that once got a large sum, and a stranger where neither the bank nor the books ever name an invoice.
  - `tests/anomalies/business.ts` simulates a food business full of ordinary oddities, ten times over. About one false alarm in ten months, always a large first payment without an invoice. So with one bad payment a month nine warnings in ten are right, and with two a year about seven in ten. The limits were set with its help, so it guards against going back and proves nothing about a real company.
  - They are `FLAGGED` whether booked or not. `resolveAnomalies` says which, and `flaggedOutcome` and `toCheck` give every page and the assistant the same words. The confidence figure only falls when the record itself is in doubt (`doubtsTheRecord`).
  - `ANOMALY_RULES` (`lib/anomalies/rules.ts`) holds the names of all rules. `RULES` in the detector stays the local PoC's own list.
  - Tests that need a month with nothing open use `tests/fixtures/quiet.ts`.
- **Check before you post** (30 December, `lib/reconciliation/same-payment.ts`, `noteSamePayments`): a payment the books miss, where they hold one of the same amount to the same payee within 6 days, gets one sentence on its item and on its entry (`check`). It is silent where the two name different invoices, papers or months (`namesOtherPaper`, the rule for unusual payments), where the payment is flagged already, and where the books hold neither. It changes no figure, account or count and opens nothing. "Nothing needs your attention" gives way to "Check 1 prepared entry before you post it". `entriesCsv` adds its last column only when an entry has something to say.
- **Reconciliation:** every month both documents cover is reconciled (`outputs.periods`), with a combined whole-run snapshot (`outputs.reconciliation`). Months only one side covers are reported (`outputs.notReconciled`).
- **Anomalies:** every anomaly candidate is checked against the books (`lib/anomalies/resolve.ts`). A record the ledger also shows is confirmed; only one the books cannot confirm is flagged. **What is open is for Finance to check** (31 December): each summary says what to do, in the verbs of Today, and no result names a technical team, a role that was retired on 11 November. Only a failed check of FinGence itself (`stopped` in `reconcile.ts`) is no job for Finance: it says to tell an Admin. `RETIRED_TEAM` in `lib/grounded-qa/gates.ts` stops an answer that still sends someone to that team.
- **Samples:**
  - The March MYR sample keeps its figures. One payment is flagged since 24 December: it is in the books, and 7.9 times the most ever paid to that payee.
  - A new quarter sample (DEMO-002, January–March 2026, SGD; `scripts/generate-quarter-documents.mjs`) shows timing differences clearing across months and two flagged payments.

## Bank against books

### Reconciliation layer

The reconciliation layer is `lib/reconciliation/reconcile.ts` (`reconcile`): verified bank and cash-ledger records in, a fully resolved reconciliation out. Its contract is [docs/architecture/reconciliation-layer-v1.md](../architecture/reconciliation-layer-v1.md).

It is **autonomous** and has no review queue. Each month goes through the unchanged matcher. The layer then links one transaction recorded on different days or in different months, and gives every exception one resolution:

- matched late or by amount;
- a timing difference, cleared or still open;
- a balanced correcting entry, prepared and never posted;
- unexplained, which is the only outcome flagged, and is for Finance to check.

**When the references differ** (24 December): a bank often prints its own. `lib/reconciliation/links.ts` also gets who each record names (`payees`) and links the same payee and amount within 6 days, when neither record has another candidate. Two different numbers of one series (INV829, INV830) are never linked, nor two records that name nobody ("N/A", "Cash"). One bank payment for several entries is settled when only one set of them adds up to it. A payee whose name differs by a letter stays open on purpose. Tests: `tests/reconciliation/other-reference.test.ts`.

The layer accepts several months and any one currency; since 5 November the `/data` pipeline uses that scope too (see the entry above). On the March sample its snapshot and statement are unchanged. All 9 exceptions are resolved, 6 correcting entries are prepared, and 0 items are unexplained. The Reconciliation page shows "What FinGence did" in plain language.

### One number for what agrees

**Ask `tally(c)` in `lib/reconciliation/tally.ts`. Nobody counts by themselves.** Until 31 December 2026 four pages gave four numbers for one year (615, 609, 608 of 642), each right in its own terms.

- **What it counts:** every payment and receipt once, however many records it has, in exactly one of five groups: `both` (on both sides with the same amount, whatever the date), `corrected`, `notAtBank`, `open`, `notCompared` (only one document covers that month). They add up to `all`. `tests/reconciliation/tally.test.ts` proves it on every sample, a year of the inbox company, a made-up business, and generated runs full of mistakes (`tests/fixtures/awkward.ts`).
- **Entries to enter are `entries`, not `corrected`:** a payment booked three times is one payment and takes two entries. An entry "to be identified" is the open payment itself, so it is in `drafts` and never among those that are ready.
- **A month agrees** when, with the ready entries, nothing between bank and books is open in it. A payment that both sides hold and that only looks unusual holds no month back; it is in the month's `look`, and `monthsAgree` says that it is still left.
- **The same words:** `standing`, `entriesReady`, `afterEntries` and `monthsAgree`. They say "agree" only of months that were compared, and nothing of the kind where a check of FinGence itself failed. A share is always of the bank records. The outcome's `summary` is written by `summarize` in `reconcile.ts`, again after accounts are named, and gives the same numbers.
- **Some months only:** `tally(c, months)`. A payment counts in the month it is dated, so the months add up to the whole.
- **On the pages:** `tests/demo/one-number.test.ts` holds that no file in `components` counts for itself. Where one payment takes two entries, the legend on Reconciliation says both numbers. A month on Today that agrees and still holds something to look at carries a small coral count. In a table, `NeedsMark` (`components/demo/signal.tsx`) puts what needs a person on the same coral.
- **The first matching pass** (one month at a time, lines and not payments) stays in its own words in the Technical log (`stageResult` in `lib/demo/stage-result.ts` names it for every other reader), in the list "Every record" and in the report's tables. `resolution.totals` and `reconciliation.counts` are what they were, so measured goals stay comparable.
- **Fin** gets `onBothSides`, `entriesReady` and `notAtBank` from the reconciliation lookup, and no other count beside them, so most mix-ups cannot be written. The number of bank records is with the share of them in `cash_ratios`. The gate `counts` refuses another figure under those words. `wrongCounts` (`lib/grounded-qa/count-words.ts`) finds which figure the words belong to, before or after it, across clauses and sentences, and what is only the whole ("of the bank's 633 records"). It also asks for "exact matching" beside `exactMatchingCount`, how many records of the one kind asked for the list is taken from. Word patterns never catch everything: what is known and left stands in the test file. A new way of saying it goes into `tests/fin/count-words.test.ts` first, among the wrong ones and the right ones.

### The reconciliation statement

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

### Approving a match whose reference differs

Issue #112, the owner's decision. This replaces the approval rule in [the AI06 notes](../integration/ai06-review-only-policy.md).

- **`ai06-approve-reference-difference.sql`** (functions only): `fingence_gpt_website.approvable` holds the whole rule, and `review` asks it for both the button and the decision. Apply it before the code.
- **The rule:** every check on the money, the dates, the sources and the pair must pass. If the reference differs, FinGence's own rules must have matched these two to each other by amount (`REFERENCE_ONLY`), or left both unexplained. A record with a correcting entry or a link to another month stays refused.
- **The app's own gate** is `onlyReferenceDiffers` (`lib/gpt-evidence-view.ts`). A decision still changes no figure.
- **CI runs it:** `tests/reconciliation-persistence/approve-reference-difference.test.ts` uses a real server job, the restricted login and the API in an in-memory Postgres.

## The pages

### Five places

The menu is five places in a bar at the top (along the bottom on a phone), and Fin opens beside the page. **No address changed**, so every old link still opens the same page. The Data page is called **Documents** on screen and is still `/data`.

| Place | Pages |
|---|---|
| Today | `/` |
| Documents | `/data`, and `/inbox` and `/cases` with the workspace on |
| Books | `/reconciliation`, `/transactions` |
| Outlook | `/forecasting`, `/analytics`, `/anomalies` |
| Reports | `/reports`, and `/history` with the workspace on |

- **The list:** `lib/places/index.ts` is the only one. The bar, the phone tabs and the tabs on a page (`components/places.tsx`) all read it. To add a page, add it there.
- **Account menu** (`components/workspace/account-menu.tsx`): Team, Operations and Technical log for an Admin, the theme, the account page and Sign out. It follows the role being viewed. It only decides what is listed: each page still checks access itself.
- **Counts:** Documents, Books and Outlook add up `attentionCounts`, so they show the same records as before, each once.
- **Company and period** in the bar lead to History when someone is signed in.
- **Where one lands:** opening or closing a period starts at the top of the page it leads to, at once, with the headline in focus for a keyboard and a screen reader. When the address names a part (`/data#results`), it is that part and its heading. Next moves the scroll only when the page itself changes, so whatever opens or closes a period calls `arriveAt` (`components/arrive.tsx`, rules in `lib/places/arrival.ts`); `useOpenRun` does it for every Open. Back, Forward and a reload stay the browser's. Held by `tests/places/arrival.test.ts`.
- **Fin:** from 1280 px wide it is a column and the page makes room; from 1024 px it lies over the page; below that it covers the screen and the page behind cannot be reached. `useFinOpen` in `components/fin/fin.tsx` says which. The message box takes the focus by itself only where typing raises no on-screen keyboard. While there is a keyboard, Fin fits the part above it (`roomAbove` in `lib/fin/keyboard.ts`): Safari makes `innerHeight` smaller with the keyboard and leaves `clientHeight` as it was, so only the second can tell.

### Color and contrast

All colors are tokens in `app/globals.css`: light, then two equal dark copies (the device's setting and the switch). `tests/design/look.test.ts` measures them, so run it after any color change.

- **The mosaic** ([why, and its sources](../architecture/neo-brutalism.md)). A page is a yellow band, what needs a person in coral right under it, and then one sheet of tiles that share their lines.
- **Blocks:** `flat-yellow`, `flat-blue`, `flat-cyan`, `flat-violet`, `flat-black`, `flat-white` and `flat-coral` fill a tile and bring the tokens that hold on it, so buttons, links and charts inside need no second version. `flat-black` is the dark theme and `flat-white` the light one, whatever theme the page has; the test holds both equal to the themes. They are for screens: paper and forced colors have no grounds.
- **Tiles** (`components/tiles.tsx`): `Sheet` is the grid of twelve columns, `spanOf` the width of a tile, `Fig` a figure as large as its tile has room for, and `StatTile` a figure with its name and detail. Every row has to add up to twelve, or the black of the sheet shows. A `card`, `Panel` or `Fold` inside a sheet gives up its own edge. Outside one, `ledger` joins folds into one block, and `ruled` makes equal cells with lines between them.
- **Three tones.** The page (`--canvas`), a section on it (`--tone-section`), and a part inside a section (`--tone-part`, then `--tone-deep`). The class `card` carries this: what lies inside a `card` gets the next tone by itself through `--surface`, and `--here` is the ground one stands on, for the halo of a label.
- **A hard shadow means that something can be pressed.** Only `press` casts one, and every button carries it through `button`, `primaryButton`, `nextButton` and `needButton` in `components/demo/shared.tsx`. Never write a line or a shadow on a button yourself. Corners are square from one place (the `--radius-*` values for screens), so write `rounded-xl` as before and never a number; only Fin's face, the halo of what is busy and a ring over a drawing are round.
- **What needs a person comes first.** Coral (`--need` with `--on-need`) means that and nothing else. It is a ground for dark words, never the color of a word or a line. `NeedStrips` and `NeedsYou` (in the `needs` slot of `PageHeader`) are strips as wide as the page, `NeedCard` is a flagged payment with room for why, and `need` on `Panel` marks a whole section, such as a document set aside. The files that may use coral are listed in the test. With something open, no other button on Today is as loud as the one that leads to it.
- **Something wrong** is black with a hazard edge and the sign `problem`: `NeedStrips` with level `attention`, and the class `tape` on a box (`Callout` with the tone `bad`). It is never coral, because nobody has to guess whether a failed check is work that waits for them.
- **What the other colors mean.** Yellow: done, kept, and where one is. Blue `--chart-in` with an arrow down is money in, violet `--chart-out` with an arrow up is money out (`Flow` in `components/demo/shared.tsx`). A word, count or icon always says the same thing.
- **One kind of money, one color.** Each category of a run has one thread (`thread` in `lib/woven/stitches.ts`): the largest that came in begins in blue, the largest that went out in violet, then cyan, white and bronze. The cloth, the shares on Today, and the band and the river on Analytics all take it from `components/woven/kinds.ts`. What is too small for a thread is gray everywhere. None is yellow, which is what was kept. White and bronze need black behind them, so these drawings stand on it. `tests/woven/kinds.test.ts` holds it.
- **The band.** `PageHeader` draws it. Its `drawing` slot takes a picture of that page's own figures from `components/drawn` (`bands.tsx`, `field.tsx`, `mosaic.tsx`), which runs from the top bar to the edge of the screen, or of the column beside Fin (`.band-drawing` in `app/globals.css`), and is not read out, apart from the months on Today. The rows over the title, the tabs and the line of a saved run, have a fixed height there; whoever changes one changes `--above` too. The top bar is black on every page, so `app/layout.tsx` sets a phone's status bar once and no page says its own.
- **Signs** (`components/signs.tsx`): drawn for this project on a grid of 48, one dark outline and flat fills from the logo, none of them coral. Use one where it says what something is, such as an empty state or a card of Fin's, and always beside its words. A section has none: its figure is the picture.
- **Few words.** A thing is said once, and every word tells something new. What changes a decision, a permission, a cost or a risk stays in sight before the decision; what is rarely needed waits behind a line with a clear name. `tests/demo/word-limits.test.ts` holds every page to the size it had on 2 January 2027, so a new sentence has to take the place of an old one. What Fin does not do is said once, in Help.
- **Small print** is `text-note` or `text-xs`, both 14 px everywhere. Do not write a smaller size as a number.
- **Limits the test holds.** Body text 7:1, all other text 4.5:1, also on every block and on a strip in a thread color (`--on-thread-1` to `-6`), controls, chart marks and threads 3:1, the three tones and the six threads far enough apart for color-blind people as well. The shared parts hold no color of their own, only tokens.

### Fin's round

Fin leads a person from one thing that needs somebody to the next. `lib/fin/guide.ts` decides the stops, their order and their words, by code and without AI; `lib/fin/round.ts` says which is next, how it stands and what has to be in sight; `lib/fin/moves.ts` chooses the way Fin takes and writes it down as numbers over time; `components/fin/move.ts` plays that; `components/fin/round.tsx` draws it.

- **Where Fin stands:** `FinStop` right before a card (`FinStands` and `FinSays` apart where the words have a place of their own, as on Today), with the stop's `at` as its name. A page that shows it is not left. What no page shows, and a whole page, is said under the page's heading (`FinHere`, in `PageHeader`). Give a new kind of card a `FinStop` when the guide gets a stop for it. It stays in the page when what it is for is looked after, as at Fin's question (`AskingShown`): there Fin says so, and without its place it would be gone while the round goes on.
- **What it keeps to:** nothing moves before a person asks; Fin and its words take their own room in the page and never cover anything; a way is over in a second and a half at most, and a new step takes over from where Fin is, so nobody waits; the words are in the page and can be pressed at once, and open when Fin lands; Fin only points, and every step that changes something keeps its own button on the card. Reduced motion, motion off and no character show the same words without a walk; quiet mode takes the offer off the pages, and Fin's panel still has it.
- **Which way when** (`wayFor`): by where Fin is, where it has to be and which stop it is, never by chance. A new way is a new score in `scoreOf`, and `tests/fin/moves.test.ts` holds every score to the same rules: Fin ends at rest, two tracks never pull at one number, and the page and Fin arrive together.
- **Anime.js 5.1.0** (MIT, no dependencies, pinned) plays the scores. Only `components/fin/move.ts` imports it, only its timeline, and `round.tsx` asks for that file with `import()` when Fin is about to move for the first time. With less motion, motion off or no character it is never loaded. A test keeps it so.
- **Rooms:** the room for Fin and its words opens and closes in `app/globals.css` (`fin-says`, `fin-place`), so what stands beside them glides. `settled` in `round.tsx` measures how the page looks once they are done.
- **Tests:** `tests/fin/guide.test.ts`, `tests/fin/round.test.ts`, `tests/fin/moves.test.ts`, `tests/fin/leads.test.ts`, `tests/fin/asking.test.ts`.

### Drawings

What gives a page life is drawn in its sections, from the verified figures and nothing else.

- **Where:** `components/drawn` (the drawings on the band, the files of a run, a payment beside its payee's past, bank and books as two sides, the river of cash, the planned months, the balance as candles), `components/inbox/calendar.tsx` and `components/fin/days.tsx`. What they show is worked out in `lib/drawn`, pure and without a rule of its own: a morning needs somebody when `standing` says so, and the most a payee was paid is the figure the finding names.
- **What a drawing has to keep:** every mark is a record or a sum of records; a missing day is a gap; coral only for what needs somebody; a state differs by shape or pattern as well as color; and a sentence says the same for people who cannot see it.
- **Heights:** the square root in the cloth and in the files, so small days stay visible. True to each other where the size is the point (`PastDrawn`).
- **Motion:** `thread-in` and `grow-in` in `app/globals.css`, once, and off with reduced motion.
- **Candles:** `candlesOf` in `lib/drawn/candles.ts` works out weeks or months from the bank history, and gives null unless every month ends on the balance that was proven against the bank's own and moved as the plan says. Highest and lowest are those of the days' ends, because a statement does not say the order within a day. No candle for a planned month. `lib/drawn/candle-view.ts` lays them out: past and plan go on at the same pace in time, so a phone shows half a year of weeks and three planned months. A new low is told and is no warning, so it is not coral. Trading signals such as RSI are left out on purpose. Tests: `tests/drawn/candles.test.ts`, held against the balances the bank printed, and `tests/drawn/candle-view.test.ts`. Today names them on its button only when they are there (`allCandlesOf`, `cash.candles`), and leads to `/forecasting#cash-balance`.
- **Left out rows:** `SidesDrawn` says that nothing needs attention only when the figures are whole. With a row held back, a month not reconciled or a check failed, the summary in words stands under it.
- **Tests:** `tests/drawn/true.test.ts`, `tests/drawn/books.test.ts`: each drawing holds every record once, and counts what its page counts.

### How the use cases look

`/cases` shows all sixteen, `/cases/<slug>` tells one as steps over its days. What is told, and how it is worked out, stands under [Use cases](#use-cases); how it looks is in `components/cases`.

- **Steps** (`lib/cases/steps.ts`): the papers, then Fin (or the books, where no question is asked), each comment, and the end. One stands on the screen at a time, and paper has them all. The address keeps the step (`?step=3`), so a reload stays there.
- **Keys** (`lib/cases/keys.ts`): the arrows, and Page Up and Page Down, which a presenter's remote sends. Those two still scroll while part of the step is out of sight. Past the last step comes the next story.
- **The drawing** (`lib/cases/drawn.ts`, `both-sides.tsx`): each record as long as its amount, bank on one side and books on the other, read from the checked papers. Yellow only from Fin's step on, and only while a person is needed. Whole cloth and a green tick are for what bank and books hold: an entry or a correction that FinGence prepared (`isPrepared`) is an outline with lines through it, paler where the books still hold what has to go and empty where they do not hold it yet, and says “Prepared, not posted yet”, because Finance posts it. A look-alike name and swapped digits are drawn letter by letter, and "far more than usual" with `PastDrawn`.
- **Room on a projector:** a whole step has to stand at 1280 by 800 above the bar with the buttons. So the header is low, the row of Documents' pages is hidden from 1024 px up while a story is told (`PlaceTabs`), long sentences are set smaller, and Claude's sentence stands under the drawing, or on the other side when three payments fill that one. Measure again after a change to any of these.
- **The overview** (`lib/cases/glance.ts`): written down, because working out all sixteen takes a second and more. A test holds every line against the stories, so change it with them. The list alone is in `lib/cases/list.ts`: import that where the check is not needed.
- **Tests:** `tests/cases/pages.test.ts`.

### Short pages

A results page opens on what needs a person, the result, and one chart at most. The rest waits behind a line that names its result.

- **`Fold`** (`components/fold.tsx`) is that line: a title, what it says (`say`: a count, a total, a verdict) and the part inside. `More` does the same for a long list inside a section. A page with links to folded parts calls `useOpenedByLink`, from the same file, which opens the part a link names. When the page gets its parts after it loads, it also lands on the one the address names, unless the person did something first (`landLater` in `lib/places/arrival.ts`). Never put something that needs a person in either; `BookedTwice` stays outside, beside the entries.
- **Paper is complete.** `PrintFolds`, in the shell, opens every `details[data-fold]` while the browser prints and closes the same ones after.
- **Tables on a phone** become cards, or one line a row when the caller passes `phone` (name, an optional second word, main figure). It is opt-in, so other callers keep their cards.
- **Entries in groups:** `lib/reconciliation/entry-groups.ts` gives Today and Reconciliation the same groups, counts and exact totals.
- **Tests:** `tests/demo/nothing-lost.test.ts` holds that every entry, record, reason and check is still on its page. `tests/demo/shorter-pages.test.ts` holds what stands open and how many words that is.

### Documents, before and after a run

`components/demo/data-workspace.tsx` is one page with two orders.

- **Before a run, while it works, and when it fails:** choose, process, and what will be here, one after the other.
- **Once there is a result:** the band says the same headline as Today (`readToday`), with **See what needs you** and **Choose new files**. Then whatever needs a person, the confidence and the main figures, and what FinGence read, open at once. The files joined, the steps, the chooser and Getting started are a line each at the end.
- **Never behind a line:** a document set aside, the question about the currency, rows held back, files not joined, processing paused, a problem with saving, and the offer to join months. A tab that keeps a run reads it again after a reload; when that takes more than 4 seconds, the chooser comes back meanwhile. The steps stand open when one fell short (`fellShort` in `lib/fin/narrate.ts`) or there are no figures. Wherever files can be chosen, the notice about sample and test files stands with the chooser.
- **From working to done** (`components/demo/turn.ts`): the page turns to the result only when no finger or button is down on it, and takes no tap for 400 ms after, so nobody presses what was not there. It then starts at the top, through `arriveAt`.
- **Links:** `#results`, `#process`, `#choose`, `#held-back` and `#joined-files` lead to their part, and open it when it is folded.
- **Tests:** `tests/demo/documents-nothing-lost.test.ts` holds every fact, link and action for eight kinds of run and both roles. `tests/demo/documents-shorter.test.ts` holds the order and what stands open. `tests/demo/documents-turn.test.ts` holds what counts as a finger or button that is down, and which links name a part of the page.

### Finding a record on Transactions

`finder` in `lib/transactions/find.ts` chooses the rows for what was typed: names, the bank's words, references, amounts and dates, and all of it has to fit, in any order. Dates are taken out of the search first, with the day before the month, as in Malaysia; what is left is words and amounts. A word of one or two letters has to start a word. `foundLine` says how many fit and whether the other document has some. It only chooses rows and changes no figure. Tests: `tests/transactions/find.test.ts`.

### Today, the first page

`/` shows **Today** instead of Overview. Everyone sees the same page (owner's decision), so Customise dashboard is retired.

- **Facts:** `lib/today/index.ts` (`readToday`) is pure and concludes nothing of its own. What is open comes from `needsYou` in `lib/demo/attention.ts`, the cloth from `lib/woven`, the counts and the months from `tally()` (see "One number for what agrees"), entries from the reconciliation, the plan from `lib/cash-forecast`, and how far to trust the figures from `lib/confidence`.
- **Headline:** it says that everything is explained only when nothing is open, every month was compared, no document was set aside and confidence is high. The order of the other headlines is in the same file, and `tests/today/today.test.ts` covers each.
- **Order:** the headline, what to check first, the open payments, what was compared with Fin's offer to lead, the entries, Fin's cards, what FinGence did, the cash, the months, the cloth, how it was checked. The cloth stood under the open payments until 31 December 2026, when the owner said "Move it down": people who saw the page for the first time did not need it to find the problem. It is one order for every width and for a screen reader, so on a phone the headline and the first open payment, with its amount and its actions, are on the first screen.
- **Words that people misread, so keep them apart:** two kinds of work are left, open records to check and prepared entries to enter, and the line under the band names both ("Left for you", or "Also left for you" when something else needs a look). "Cash at the bank" is the bank's figure and says nothing about the books. What only the books hold is "Not at the bank yet" (`KIND.waiting`), with a clock: FinGence never sends money, so nothing here may sound or look like sending. An entry nobody can place yet "waits until you know what it was for" (`untilKnown`), also on Reconciliation.
- **Page:** `components/demo/today.tsx`. The band has the headline and every month as a circle (`components/drawn/mosaic.tsx`, `circles` of `lib/today`). Up to three open records stand in coral right under it, beside each other where there is room (`cardsIn`) and one in a row on a phone, where a sentence that is the same for all of them is said once, the most serious first, and link to Anomalies or Reconciliation. Then one sheet: the entries, the counts, Fin's offer to lead (a button of its own over the sheet where it is narrow), Fin's cards, confidence, the cash, where each 100 that came in went (`went`, only when more came in than went out and the books name categories), the report, the cloth and how it was checked. In the cloth (`components/woven/cloth.tsx`) every open record lies on a coral disc and its month is coral, also those without a place at the top. Nothing on the page can be approved, signed or undone.
- **What waits behind a line:** the entries and how it was checked. What is still open in them does not: how many entries wait until somebody knows what the money was for stands on the closed tile, months that do not agree yet are coral with their word in sight, and the check stands open when confidence is not high, a step was set aside, or a check failed in a step that ran. A step that only had too little to go on, such as a plan without history, is named beside the count of the checks instead. A link to a folded part opens it.
- **Cash line:** month-end balances and the six-month plan, or the running movement by day when there is no plan. Amounts stay exact cents and become plain numbers only to draw.
- **Adding to it:** give a new part its own `Part`, or a `Line` when its heading says the result, in `components/demo/today.tsx`, with its facts in `lib/today`. Put nothing above the open payments. `tests/today/nothing-lost.test.ts` holds every fact, count and link for ten kinds of run, and `tests/today/shorter.test.ts` the order and what stands open. Text written by AI must say so, and must keep its own gate.

### The public page

`/welcome` is for people with no account. With sign-in on, `proxy.ts` sends a visitor from `/` there; any other page still goes to `/sign-in`.

- **What opened.** `/welcome` and the three files in `SAMPLE_FILES` (`lib/showcase/files.ts`), all fictional. No API, no other sample and no other page. `tests/showcase/showcase.test.ts` pins this.
- **The check is real.** The visitor's browser fetches the files and runs `processDocuments`. `readShowcase` (`lib/showcase/index.ts`) only reads the finished run, and each reason is the reconciliation's own sentence. No upload, AI, storage or API call.
- **The look** is the app's own: a band in the color of Today with the promise and the one button, the two sheets in a section, and each step a `card` with its result in an inset. Yellow marks only the one payment of the sample that needs a person. The page has no app shell, so it clips the band's wings itself (`overflow-x-clip`).
- **The whole path.** Under the cloth, `components/showcase/journey.tsx` shows eight steps of the same run, from its files to the report. Answers come from the fixed rules (`answerQuestion`), and the PDF is the app's own, made in the browser.
- **The drawing.** `sheetsOf` (`lib/woven/sheets.ts`) splits the Today cloth into what each side holds. `strandsOf` was taken out of `layOut` for this, with the same output.
- **Outside the app.** `AppShell` returns the page alone, with no session check, menu or assistant.
- **Wording.** It names no customer and claims no endorsement, SAIC's included. Keep it so unless they agree in writing.

### Help and the privacy notice

`/help` is for everyone who can open FinGence, first in the account menu. Issue #107, and the in-app part of #110.

- **One source.** `lib/help/content.ts` holds the meanings, what is kept (`STORED`) and what AI is sent (`AI_SHARING`). The pages, confidence bands and definition, and known limits come from where the app already keeps them.
- **Keep it true.** `tests/help/help.test.ts` checks the notice against the SQL and the code that builds AI requests. A change to what is stored, who sees it, how long it stays or what a model is sent changes `lib/help/content.ts` in the same pull request.
- **What deleting a run leaves.** History deletes the saved run and its unused documents. The verified records (`fingence_ingestion`) and a server job's results (`fingence_processing`) stay, with no automatic deletion. The notice says so. A retention rule is still to be agreed with SAIC (#110).
- **Getting started.** `components/help/getting-started.tsx` shows on Documents and on an empty Today; once Documents has a result, it is a line at the end. Hiding it is remembered for each person in that browser (`localStorage`, keyed by a short fingerprint of the email), so it needs no migration and comes back on another device. Today shows its own three steps only once the card is hidden.
- **Not in the notice because they never run on the hosted app:** the ingestion experiments and finance chat PoC (`localAccessAllowed`), the Obsidian demo, and the local forecast model. Opening one there means adding it to `AI_SHARING`.

### No example pages

The first design's pages and `lib/mock-data.ts` are gone, with the parts only they used. `DemoGate` now shows the run, "nothing processed yet", or, in a local mode without such a page, where to go instead. `tests/demo/no-example-figures.test.ts` keeps made-up figures out. The matching suggestions (#121) stay on the real Reconciliation page.

## Next month and beyond

### One figure for next month

`nextMonth` in `lib/cash-forecast/next.ts` is the only source for next month's expected cash: the cash plan's first month, or the six-month average when there is no plan.

- **Who uses it.** `nextNet` (Documents), the stored summary (`outputs.report.forecast`, now with `from` and `range`), Finance Q&A (`QaFacts.next`), the grounded `forecast` lookup (`plannedMonth`, shared with the AI report) and the local Obsidian note. The PDF's outlook reads the same plan.
- **Where the average stays.** On Forecasting, labelled as the simple baseline for comparison. `outputs.forecast` is unchanged.
- **Keep it so.** `tests/cash-forecast/one-figure.test.ts` checks eight places on three samples, with a plan and without. A new place that states next month belongs there.
- **Saved runs.** A run opened again is recomputed, so its report now shows the plan's figure. `PIPELINE_VERSION` did not change: the processing ID comes from the documents.

### Revenue, budgets and spending

- **Revenue received:** `plan.revenue` in `lib/cash-forecast/plan.ts`, the part of the plan whose categories pass `isRevenue`. Money on the day the bank had it, so never call it sales or income earned.
- **Budget or management report:** a fourth kind of document, `MONTHLY_FIGURES`, read by `lib/monthly-figures` into `outputs.figures` ([design](../architecture/monthly-figures-v1.md)). No other output may read it. It is stored with no role, because the database accepts the three kinds that hold transactions only.
- **Spending that runs high:** `spendingOf` in `lib/anomalies/spending.ts`, about a category and never about a record, so it is not in `anomalyResolution` and never counted as open. What Today, both reports, Anomalies and Fin say about it comes from `lib/anomalies/words.ts`: beside it, a summary speaks of single records only, and without it every word stays as it was. Since 30 December 2026 it compares with the middle month and not the average, asks more of a category that swings from month to month, and hands over the months it looked at (`seen`), which `RisingDrawn` in `components/drawn/rising.tsx` draws on Anomalies. `tests/anomalies/spending-exam.test.ts` holds it to 85% right on 1,000 made-up companies.
- **Fin:** `cash_plan` carries `salesReceipts` and the categories they come from, because Fin's answer checks refuse the words revenue and customer; `budget` is a lookup of its own. `openCheck` lets budget questions and revenue ahead through, and still turns away revenue earned, profit and advice.

### The experimental forecast

The optional XGBoost challenger on `/forecasting` now forecasts 1, 4 and 6 months ahead with a picker, beside the unchanged baseline. Design, results and limits: [docs/architecture/ml-forecast-v1.md](../architecture/ml-forecast-v1.md).

- **Contract.** `ml-xgboost-forecast-v2`: the worker returns a six-month `path` and per-horizon `backtests`; `scoreMl` scores each horizon in exact cents against the same six-month mean (flat). The 1-month numbers are identical to before (golden test).
- **Test months.** With 12 months, 1, 4 and 6 months ahead are tested on 6, 3 and 1 month; fewer than 3 is shown as "Indicative only".
- **Off by default:** needs `FINGENCE_ML_FORECAST=1` and the local Python runtime in `requirements-ml.txt`; never enabled on Vercel. Without it the route is 404 and the page is as before.
- **Never the primary forecast:** the baseline stays primary; both are scored in exact cents on the same months, and the challenger inherits all baseline refusals. Needs 12 consecutive months.
- **Boundary:** only monthly totals in integer cents reach the worker (`scripts/ml_forecast.py`); its result is schema-validated twice and rejected unless its months line up with the baseline's.

## Fin and Claude

### The assistant and its tools

It runs only where `FINGENCE_CLAUDE_TASKS` names `assistant`. Production has since 19 December 2026, with the owner's own key; Preview has neither.

- **Saved periods on the server:** `lib/server/agent/saved-period.ts` rebuilds a saved run from its stored documents, with the reader's own permissions. Tests compare every tool's result with what the browser gives.
- **Client:** `askClaude` in `lib/server/ai/claude.ts`. See [ai-calls.md](../ai-integration/ai-calls.md).
- **Task loop:** `runAgent` and `askAgent` in `lib/server/agent/`, with 26 read-only tools, at most 12 requests or 240 seconds.
- **Fin:** `/api/ai/agent` (`lib/server/agent/http.ts`) takes a saved run's ID and the question, rebuilds the period and streams the lookups, then the checked answer. `lib/fin/agent-client.ts` decides who answers when Claude does not: the Groq path only when Claude is unavailable or cannot read the run, otherwise the fixed rules. With the setting off, Fin works exactly as before.
- **Needs:** the workspace on, a signed-in member, and a run saved to History with its documents. One question at a time for each person.
- **The two local chats** (`finance-chat`) use the same loop and checks, each with one lookup of its own: the finance chatbot (`pnpm poc:groq`) reads totals and counts from its open source (`lib/server/poc-finance-qa/claude-chat.ts`), and the notes chat (`pnpm demo:groq`) quotes whole lines of the local notes (`lib/server/obsidian-demo/claude-chat.ts`). Their Groq path keeps its review before sending, and takes over only when Claude is unavailable. A hosted finance chat was planned and not built: Fin took its place.
- **Question filter:** `openCheck` in `lib/fin/question-filter.ts` lets through what a tool can answer, including the categories a period's books use. `preCheck` is unchanged and still guards the Groq path.
- **What needs a person:** the `needs_you` tool gives the same list as Today (`needsYou` in `lib/demo/attention.ts`). An answer about what is open must cite it, or the check `CHECK_OPEN_ITEMS` stops it.
- **Spending that runs high:** the `high_spending` tool gives what `spendingOf` found, one fact a category: `monthNow`, `usualMonth`, `moreThanUsual`, `lastMonths` and `comparedWith` (the months before them). It is a tool of its own, so no other lookup changed and kept findings stay good. The first message names the categories (`spendingRunsHigh`) only when there are any, so a period without them costs no lookup. It is no open item: `needs_you` does not hold it, and `misreadsHighSpending` in `lib/fin/answer.ts` stops a sentence that calls it open, accuses someone, takes a month for a total, or turns the two amounts or the direction round. Where no record is open and spending runs high, "nothing needs you" alone does not pass: Fin has to name the spending too (`runsHigh`). The fixed rules do the same, and answer "Why did my costs go up?" with the same figures (`asksHighSpending`, narrow on purpose: one word it does not know, such as a payee or a month, and it is another question). `route`, which the local chats share, does not know it. The Groq path does not have it.
- **Answer check:** `checkAnswer` in `lib/fin/answer.ts`. Code fills in every figure.

### Speed

Measured on 26 December 2026 (UTC+8), with the same questions at the same moment.

- **Where it runs:** `vercel.json` puts every server function in Singapore (`sin1`), beside the database (`ap-southeast-1`). Before, each database question crossed to Washington and back. Move both or neither. The middle of six calls from one computer in Malaysia, before and after: `/api/health` 362 and 114 ms, `/api/workspace/session` 1,142 and 185, `/api/workspace/history` 1,415 and 220, `/api/workspace/work` 1,444 and 224, `/api/ai/models` 1,000 and 150. The first call after a quiet time can still take 0.5 to 1 s.
- **Fast mode:** `askClaude` asks for it only of a model in `FAST_MODE_MODELS` (`lib/server/ai/claude.ts`). Opus 5.6, the model since 31 December 2026, has none at Anthropic's own API yet and refuses the setting, so everything runs at normal speed: half of 38 questions within 3.4 s, reviews in 18 to 30 s and reports in 27 to 43 s. Opus 5.5 in fast mode needed 7 to 18 s and 19 to 23 s for the same reviews and reports. Add Opus 5.6 there once Anthropic's Fast mode page lists it for the Claude API. It has a limit of its own: a task that meets it goes on at normal speed (`normalSpeed`), at once and without using its one retry. `claudeUsage` prices it at twice the rate, only when the reply says it ran fast.
- **Pages fetched ahead:** the server makes every page anew for its nonce, and Next.js does not fetch such a page ahead by itself. The menu's links ask for it (`ahead` in `components/places.tsx`), except History, whose role check must run on each visit. Those pages hold no one's data: keep it so, or take the page out of `ahead`. Against a server slowed to 1.5 s, a tap went from 1.6 s to 0.05 to 0.08 s; on the live site it takes 0.04 to 0.09 s.
- **Fin's first step:** `askAgentTurn` says "Reading the verified records" as soon as someone asks, while the saved run is found and the server reads its documents again. On the live site the first lookup follows after 2.0 to 3.6 s, of which 1 to 2 s pass before Claude is asked.
- **After a session ends:** Next.js keeps a page's "go to sign in" for minutes, so a tab that showed the app loads anew on the sign-in pages (`startsAfresh` in `lib/workspace/auth-pages.ts`).
- **Tried and left out:** less thinking (`medium`, `low`) alone saved nothing; doing the likely lookups before asking saved about half a second.

### Choosing the AI model

Each person can choose which model works for them. The choice stays in their browser and goes with each request; no database holds it.

- **What is offered:** `modelList` in `lib/server/ai/models.ts`, at `GET /api/ai/models`. Claude where `FINGENCE_CLAUDE_TASKS` names `assistant`, Qwen4 where a GB10 is set up, and every Groq model that can do the work, from Groq's own list (asked again after ten minutes). A new Groq model appears by itself. Those that cannot are listed with the reason.
- **Claude is always the newest Opus.** `newestOpus` in `lib/server/ai/claude.ts` reads Anthropic's own list of models and takes the highest version on the Opus line. Next keeps the list for all servers; once it is an hour old, the next question still gets it at once while Next asks again, and each server looks again after five minutes. So a new Opus arrives within an hour or two in use, and after a quiet spell with the second question. A task keeps the model it began with. `CLAUDE_ID` in `lib/ai-models/index.ts` is the one FinGence is tested with: it answers when there is no list, and when Anthropic turns the newest one down (400, 403 or 404); if the tested one then works, that server leaves the newest alone for an hour. A 400 later in a task only moves that task. Until someone raises `CLAUDE_ID`, the picker says that a newer model has not been tried here, and its cost stays unknown. To raise it: run the questions again, then change `CLAUDE_ID`, `TRIED` in `models.ts` and `CLAUDE_PRICES`.
- **Two ways to work.** Claude and Qwen4 look things up themselves (`runAgent`), so they do everything. Groq's models take the smaller path (`/api/ai/fin`, `/api/ai/ask`): on the free plan each allows 8,000 tokens a minute, and one agent request alone has 5,000 tokens of rules and tools. They answer questions and write the AI report; Fin's own review and the month-end check stay with the usual model.
- **Qwen4 on the GB10:** `lib/server/ai/gb10.ts` gives `askClaude` another `Engine`. Same rules, tools, format and checks, one more correction and more time. It exists only where `FINGENCE_GB10_URL` is a link on the same computer, never on Vercel ([setup](../local/workspace.md#qwen4-on-the-gb10)).
- **Nobody else steps in quietly.** When Qwen4 fails, the fixed rules answer and no other provider is asked, because it was chosen so that nothing leaves SAIC. That also holds on `/ask` and for the commentary on Reports, which only Groq can write: there FinGence's own words stand. A choice is never cleared by itself, and a model that is not offered is refused with `MODEL_NOT_AVAILABLE`. Only Claude, as the usual model, still has Groq behind it.
- **Setting up a GB10 changes nothing by itself.** Where Claude is on for any task, Qwen4 works only for someone who chose it. The machine is shared, so nothing starts there without a click (`onSharedMachine`), and one person has one task at a time for its ten minutes.
- **Reading new layouts and matching suggestions** do not follow the choice, also with Qwen4 chosen. They stay on the Groq model they were evaluated with.
- **Browser:** `lib/ai-models/choice.ts`. A new call to an AI route adds `agentField()` or `groqField()` to its body.
- **On screen:** `components/fin/models.tsx`, and nothing there decides who answers.
    - `ModelPicker` stands under the message box, in the panel and on `/chatbot`. With one model or none, or no list, it is not there. `ModelChoices` is the list by itself. A model with `ready: false` can be read and not chosen; one that was chosen and is gone stays the current one, marked.
    - `readModels` reads the list when the app opens, for a person who may use AI, and again whenever the picker opens. `useModels` gives the list, the model that answers (`current`) and the one for Fin's review and the month-end check (`reviewer`). Text that names the working model takes the name from there, and a check keeps the name it began with (`beginsNow`, `useWorker`).
    - `goesTo` says where the next question goes, before it is sent: it depends on the model, on whether a period is open, and on whether Groq stands behind Claude.
    - Fin sends nothing to Groq while Qwen4 does the work, nor before the list says which model does. `tests/ai-models/picker.test.ts`.

### Fin reviews a run by itself

Step 7 of the agent plan, first part. After a run is processed, Claude decides what to look into, follows up with the read-only tools, and Today shows one to three findings. It runs only where `FINGENCE_CLAUDE_TASKS` names `review`; Production does since 19 December 2026.

- **Task:** `reviewPeriod` in `lib/server/agent/review.ts`. Same tools, rules and answer format as a question, so both share one cache. The job is in the first message.
- **What code insists on:** finding 1 rests on `needs_you`, the list Today shows, so an open payment cannot go unsaid; nothing may be called settled when it is not; each finding adds something; no record IDs, because Finance users are not shown them. These are in `findingCheck`, on top of every check an answer passes.
- **Beside the month-end check it leaves the open items alone.** Where that check is on and something is open, the review gives only their number and total, and looks at the rest of the period (`TASK_BESIDE`). Code holds it: `leftToTheCheck` finds every fact about one open item, whatever lookup gave it, and a finding that cites one is refused. A kept review that still describes one is not shown again. With nothing open, or without the check, the review is the whole one. On Today it is offered once the open items are looked into, or when that did not work out (`offersReview`). Measured on 27 December 2026 on four made-up periods, one run each at the same moment: US$0.15 to US$0.24 a review instead of US$0.22 to US$0.33, and 11 to 14 s.
- **Two corrections, not one.** A review is longer than an answer, and each check names one fault at a time. If a finding still fails, it is left out and the card says so. Without finding 1 there is no review.
- **Route:** `/api/ai/agent/review` (`reviewRun` in `lib/server/agent/http.ts`) shares the gate, the saved-run rebuild and the stream with `/api/ai/agent`. A review has its own turn for each person, so a question can be asked meanwhile. No other AI steps in.
- **Browser:** `lib/fin/review-client.ts` starts it once for a run processed in this tab, and keeps the result in the tab. A run opened from History waits for a click. It carries on while the person reads another page. `components/fin/review.tsx` draws it.
- **What it found is kept for the team** (see "The month-end check" below). Nothing is approved, posted or changed.
- **Not built yet from the plan:** moving the match suggestions (`recon-suggest`) to Claude.

### The month-end check, and what Fin remembers

Claude goes through every open item of a run, and what it finds is kept for the team. It runs only where `FINGENCE_CLAUDE_TASKS` names `month-end`; Production does since 22 December 2026. Tried with the real Claude on planted months, and once on the live site.

- **Task:** `checkMonthEnd` in `lib/server/agent/month-end.ts`, at `/api/ai/agent/month-end`. One part for each item of `needsYou`, at most 12; the rest are counted as `left`. With nothing open, Claude is not asked.
- **It starts by itself**, unless the team paused that (next section), once for a run processed in this tab, on whatever page the person is (`MonthEndStarts` in the shell). `startsItself` in `lib/fin/starts-itself.ts` holds every condition, for Fin's own review too: never for a run opened from History, never twice, and not on a shared machine.
- **In parts, paid once.** By itself it asks for `part: 'FIRST'`, and the server stops at `FIRST_ITEMS` (5). The button asks for `'REST'`: the server takes the team's kept finding, gives Claude only the items it does not cover, numbers the new facts after the old ones, and keeps both as one finding. `more` says how many a click can still reach.
- **Claude writes, code concludes.** A part must cite its own record and at least one other lookup. How the item ends (`endOf`) comes from the records: a pair that passed `check_match`, entries under the same reference that disagree, a record of the same amount on the other side that no rule tied to anything, or the one paper to find (`askFor`). When the rules prepared an entry for that bank record, the line warns not to enter both. Claude's words never decide it, and may not contradict it: a part that calls an open item settled (`overclaim`), or says that the books hold nothing where they hold entries under the same reference (`underSameReference`), is refused.
- **What the team told Fin** (`workspace-v17-fin-told.sql`, table `fin_told`; apply it before the code). One goal, up to 20 rules and notes, read by everyone. `POST /api/workspace/told` sends one sentence to Claude once (`readSentence` in `lib/server/agent/watch.ts`), which may only answer with a rule from `lib/fin/watch.ts` or with "no rule fits". `ruleFits` refuses an amount or day the person did not write and a name that is neither in the period nor in the sentence; after two refused readings the sentence stays a note. From then on no model is involved: `applyRule` works out in the page what each rule finds, and "this name is not in the period" is another answer than "nothing found". Fin gets the goal and the sentences through `standing_instructions` (`instructionsFor`). A new kind of rule needs `ruleSchema`, `applyRule`, `ruleWords`, `ruleFits`, the list in `watch.ts` on the server, and planted cases in `tests/fin/watch.test.ts`.
- **What Fin asks, and remembers** (`workspace-v18-fin-answers.sql`, table `fin_answers`; apply it before the code). `asksOf` in `lib/fin/asks.ts` chooses and words the questions from the verified records, without a model: PURPOSE, a payment the books do not hold, to someone seen in fewer than two earlier months; and LARGER, a payment far above what the payee was ever paid. There is one question of each kind for a payee, or for the bank's own words when no payee is named, and no PURPOSE question while the books hold an untied entry of the same amount. Other open items need a paper, not a memory, and are not asked about.
  - **Keeping it.** `/api/workspace/answers`: the browser sends the saved run and the question's key, and the server rebuilds the run and words the question itself. A row belongs to one business of the organization. The first answer stays; skipping keeps a row without words, and so does removing an answer, so nothing is asked twice. A person changes their own answer, an Admin anyone's, and what was skipped anyone may answer.
  - **Using it.** `Handling` shows it beside the open item on Today, Anomalies and Reconciliation (`TeamWord` in `components/fin/asking.tsx`), and `answersAbout` matches it to a record by code. Claude is told only for which payees there is an answer (`teamAnswersAbout`), and reads it with `team_answers`, one payee at a time: so an answer about someone else never makes a kept finding stale. It is a person's word: `checkReply` refuses a sentence that cites it unless it is only who said it, when, and the quoted words (it cannot see a paraphrase that cites something else). It is data and never an instruction, and `needsYou`, the endings of the month-end check and every figure do not know that it exists.
  - **Another kind of question** needs `ASK_KINDS`, `asksOf`, `wordsOf`, the two checks in the SQL, and cases in `tests/fin/asks.test.ts`.
- **Kept findings** (`lib/server/agent/kept.ts`, table `fin_findings`): the reply, its lookups and a fingerprint of the facts each gave. `GET ?run=` rebuilds the period, runs the lookups again and shows the finding only when every fact is the same. Lookups into the team's other runs count only when the text cites them, so a finding that cites other runs is no longer shown once the team's list of runs changes. Where only FinGence's own wording changed, `asItWasPut` compares in the old words, so the finding stays; one that quotes the old words itself is not shown. Add a line there with every later change of a sentence that a lookup gives. A finding from before 31 December 2026 is compared with the facts as they were counted then (`countedBefore` in `lib/fin/tools.ts`), and is not shown when it prints a figure that no page has any more (`printsOld`). An incomplete result never replaces a fuller one that still holds. The reply waits at most ten seconds for this step, and `FIN_FINDING_NOT_KEPT` in the server log says when nothing was kept, and why. No model is asked.
- **Browser:** `lib/fin/run-task.ts` runs both tasks outside the pages. While the rest is looked into, or when it fails, the first part stays on the page. It first asks what the team already has, so the same documents are not paid for twice.
- **Tests:** `tests/agent/month-end.test.ts` plants five problems in the March sample, in memory, and holds the sentences the live runs got wrong, or rightly wrote and had refused.

### What Fin did, and pause

`/fin`, "What Fin did" in the account menu, lists Fin's work of the last 30 days for everyone, with time and cost, and holds the one button that stops everything Fin does by itself (`workspace-v19-fin-work.sql`; apply it before the code).

- **What starts without a click:** Fin's review, the month-end check, the matching suggestions after a server job, and the morning check of the inbox. Reading a new layout belongs to the click on Process, so it goes on.
- **Where the pause holds.** In the AI-call door: such work runs in `runByItself` (`lib/ai-calls`), and before every call `byItselfRefusal` asks the database whether it may go on. So a pause also stops work halfway, in every tab and for the whole team. When the database does not answer, no call is made. `startsItself` and the routes ask earlier, only so that nothing is begun in vain. Anything new that starts by itself must use `runByItself`.
- **Who clicked.** The browser sends `asked: true` with a click. Without it, a review or a month-end check counts as started by itself, so a forgotten flag is paused and never the other way round. The server takes the browser's word for it: the pause guards against work that nobody asked for, not against a signed-in member, who may click anyway. A tab opened before this release never sends the flag, so while Fin is paused its clicks on these two are refused until it is reloaded.
- **Who may.** Everyone may pause. Whoever paused, or an Admin, lets it go on; anyone may when that person can no longer sign in. It is apart from pausing the processing (`processing_paused`) and from the AI switch (`ai_enabled`).
- **Ending a pause counts from then on.** A run that the pause held back is left for a click for good (`leftForAClick`), and its card says why, also after the pause has ended (`whyItWaits`). Otherwise it would start by itself in every tab that is still open. What counts is when the work is due, not when the documents were sent: if Fin goes on while a run is still being processed, the work at its end starts by itself, on the server and in the browser.
- **The list** is made of `ai_calls`: `work_id` joins the calls of one piece of work, `by_itself` says that nobody clicked, and the period comes from the saved run. On the page, the two latest days stand open and an older one is a line with its count, its cost and whether something went wrong. Calls from before v19 have neither and are only on the Technical log. That a teammate asked a question is for Admins only. One line is one request to the server, so a question that Groq answers in two steps is two lines, and an AI report by Groq one for each section. The words are in `lib/workspace/fin-work.ts`, the page in `components/fin/work.tsx`.
- **To check it:** the Technical log has "Started by itself". With pause on, nothing there began after the pause. A request that was already sent is still finished, paid for and recorded, with the time it began.
- **Tests:** `tests/workspace/fin-pause.test.ts`, against the real migrations.

### The inbox and the morning check

Papers of a made-up company come in every working day, and Fin looks at them before anyone starts (`workspace-v20-inbox.sql`; apply it before the code). An Admin turns it on under Documents, Inbox (`/inbox`). Off, nothing happens.

- **The company** (`lib/inbox/company.ts`): Bayu Demo Catering, a caterer. `papersThrough(day)` works out its bank statement, books and bank history from the date alone, so nothing is uploaded or stored, and tomorrow only adds to today. The papers cover last month and this one. A few days a month hold something planted (`plantedIn`), which only the tests read. December 2026 has four kinds. From January 2027 (`MORE_FROM`) there are sixteen, in turns, so any two months hold at least ten: an unknown payee, one booked late, far too much, an invoice paid twice, the same and paid back a week later, a name one letter away from a supplier's, the rent twice, an odd amount sent again, one purchase in three parts, a customer's money that never reached the bank, money from someone unknown, a higher rent, and four that FinGence settles alone (`SETTLED_ALONE`). **Never change what a month holds that Fin has spoken about:** its records would get other numbers and be said again. New kinds begin with a month that has not come yet, and a test holds the papers of December 2026 to their fingerprint.
- **Its people** (`lib/inbox/colleagues.ts`): an accounts clerk, a kitchen manager and a finance lead write two or three comments on each payment that needs somebody, from 30 December 2026 on. `colleaguesSay(now)` works out all of it from the date, so nothing is stored, and neither "Latest from the team" nor anything that counts work can hold it. `withColleagues` adds it on the server, in the threads and for Fin.
  - **Always marked:** "(made up)" is part of the name (`by`), so it also stands where Fin passes the words on, and `madeUp` tells the page. The database cannot claim it: `readComments` drops it.
  - **How they look** (`components/comments/colleague.tsx`): a creature in blocks for each role, never a person's face, and a tag “made up” that is text. `Who` in `components/comments/comments.tsx` puts both wherever a name stands, and `Colleagues` introduces the three on the Inbox page from their first day on.
  - **Never the last word:** they never call a payment normal, nobody can remove or answer for them, and once a real person has written about a payment they say nothing more about it.
  - They say that something is in the books, or paid back, only from the first morning whose papers hold it. Fin gets their words apart from people's (`madeUp` in `knownFrom`, "What a made-up colleague said"), so they take no room from anybody. Roles only, never a name. Changing a line changes what was said on days that are over, and a finding of Fin that quotes it is then looked at anew: so change only what lies ahead, and let nothing depend on what else is listed.
  - Tests: `tests/inbox/colleagues.test.ts`, `tests/comments/colleagues.test.ts`, `tests/comments/colleagues-look.test.ts`.
- **What is news** (`newsOf` in `lib/inbox/news.ts`): code, no model. An open record (`needsYou`) that was never said, or what a rule of the team finds in the days since the rules last spoke (`watch_since`), one line a rule. At most three (`MOST`): what is new in these papers, then the oldest month, which leaves the papers first. What does not fit comes with the next papers, and `watch_since` stays behind for a rule's find. Only a backlog can be lost: older open records at a month's end, when the inbox is first turned on. They stand in the period, which is why the page says "more in the period". A key is said once for the organization, for good (`fin_things`).
- **The check** (`lookAtMorning` in `lib/server/inbox/morning.ts`): takes the papers in the database, so two at once look once, and the same papers are looked at once: Friday's on Saturday, and what was said of them stands on Today until Tuesday brings new ones; runs the usual pipeline; and only when an open record is new asks Claude, about those records alone, through the month-end check (`only`, feature `fin-morning`). Without Claude the card still has its title and its ending, because code writes both. A morning with news saves its papers as a run that belongs to nobody (`by_fin`) and keeps the finding, so opening it pays for nothing again.
- **Who starts it:** `/api/cron/morning`, called by Vercel once a day (`vercel.json`, 22:00 UTC, which Vercel's free plan may stretch to 22:59) with `CRON_SECRET`; without that secret the address does not exist. Or anyone in the team, with **Look now**. Pausing Fin stops the first and not the second.
- **When it breaks off:** a check cut short is shown as such after ten minutes and can be asked for again (`cut_off`).
- **A teammate's sentence** is not copied into what Fin said. `told` names it, so removing it removes it from every card.
- **What it says about earlier things:** one that is no longer open in the papers is settled (`settled_on`). One that left the two months of the papers says nothing either way.
- **On Today** (`TeamLatest`, before a period is open): the things in the newest papers that still stand, or one line (`MorningLine`).
- **A card** (`components/inbox/things.tsx`): the amount, whose and when, then what to do, which is its strongest line. An open record is coral like an open payment on Today, because it is one; what a rule of the team found is not. What the model wrote waits behind "What Fin saw", with its name. All cards of a morning stand in one period, so one button opens it. What is settled or put away is a line.
- **`/inbox`** keeps the last 31 mornings with their papers (`byMorning` in `lib/workspace/inbox.ts`): the newest in full, each earlier one as a line that names what was said, and quiet mornings in a row as one line. A check that failed keeps its own line. Turning the inbox off is at the end of the page, for an Admin.
- **Not done:** who handles an item is kept for one set of papers, so it does not move along to the next morning's.
- **Tests:** `tests/inbox/company.test.ts` runs half a year of mornings; `tests/inbox/morning.test.ts` runs against the real migrations.

### FinGence on a home screen, and notifications

FinGence can be added to a home screen, and tells a person's own device once a day that something needs them (`workspace-v21-notices.sql`; apply it before the code). Each person turns it on for each device, on Your account.

- **The app:** `app/manifest.ts`. It starts at `/?app`, which `proxy.ts` sends to signing in and not to the public page. A sign-in lasts a day at most, so the app often opens on it. The manifest and `public/sw.js` are open without a session, because a browser reads them without one.
- **What is sent, and when:** `/api/cron/notices`, called by Vercel at 00:00 UTC from Monday to Friday (8:00 in Malaysia, up to 8:59 on the free plan; a phone that is off gets it later, until the evening) with `CRON_SECRET`. `fingence_workspace_notices_due` says whom to tell and marks those mornings (`told_at`) in the same step, so a morning goes out once, also when a push service fails: rather not told than told twice. It counts the things of the last four days that never went out, are still open and were not put away, without those of a morning the person asked for. So a find of Saturday waits for Monday. No news, a paused Fin, paused processing or an inbox that is off: nothing is sent. While a push service is down the call stops in time (`LAST_START_MS`), and what it did not get to counts as a failure in Vercel.
- **What it says** (`lib/notify/words.ts`): how many things, and nothing of the books, because anyone can read a locked screen. A tap opens `/inbox`, or signing in and then Today, which holds the same things.
- **Whose device it is:** a row of `fin_devices` belongs to a member and to the sign-in it was turned on with. When that sign-in is ended (signing out, an Admin, a password changed on another device), nothing goes there; the device the password was changed on stays signed in, and on. One that ran out changes nothing for 30 days (then nobody uses FinGence there), and the daily call deletes both kinds. Until then the next sign-in of the same person takes the device along (`keepDevice`, on every fresh page of a browser that has them on). Signing out also ends it in the browser itself, so it holds when FinGence cannot be reached.
- **Web Push without a package** (`lib/server/notify/push.ts`): RFC 8291 and RFC 8292 with Node's own crypto, held by the standard's own example. `FINGENCE_PUSH_KEY` is the private half, and the public half is worked out from it. A device made for another key is let go by the browser (`deviceNow`).
- **Where a message may go:** only to the push services of the browsers (`SERVICES`). The address comes from a browser, so without that list FinGence would call any address a person names.
- **The browser's side:** `lib/notify/device.ts` holds what a device can be (`DeviceState`), `components/notify/` draws it. `public/sw.js` shows the message and opens the page. It keeps nothing and answers no request, so there is no old page to clear after a release.
- **Printing:** `window.print()` does nothing in the app on an iPhone's home screen, so ask `useCanPrint` (`components/can-print.ts`) before offering it. A test fails for a component that does not.
- **A backup leaves the devices out,** like sign-ins: after a restore each person turns notifications on again.
- **Tests:** `tests/notify/`. The push services are played, so arriving on a real phone has to be seen on one.

### Claude writes the report's commentary

Step 8 of the agent plan, first part. It runs only where `FINGENCE_CLAUDE_TASKS` names `report`; Production does since 19 December 2026. Elsewhere Groq writes the AI report, section by section.

- **Task:** `writeReport` in `lib/server/agent/report.ts`. One task for all five sections (`AI_REPORT_SECTIONS`), over the same tools, rules and checks as a question, at `/api/ai/agent/report`.
- **Each section has its subject** (`SUBJECT`): the outlook must rest on the cash plan, the reconciliation on the reconciliation, and so on. No record IDs (`namesARecord`, shared with the review).
- **What passed is kept.** A missing or failed section shows FinGence's own summary. The report's statements, notes and tables are code's, as before.
- **Browser:** `lib/ai-report/agent-writer.ts` turns the reply into the shape the report already draws. Groq takes over only when Claude could not be asked: not saved, not reachable, or the run could not be rebuilt. A refusal, a limit or a failed check is not asked of another model.
- **Not built yet from the plan:** the short commentary on the verified report (`report-commentary`) and the forecast note still do not use Claude.

### Questions answered by Groq

Groq answers when Claude is unavailable, and on `/ask` ([how it works](../architecture/fingence2-ai-m2-grounded-qa.md)).
It needs the AI gateway. The model plans catalogue-bound deterministic queries
(`lib/grounded-qa/tools.ts`) and writes answers whose figures are placeholders filled from verified facts;
`lib/grounded-qa/gates.ts` withholds anything else, and the rule-based answerer stays the default and fallback.
`/api/ai/ask` shares M1's switch, budget and request bounds (`lib/server/ai/{groq,request,grounded-qa}.ts`).

### Commentary on Reports

With the gateway on, Reports offers an AI-written commentary, built in `lib/grounded-qa/commentary.ts`:

- FinGence runs fixed queries over the verified records;
- one M2 answer-stage call words up to five sentences;
- the M2 `verifyAnswer` gates fill every figure or withhold the text.

FinGence's own summary is always there too.

### Technical log and the AI-call door

- **The door.** Every AI model call goes through `withAiCall` in `lib/ai-calls/`. It records metadata only: feature, model, key name, tokens, cost, time, outcome and who. The strict contract (`lib/ai-calls/contract.ts`) rejects anything else.
  - Wired in: `structuredCompletion` (layout reading, Finance Q&A, report commentary) and both ingestion experiments.
  - `tests/ai-calls/guard.test.ts` fails the build for a direct provider call.
  - The teammate guide is `docs/ai-integration/ai-calls.md`, with a paste-in prompt for their AI assistants. `CLAUDE.md` points to it.
- **Who.** Routes set the caller with `runAsCaller(aiCaller(principal), …)`; server jobs record their member.
- **Data:** `supabase/sql/workspace-v3-log.sql`.
  - `jobs.member_id`.
  - Finished jobs stamp their ingestion run with the organization and member; before this, hosted runs never reached Operations.
  - `fingence_workspace.ai_calls`, kept 90 days.
  - `fingence_workspace_log`, Admin and above.
  - It must be applied on Production **before** this code deploys: a job submitted by a signed-in member calls the four-argument `fingence_processing_create_job`.
- **Page:** `/log`, "Technical log", in the account menu. It has 7-day tiles, AI calls per day, a plain-language timeline with run and call detail, filters for feature, person, AI only and problems, and a CSV export. Operations keeps the controls; its Runs list moved here.
- **Locally:** without a database, calls go to `.local/ai-calls/YYYY-MM-DD.jsonl`. `scripts/dev-store.mjs` applies v3 on every start.

## The team

### Saved runs belong to the team

The owner's decision: the finance team works together, so everyone sees what was already done. This replaces "saved runs per person" (12 November) for reading.

- **`workspace-v13-team.sql`** (functions only): every active member lists (`scope` `all`) and opens any run of their own organization, and each listed document carries its fingerprint. Deleting is unchanged: a run's owner, or an Admin. Apply it before the code.
- **What opens with it:** a teammate's documents (`savedDocument`), and Claude's work over a teammate's run (`savedPeriod`). Fin's `saved_runs` tool lists the team's periods, each set of documents once (`teamSavedRuns`). Matching suggestions are still only for the person whose run made them.
- **The work, not the runs:** `lib/history/team.ts` groups runs by business and currency, joins repeated runs of the same documents (`processingId`), and names the months missing between two that were processed. A run that was set aside never counts as done.
- **Screens:** History is the team's work, and offers to join periods that follow each other. `TeamLatest` is Today before a run is open: the same work as tiles, a list or a calendar (`components/workspace/team-work.tsx`), sorted and grouped by `lib/history/arrange.ts`. The layouts say the same about a run and add no figure: a tile's picture and a calendar strip show only which months a period covers. A run without a confidence figure sorts last either way. The choice stays in the browser (`fingence-team-view`), and Today shows twelve until asked for all. `AlreadyDone` on Documents says when someone already processed exactly these files; it never stops anyone.

### What a saved run holds

- **What is saved.** Every completed run, until the person who ran it (or an Admin) deletes it. A saved run has three parts:
  - its documents, in a private Supabase Storage bucket (`FINGENCE_FILES_BUCKET`, default `fingence-documents`), stored once per organization by SHA-256;
  - a small restore bundle: the AI's accepted readings, OCR readings and the server job;
  - a summary: business, period, currency, confidence and the report summary.
- **Reopening** re-runs the same deterministic restore as a reload, from the documents and the bundle, with no model call. A server job is re-checked against its processing ID.
- **Data:** `supabase/sql/workspace-v6-saved-runs.sql`.
  - `saved_runs` and `saved_files`.
  - Functions: `plan_save` and `save_run` (the server passes the organization and member after checking the session); `history`, `saved_run` and `delete_run` (token-checked; v13 opened reading to every member, and deleting stays with the owner of a run or an Admin).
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

### How many files one run takes

30 documents: room for twelve monthly statements, twelve ledgers and a history.

- **One number:** `MAX_RUN_DOCUMENTS` in `lib/document-ingestion/limits.ts`, for the page, a job, a stored run and a saved run. **`workspace-v16-monthly-files.sql`** holds the same number in the database. Apply it before the code: with the old limit, a job of more than 20 documents is refused. **Applied to FinGence-Production on 22 December 2026,** after a backup that was restored and checked.
- **Refused, never cut.** The page kept the first 6 files and dropped the rest, and a stored run kept the first 20 documents, both without a word. `tests/document-ingestion/limits.test.ts` keeps that from coming back.
- **An Excel file opens into one document for each sheet,** so 30 files can still be more than 30 documents. `ingestDocuments` counts them first and refuses with `TOO_MANY_DOCUMENTS`.
- **At most 8 scans or photos, with 20 scanned pages in all** (`MAX_SCANS`, `MAX_SCANNED_PAGES`, `TOO_MANY_SCANS`): a page takes about ten seconds to read on an M4 Pro Mac, and a hosted job ends after 300 seconds. How long a page takes on the live site was not measured. A PDF that holds its text is read in 4 to 12 milliseconds and does not count.
- **At most 8 layouts that are new to FinGence** (`MAX_NEW_LAYOUTS`, `TOO_MANY_LAYOUTS`), because the AI service takes only a few calls a minute. Files with the same column headings share one layout. When a layout keeps failing its checks, a run still asks about at most 8 files, once each and once more after a failed check; the rest are set aside with the reason.
- **Each refusal comes before what it protects:** too many files or scans before any scan is read, too many layouts before any model call, in a server job and in the browser (`RunRefused`, `refusalText`). Nothing is stored.
- **Not changed:** about 4.3 MB of files in one upload on the live site, and 4 MB for each file.

### Who is handling what

One person at a time takes an open item, finishes it with a short note, and the whole team sees it.

- **`workspace-v14-team-memory.sql`** adds `item_work` and `fin_findings`, their functions, and both tables to the backup. Apply it after v13 and before the code. **v13 and v14 were applied to FinGence-Production on 22 December 2026,** after v15; the order of the three makes no difference. A backup from before v14 still restores (`scripts/backup-verify.mjs`).
- **The database decides** (`fingence_workspace_change_work`): a lock on the item first, then who may do what. An Admin can take over, free or reopen a teammate's item; a reopened one goes back to the person who finished it. One run holds at most 500. One whose holder has lost access is free for anyone. `choices` in `lib/workspace/work.ts` only says which buttons to show.
- **An item's name** is its bank record or first entry (`itemOf`), under the run's `processingId`, so every copy of a run shares it. It goes with the last saved run of those documents.
- **It changes no figure.** A payment marked as done is still open in the books, and Today's headline still says so. Never count `item_work` into `needsYou`.
- **Screens:** `Handling` (`components/workspace/handling.tsx`) stands under each card on Today and beside each open item on Anomalies and Reconciliation. One list for the tab, read again on focus and every 30 seconds. The audit trail never holds the note. A note stays with the person who wrote it: whoever takes the item next starts without it.

### Use cases

`/cases` tells each kind of thing that happens in the inbox company as a short story, for showing FinGence. Nothing of it is written down but the title and one sentence (`CASES` in `lib/cases/list.ts`).

- **`storyOf(kind)`** takes the first time it happens from January 2027 on, runs the usual check on the papers of that day in the reader's browser, and reads from it what Fin asks (`roundOf`) and how it ended. The colleagues say what they say in the inbox. No server, no AI call, nothing stored, 20 to 60 ms a story.
- **Three endings:** `ALONE` (worked out the same morning: matched, or an entry prepared for Finance to post, never posted), `PAPERS` (the papers of a later day settle it, checked by running those too) and `PERSON`. For the last, `whatEndsIt` (`lib/anomalies/explained.ts`) says whether the books have to change, somebody has to give a reason, or both. `tests/cases/cases.test.ts` does exactly that to the papers and expects the question to close, so a wrong promise fails.
- **Claude's words** (`lib/cases/words.ts`) are recorded once from a real morning check on the same papers and kept word for word, under the rule's own reason. `tests/cases/words.test.ts` holds every amount, day and "latest payment" in them against the papers; it caught one that was wrong.

### Comments on a payment

What the team says about a payment, on Today, Anomalies, Reconciliation and the morning cards (`workspace-v22-comments.sql`; apply it before the code).

- **It belongs to the payment, not to a run.** `recordNames` in `lib/workspace/comments.ts` names every record by its side, day, amount and whose it is, and calls several alike on one day by their references, or by how many they are and their order when those are the same too. When another one like it turns up later, no comment moves over to it: the payment is asked about again. So a comment is there again in tomorrow's papers and in another upload, whatever number a file gives the record. When two layouts read another payee for the same payment, the comment does not follow.
- **The server names it.** `POST /api/workspace/comments` sends the saved run and the item. The server rebuilds the run, finds the open item and words it, as for Fin's questions. A morning card keeps its payment's name (`record`) and finds its comments by it. A card from before v22 has none: it shows comments by title, and no reason hides it. The card also keeps whether the payment waited only for a reason in those papers (`reason`), and only then may "normal" put it away.
- **What a comment may settle** (`lib/anomalies/explained.ts`): only "this looks unusual", and only where bank and books agree on the amount (`explainable`). `withExplained` lays that over the period, so `needsYou`, every count, the report and Fin agree. **Never let a comment remove a difference between bank and books:** the first person who wrote "Wrongly flagged" wrote it about an amount with two digits swapped. There `whyItStays` answers with the two amounts. Anomalies and Reconciliation say beside each open item how it gets closed (`howItCloses`, from the same `whatEndsIt`): by itself only where an entry in the books is all it takes, which `tests/anomalies/closes.test.ts` tries on every open record. Anyone may ask again (`askAgain`): the words stay, every reason for that payment stops counting (`settles`), and who asked is named.
- **The processing stays as it was.** The browser lays the comments over it once (`WithComments` in `components/comments/store.tsx`); `processed` in the demo context is the period without them, and only that is saved. On the server answers, reports and Fin's review are given with them (`knownEnv`, `now`; `asShown` in `lib/server/agent/kept.ts`). An ordinary comment never makes a kept finding stale, and removing one that it quotes does (`each`). A kept review says how much is open, so it no longer holds once someone explains a payment, and holds again when someone asks again. The month-end check is compared with the records alone and goes through what nobody explained (`explained` in `AgentEnv`), and its card shows only what is open on the page.
- **Fin** gets the newest three of a payment through `team_answers`, by the payee's name, or by the payment's own words where only the books have it or the bank names nobody, with the name of who wrote them, and says none of it as a fact. In the report stands who explained a payment and when, never the words.
- **On a morning card** an explained payment steps back to a line that says who called it normal (`withReasons` in `lib/workspace/inbox.ts`), and stands there again when someone asks. The papers never call it settled.
- **One box.** Finishing an item keeps the same words as a comment first, then as the item's note, which holds 300 characters.
- **Tests:** `tests/comments/`.

## Accounts, security and operations

### Workspace and roles

The hosted workspace is in [docs/architecture/workspace-roles.md](../architecture/workspace-roles.md): Supabase schema `fingence_workspace` (`supabase/sql/workspace-v1.sql`, then `workspace-v2-saic.sql`), `lib/server/workspace/*` and `proxy.ts`.

- **Roles:** Finance user < Admin < Superadmin, each including the one below; each manages only people below their own role. Management (Technical) is retired.
- **SAIC only:** one organization, sign-in required for every page and API. Since 18 December the public page (above) is the one exception.
- **Admin:** `/team` (Finance users) and `/operations` (runs, checks, model receipts, sessions, pause). **Superadmin:** also Admins, the audit trail and the AI switch.
- **Switch:** on with `FINGENCE_WORKSPACE=1`, as in Production since 11 November 2026.
- **Replaces:** the env-gated `/management` console (off when the workspace is on). The local-only M5 `/admin` and `/enroll` are unchanged.

### Changing your own password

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

### A forgotten password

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

### Limits and checks on the server

- **Sign-in attempts** (`attemptAllowed`, `lib/server/workspace/session.ts`): 10 a minute per client, 30 an hour per client for one email, 300 an hour for that email from everywhere.
- **Recording runs and server jobs** (`runRefusal`): 60 of each an hour for each person, answered with `TOO_MANY_RUNS`.
- **Saving a run from a browser** (`savedRunSchema`, `saveRun`): the bundle holds layout proposals only. A server job saves its own run, so a browser may not send a job or its readings. Sizes and file types are taken from the files.
- **Not set up is closed:** in a production build with `FINGENCE_WORKSPACE=1` and no working store, `proxy.ts` answers 503 everywhere.
- `tests/workspace/hardening.test.ts` covers all of these.

### Saved documents and the security policy

Opening a saved run fetches its documents from `/api/workspace/history/:id/document/:i`, which on the hosted app redirects to a 60-second signed link at Supabase Storage. `connect-src` must allow that address, or Open and Download report fail in the browser only.

- **One source.** `signedLinksAt` (`lib/server/files/store.ts`) gives the address: our bucket's signed links, nothing else of that project. `proxy.ts` adds it to the policy of every page, the sign-in page too, because moving on from it keeps its policy.
- **Why local runs never showed it.** The local store streams the bytes itself, so there is no redirect. `tests/security/saved-documents-csp.test.ts` checks the hosted address against the policy. A new outside address the browser must reach needs the same check.

### Security follow-ups

Issue #111. The written review is [docs/security/review-2026-12-19.md](../security/review-2026-12-19.md).

- **`workspace-v11-hardening.sql`** (functions only): an Admin's invitations end with their access, a higher invitation cannot be replaced from below, a server job is read by its sender or an Admin (`viewer` in `getJob`), and `fingence_workspace_rehash_password`. Apply it before the code: the job route and sign-in call the new functions.
- **Passwords:** scrypt N=2^16, p=2, with the cost in the stored text. `needsRehash` marks the older ones, and `signIn` replaces them. `verifyPassword` always works out both costs, so timing says nothing about an account.
- **Browser OCR files** are copied to `public/ocr` by `scripts/ocr-assets.mjs` whenever Next starts or builds (`next.config.ts`), and are not in Git. `connect-src` names no outside host any more, except saved documents on the hosted app.

### Alerts and backups

Issue #116. How to use them is in [the release guide](../product/RELEASE.md).

- **`workspace-v12-operations.sql`** (functions only): `fingence_workspace_backup` (Superadmin, one page of one listed table, never a password hash, session or invitation), `fingence_workspace_backup_done` and `fingence_workspace_health`. Apply it before the code.
- **Backup:** `downloadBackup` (`lib/server/workspace/backup.ts`) streams one JSON value a line. `BACKUP_TABLES` (`lib/workspace/backup-format.ts`) and the list in the SQL must stay the same; a new workspace table needs a line in both, unless it belongs to a sign-in, as the devices do. `tests/workspace/backup.test.ts` restores a real one.
- **Live check:** `GET /api/health` is open to anyone and says only yes or no. `instrumentation.ts` counts failed requests by the hour.

### Server jobs

Checkpoint 10 (#78). Processing can run as server jobs; the contract is [docs/architecture/server-processing-v1.md](../architecture/server-processing-v1.md).

- **Jobs:** `POST /api/processing/jobs` answers 202 with a job ID and runs the unchanged pipeline after the response (`lib/server/processing/jobs.ts`). The AI layout reader is called in-process from the shared budget (`lib/server/ai/interpret.ts`), and PDFs and scans are read on the server.
- **Stored results:** a finished job stores, in one transaction, its ingestion run (verified records), its reconciliation and anomaly results and every flagged item (`lib/processing/job-result.ts`, schema `fingence_processing`, `supabase/sql/processing-jobs-v1.sql`). Uploaded documents are never stored.
- **Re-check:** the browser re-runs the pipeline on the same documents with the job's accepted readings and must reach the job's processing ID, or nothing is shown.
- **Pausing:** a pause refuses new jobs with 423 and the reason Finance users see. An Admin pauses on `/operations`; the older `/management` console is only for a local run without the workspace.
- **Hosted PDFs and scans:** the job route's function includes the files pdf.js and tesseract.js load at run time (`outputFileTracingIncludes`); `pnpm check:job-trace` proves the traced files alone read a PDF and a scan.
- **On in Production** with `FINGENCE_PROCESSING_JOBS=1`. Without it, documents are processed in the browser. Locally, `node scripts/dev-store.mjs` runs the same migrations in PGlite.

## Retired

- **Customise dashboard** (retired 8 December 2026): Today is the same for everyone. The preferences route, its SQL and the saved layouts are still there, and nothing reads them.
- **Testing checklist** (retired 19 December 2026, #105): `/uat` and its code are gone. `workspace-v8-uat.sql`, its functions and the saved answers stay; deleting them needs the owner's decision.

## Older engines still in this repository

The first ingestion module (C1 and C2, at `/data/c1`) and the local V2 experiments (`/ai-ingestion`, `/admin`, `/enroll`) still have code and tests. **The live site does not use them.** Their contracts, financial rules and boundaries, including why V2 records are never cast into C1, are in [older engines](../local/older-engines.md). How to start them is in [local tools](../local/README.md).

## Names

The product is **FinGence** (Finance + Intelligence). The academic title is **Finance Intelligence: AI-Driven Financial Analysis and Automated Reporting**. The live site is [fingence-financeintelligence.vercel.app](https://fingence-financeintelligence.vercel.app/); the old `finsight-financeintelligence.vercel.app` still leads to it. `FINSIGHT_*` variables and the database `application_name` are technical names: do not rename them in passing.

## Paste into a coding assistant

> Read CLAUDE.md and docs/handoff/CURRENT.md before editing, then the code and tests they name.
> AI proposes and code verifies: a figure on screen comes only from checked records, never from model text.
> Every model call goes through `withAiCall`. Keep money as exact cents. Never change the bytes of a pinned fixture.
> Write the failing test first. Never log or commit prompts, answers, document contents, amounts or keys.
> New SQL is a new numbered file, applied to Production before the code that calls it, with the owner's yes.
> Do not cast V2 records into C1. Make narrow commits, and report the tests you ran and what you skipped.
