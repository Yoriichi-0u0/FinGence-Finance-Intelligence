# FinGence against SAIC's success criteria

The four criteria come from the official project brief (Topic 21). Every number here is from made-up data: it shows that the
method works, not how well it does for a real company. The datasets are private, so they are described and not included.

## Result

| Criterion | Target | Result on data never used before | Met |
|---|---|---|---|
| Reconciliation accuracy | 95% or more | 99.9% of 9,549 bank and ledger rows; 175 of 177 planted problems fully right | Yes |
| Anomaly precision | 85% or more of flagged | 97.8%: 87 of 89 warnings right (95% interval 92% to 100%) | Yes |
| Forecast variance | within 10% over the period | 5 of 6 yearly figures; one company's receipts were 15.4% low | Not fully |
| Report cycle | at least 60% shorter | Not measured: needs people, see below | Open |

Measured on 24 December 2026 with version 590fb1e, rules only, no AI. For comparison, plain matching on reference and amount gets
86.6% of the same rows right.

## How it was measured

- **Data:** three made-up companies. For reconciliation and warnings, three separate years each, with 291 planted problems
  (payments booked twice, wrong amounts, wrong sides, late or combined payments, invoices paid twice, look-alike payees, split
  payments and more) and 84 ordinary cases that only look odd. For the forecast, three clean years each.
- **Practice and locked parts:** FinGence was improved on the practice part only. The locked part was made at the same time and not
  opened.
- **Rules first:** the scoring rules were written before anything ran. FinGence's answers were sealed by their fingerprints
  before the answer key was opened, and scored once. A second count with separate code gave the same figures.
- **What counts:** a row is right only if it is tied to exactly the right entries with the right conclusion. A warning is what is
  put in front of a person. The forecast of each month uses only the months before it; money in and money out are never netted.

## What to know when reading it

- **Warnings are careful, not complete.** They found 87 of 114 planted payments (76%). The subtle ones are missed: a payment 2.5 to 3
  times the usual, or a first payment to a new payee that is only a little large.
- **Bad payments are rarer in life.** On a simulated business with one a month, 93% of warnings were right; with two a year, 69%.
- **The forecast that failed** is for a company that gets half of its year's income in ten receipts. On 36 further made-up
  companies, with growth from 12% down to 20% up a year, 91% of yearly figures were within 10%
  ([details](../architecture/cash-forecast-v2.md)). Single months miss by much more, and a plain twelve-month average passes nearly as
  often: the target is met by a sound method, not a clever one.
- **After the measurement** the forecast was changed once more, for a fault that did not show in these sets. A new locked set is
  needed for a new blind score, and the result above stays as it is.

`docs/poc/anomaly-evaluation.json` (41.1% precision) is about the first rules alone, on another dataset, before warnings were checked
against the books and earlier payments. It is kept because the older engine reads it.

Reading documents (PDF, scans, unknown layouts) has [its own evaluation](automated-ingestion-evaluation.md).

## Report cycle: a test for two people

FinGence's own share is under a second: a full year of 633 bank records is checked in about 0.1 s and the report built in 0.01 s
(measured on a laptop, CSV files). The cycle is the time people spend, so people have to be timed.

**You need** two people who did not build FinGence, a spreadsheet program, a stopwatch, and the One month sample
(`demo-bank-statement-2026-03.csv`, `demo-general-ledger-2026-03.csv`, `demo-bank-history-2025-04-to-2026-03.csv`). About 90 minutes.

**The job, the same both ways.** A one-page report for March 2026 with: money in, out and net; every difference between
bank and books with its reason; payments that look unusual; and next month's expected cash.

1. Person A does the job by hand in the spreadsheet, then with FinGence. Person B starts with FinGence, then does it by hand. Swapping
   the order keeps either way from gaining by practice.
2. Start the watch when the files are open. Stop when the person would send the report, their own checking included.
3. With FinGence, the time runs from choosing the files to having read the report and looked into what it says needs a person.
4. Stop a turn by hand after 60 minutes and write "60, not finished".

| | By hand (min) | With FinGence (min) | Shorter by |
|---|---|---|---|
| Person A | | | |
| Person B | | | |

*Shorter by* is 1 minus FinGence's minutes divided by the minutes by hand. The criterion is met when it is 60% or more for both. Note
as well what each missed: the by-hand report counts as finished only if it finds the 6 entries missing from the books and the
payment of MYR 6,850.00.
