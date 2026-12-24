# Monthly figures: a budget or a management report beside the verified cash

`lib/monthly-figures/index.ts` reads one small table and holds it against the cash FinGence verified. It answers two parts
of SAIC's brief: variance against a budget, and management reports as a source beside ledgers and bank statements.

## The file

CSV, or a worksheet of an Excel file, chosen together with the bank statement and the books.

| Column | Needed | Meaning |
|---|---|---|
| Month | yes | `2026-03`. A date in that month works too |
| Category | yes | As the books name it; capitals do not matter |
| Budget | one of the two | What was planned, without a sign |
| Reported | one of the two | What a management report states, without a sign |
| Direction | when the books cannot tell | `Credit` or `Debit`. Without it, the direction follows from the books where a category goes one way only |
| Currency, BusinessID | no | When given, they must be the run's own |

The headings of a budget export such as `BudgetMonth, CategoryLabel, Direction, BudgetMYR` work as they are. Any heading that is not
known means that the file is something else. AI is never asked to read it.

Examples for the Full-year sample: `public/demo/full-year/demo-budget-2025-fy-myr.csv` and
`demo-management-report-2025-fy-myr.csv`, made by `scripts/generate-monthly-figures.mjs`.

## Rules

- **It changes nothing else.** No total, match, warning or forecast uses these figures (`tests/monthly-figures/figures.test.ts`).
- **All or nothing.** One row that cannot be read sets the whole file aside with the line and the reason, because a budget with
  holes misleads. So do another currency or business, a month stated twice, a total among the rows, a file for none of the
  months, a side that the books contradict, and books without categories. The run goes on.
- **Same months on both sides.** Only the statement months that the figures cover are compared, and the page names them. A
  category with money in a compared month that the file leaves out sets the file aside: a missing row is not a planned zero.
- **The total is for what was budgeted.** Money in categories that the budget does not name stands in a row of its own.
- **A name the books do not use** is said to be one, and called neither a saving nor an overrun, and is in no total: nothing spent and a name spelled
  another way look alike.
- **Actual is cash**, on the day the bank had it, by the books' own categories. Money the books do not show stands in its
  own line and is never spread over the others.
- **Better or worse is about cash:** more in or less out is better.

## Where it shows

Analytics (reported figures that differ are always in sight), the PDF report ("Budget and Reported Figures Against Verified
Cash"), and Fin's `budget` lookup.

## Storage

The file is kept with the run's documents, so a saved run opens with the same comparison. In the database its document has no
role: the table accepts only the three kinds that hold transactions, and its reason says what it is. No migration was needed.

## Limits

One layout only. A management report as a PDF or a free layout has to be put into this table first. Revenue or cost
that has not been paid yet is not in the cash, so a report on an accrual basis will differ for that reason.
