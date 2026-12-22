# Joining monthly files (v1)

22 December 2026, step 2 of four. A person chooses separate monthly bank statements and ledgers together, and FinGence processes them as one longer period. The result is the one the full-year files give: `tests/document-ingestion/join.test.ts` compares every figure.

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
| None of several files on a side needs AI (step 3 lifts this) | `NEEDS_AI` |
| One business and one currency | `OTHER_BUSINESS`, `OTHER_CURRENCY` |
| Bank: one account number, printed in every file. Books: one cash account, which the readers already insist on | `OTHER_ACCOUNT`, `ACCOUNT_NOT_PRINTED` |
| No file twice, no days covered twice, from first to last transaction | `SAME_FILE`, `OVERLAP` |
| Every calendar month between the first and the last has a transaction, on each side | `GAP` |
| At most 5,000 rows a side | `TOO_MANY_ROWS` |

`outputs.joined` says what was joined and checked. `outputs.notJoined` holds the reason and what to do, in plain words; Documents shows it.

## Good to know

- **Order never matters.** Files are sorted by date, so the same files give the same processing ID and the same output.
- **Record IDs.** Many exports number their records from one each month. When IDs repeat between the files of a side, each gains the day its file starts (`20250301.T-1`), everywhere it is used.
- **The joined source** has one fingerprint made from its files' own. Rows carry it as `sourceId`, as the matching-suggestion rules require; `evidence` carries the file's.
- **More months on one side** are reported as not compared, as for single files.
- **One bank history** at most, as before.

## What it cannot see

- **Missing days inside a month.** The standard layout prints no balances, so a statement that stops on the 15th looks complete. The page says that balances were not checked.
- **A month with no transactions** looks like a missing one and is refused.
- **A partly hidden account number** proves only the digits it shows. The page says so.
