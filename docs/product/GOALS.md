# A goal for every feature

> Agreed with the owner on 26 December 2026. A goal changes only when the owner says so; "Today" changes whenever something is measured.

**The idea of FinGence:** a reliable AI assistant that takes heavy work off a finance user. A feature earns its place in one of two ways: it takes work away, or it makes the result something a person can trust.

**Two goals hold everywhere**

- **Right or silent.** No wrong amount is ever shown. When FinGence cannot check something, it says so.
- **Quick.** A page answers a tap within 1 second. Fin shows what it is doing from the first second, and answers a simple question within 5 seconds and a medium one within 10. A hard one may take longer. Simple means one lookup in the records, medium two or three, hard more.

**On the live site, 26 December 2026 (UTC+8), on one computer:** a tap on a page in the menu shows it in 0.04 to 0.09 s (13 taps, the first opening of Documents included). Fin says what it is doing after 0.02 s. Six questions about the full-year sample were all answered rightly, in 2.6, 3.5, 4.6, 4.6, 6.6 and 8.2 s, and five of the six met their goal. The one of 8.2 s needed three lookups, so it is a medium one. The one of 6.6 s is simple and misses its goal, because FinGence's own check sent the first draft back. Each step of an answer takes 1 to 2 s.

"Today" is what has been measured. "Not measured" is a gap to close, not a pass.

## Fin, the assistant

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Answers questions | Searching through pages and files for a figure | 95 of 100 questions answered rightly, none with a wrong amount; simple within 5 s, medium within 10 s | With Opus 5.6 on 31 December 2026: 74 of 74 right on a local copy, with every expected amount; half within 3.4 s, 44 of the 56 that reached Claude within 5 s. Not timed on the live site yet |
| Reviews a run by itself | Reading the whole month to find what matters | Says how much is open and what else matters in the period, without repeating the month-end check; ready within 20 s | **Not always:** 18, 19 and 30 s with Opus 5.6, which has no fast mode yet (13 to 18 s with Opus 5.5 in fast mode); how often it misses something is not measured |
| Watches what you ask for | Remembering what to look for every month | Every sentence is read as it was meant, or Fin says that it cannot check it; none is read wrongly | 24 of 24 on a private test of 28 December 2026, about 1 s and US$0.02 a sentence; what a rule finds is worked out by code and held by tests |
| Asks, and remembers | Asking a colleague again what a payment was for | Nothing is asked twice, and an answer is passed on as that person's word with who said it and when; no item is called settled by it | A private test of 12 tasks with the real Claude on 28 December 2026, last run: 10 answered and 2 held back by the older checks on Fin's words. Where an answer was passed on, it stood in quotes with who and when, and no item was called settled, also when the answer tried to give Fin orders. How often a question is useful to a person is not measured |
| Checks the month end | Looking into each open item one by one | Fin starts it without being asked, and every open item ends with one clear next step; within 10 s an item | Yes, for a run just processed: up to five items by itself, the rest by one click. 6 s for one item on the live site and 8 s from the moment the run was done, timed once; 18 s for five on the live site |

## Documents

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Reads any document | Typing statements into a spreadsheet | No wrong document accepted; 90 of 100 valid ones read without help | No wrong one accepted in 162; valid ones made by others: 10 of 11, on documents it was improved with |
| Shows the source beside it | Looking a figure up in the original | Every figure leads to its line in one tap | Yes, for every accepted record |
| Holds back bad rows | Starting over because of one bad line | A CSV or Excel file with up to 10% bad rows is still processed, and every bad row is listed. A PDF or scan stops, because a bad row there can mean a misread page | Yes, also for a CSV or Excel file with other headings, which AI reads. Measured on 27 December 2026 on private test files with `tests/interpretation/bad-rows-exam.ts`, which the tests also run on the public samples. Of 14,340 spoiled files in 23 made-up layouts, as CSV and Excel, 99% were read with exactly the bad rows set aside and every other figure right, the rest stopped, and none was accepted with a wrong figure |
| Joins monthly files | Copying twelve files into one | A year from twelve files gives the same figures as one yearly file | Yes, on the samples |
| Says how far to trust it | Wondering whether to check everything again | "High" is only shown when the figures are right | All 81 documents it called reliably read were right |

## Books

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Matches bank and books | Ticking off every line by hand | 99% of rows right; SAIC's target of 95% is the floor | 99.9% in two blind tests |
| Suggests matches | Hunting for the partner of a loose record | 85 of 100 suggestions are right | The rules leave it nothing to do. In 45 made-up company-years, all 1,969 pairs that a suggestion may be about had already been matched by the rules, and all were right. How well the AI picks among them was not measured |
| Lists every transaction | Scrolling through a spreadsheet | Any record found within 10 s | **Not yet:** 6 of 10 records chosen by dice, 2 of 10 before the search of 30 December 2026. Any of the ten comes down to one or two rows by its amount, its date, its reference, or a name with a date, and the page answers in 0.05 s. The seconds of a person are an estimate; the four misses take 11 to 15 s, mostly typing a long name |

## Today

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Opens on what needs you | Working out where to start | The first screen names every open item, on a phone too | Yes, held by tests |
| Shares the open items | Asking who is working on what | Two people never work on the same item | Yes, decided in the database |

