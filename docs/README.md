# FinGence documents

There are three shelves. Start with the first.

- **How FinGence works today:** everything on this page. Kept true: a change that makes one of these wrong corrects it in the same pull request.
- **[Local tools](local/README.md):** the older engines and experiments. Their code still runs on your own computer, and the live site does not use it.
- **[Archive](archive/README.md):** plans, handovers and test records from earlier months. History, not guidance.

## Start here

| Document | What it answers |
| --- | --- |
| [Vision](product/VISION.md) | What FinGence is for, and what it will not do |
| [Requirements](product/PRD.md) | What each part must do, what proves it, and the known gaps |
| [How it works today](handoff/CURRENT.md) | The technical entrypoint, by topic |
| [Release guide](product/RELEASE.md) | How a change goes live, database changes, switches, backups, costs, and undoing a release |
| [Contributing](../CONTRIBUTING.md) | The rules for a pull request |
| [Changelog](../CHANGELOG.md) | What changed, in plain words |

## Each part in detail

| Part | Document |
| --- | --- |
| Reading documents | [Ingestion layer](architecture/ingestion-layer-v1.md), [unfamiliar layouts](integration/fingence2-ai-m1-layout-interpretation.md), [several months and currencies](architecture/multi-period-processing-v1.md), [joining monthly files](architecture/joining-monthly-files-v1.md), [the document beside what was read](architecture/document-evidence-view-v1.md) |
| Bank against books | [Reconciliation layer](architecture/reconciliation-layer-v1.md) |
| AI matching suggestions | [Storage and activation](integration/ai06-hosted-storage.md), [who sees what](integration/ai06-rbac-role-views.md), [proposals only](integration/ai06-review-only-policy.md) |
| Cash | [Categories](architecture/cash-classification-v1.md), [the six-month plan](architecture/cash-forecast-v2.md), [the experimental forecast](architecture/ml-forecast-v1.md) |
| Fin and AI | [AI model calls](ai-integration/ai-calls.md), [Fin's mood and controls](architecture/assistant-v3.md), [answers by Groq](architecture/fingence2-ai-m2-grounded-qa.md) |
| Reporting and AI reporting | [Project context](ai-reporting/PROJECT_CONTEXT.md), [implementation plan](ai-reporting/IMPLEMENTATION_PLAN.md), [contracts](ai-reporting/AI_01_CONTRACTS.md), [AI explanation](ai-reporting/AI_EXPLANATION.md), [browser guide](ai-reporting/BROWSER_DEMO_GUIDE.md), [client demo guide](ai-reporting/CLIENT_DEMO_GUIDE.md), [evaluation protocol](ai-reporting/EVALUATION_PROTOCOL.md) |
| Accounts and server | [Workspace and roles](architecture/workspace-roles.md), [server processing](architecture/server-processing-v1.md) |

## Proof

| Subject | Document |
| --- | --- |
| How well documents are read | [Evaluation](evaluation/automated-ingestion-evaluation.md) and [how the benchmark works](integration/ingestion-benchmark.md) |
| What the confidence figure means | [Definition and calibration](evaluation/confidence-calibration.md) |
| Security | [Review of 19 December 2026](security/review-2026-12-19.md) |

Files that code or tests read, so do not move them: `docs/poc/anomaly-evaluation.json`, `docs/integration/c3-i0-manifest.json` and `docs/handoff/examples/ingestion-evidence.json`.
