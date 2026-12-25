# Cash forecast v2: the category-driven cash plan

`lib/cash-forecast/plan.ts` plans the next six months of bank cash, category by category, from the verified bank
history and the cash classification (`docs/architecture/cash-classification-v1.md`). It drives the Forecasting page.
The v1 six-month baseline (`lib/poc-forecast`) is unchanged and is still shown for comparison, as is the local XGBoost
challenger.

## How each category is planned

Each category and direction gets a monthly series. Statement months come from the classification; earlier months come
from the payee rule.

| Pattern | Rule | Planned as |
|---|---|---|
| Every month | Present in at least nine of the last twelve months | Six-month average, or the same month last year scaled by the recent trend (last twelve months against the twelve before, or the last three against a year earlier), whichever missed less one month ahead on the months already known |
| At fixed intervals | Always the same gap of 2, 3, 4, 6 or 12 months | Average of its last three amounts, in the months it falls due |
| Now and then | Otherwise, with three or more occurrences | Its twelve-month monthly average |
| One-off | Seen once or twice, or missing from the books | Left out and listed |

**Regular and scheduled payments** are payments for the next three months that are:
- paid in each of the last six months, with a median-based spread within 10%; or
- due at a fixed interval.

## Earlier money without a category

The payee rule only knows the payees that the uploaded books name. With one month of books, 43% to 64% of the past year's
bank money had no category on the private practice sets, and the plan left all of it out: the year came out 42% to 78% too
low. Most of that money comes again, from customers and suppliers who were not paid that month.

- It is one line each way, *Not classified*. All the money that goes that way is planned together by the rules above, and
  the line is what remains after the categories' own plans: never below zero, and never above the largest month of such
  money in the last twelve. So nothing counts twice, whether the books
  cover one month or twelve. A plan of the line on its own would: the books months hold next to nothing without a category,
  because the categories hold it.
- Categories that fall due at fixed intervals, and what is left out, are no part of that total.
- **Known only in part.** The books name more payees in their own months than in earlier ones, so a category whose payees
  come and go would seem to grow where it only became known: three flat years with one-time customers gave a forecast 67%
  too high. What a category gets in the books' months from payees that no earlier month names, it is taken to have got
  before too, out of the money without a category and never more than there is (`completer`; the plan's tests on past months use only the books before the month they plan). A category whose payees were
  all known keeps its own trend, and nothing changes when the books cover the whole history.
- It is never listed under regular and scheduled payments.
- Two things in it are one-offs, listed as *Not classified, not expected again*:
  - a loan or shares of one payee, or equipment as a whole, by the bank's words or the payee's name (`activityOf`), seen in
    one or two months. For money received, only loan and share words count, because a customer's name says nothing about
    what it paid for;
  - a payee seen in one or two months, each time further above the largest other month that way than that
    month is above the smallest. So 100,000 stands out where months are much alike, and not where they swing. Rows that name no payee are told apart by the bank's words and the size of the amount.
- A record of the statement months without a category, such as one matched to an entry that states none, is read the same way.
  Records that the books do not show stay left out, as before.

Result on the private practice sets: year 3, each month forecast from the months before it only, money in and money out for
three companies, so six figures a row. `tests/cash-forecast/one-month.test.ts` holds the method on simulated businesses.

| Books uploaded | Within 10% of the year, before | Now | Furthest off now |
|---|---|---|---|
| One month | 0 of 6 | 6 of 6 | 9.1% |
| Three months | 1 of 6 | 6 of 6 | 6.9% |
| Six months | 5 of 6 | 6 of 6 | 6.2% |
| Nine months | not measured | 6 of 6 | 9.4% |
| Twelve months | 6 of 6 | 6 of 6 | 7.9% |

**How often the target is met.** On 36 made-up companies that the plan was not built on (27 from the generator of the practice
sets and nine food businesses), each with five kinds of growth from 12% down to 20% up a year, 91% of the yearly figures were within
10%: 95% where a year's payments are much like the last, and 86% where their number varies freely. There, a forecast that
knew every true average would reach about 90% to 93%. Following each company's growth was tried as well, in four forms: it moved these
shares by one or two points at most, so it is not in the plan.

Limits: single months still miss by much more for companies paid in a few large amounts, whatever the method. A plain
twelve-month average also passes the yearly test on these sets, so this shows that the target is met, not that the method
is clever. The line also holds what the categories' own plans leave short of the
total, so it can be larger than such money usually is in a month. The cap was chosen on these sets, among four. A one-off that the bank words like any sale, and that is within the
swing of the other months, is planned as if it came again.

## Revenue received

`plan.revenue` is the part of the plan that comes from customers: operating receipts whose category is not interest, a
refund, deposit, grant, tax, insurance, transfer or other income (`isRevenue`), with earlier receipts that have no category
yet. It is planned with the categories, never on its own, so it cannot exceed the planned receipts, and it is tested on the
same months. It is money on the day the bank had it: a sale that is not paid yet is not in it.

## Balance, range and accuracy

- **Opening balance:** the history's month-end running balance. It is used only when every running balance in the
  file equals the previous balance plus that record's signed amount. Otherwise the page shows the change in cash.
- **Testing:** the whole plan is tested by rolling origin on the last twelve months (from month seven when only twelve
  are known). Each origin plans only from the months before it.
- **Range:** the range at *h* months ahead is the average absolute cumulative miss at that distance. It is shown only
  with at least three tests.
- **Accuracy:** for receipts and payments, the miss is WAPE (weighted average percentage error); for net cash, it is
  the typical monthly miss in money. Each is set against the plain six-month average.

On the Full-year sample, over the 12 months of 2025:

| | This plan | Plain six-month average |
|---|---|---|
| Receipts miss | 13.97% | 17.74% |
| Payments miss | 16.10% | 16.24% |
| Typical net miss | MYR 23,765.67 | MYR 26,939.67 |

Pure, integer cents, no AI or trained model. Needs at least twelve consecutive verified months.
