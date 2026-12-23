# Joining monthly files (v1)

23 December 2026, all four steps. A person chooses separate monthly bank statements and ledgers together, or picks months that are already in History, and FinGence processes them as one longer period. The files may be in the standard layout, or PDFs, scans, photos and other layouts that AI has to read. The result is the one the full-year files give: `tests/document-ingestion/join.test.ts` and `join-ai.test.ts` compare every figure.

**Why:** a payment and its entry in the books often fall in different months. Alone, each month leaves items open that the next file settles.

## How it works

`lib/document-ingestion/join.ts` decides; `lib/demo/pipeline.ts` calls it.

1. Every file is read on its own by the same two readers as a single file, with the same rules for held-back rows.
2. Each side is put in date order and checked (below). If a check fails, nothing is processed.
3. Only rows are joined, never bytes. A record keeps its file and its line: evidence, held-back rows and the stored run all name the file.

A run of one statement and one ledger does not pass through any of this, and its result and processing ID are unchanged.

## The checks

| Check | Refused as |
|---|---|
| Every file could be read | `NOT_READ` |
| One business and one currency | `OTHER_BUSINESS`, `OTHER_CURRENCY` |
| Bank: one account number. Books: one cash account, by its name | `OTHER_ACCOUNT` |
| A file that prints no account is tied to the others by a balance carried over | `ACCOUNT_NOT_PRINTED` |
| No file twice, no days covered twice, from first to last transaction | `SAME_FILE`, `OVERLAP` |
| Every calendar month between the first and the last has a transaction, on each side | `GAP` |
| Where balances are printed: each file closes where the next one opens, and its own transactions reach the balances it states | `BALANCE` |
| At most 5,000 rows a side | `TOO_MANY_ROWS` |

`outputs.joined` says what was joined and checked. `outputs.notJoined` holds the reason and what to do, in plain words; Documents shows it.

## Files that AI reads

- **What is kept from each file** (`lib/interpretation/account-facts.ts`): the printed account number, the ledger's account name, and the opening and closing balance. They sit beside the verified records and decide only whether files join. They change no record, no check and no processing ID.
- **Balances** come from the running balance once it agrees with every amount, or from the one opening or closing balance the file states.
- **When no number is printed,** an equal balance from one file to the next proves the account. A balance of zero does not, because any two accounts can be empty. Two different numbers above one table count as no number.
- **One AI call for each layout, not for each file** (`lib/interpretation/reuse.ts`). The layout AI read in the first file is tried on the next one only when the column headings are exactly the same. The business and the currency must be printed there too, behind the same words, and the period is read from that file. Every check then runs on that file's own rows. If one fails, AI is asked as before. The record says which file the layout came from (`reusedFrom`), with no tokens and no cost.
- **Each file is held against its own total,** so an error in one month cannot be hidden by another.
- **References that a scan reads in two ways** are settled by the other side in every file, and the check names the file.
- **Limits:** at most 8 scans or photos, with 20 scanned pages in all, and 8 new layouts in a run (`lib/document-ingestion/limits.ts`).

## Months already in History

A person joins saved periods without uploading or reading anything again. The offer is on History, between the year and the list, and on Documents, under the results. They choose where the joined period starts; it always runs to the newest one.

**The screen only offers, the server decides.** `lib/history/join.ts` picks periods of one business and currency that follow each other. `POST /api/processing/join` takes run IDs, never a file or a figure, and `lib/server/history/join-saved.ts` does the rest:

1. **Rebuild.** Each run is made again from its own stored documents, with the caller's rights (`lib/server/history/reopen.ts`). If it no longer gives its own processing ID, the join is refused.
2. **Join.** All the files go through the usual pipeline and the checks above. A refusal saves nothing.
3. **Save.** The result is a normal server job and a normal saved run, with the same processing ID as uploading the same files together. If the team already has that run, it is opened, not made twice.

| Rule | Why |
|---|---|
| No AI call and no OCR can start here | Every PDF and scan needs its stored reading. Without one, that month is processed again first. Scans and layouts that were read before do not count towards the limits |
| The matching suggestions of a new upload (GPT) do not run | Joining spends no AI. The other results are complete without them |
| One bank history: the newest that covers every month, or none | One run uses only one. The mark on the month names the file that is left out |
| At most 30 files | The same limit as an upload. The offer holds the newest periods that fit |
| The single months stay in History | Each says "Also part of", with a link to the longer period |

**Refusals** use the reasons above, with advice that fits saved months (`INSTEAD` in `join-saved.ts`), such as "Process each missing month from Documents, then join."

**Entries are not booked twice.** Both runs prepare correcting entries for the same records. Where entries are shown, on Reconciliation and on the verified report, a note says which other run prepares them (`BookedTwice` in `components/workspace/join-months.tsx`). "Download report" on Today waits for the team's list, four seconds at most, so that the printed page has the note too.

**Earlier notes come along.** What the team noted on a record in a single month is shown beside the same record in the joined period, also when joining settled it (`lib/history/earlier.ts`). A record is found by its file and its ID, never by the ID alone. New notes are kept on the run that is open.

No database change was needed.

## Good to know

- **Order never matters.** Files are sorted by date, so the same files give the same processing ID and the same output.
- **Record IDs.** Many exports number their records from one each month. When IDs repeat between the files of a side, each gains the day its file starts (`20250301.T-1`), everywhere it is used.
- **The joined source** has one fingerprint made from its files' own. Rows carry it as `sourceId`, as the matching-suggestion rules require; `evidence` carries the file's.
- **More months on one side** are reported as not compared, as for single files.
- **One bank history** at most, as before.

## What it cannot see

- **Missing days inside a month.** The standard layout prints no balances, so a statement that stops on the 15th looks complete, and the page says that balances were not checked. Where both files print balances, a missing stretch breaks the carry-over and is refused.
- **A month with no transactions** looks like a missing one and is refused.
- **A ledger that says "Opening balance" or "Closing balance"** is still set aside by the earlier check that tells a ledger from a bank statement, because those are a bank's words. "Balance b/f" is read.
- **Which cash account a standard ledger is for.** That layout calls every one `1000-BANK`. Beside a PDF ledger, only the start of the printed name is compared: "1000 Bank - Current Account" fits, and "1010 Bank" or "1000 Cash at bank" is refused as another account. The page says so. Printed names are always compared in full with each other, so a standard ledger never joins two of them.
- **A partly hidden account number** proves only the digits it shows. The page says so. `xxxx0003` and `****0003` are the same number, but a full number beside a hidden one is refused as another account.
- **The booking note is on the pages only.** The files from Download PDF, JSON evidence and Download entries (CSV) do not carry it, and the AI report mentions prepared entries without it.
- **What was booked.** FinGence does not know which entries are in the books already. It names the other run and leaves the choice to the person.
- **Which account a saved month is from.** The list on History knows the business, currency, period and files of a run, not its account number. With two bank accounts in one business, the offer can mix them, and the server then refuses with the reason. The person can choose where a joined period starts, but not where it ends, so a newest month from another account blocks the ones before it.
