# FinGence: vision

## The problem

Finance staff check the bank statement against their own books by hand. It is slow, small differences hide in long lists, and the explanation for each one lives in someone's head. General AI tools are quick, but they can state a wrong figure with confidence.

## Who it is for

The finance staff of the Sarawak Artificial Intelligence Centre (SAIC), in three roles:

- **Finance user:** processes documents and uses every finance page.
- **Admin:** also looks after Finance users, and can see how each run and AI call went.
- **Superadmin:** also looks after Admins, the audit trail and the AI switch.

## What it gives them

Bank statements and cash ledgers go in, as one file each or one for every month. Out come the cash position, a reconciliation in which every difference has a stated reason, what still needs a person, a cash plan, and a report ready to print.

## The promise

**AI proposes, code verifies.** AI may suggest how a document is laid out and may write words. Every figure on screen comes from records that code has checked. When something cannot be checked, FinGence sets it aside and says why. It does not guess.

## What FinGence will not do

- Post to an accounting system. Correcting entries are prepared, never posted.
- Give investment, loan, tax or legal advice.
- Report profit, revenue or a balance sheet. It works from cash records only.
- Call anything fraud. A marked payment is a reason to look, not a finding.
- Convert currencies, or mix two businesses in one run.

## Where it is going

FinGence is a proof of concept of agentic AI: an assistant that looks into the figures by itself, on top of a finance system that checks everything it says. What is still missing is under "Known gaps" in the [requirements](PRD.md), which also say what each part must do. How a change reaches users is in the [release guide](RELEASE.md).
