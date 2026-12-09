# FinGence reconciliation layer v1 — contract

4 November 2026. The reconciliation layer turns verified bank and cash-ledger records into a **fully resolved reconciliation**. It is the second of FinGence's layers and reads only the ingestion layer's output ([ingestion layer v1](ingestion-layer-v1.md)).

It runs **autonomously**, following the owner's decision that FinGence processes everything without human approval or review:

- There is no review queue.
- Every exception gets exactly one resolution from a stated rule.
- Only an exception that no rule explains is flagged. It goes to the technical team (Management), not to the Finance user.

## Interface

`lib/reconciliation/reconcile.ts`

```ts
reconcile(bank: CashSource, ledger: CashSource, options: { organizationId: string; scope?: CashSourceScope }): ReconciliationResult
outcomeOf(result): ReconciliationOutcome   // the same result without each month's echoed snapshot and statement
entriesCsv(entries): string                // correcting entries as CSV; formula-like cells neutralised
```

- **Inputs:** two verified cash sources (`lib/poc-reconciliation/contracts.ts`). `normalizeCashSourceBytes(bytes, kind, filename, sha256, scope)` reads them from a supported or AI-canonical table.
- **`scope`:**
  - `RECONCILIATION_SCOPE` (`{ months: 'MANY', currencies: 'ANY' }`, the default) accepts several months and any one ISO currency per business.
  - `PHASE1_CASH_SCOPE` (one month, MYR) is what the Phase 1 pipeline passes.
  - In either scope, one business and one currency per pair; otherwise the layer throws `BUSINESS_MISMATCH` or `CURRENCY_MISMATCH`.
- **`periods[]`, one per calendar month that both sources cover:**
  - `snapshot`: the unchanged matcher (`reconcileCashSources`);
  - `statement`: the reconciliation statement, with linked items reclassified;
  - `items[]`: every exception with its `resolution`, a plain-language `summary` and its `link`;
  - `entries[]`: the correcting entries for that month;
  - `checks` and `status`.
- **Whole-run fields:**
  - `status`, `summary` (plain language for Finance) and `totals`;
  - `entries`: every correcting entry;
  - `attention`: the unexplained items;
  - `checks` and the stated `rules`;
  - `notReconciled`: months only one side covers.

## How it works

1. **Each month goes through the unchanged matcher.** A match needs a unique reference, currency and signed amount within two days. `buildStatement` then classifies the open exceptions (deposit in transit, unpresented cheque, bank charge, missing receipt or payment, amount error, duplicate, reference-only).
   - **A reference the bank shows more than once.** The matcher never clears any of those bank records and gives each the same ledger candidates. When there is one ledger entry and every bank copy has its amount, it is one transaction the bank shows more than once: the copy dated closest to the ledger entry, then the lowest ID, is its match (`DUPLICATE_BANK_MATCHED`), and each other copy is a duplicate the ledger lacks (`DUPLICATE_BANK_PAYMENT` or `DUPLICATE_BANK_RECEIPT`). In any other shared case, the ledger records go on the first bank record's item and every item stays unexplained. Either way, each ledger record is listed and counted once.
2. **Exceptions are linked across days and months.** Two single open records, one on each side, are linked when they have the same non-empty reference and signed cents, fall inside the clearing window, and each is the other's only candidate.
   - Clearing windows: receipts within 7 days, payments within 45 days, and ledger bookings within 7 days after the bank.
   - Every candidate pair is found before any is used, so record order cannot create a link.
   - A record in a later month that only the bank (or only the ledger) covers can serve as clearing evidence. For example, next month's bank statement can clear this month's deposit in transit even if the ledger stops at month end.
3. **Each exception gets one resolution:**

| Resolution | Rule | Statement category |
| --- | --- | --- |
| `MATCHED_LATE` | Linked within the same month, more than two days apart | `LATE_MATCH` (no effect) |
| `MATCHED_BY_AMOUNT` | Same date and amount, unique on both sides, references differ; or the bank copy matched to a ledger entry the bank shows more than once | `REFERENCE_ONLY` or `DUPLICATE_BANK_MATCHED` (no effect) |
| `TIMING_CLEARED` | Linked across months | Earlier month: `DEPOSIT_IN_TRANSIT`, `UNPRESENTED_CHEQUE`, `PAYMENT_IN_TRANSIT` or `LEDGER_POSTED_LATE`. Later month: `CLEARED_PRIOR_PERIOD_ITEM` |
| `TIMING_OPEN` | Deposit in transit or unpresented cheque whose clearing window runs past the last bank statement supplied | Unchanged |
| `ENTRY_PREPARED` | Bank charge, receipt or payment missing from the ledger, a ledger amount error, a duplicate ledger posting, or a duplicate bank payment or receipt | Unchanged; balanced correcting entries are prepared |
| `UNEXPLAINED` | No rule applies, or an item that should have cleared within its window on the statements supplied did not | `UNEXPLAINED` (full effect kept) |

