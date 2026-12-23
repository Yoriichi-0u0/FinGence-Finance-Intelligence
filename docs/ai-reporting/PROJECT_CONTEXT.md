# FinGence AI Reporting project context

Last audited: 16 November 2026
Current integration base: `1589a18` on `feature/ai-reporting-main-integration`
AI Reporting owner: Izzat
Status: AI-01 and a dedicated local registered-synthetic reporting laboratory are implemented; the explanation slice now uses main's shared Groq gateway, budget, workspace gate and Technical log; live-provider/team review remains pending; natural-language finance is not implemented

The separately supplied `Datasets.xlsx` has been verified as synthetic local rehearsal input without copying it into the repository. Only its `Transactions` worksheet is supported by the current ingestion-to-report path: 6,000 rows are accepted with explicit Amount plus Direction structure, MYR currency, and dates from 1 September 2025 to 31 August 2026. Its summary, ground-truth, category-mapping, and methodology worksheets are not reporting evidence or approved accounting interpretations. The deterministic report therefore presents exact source-value totals and period comparisons only; it still withholds revenue, expenses, profit, and cash-flow meanings.

The workbook documentation identifies 90 seeded ground-truth anomalies, but the existing robust amount detector produces 757 statistical review flags for the Transactions sheet. Reporting preserves that actual detector output, shows a bounded management list, and labels every item as a review candidate rather than a confirmed anomaly. Calibrating analytics against the Ground Truth worksheet is unresolved teammate-owned evaluation work, not an accounting interpretation to invent in AI Reporting.

The separately supplied Q2 2026 report PDF is a visual and information-hierarchy reference only. The report UI adopts a restrained black-and-white document treatment, formal period heading, underlined sections, highlights, latest-versus-previous source-value comparison, compact ruled source-value tables, and a limitations appendix. Dashboard cards, coloured callouts, and numbered section badges are deliberately excluded from the report document. It does not copy the reference company's data or claim that FinGence can produce GAAP/non-GAAP statements, guidance, revenue, expenses, profit, balance-sheet, or cash-flow reporting from the current transaction contract.

## Purpose and authority

This document is the persistent repository context for the proposed FinGence AI Reporting and Natural-Language Finance module. It records what the current checkout actually implements, what can safely be reused, and which decisions remain outside the AI Reporting owner's authority.

Use the following sources in this order when facts disagree:

1. Current source code and executable tests.
2. The historical integration release record in [`docs/archive/releases/saic-2026-10-16/README.md`](../archive/releases/saic-2026-10-16/README.md) and its [`verification.md`](../archive/releases/saic-2026-10-16/verification.md).
3. The authoritative ingestion types and contract documents linked below.
4. Older milestone and planning documents only as historical context.

Some older overview text is stale. For example, the root README still says that no backend, database, or authentication exists, while the current tree contains internal persistence and security-policy helpers. Likewise, the integration note at the end of [`docs/local/analytics.md`](../local/analytics.md) predates the repaired adapter now importing the real C1 producer types. Do not use those older statements to override current source or tests.

## Research question and responsibilities

The proposed research question is:

> Can grounded LLM reporting improve report speed without unsupported financial claims?

Izzat's proposed responsibilities are:

- The AI report and financial-narrative worker.
- The natural-language finance interface.
- Evidence preservation, claim grounding, and exception handling.
- Report-generation and question-answering safeguards.
- Evaluation of claim grounding, completeness, task time, and user error rate.
- Integration of reviewed AI output into the report workflow after the required backend, analytics, and security boundaries exist.

These responsibilities do not authorize changes to ingestion rules, accounting interpretation, analytics semantics, persistence lifecycle, authentication, or security policy without the relevant teammate's review.

## Current repository architecture

FinGence is a Next.js 16.4.1 App Router application using React 19.2.8, strict TypeScript, Tailwind CSS 4, Node 24, pnpm, and Vitest. Dependency definitions are in [`package.json`](../../package.json).

