# Local tools and older engines

These run on your own computer only. **The live site does not use them.** They use synthetic data, and most need their own local account first; each guide says how. For how FinGence works today, read [CURRENT.md](../handoff/CURRENT.md).

Dates, branch names and "not merged" in these guides are from when they were written, in October and November 2026.

| Command | What it opens | Guide |
| --- | --- | --- |
| `pnpm poc:dev` | The October proof of concept: reconciliation, unusual payments and a report over an uploaded synthetic source | [One-server guide](poc-combined-financial-intelligence.md) |
| `pnpm poc:groq` | The finance chat over that source | [Finance chat](poc-groq-uploaded-data.md) |
| `pnpm demo:groq` | A chat over synthetic notes | [Notes chat](obsidian-groq-local-demo.md) |
| `pnpm m2:dev` to `pnpm m5:dev` | The V2 experiments: upload, verification, shared views, model boundary, organizations and members | [M2](v2-m2-tenant-financial-pipeline.md), [M3](v2-m3-financial-consumers.md), [M4](v2-m4-model-boundary.md), [M5](v2-m5-tenant-administration.md) |
| `pnpm ai:demo` | The first V2 page, with local reading of PDFs and images | [Workspace setup](workspace.md), [first processing slice](v2-i1-local.md) |
| `pnpm demo:financial:local` | One synthetic financial flow in the browser | [Browser demonstration](synthetic-browser-demo.md) |
| `pnpm dev`, then `/data/c1` | The first ingestion module (C1) | [Data contract](ingestion/accepted-data-contract.md), [design](ingestion/architecture.md) |

## Parts of the proof of concept

[Reconciliation](poc-reconciliation.md) and its [review notes](poc-reconciliation-review.md), [unusual payments and the report](poc-anomaly-review-report.md), [cash forecast](poc-cash-forecast.md), [fixed questions](poc-finance-questions.md), [transactions and analytics](poc-source-insights.md).

## Contracts and server modules

- [The older engines](older-engines.md): the C1 and C2 exports, V2 entrypoints, financial rules, and why V2 records are never cast into C1.
- [Analytics module](analytics.md).
- Database: [ingestion foundation](database/initial-ingestion-foundation.md), [persistence](database/phase-2-internal-persistence.md), [grouped persistence](database/c3b1-internal-handoff.md). CI still checks these schemas.
- Security: [authorization and audit](phase-3-security-foundation.md), [transaction routes](c1-transaction-api-local-integration.md), [backend composition](p2-backend-security.md).
- Small experiments: [connected flow](connected-financial-flow-local.md), [grounded answers](grounded-answer-local.md), [scoped evidence](grounded-source-evidence-local.md), [session sum](local-session-sum.md), [scoped amounts](scoped-financial-tools-local.md).
