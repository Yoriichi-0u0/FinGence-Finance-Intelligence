# A goal for every feature

> **Draft of 26 December 2026, waiting for the owner's yes.**

**The idea of FinGence:** a reliable AI assistant that takes heavy work off a finance user. A feature earns its place in one of two ways: it takes work away, or it makes the result something a person can trust.

**Two goals hold everywhere**

- **Right or silent.** No wrong amount is ever shown. When FinGence cannot check something, it says so.
- **Quick.** A page answers a tap within 1 second. Fin answers a simple question within 5 seconds, and shows what it is doing from the first second.

**On the live site, 26 December 2026 (UTC+8), on one computer:** a tap on a page in the menu shows it in 0.04 to 0.09 s (13 taps, the first opening of Documents included). Fin says what it is doing after 0.02 s. Six simple questions about the full-year sample were all answered rightly, in 2.6, 3.5, 4.6, 4.6, 6.6 and 8.2 s, so two of them took longer than the 5 s goal. Each step of an answer takes 1 to 2 s: the slowest needed four steps, and in the other FinGence's own check sent the first draft back.

"Today" is what has been measured. "Not measured" is a gap to close, not a pass.

## Fin, the assistant

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Answers questions | Searching through pages and files for a figure | 95 of 100 questions answered rightly, none with a wrong amount; half of them within 5 s | 75 of 76 right, no wrong amount found; half within 4 s with fast mode (8 s before) |
| Reviews a run by itself | Reading the whole month to find what matters | Names every open item, and nothing already settled; ready within 20 s | 13 to 18 s with fast mode (32 to 34 s before); how often it misses something is not measured |
| Checks the month end | Looking into each open item one by one | Every open item ends with one clear next step; within 10 s an item | 7 s for one item, 18 s for two, with fast mode |

## Documents

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Reads any document | Typing statements into a spreadsheet | No wrong document accepted; 90 of 100 valid ones read without help | No wrong one accepted in 162; valid ones made by others: 10 of 11, on documents it was improved with |
| Shows the source beside it | Looking a figure up in the original | Every figure leads to its line in one tap | Yes, for every accepted record |
| Holds back bad rows | Starting over because of one bad line | A CSV with up to 10% bad rows is still processed, and every bad row is listed | Yes for CSV; one bad row still stops Excel, PDF and scans |
| Joins monthly files | Copying twelve files into one | A year from twelve files gives the same figures as one yearly file | Yes, on the samples |
| Says how far to trust it | Wondering whether to check everything again | "High" is only shown when the figures are right | All 81 documents it called reliably read were right |

## Books

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Matches bank and books | Ticking off every line by hand | 95% of rows right (SAIC's target) | 99.9% in two blind tests |
| Suggests matches | Hunting for the partner of a loose record | 85 of 100 suggestions are right | Not measured |
| Lists every transaction | Scrolling through a spreadsheet | Any record found within 10 s | Not measured |

## Today

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Opens on what needs you | Working out where to start | The first screen names every open item, on a phone too | Yes, held by tests |
| Shares the open items | Asking who is working on what | Two people never work on the same item | Yes, decided in the database |

## Outlook

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Shows where cash went | Building pivot tables by category | 95% of the money has a category when the books name them | Not measured across datasets |
| Compares with a budget | Putting the budget beside the bank by hand | Every month and category compared, none left out silently | Yes, held by tests |
| Finds rising spending | Comparing three months with the year before | 85 of 100 warnings are right | Not measured |
| Finds unusual payments | Reading every payment for something odd | 85% of warnings right (SAIC's target), and 80% of planted cases found | 98% right, 76% found |
| Plans six months of cash | Building a forecast in a spreadsheet | Within 10% over the year (SAIC's target) | 5 of 6 yearly figures |
| Shows revenue ahead | Guessing next month's receipts | Within 10% over the year | Not measured apart from the cash plan |

## Reports

| Feature | The work it takes away | Goal | Today |
| --- | --- | --- | --- |
| Makes a PDF report | Copying figures into a report | Ready within 5 s, with the same figures as the pages | The figures match, held by tests; time on the live site not measured |
| Writes an AI report | Writing the commentary | All five parts pass their checks; ready within 25 s | All five parts; 26 to 29 s with fast mode (43 to 63 s before) |
| Keeps the team's history | Finding last month's file and who made it | Any saved month opens within 3 s with the same figures | The figures match; a full year opened in 1.8 and 2.0 s on the live site, timed twice |

## Team and safety

| Feature | What it protects | Goal | Today |
| --- | --- | --- | --- |
| Lets in invited people only | The company's figures | Nobody without a session or the right role reads anything | Yes, held by tests |
| Resets a password | A person's working day | Back in within 5 minutes, without an email system | Works; time not measured |
| Logs every AI call | Trust in the AI | Every call listed, never its content | Yes, held by tests |
| Pauses work, or turns AI off | The team, when something looks wrong | Takes effect on the next request | Yes, held by tests |
| Makes a full backup | The team's work | Restores completely, and one is made every week | Four made and restored; by hand |
| Explains itself | A new user's first day | A new user finishes a first run without asking anyone | Not measured |

## What this says about the order of work

1. **Quicker.** With fast mode and the move to Singapore, Fin answers most simple questions within its goal and the AI report nearly does. The pages and Fin's first step meet their goals since #249. What is left is a question that needs several steps, and the 1 to 2 s before Claude is first asked.
2. **More work taken away.** Fin still waits to be asked for most things, and a person still looks into each open item.
3. **Not measured.** Six features have no figure at all yet, and Fin's own review has none for what it misses.