The current runtime boundaries are:

```text
Current Data and Reports workflow
  -> Data retains the original input documents and current verified processing context
  -> Reports presents the connected AI Reporting draft and saved-record library first
  -> connected draft independently re-reads the original bank CSV through C1
  -> exact source/row agreement with the current bank source is required before rendering
  -> transaction-review draft for a partial quarter, company-quarter draft for a complete quarter
  -> registered synthetic draft may be saved locally and may use the optional explanation route
  -> existing processing/reconciliation summary remains collapsed as supporting evidence at the bottom

Dedicated local /ai-reporting laboratory
  -> repository-owned registered synthetic CSV or session-only CSV/XLSX upload
  -> worksheet/header selection and explicit mapping/convention review
  -> existing reviewed ingestion/C1 contracts
  -> analyzeAcceptedDataPayload()
  -> local transaction-review or company-quarter report + AI-01 evidence bundle
       -> deterministic manual-template preview/download
       -> registered-synthetic snapshot in browser IndexedDB
       -> optional minimized evidence request
            -> main's shared budgeted Groq structured-completion gateway
            -> withAiCall(feature: report-explain) Technical-log metadata
            -> structured-output and grounding validation
            -> separate AI draft requiring review

Trusted internal Node caller / Phase 2 CLI
  -> full trusted IngestionResult[]
  -> persistence validation and mapping
  -> PostgreSQL transaction
       -> persistence_attempts
       -> ingestion_batches
       -> financial_records
       -> validation_issues

lib/mock-data.ts
  -> Overview, Transactions, Reconciliation, Analytics,
     Forecasting, Anomalies, and Reports prototype pages
```

[`app/ai-reporting/page.tsx`](../../app/ai-reporting/page.tsx) is deliberately available only in local development, on loopback, with `FINGENCE_AI_REPORTING_LOCAL=1` and no Vercel environment. This deterministic reporting flag is separate from `FINGENCE_AI_EXPLANATION_LOCAL=1`: reporting remains usable without provider configuration. The existing `/reports` page now renders the deterministic AI Reporting draft and registered-synthetic saved-report library as its primary report workflow for compatible Data bank CSVs; the current processing/reconciliation summary remains available as collapsed supporting evidence at the bottom. The connected path independently creates C1 from the original bytes and compares every accepted row with the current authoritative bank source; it does not cast current processing records into C1. The explanation route accepts only registered synthetic sample hashes, uses main's processing gate, shared spend budget and AI-call door, and remains unavailable for dispatch unless its additional per-feature acknowledgement is present. `/reports` only probes or calls that route for its optional explanation; deterministic report generation does not depend on it.

The dedicated laboratory has a browser-local repository in [`lib/ai-reporting/local-report-repository.ts`](../../lib/ai-reporting/local-report-repository.ts). It stores only reports whose source hash matches a registered synthetic sample. It validates every restored snapshot against the current report and AI-explanation contracts, applies a 90-day retention period, and removes incompatible or corrupt entries. This IndexedDB repository is a demonstration convenience, not the trusted PostgreSQL persistence layer, a server reporting repository, an approval record, or a security boundary.

### Verified implementation status

