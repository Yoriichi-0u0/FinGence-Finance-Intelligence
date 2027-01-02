<p>
  <img src="public/branding/FinGence_Logo_96.png" alt="FinGence logo" height="72">
</p>

# FinGence

**Finance + Intelligence.** Bank statements and cash ledgers go in, monthly files included. Out come the differences with their reasons, what still needs a person, a cash plan, and a report ready to print.

[See it without an account](https://fingence-financeintelligence.vercel.app/welcome) · [Sign in](https://fingence-financeintelligence.vercel.app/) · [What changed](CHANGELOG.md) · [All documents](docs/README.md)

![Today, the first page: one payment has no explanation. Eleven of twelve circles, one for each month, are closed, and October is open. In coral stands the payment with what to do about it, and below it the 17 entries that are ready](docs/images/today.jpg)

FinGence is a university capstone project (COS40005, Topic 21, *Finance Intelligence: AI-Driven Financial Analysis and Automated Reporting*) for the Sarawak Artificial Intelligence Centre (SAIC). It is a proof of concept of agentic AI: an assistant that looks into the figures by itself, on top of a finance system that checks everything it says.

## The promise

**AI proposes, code verifies.** AI may suggest how a document is laid out, and may write words. Every figure on screen comes from records that code has checked. When something cannot be checked, FinGence sets it aside and says why. It does not guess.

It never posts to an accounting system, never calls anything fraud, and gives no investment, loan, tax or legal advice.

## What it does

| | |
| --- | --- |
| **Reads documents** | CSV, Excel, PDF, scans and photos, with no setup. Each figure points back to its line in the document |
| **Explains every difference** | Bank against books, by stated rules. Correcting entries are prepared, never posted |
| **Shows what needs you** | Today opens on the payments nobody can explain yet, then the entries that are ready to enter. One person can take each one, and the team sees who |
| **Warns** | A payment that may be wrong, such as an invoice paid twice, and a kind of spending that has run high for three months. A warning asks for a look and accuses nobody. The rules are careful and do not find everything, so a quiet page is no proof that all is well |
| **Finds a record** | By name, amount, date or several at once, in the bank or the books |
| **Listens to the team** | People comment on a payment, and the words stay with it. A reason settles what only looks unusual, by name; a difference between bank and books stays open |
| **Looks into it** | Fin, the assistant (always the newest Claude Opus), reviews a run, answers questions, and looks into what is open at month end: up to five items by itself, the rest at a click |
| **Checks the papers each morning** | Turned on by an Admin: the bank and books of a made-up company come in every working day, and Fin says at most three new things before anyone starts. A quiet morning makes no AI call. Three made-up colleagues, marked as such, comment over the following days; they settle nothing, and no AI writes their words |
| **Tells you on your phone** | FinGence opens from its own icon on a home screen. Turned on by each person for each device, one notification on a working morning says how many new things need someone, and names no amount or company |
| **Plans ahead** | The balance at the bank as candles, week by week, and a six-month cash plan with its tested range, when there is enough history, and how much of it comes from customers |
| **Compares** | A budget or a management report beside the cash that really moved, when you add one |
| **Reports** | A management report as a PDF, with the same figures as the pages |
| **Remembers for the team** | History shows which months are done, who did them, and which are missing. Saved months can be joined into one period |
| **Shows how it works** | Sixteen use cases, such as an invoice paid twice, told day by day with made-up papers, for showing FinGence to others |

There are three roles: Finance user, Admin and Superadmin. Use fictional or anonymised documents only. The known gaps are in the [requirements](docs/product/PRD.md#known-gaps).

## Run it on your computer

You need Node 24 and pnpm 11.19.0. No keys, database or account are needed.

```sh
git clone https://github.com/Yoriichi-0u0/FinGence-Finance-Intelligence.git
cd FinGence-Finance-Intelligence
pnpm install --frozen-lockfile
pnpm dev
```

Open <http://localhost:3000/data>, choose a fictional sample and process it. Everything runs in your browser. AI, sign-in and History need [more setup](docs/architecture/workspace-roles.md#locally).

Before a pull request:

```sh
pnpm test
pnpm lint
pnpm typecheck
pnpm check:server-boundary
pnpm build
```

## Find your way

| You want to | Read |
| --- | --- |
| Know what FinGence is for | [Vision](docs/product/VISION.md) and [requirements](docs/product/PRD.md) |
| Change something | [Contributing](CONTRIBUTING.md), then [how it works today](docs/handoff/CURRENT.md) |
| Add or change an AI call | [AI model calls](docs/ai-integration/ai-calls.md) |
| Release, back up or undo | [Release guide](docs/product/RELEASE.md) |
| See how well it reads documents | [Evaluation](docs/evaluation/automated-ingestion-evaluation.md) |
| Look up anything else | [All documents](docs/README.md) |

**The code:** `app/` holds the pages and routes, `components/` the screens, `lib/` the rules (`lib/server/` runs only on the server), `supabase/sql/` the database, and `tests/` the proof. It is built with Next.js, TypeScript and Supabase, and runs on Vercel. Merging to `main` publishes to the live site.
