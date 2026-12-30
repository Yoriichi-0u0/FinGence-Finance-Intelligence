# FinGence against SAIC's success criteria

The four criteria come from the official project brief (Topic 21). Every number here is from made-up data: it shows that the
method works, not how well it does for a real company. The datasets are private, so they are described and not included.

## Result

| Criterion | Target | First blind test, 24 December 2026 | Second blind test, 25 December 2026 | Met |
|---|---|---|---|---|
| Reconciliation accuracy | 95% or more | 99.9% of 9,549 bank and ledger rows; 175 of 177 planted problems fully right | 99.9%; 175 of 177 | Yes |
| Anomaly precision | 85% or more of flagged | 97.8%: 87 of 89 warnings right (95% interval 92% to 100%) | 98.9%: 86 of 87 (94% to 100%) | Yes |
| Forecast variance | within 10% over the period | 5 of 6 yearly figures | 5 of 6 | Not fully |
| Report cycle | at least 60% shorter | Not measured | Not measured: needs people, see below | Open |

Rules only, no AI: version 590fb1e, then 361a2e4. Plain matching on reference and amount gets 86% to 87% of the same rows right.

## How it was measured

- **Data:** three made-up companies. For reconciliation and warnings, three separate years each, with 291 planted problems
  (payments booked twice, wrong amounts, wrong sides, late or combined payments, invoices paid twice, look-alike payees, split
  payments and more) and 84 ordinary cases that only look odd. For the forecast, three clean years each.
- **Practice and locked parts:** FinGence was improved on the practice part only. The locked part was made at the same time and not
  opened. For the second test a new locked set was made with a new secret seed.
- **Rules first:** the scoring rules were written before anything ran. FinGence's answers were sealed by their fingerprints
  before the answer key was opened, and scored once. A second count with separate code gave the same figures.
- **What counts:** a row is right only if it is tied to exactly the right entries with the right conclusion. A warning is what is
  put in front of a person. The forecast of each month uses only the months before it; money in and money out are never netted.

## What to know when reading it

- **Warnings are careful, not complete.** They found 87 and 86 of 114 planted payments (about 76%). The subtle ones are missed: a payment 2.5 to 3
  times the usual, or a first payment to a new payee that is only a little large.
- **The rules changed on 30 December 2026,** after both tests. On 1,000 made-up companies by somebody who had not read them, 94.7% of the warnings
  were right and 80.5% of the planted payments were found; the rules before found 57% there
  ([goals](../product/GOALS.md)). So the 76% above held only for companies made the way the rules were built on.
- **Bad payments are rarer in life.** On a simulated business with one a month, 93% of warnings were right; with two a year, 69%.
- **The forecast that failed is the same one twice:** the income of a company that gets half of its year in ten receipts, about 15%
  low each time. On open made-up data such income missed in 12 of 54 years, as often high as low, and all other figures in 2 of 270. One
  large receipt that comes late moves the whole year, and no method tried here helped
  ([details](../architecture/cash-forecast-v2.md)). FinGence now says so on Forecasting and in the report when it applies.
- Single months miss by much more than 10%, and a plain twelve-month average passes the yearly test nearly as often: the target is
  mostly met by a sound method, not a clever one.
- **Scored once each.** Nothing was changed and scored again on the same locked set. Both are used up now.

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