| Capability | Current status | Authoritative source |
| --- | --- | --- |
| CSV/XLSX reading, bounds, and workbook preflight | Implemented PoC | [`lib/ingestion/readers.ts`](../../lib/ingestion/readers.ts), [`lib/ingestion/workbook-guard.ts`](../../lib/ingestion/workbook-guard.ts) |
| Profiling and deterministic mapping suggestions | Implemented | [`lib/ingestion/profiler.ts`](../../lib/ingestion/profiler.ts), [`lib/ingestion/mapper.ts`](../../lib/ingestion/mapper.ts) |
| Explicit mapping/convention approval | Implemented | [`lib/ingestion/mapper.ts`](../../lib/ingestion/mapper.ts), [`components/ingestion/c1-data-workspace.tsx`](../../components/ingestion/c1-data-workspace.tsx) |
| Exact date and decimal normalization | Implemented | [`lib/ingestion/normalizer.ts`](../../lib/ingestion/normalizer.ts), [`lib/ingestion/normalize-record.ts`](../../lib/ingestion/normalize-record.ts) |
| VALID/WARNING/REJECTED classification | Implemented under provisional rules | [`lib/ingestion/pipeline.ts`](../../lib/ingestion/pipeline.ts), [`lib/ingestion/validator.ts`](../../lib/ingestion/validator.ts) |
| C1 accepted-data projection | Implemented | [`lib/ingestion/accepted-data.ts`](../../lib/ingestion/accepted-data.ts) |
| Fresh execution identity per ingestion attempt | Implemented | [`lib/ingestion/run.ts`](../../lib/ingestion/run.ts) |
| Exact source-value aggregation | Implemented | [`lib/analytics/index.ts`](../../lib/analytics/index.ts) |
| C1-to-analytics adapter | Implemented; used by the C1 workspace and local AI Reporting laboratory | [`lib/analytics/accepted-data-adapter.ts`](../../lib/analytics/accepted-data-adapter.ts), [`components/ingestion/live-analytics.tsx`](../../components/ingestion/live-analytics.tsx) |
| Median/MAD amount anomaly baseline | Implemented; review flags only | [`lib/analytics/index.ts`](../../lib/analytics/index.ts) |
| Single and grouped transactional persistence | Implemented internally; locally verified | [`lib/server/persistence/service.ts`](../../lib/server/persistence/service.ts), [`lib/server/persistence/grouped.ts`](../../lib/server/persistence/grouped.ts) |
| PostgreSQL schema and local migrations | Implemented locally | [`supabase/sql/phase1-clean-setup.sql`](../../supabase/sql/phase1-clean-setup.sql), [`supabase/sql/c3b1-grouped-persistence-upgrade.sql`](../../supabase/sql/c3b1-grouped-persistence-upgrade.sql) |
| Authorization decision helper | Implemented but not route-integrated | [`lib/server/security/authorization.ts`](../../lib/server/security/authorization.ts) |
| Allowlisted audit-event constructor | Implemented but not connected to an audit sink | [`lib/server/security/audit.ts`](../../lib/server/security/audit.ts) |
| Connected management report generation | Implemented in the local laboratory and on `/reports`; the Reports bridge independently re-ingests the exact original Data bank CSV through C1 and requires row-level agreement before creating a transaction-review or registered company-quarter draft; incompatible layouts fail closed; not approvable | [`components/ai-reporting/connected-demo-report.tsx`](../../components/ai-reporting/connected-demo-report.tsx), [`lib/ai-reporting/demo-document-report.ts`](../../lib/ai-reporting/demo-document-report.ts), [`components/ai-reporting/local-demo-workspace.tsx`](../../components/ai-reporting/local-demo-workspace.tsx) |
| Browser-local synthetic report library | Implemented in the local laboratory and normal `/reports` workflow for registered synthetic source hashes; IndexedDB, 90-day retention, runtime-validated restore, no production trust or approval authority | [`lib/ai-reporting/local-report-repository.ts`](../../lib/ai-reporting/local-report-repository.ts), [`components/ai-reporting/saved-reports-library.tsx`](../../components/ai-reporting/saved-reports-library.tsx) |
| AI Reporting artifact export | Deterministic HTML implemented; PDF is not implemented in this module | [`lib/ai-reporting/local-management-report.ts`](../../lib/ai-reporting/local-management-report.ts) |
| AI Reporting contracts and grounding policy | AI-01 implemented; review pending; used by the local report and explanation demonstrations | [`lib/ai-reporting/index.ts`](../../lib/ai-reporting/index.ts), [`AI_01_CONTRACTS.md`](AI_01_CONTRACTS.md) |
| AI Reporting research evaluation definitions | AI-01 implemented; experiment not run and thresholds pending | [`lib/ai-reporting/evaluation.ts`](../../lib/ai-reporting/evaluation.ts), [`EVALUATION_PROTOCOL.md`](EVALUATION_PROTOCOL.md) |
| AI Financial Explanation | Narrow local synthetic-only implementation using main's shared Groq gateway, spend budget, caller attribution, Technical log, strict structured output and structural claim validation; external live response not verified unless recorded separately | [`AI_EXPLANATION.md`](AI_EXPLANATION.md), [`lib/server/ai-reporting/provider.ts`](../../lib/server/ai-reporting/provider.ts) |
| Natural-language finance | Not implemented | No query intent, metric registry, execution service, or endpoint exists |
| Trusted report persistence and approval history | Not implemented | No server report table, authenticated reporting repository, approval history, or read API exists |
| Operational authentication, tenancy, and persistent security audit | Not implemented | [`docs/local/phase-3-security-foundation.md`](../local/phase-3-security-foundation.md) |
| Hosted grouped-persistence migration | Pending | [`docs/archive/BACKEND_README.md`](../archive/BACKEND_README.md) |