**Correcting entries** are double-entry lines against `Cash at bank (1000-BANK)`:

| Exception | Debit | Credit |
| --- | --- | --- |
| Bank charge | Bank charges | Cash at bank |
| Receipt not in the ledger | Cash at bank | Receipts to be identified |
| Payment not in the ledger | Payments to be identified | Cash at bank |
| Ledger amount error | A correction of the original entry | |
| Duplicate posting | A reversal of every extra copy | |
| Duplicate bank payment | Duplicate payments to be recovered | Cash at bank |
| Duplicate bank receipt | Cash at bank | Duplicate receipts to be refunded |

For a duplicate, the copy kept is the one with the posting date closest to the bank record, then the lowest ID (`duplicateChoice`); no human choice is needed. Entries are **prepared for the books and never posted** to any accounting system.

### Naming "to be identified" (`lib/reconciliation/identify.ts`)

After the anomaly screening and the cash classification, the pipeline replaces a "to be identified" account when something proves what the money was for:

- **The books:** at least two entries matched to the bank record the same payee, for money in the same direction, and every entry the books hold for that payee is under one account. An entry counts once, even when the bank shows its payment twice; an entry the bank has not shown yet can object but is not evidence. A record without a stated payee has no such history ("Not stated in source" is not a payee).
- **The bank's own wording:** the bank describes a receipt as interest, with or without a payee. This comes first, because it is about that record.

It never names a record that is flagged as unusual, and names nothing when the classification fails its own checks. Only the account name and its explanation change; amounts, dates, records, totals and checks stay as the layer returned them. `reconcile` itself is unchanged.

What stays "to be identified" needs a person. `needsYou` in `lib/demo/attention.ts` decides what does: flagged records, unexplained differences and unidentified money, each record once. Today, Reconciliation, Documents, the counts in the menu, the assistant's status, the report's action list and the rule-based answer to "What still needs my review?" count from it. A record that is both flagged and unidentified has its badge on Anomalies; Reconciliation still lists it.

Not covered yet:
- **Answers the AI writes** read the matcher's raw exceptions (`lib/grounded-qa/tools.ts`), not this list.
- **The run's status, a job's stored summary and Management's flagged list** count unexplained and flagged items only.
- **Analytics, the cash plan and the AI report's notes** keep a named record under "Not in your books", because the books still do not show it.

## Guarantees (checks on every run)

- **Per month, with linked items included:**
  - the exceptions' effects equal the difference;
  - each exception record is listed once;
  - adjusted bank − adjusted ledger = unexplained;
  - the correcting entries carry exactly the ledger-side corrections, and every entry's debit equals its credit.
- **Whole run:**
  - every month passes;
  - every link pairs two opposite records of equal amount;
  - every record in a reconciled month is matched or resolved exactly once;
  - every exception has exactly one resolution.
- **When a check fails:** the status is `CHECKS_FAILED`, the RECONCILE stage is quarantined, and the summary says that no result is final.
- **Single-month input:** a single month with nothing linked gives exactly the Phase 1 snapshot and statement. `tests/reconciliation/layer.test.ts` asserts this on the Phase 1 sample.
- **Determinism:** the outcome is independent of record order.

## Integration

- **Pipeline:** `lib/demo/pipeline.ts` RECONCILE calls `reconcile` with the Phase 1 scope.
  - `outputs.reconciliation` and `outputs.statement` are its month's snapshot and statement.
  - `outputs.resolution` is the layer outcome.
  - Only unexplained items enter `quarantine` (as `RECONCILIATION_EXCEPTION` / `UNEXPLAINED`).
- **Phase 1 sample:** 50 matched outcomes and 9 exceptions, all resolved: 2 timing items open, 6 correcting entries prepared, 1 matched by amount, 0 unexplained.
- **Finance UI:** the Reconciliation page shows "What FinGence did": the summary, what was corrected, what is on its way, the correcting-entries table with a CSV download, and the rules and checks folded away for technical users. Today, Documents and Reports carry the same figures.

## Limits

- **Multi-month documents on `/data`:** supported since 5 November 2026. Every stage handles several months and any one currency ([multi-period processing v1](multi-period-processing-v1.md)).
- **Persistence:** reconciliation results are not yet stored. The ingestion store keeps the records, so a stored run can be reconciled again deterministically.
- **Management view:** unexplained items are reported in the outcome and in processing details. The Management console that lists them lives in the held workspace branch (PR #74).
- **Movement basis:** the documents give monthly cash movements, not opening and closing balances.