## Outlook

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Shows where cash went | Building pivot tables by category | 95% of the money has a category when the books name them | Yes: over 99.9% of the money, and 99.4% in the lowest of 60 made-up company-years nobody had seen before. Their books name a category for every entry, so gaps in the books are not tested |
| Compares with a budget | Putting the budget beside the bank by hand | Every month and category compared, none left out silently | Yes, held by tests |
| Finds rising spending | Comparing three months with the year before | 85 of 100 warnings are right | Yes, narrowly: 134 of 156 (86%, interval 80 to 90%) on 1,000 made-up companies nobody here had seen. It found 134 of 284 planted rises (47%): careful, not complete |
| Finds unusual payments | Reading every payment for something odd | 85% of warnings right (SAIC's target), and 80% of planted cases found | Yes, found only just: 94.7% right (interval 94.2 to 95.2%), 80.5% found (79.8 to 81.2%), on 1,000 made-up companies nobody here had seen. The rules before found 57% there. The 76% of 24 December 2026 held only for companies made the way the rules were built on. Weakest: a first payment to a stranger, and 2.5 to 3 times the usual, both about 62% |
| Plans six months of cash | Building a forecast in a spreadsheet | The year's total within 10% (SAIC's target); a single month can be further off | 5 of 6 yearly figures |
| Shows revenue ahead | Guessing next month's receipts | The year's total within 10% | Yes: 15 of 15 made-up company-years nobody had seen before; the largest miss was 8.6%. A plain average of twelve months passes 14 of 15. A single month misses by 21 to 25% in the middle case |

## Reports

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Makes a PDF report | Copying figures into a report | Ready within 5 s, with the same figures as the pages | Yes: 0.3 s at most, in 40 runs on a local copy with the March and the full-year sample, also with the processor slowed four times and at phone size. The figures match, held by tests |
| Writes an AI report | Writing the commentary | Quality first: all five parts pass their checks. Then as fast as possible | All five parts; 27 to 43 s with Opus 5.6, which has no fast mode yet (19 to 23 s with Opus 5.5 in fast mode on the same three years) |
| Keeps the team's history | Finding last month's file and who made it | Any saved month opens within 3 s with the same figures | The figures match; a full year opened in 1.8 and 2.0 s on the live site, timed twice |

**SAIC's target for the whole report cycle: at least 60% shorter. Not measured.** It needs people who make the same report by hand and with FinGence, and that test was left out, so FinGence does not claim it ([the test](../evaluation/success-criteria.md#report-cycle-a-test-for-two-people)).

## Team and safety

| Feature | What it protects | Goal | Today |
| --- | --- | --- | --- |
| Lets in invited people only | The company's figures | Nobody without a session or the right role reads anything | Yes, held by tests |
| Resets a password | A person's working day | Back in within 5 minutes, without an email system | Works; time not measured |
| Logs every AI call | Trust in the AI | Every call listed, never its content | Yes, held by tests |
| Pauses work, or turns AI off | The team, when something looks wrong | Takes effect on the next request | Yes, held by tests |
| Makes a full backup | The team's work | Restores completely, and one is made every week. In real use it would run by itself, which is outside this project | Four made and restored; by hand |
| Explains itself | A new user's first day | A new user finishes a first run without asking anyone | Not measured |

## What is still short of its goal

1. **Below its goal:** finding a record within 10 s (6 of 10), the cash plan (5 of 6 yearly figures), and a simple question whose first draft fails a check.
2. **Never measured:** a new user's first run, what Fin's own review misses, reading documents it was not improved with, and the time of the password reset.

## How four of them were measured, 30 December 2026

Categories, suggestions, rising spending and revenue ahead, rules only and no AI, on release 2.4.0, and rising spending on the rule after it too. The rules of scoring were written before anything ran, FinGence's answers were sealed before a key was opened, and each set was scored once. All data is made up, and private where it is not ours to publish.

- **Categories and revenue:** five new worlds from the generator of the [blind tests](../evaluation/success-criteria.md), each with a new secret seed. The forecast was improved earlier on data of the same three kinds of company, so this shows no more than those kinds.
- **Rising spending:** a warning is right only when a lasting rise was planted and is active in all of the last three months. Three tests, each made by somebody who had not read the rule. All scores stand here, the bad ones too:

  | Rule | Test | Right | Rises found |
  | --- | --- | --- | --- |
  | Release 2.4.0, by averages | A, 400 companies | 64 of 102 (63%) | 48% |
  | By the middle month | A again, new companies | 108 of 121 (89%) | 77% |
  | By the middle month | B, 400 companies | 78 of 114 (68%): not met | 60% |
  | And by the usual swing | C, 1,000 companies | 134 of 156 (86%) | 47% |

  The rule was tuned on practice companies of A and B, never on the ones that were scored. A draw of 400 companies swings by about ten points, so C had 1,000. On C the rule of release 2.4.0 would have been right in 119 of 305 (39%). Half of the wrong warnings that are left are about a category that swings a lot anyway. It misses two in three rises under 1.6 times the usual, and about half of the larger ones.
- **Suggestions:** counted from the records that the policy lets a suggestion be about, after the rules have run.