### Current verification evidence

Current-main integration verification on 16 November 2026:

- The complete repository suite passed: 2,022 tests across 186 passing test files; 110 tests across 17 files were skipped because their optional environments were unavailable.
- Focused AI Reporting checks include both Data samples, row-level C1 agreement, fail-closed source mismatch, registered-synthetic explanation admission, quarterly reporting, local storage, and existing Reports rendering; one optional supplied-workbook test remains skipped.
- Next.js type generation and strict TypeScript checking passed.
- Repository-wide ESLint passed.
- The server-only boundary verifier passed with the AI Reporting provider/service modules included.
- The Next.js 16.4.1 production build passed and included `/reports`, dynamic `/ai-reporting`, and `/api/ai-reporting/explain` routes.
- No browser automation or external provider request was run.

The skipped case requires the optional private synthetic workbook, which remains outside Git. The repository has no configured line or branch coverage threshold. Automated provider tests use an injected transport. No successful external AI Reporting model response has been recorded, so live-provider generation remains unverified and is not claimed.

## Ingestion contracts relevant to AI Reporting

Before consuming ingestion, read the historical [`docs/archive/handoff/AI_CONTEXT.md`](../archive/handoff/AI_CONTEXT.md) and the accepted-data contract in [`docs/local/ingestion/accepted-data-contract.md`](../local/ingestion/accepted-data-contract.md), then confirm current guidance in [`docs/handoff/CURRENT.md`](../handoff/CURRENT.md).

### Public entry point

Consume ingestion through [`lib/ingestion/index.ts`](../../lib/ingestion/index.ts). Relevant public exports include:

- `createAcceptedDataPayload(results)`
- `consolidate(results)`
- `ingestDatasetRun(...)`
- `canonicalCSV(records)`
- `rejectedCSV(records)`
- `evidenceJSON(results)`
- `SCHEMA_VERSION`
- `RULE_VERSION`
- `AcceptedDataPayload`
- `AcceptedDataset`
- `AcceptedDatasetSummary`
- `AcceptedTransaction`
- `AcceptedWarning`
- `CanonicalTransaction`
- `ValidationIssue`
- `QualitySummary`
- `NormalizationTransformation`
- `Provenance`
- `IngestionResult`

### Canonical types and versions

[`lib/ingestion/models.ts`](../../lib/ingestion/models.ts) defines provisional schema version `0.1` and ruleset version `0.1`. It also defines the complete canonical, raw, staging, issue, provenance, and quality types.

Important invariants are:

- Money is a normalized decimal string, not an IEEE-754 number.
- Identifiers remain text and may contain leading zeros.
- `transaction_date` and `posting_date` remain independent.
- `canonical_date_basis` records which reviewed source date was selected.
- `source_amount`, `debit`, `credit`, and `derived_ledger_net` have different meanings.
- `source_row_id` is file/sheet/row lineage, not a database ID or economic uniqueness key.
- `ingestion_batch_id` is producer execution identity, not the persistence attempt or database batch ID.
- `VALID` and `WARNING` records are accepted; `REJECTED` records are not canonical output.

### Preferred AI input: C1 accepted data

[`createAcceptedDataPayload()`](../../lib/ingestion/accepted-data.ts) is the preferred current in-process input boundary for AI Reporting. It:

- Preflights every supplied schema and ruleset version before accepted-row access.
- Delegates retained-dataset selection to `consolidate()`.
- Includes only VALID and WARNING records in `datasets[].normalized`.
- Keeps rejected counts in the dataset summary without forwarding rejected candidates.
- Retains dataset-level source and batch context.
- Retains row-level source coordinates.
- Retains warnings and approved transformations.
- Deliberately excludes `derived_ledger_net`, full raw rows, staging values, candidates, mapping/options objects, and rejected evidence.

`AcceptedDataPayload` is a projection of trusted engine results. Its TypeScript type and consistency assertions are not runtime validation for arbitrary external JSON. A separate backend validator is required before accepting this shape over an API.

Do not use `IngestionResult.records` or evidence JSON `datasets[].records` as the normal AI analysis input. Those collections include rejected rows, partial candidates, raw values, and technical evidence.

## Analytics contracts relevant to AI Reporting

### Preferred C1 analytics adapter

Use [`analyzeAcceptedDataPayload()`](../../lib/analytics/accepted-data-adapter.ts) for conservative AI Reporting input. Its related exports are:

- `AcceptedAnalyticsRun`
- `AcceptedRecordPayload`
- `AcceptedDatasetPayload`
- `ReviewedLedgerConventions`
- `LedgerInterpretation`

The adapter:

- Checks envelope schema/ruleset `0.1` before traversal.
- Requires an explicit `include` or `exclude` WARNING policy.
- Reconstructs only the provenance actually present in the C1 envelope and dataset context.
- Preserves warnings, exact values, currency origin, dates, and transformations.
- Marks ledger interpretation `UNAVAILABLE` when no associated reviewed convention is supplied.
- Marks non-ledger monetary representations `NOT_APPLICABLE`.
- Derives debit-minus-credit only for complete ledger rows with an explicit associated `DEBIT_MINUS_CREDIT` convention and approval reference.

The current `ReviewedLedgerConventions` type is an in-memory analysis association keyed by `dataset_id`. It is not a persistent, authenticated, or sufficiently bound production approval record.

### Analytics functions that may be reused

[`lib/analytics/index.ts`](../../lib/analytics/index.ts) exports:

- `prepareAcceptedRecords(...)`
- `aggregateCanonicalRecords(...)`
- `aggregateSourceRecords(...)`
- `calculateFinancialMetrics(...)`
- `forecastNaive(...)`
- `forecastMovingAverage(...)`
- `evaluateNaiveWalkForward(...)`
- `detectRobustAmountAnomalies(...)`
- `subtractDecimalStrings(...)`

Use these with the following restrictions:

- `aggregateSourceRecords()` is the preferred source-value aggregation because it can keep a ledger total unavailable when interpretation is incomplete.
- `detectRobustAmountAnomalies()` returns statistical review flags, not fraud conclusions.
- `calculateFinancialMetrics()` accepts already-interpreted revenue and expense inputs. It must not be used to infer those categories from canonical rows.
- Forecasting helpers accept numeric series and are transparent baselines. They do not establish that a forecast is accurate or suitable for production.
- `aggregateCanonicalRecords()` and `analyzeIngestionResults()` operate on full canonical records containing ingestion-derived ledger net. They are not the preferred conservative AI boundary.

## Persistence and security boundaries

The persistence layer validates and stores full trusted `IngestionResult[]`; it does not consume the reduced C1 payload. Relevant files are:

- [`lib/server/persistence/contracts.ts`](../../lib/server/persistence/contracts.ts)
- [`lib/server/persistence/validate.ts`](../../lib/server/persistence/validate.ts)
- [`lib/server/persistence/map.ts`](../../lib/server/persistence/map.ts)
- [`lib/server/persistence/repository.ts`](../../lib/server/persistence/repository.ts)
- [`lib/server/persistence/service.ts`](../../lib/server/persistence/service.ts)
- [`lib/server/persistence/grouped.ts`](../../lib/server/persistence/grouped.ts)
- [`lib/server/db/postgres.ts`](../../lib/server/db/postgres.ts)

Persistence currently provides writes, transaction handling, exact PostgreSQL NUMERIC storage, warnings attached to accepted rows, and grouped-attempt investigation. It does not provide an application read repository, reporting DTO, report table, report lifecycle, or API.

The separate browser IndexedDB repository stores complete, immutable-by-ID report snapshots for the registered synthetic demonstration only. It does not read from or write to the PostgreSQL ingestion tables, and it cannot establish ownership, authorization, approval, audit history, or a production retention policy. Clearing site data, browser eviction, or using another browser/profile removes access to these local copies.

The security helper defines `report.generate`, `report.read`, and `report.download` actions. Its current intended policy allows Finance Analysts to generate/read/download reports and Management Reviewers to read only approved reports. This is a tested policy function, not operational RBAC. There is no authentication, membership resolver, organization-bound report resource, persistent approval store, or audit sink.

## Teammate ownership boundaries

The current integration record assigns these boundaries:

| Owner | Owned implementation/boundary | AI Reporting dependency |
| --- | --- | --- |
| Chia | Ingestion, structural consolidation, C1/C2 projection and producer execution identity | Consume public contracts; do not reparse files or change eligibility/rules |
| Frederick | Analytics, aggregation/features, anomaly baseline, and analysis-specific warning/interpretation behavior | Reuse approved analytics; obtain review for semantic changes or new financial metrics |
| Celester | Database, persistence, permanent IDs, grouped attempts, lifecycle/supersession, and backend summaries | Needs to provide authoritative reporting population, read DTO/API, and report storage decisions |
| Jason | Production trust boundary, access control, RBAC, and audit requirements | Needs to approve authentication, model data handling, route authorization, audit sink, and report access |
| Izzat | Proposed AI Reporting, natural-language finance, evidence/claim handling, and evaluation | Must not override the upstream owners' contracts or claim unapproved accounting meaning |

The historical handoffs assign some interpretation and feature responsibilities to Frederick, while the current project brief assigns AI Reporting to Izzat. The team must confirm where deterministic financial semantics end and narrative/query responsibilities begin.

## Financial interpretation limitations

### What is verified

For trusted engine output, the repository verifies or preserves:

- Source byte fingerprint and file/sheet/row lineage.
- Reviewed column mapping and source conventions within the ingestion result.
- Strict date parsing and explicit canonical date selection.
- Strict decimal parsing and exact decimal-string arithmetic.
- Separate source monetary representations.
- Currency text and whether it came from the source or a reviewed dataset default.
- VALID/WARNING/REJECTED classification under provisional rules.
- Warning messages and approved normalization transformations.
- Versioned C1 membership of accepted records.
- Source-value totals separated by period, currency, and monetary basis.
- Statistical amount anomaly flags within comparable groups.

These checks prove structural and computational behavior on the supplied data. They do not prove client accounting correctness.

### What is not verified

The following meanings must not be inferred from current records:

- Debit equals expense or cash outflow.
- Credit equals revenue or cash inflow.
- A bank Debit/Credit label establishes universal cash direction.
- `source_amount` is revenue, expense, profit, or cash flow.
- `derived_ledger_net` is profit, net cash flow, or economic performance.
- Account codes imply a chart-of-accounts classification.
- Matching filenames or row values identify the same economic transaction.
- An accepted record is reconciled, audited, or model-ready.
- A statistical anomaly indicates fraud.
- A three-letter currency string is an authoritative ISO 4217 member.
- Different currencies can be summed or converted.
- Mock dashboard/report figures represent uploaded or persisted records.

`calculateFinancialMetrics()` is usable only after a separately reviewed process supplies already-interpreted revenue, expenses, and optional budgets in one currency.

## AI evidence and claim requirements

The AI layer must use an allowlisted evidence package rather than a raw transaction dump.

Every evidence item must retain, where applicable:

- Schema and ruleset version.
- Dataset ID.
- Source system, file, sheet, and SHA-256.
- Producer ingestion batch ID and timestamp.
- Source row ID and row number for row-level evidence.
- Canonical date and canonical date basis.
- Exact value as a decimal string.
- Currency and `currency_basis`.
- Monetary basis and entry side without invented sign meaning.
- Ingestion status.
- Complete warning information.
- Approved transformation information.
- Warning inclusion/exclusion policy.
- Deterministic derivation name and version for calculated evidence.
- Interpretation availability and approval reference.

Every factual or numerical narrative claim must cite one or more evidence IDs. A claim based on WARNING data must preserve an explicit caveat or review state. WARNING exclusion must remain visible as an analysis policy and must not mutate the source record.

Do not mix currencies or monetary bases. Missing currency must remain `UNSPECIFIED` or equivalent; it must never silently become MYR. Source-defaulted currency must remain distinguishable from source-supplied currency. No exchange-rate conversion exists.

Rejected rows must not enter financial analysis. Rejected counts may be reported as data-quality exceptions, but rejected contents require a separate protected evidence service that is not currently implemented.

Descriptions, counterparties, filenames, warning messages, and other source text are untrusted data. If supplied to a model, they must be delimited and treated as evidence only, never as instructions.

## Missing integrations

The following are not currently available:

1. An authoritative active-reporting-population or supersession contract.
2. A server read repository that returns accepted records and warnings.
3. A runtime validator for an external reporting/C1 payload.
4. A chart-of-accounts and financial-semantic mapping contract.
5. A durable interpretation-approval registry.
6. Rejected-evidence persistence and authorized retrieval.
7. A verified budget source.
8. A trusted production report request/artifact lifecycle bound to server-resolved identity and reporting population; local contracts exist but grant no authority.
9. Report persistence and approval history.
10. A natural-language question/intent/query-result contract.
11. An approved metric registry and safe query executor.
12. Production approval for the local shared-Groq provider slice, including privacy, retention, semantic evaluation and deployment policy.
13. Production composition of main's authentication, organization membership, reporting authorization, audit persistence and rate limiting with an authoritative report population.
14. Model data-retention, privacy, and redaction decisions.
15. Executed research baseline timing, annotated claims and user-error results; the definitions and rubric exist but the experiment has not run.

## Unresolved decisions

The team and client must confirm:

- The authoritative reporting population and changed-file supersession behavior.
- The accounting meaning of each source's debit, credit, signed amount, and direction fields.
- Chart-of-accounts, revenue, expense, cash-flow, and budget mappings.
- Permitted WARNING records for each analysis/report type.
- Required report periods, sections, language, tone, and approval workflow.
- Currency requirements and whether conversion is ever in scope.
- Rejected/raw evidence retention and access policy.
- Whether financial data may be sent to an external model provider.
- Required redaction and provider retention settings.
- The manual baseline and experimental definition of task completion.
- The operational definition of an unsupported financial claim.
- The completeness rubric and target.
- The user-error taxonomy and measurement method.
- Whether zero unsupported claims is a hard release gate.
- The ownership split between Frederick's deterministic interpretation layer and Izzat's narrative/query layer.

Until those decisions are recorded, the AI Reporting module must preserve unknowns and return explicit exceptions rather than manufacture accounting answers.
