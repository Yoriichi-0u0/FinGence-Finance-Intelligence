# FinGence AI Reporting implementation plan

Last updated: 13 November 2026
Owner: Izzat
Overall status: AI-01 implementation complete; dedicated current-main local synthetic reporting laboratory and shared-gateway explanation slice implemented; teammate/client and live-provider review pending
Implementation authorization: AI-01 authorized on 20 October 2026; a narrow local C1-to-report demonstration was authorized on 27 October 2026; a real, local-only synthetic AI Financial Explanation slice was authorized on 29 October 2026; full AI-02 through AI-05 milestones remain incomplete

## Scope

This plan covers the proposed AI Reporting and Natural-Language Finance module. It is based on the audited repository state described in [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md).

The intended outcome is a grounded reporting system that improves report preparation time while preventing unsupported financial claims. The LLM is a narrative component over deterministic evidence, not the calculator, accountant, data-selection authority, or source of financial meaning.

This plan does not authorize:

- Changes to ingestion schema/ruleset `0.1`.
- Reclassification of VALID, WARNING, or REJECTED rows.
- New accounting interpretations.
- Database or hosted Supabase changes.
- Authentication or RBAC changes.
- New packages.
- Changes to existing application pages outside the separately authorized local reporting demonstration.
- Production or real-client-data LLM processing without the required security, privacy, backend and client approvals.

## Design principles

1. **Deterministic facts before narrative.** All values and metrics are computed outside the LLM.
2. **Evidence-addressable claims.** Every factual or numerical claim references evidence IDs.
3. **No silent interpretation.** Unavailable accounting meaning produces an exception, not a guess.
4. **Exact financial values.** Monetary values remain decimal strings through evidence construction and validation.
5. **Currency and basis isolation.** Different currencies and monetary bases are never silently combined.
6. **Warnings remain visible.** Warning policy and warning-derived claims are explicit.
7. **Rejected rows stay excluded.** Rejected contents require a separate protected evidence path.
8. **Untrusted source text stays data.** Source text cannot change model instructions or query scope.
9. **Human approval before management publication.** Generated content remains a draft until reviewed.
10. **Provider independence.** Core contracts and validators must not depend on a specific model SDK.

## Proposed architecture

```text
Authenticated request and server-resolved reporting population
  -> versioned reporting input adapter
  -> createAcceptedDataPayload / analyzeAcceptedDataPayload semantics
  -> deterministic EvidenceBundle
  -> structured narrative worker
  -> claim and exception validator
  -> human-reviewed ReportDraft
  -> approved ReportArtifact
  -> authorized read/download plus audit event

Natural-language question
  -> typed QuestionIntent
  -> approved metric/query plan
  -> deterministic execution
  -> EvidenceBundle
  -> grounded answer or explicit clarification/exception
```

## Proposed module structure

The core files and the narrow local worker slice now exist. A browser-only repository for registered synthetic demonstration reports also exists; a trusted server repository, production authorization, and natural-language modules remain proposed and require review where server, persistence or security boundaries are involved.

```text
lib/ai-reporting/
  contracts.ts              # Pure report, evidence, claim, exception, and question types
  local-management-report.ts # Implemented local C1/analytics-to-evidence and manual-report adapter
  local-report-repository.ts # Implemented IndexedDB repository for registered synthetic demo snapshots only
  report-presentation.ts    # Implemented reader-facing deterministic presentation model
  evidence-policy.ts        # Warning, currency, interpretation, and sensitivity policy
  claim-validator.ts        # Evidence-ID, number, currency, and availability checks
  exceptions.ts             # Stable exception codes and safe messages
  prompts/financial-explanation.ts # Implemented versioned provider-neutral system prompt
  financial-explanation-input.ts   # Implemented minimized model request
  financial-explanation-schema.ts  # Implemented strict request/output schemas
  financial-explanation-validation.ts # Implemented structural response checks
  natural-language.ts       # Typed intent validation and approved query planning
  index.ts                  # Reviewed public exports only

lib/server/ai-reporting/
  access.ts                 # Implemented local loopback-only demonstration guard
  service.ts                # Implemented synthetic-only generation orchestration
  provider.ts               # Implemented provider interface over main's shared Groq gateway; no client credentials
  repository.ts             # Proposed trusted server report persistence boundary
  authorization.ts          # Route/service composition with existing security policy

tests/ai-reporting/
  contracts.test.ts
  evidence.test.ts
  claim-validator.test.ts
  exceptions.test.ts
  natural-language.test.ts
  worker.test.ts
  fixtures/
    synthetic-evidence.ts
    supported-claims.ts
    unsupported-claims.ts

tests/integration/
  ai-reporting-ingestion.test.ts
  ai-reporting-analytics.test.ts
  ai-reporting-security.test.ts
```

Further API routes, report tables, and trusted lifecycle integration are deliberately not fixed by this plan. They depend on Celester's backend design, Jason's security integration, and the team's report lifecycle decision. The existing local explanation route and browser-only synthetic report library do not resolve those production decisions.

## Proposed core contracts

AI-01 should review and define contracts equivalent to the following concepts without altering upstream ingestion contracts:

### `ReportRequest`

- Organization and authenticated actor resolved by the server, not the request body.
- Reporting period and timezone.
- Exact selected persistence attempt/batch/dataset identities.
- Report template/version.
- Warning policy.
- Approved interpretation references.
- Requested language and audience.

### `EvidenceItem`

- Stable evidence ID.
- Evidence kind and deterministic derivation version.
- Exact value and unit.
- Currency and monetary basis.
- Period/date basis.
- Dataset, batch, file, and row references.
- Warning and transformation context.
- Interpretation availability and approval reference.
- Sensitivity classification.

### `GroundedClaim`

- Claim ID and report section.
- Narrative text.
- Referenced evidence IDs.
- Support status.
- Required caveats.
- Validation failures, if any.

### `ReportException`

Proposed stable cases include:

- `UNSUPPORTED_FINANCIAL_MEANING`
- `INTERPRETATION_UNAVAILABLE`
- `MIXED_CURRENCY`
- `CURRENCY_UNSPECIFIED`
- `WARNING_RECORDS_INCLUDED`
- `WARNING_RECORDS_EXCLUDED`
- `REJECTED_ROWS_PRESENT`
- `AMBIGUOUS_REPORTING_BATCH`
- `INSUFFICIENT_HISTORY`
- `BUDGET_SOURCE_UNAVAILABLE`
- `RECONCILIATION_UNAVAILABLE`
- `CLAIM_NOT_GROUNDED`

### `ReportDraft` and `ReportArtifact`

- Input snapshot identity/hash.
- Evidence bundle version.
- Prompt, model, and generation-policy versions.
- Generated claims and exceptions.
- Claim-validation result.
- Draft/reviewed/approved state.
- Reviewer identity and approval timestamp from trusted server context.
- No raw credentials, provider errors, or full financial payloads in audit metadata.

### `QuestionIntent` and `GroundedAnswer`

- Allowlisted metric or requested source-value view.
- Period, grouping, and filters.
- Clarification state for ambiguous requests.
- Deterministic query plan.
- Evidence-bearing answer or explicit exception.
- No arbitrary SQL and no LLM-created metric definition.

## Milestone AI-01 — Contracts, grounding policy, and research baseline

Status: **Implementation complete; teammate/client review pending**

### Objective

Define the reporting, evidence, claim, exception, and evaluation contracts before adding an LLM or changing application behavior.

### Deliverables

- Reviewed TypeScript contract proposal for report requests, evidence, claims, exceptions, drafts, artifacts, and natural-language intents.
- Explicit source-data classification: verified structure, deterministic derivation, approved interpretation, unavailable interpretation, and mock/forbidden input.
- Warning inclusion/exclusion policy.
- Currency and monetary-basis policy.
- Claim-support and rejection policy.
- Report section and completeness rubric.
- Manual-report baseline protocol.
- Task-time, user-error, claim-grounding, and completeness definitions.
- Synthetic gold set based only on repository fixtures and deterministic expected results.
- Team decision log for unresolved ownership and accounting questions.

### Acceptance criteria

- No LLM or provider call exists.
- No ingestion, analytics, persistence, security, UI, or database behavior changes.
- Every proposed field has an owner, source, meaning, null/exception behavior, and sensitivity classification.
- Raw debit/credit/source amounts are not assigned revenue, expense, profit, or cash-flow meaning.
- The contract represents missing currency, mixed currencies, warnings, rejected-row counts, and unavailable interpretation without guessing.
- Every required report section has a measurable completeness rule.
- “Unsupported financial claim” and “task completion” have operational definitions approved for the experiment.
- Chia, Frederick, Celester, and Jason review the parts intersecting their boundaries.

### Implementation record

- Provider-independent contracts: [`lib/ai-reporting/contracts.ts`](../../lib/ai-reporting/contracts.ts)
- Stable exception policies: [`lib/ai-reporting/exceptions.ts`](../../lib/ai-reporting/exceptions.ts)
- Exact-decimal and grounding decisions: [`lib/ai-reporting/grounding-policy.ts`](../../lib/ai-reporting/grounding-policy.ts)
- Executable evaluation definitions: [`lib/ai-reporting/evaluation.ts`](../../lib/ai-reporting/evaluation.ts)
- Contract/policy specification: [`AI_01_CONTRACTS.md`](AI_01_CONTRACTS.md)
- Baseline and evaluation protocol: [`EVALUATION_PROTOCOL.md`](EVALUATION_PROTOCOL.md)
- Synthetic fixtures and focused tests: [`tests/ai-reporting/`](../../tests/ai-reporting/)

The implementation acceptance items are complete. The structural policy additionally rejects uncited value assertions, inconsistent declared currency scope, mismatched interpretation labels, and approval evidence bound to another snapshot. `groundClaim()` and `canApproveDraft()` remain explicitly structural-only and grant no semantic or publication authority.

The milestone remains open because teammate review, client accounting/report decisions, experimental success thresholds, semantic claim-content validation, trusted server-side approval, and the external transport/runtime-validation boundary are unresolved. AI-01 itself includes no provider, API, persistence, or UI. The separately authorized local browser demonstration reuses AI-01 evidence and claim policy but does not extend AI-01 into publication authorization.

## Milestone AI-02 — Deterministic evidence compiler

Status: **Partial local-development demonstration slice implemented; full milestone not complete**

The current-main demonstration slice has two surfaces. The local `/ai-reporting` laboratory restores CSV/XLSX selection, worksheet/header choice, explicit mapping and convention review, deterministic checks, transaction-review or company-quarter generation, HTML export, and registered-synthetic saved drafts. The normal `/reports` page connects those templates and the saved-report library to compatible bank CSVs already processed on Data: it independently re-reads the exact original bytes through ingestion/C1 and requires fingerprint plus row-level agreement with the current bank source before rendering. It never converts the newer processing records into C1. The generated report and saved records are the primary Reports workflow, while the existing processing/reconciliation summary remains available in a collapsed supporting-evidence section at the bottom. Both surfaces use the existing ingestion, C1 and `AcceptedAnalyticsRun` contracts. Arbitrary inputs remain session-only and cannot use the model route; only registered synthetic snapshots enter browser IndexedDB. The workflow remains single-dataset, manual-template and without trusted server persistence or approval. It does not supply the proposed server DTO, approved immutable artifact lifecycle, client accounting interpretations, or full AI-02 review boundary.

### Objective

Create a pure, tested adapter from trusted accepted data and analytics results to a compact, immutable evidence bundle.

### Deliverables

- C1 `AcceptedDataPayload` to evidence adapter.
- `AcceptedAnalyticsRun` to derived-evidence adapter.
- Evidence ID generation specification.
- Exact decimal-string preservation.
- Currency, monetary-basis, warning, and interpretation checks.
- Exception generation for unavailable/unsafe reporting conditions.
- Fixture-based golden evidence bundles.
- Mutation/non-mutation and deterministic-output tests.
- Proposed server read DTO mapping, subject to Celester's approval.

### Acceptance criteria

- The adapter consumes public ingestion/analytics contracts and does not reparse files.
- REJECTED candidates never enter report evidence.
- Rejected counts remain available as quality exceptions.
- Every row-level item retains dataset/file/batch/row lineage.
- Every calculated item lists deterministic inputs and derivation version.
- Money never becomes a JavaScript `number` in the evidence compiler.
- Currencies and monetary bases remain separate.
- Missing or malformed currency cannot be silently relabelled.
- WARNING claims remain distinguishable from clean claims.
- Ledger interpretation stays unavailable unless an approved associated convention is supplied.
- Deeply frozen input remains unmodified and output is deterministic.

## Milestone AI-03 — Grounded narrative worker and claim validation

Status: **Partial local-development synthetic slice implemented; full milestone not complete**

### Objective

Generate structured narrative drafts whose factual content is restricted to the deterministic evidence bundle.

### Deliverables

- Provider-neutral server-only worker interface.
- Versioned prompt specification.
- Structured output schema for sections, claims, citations, and caveats.
- Deterministic evidence-reference validator.
- Numeric-token and currency consistency checks.
- Interpretation-availability checks.
- Unsupported-claim quarantine/failure behavior.
- Bounded timeout and retry policy for safe, non-write provider failures.
- Redacted provider and failure telemetry design.
- Test provider/fake model for deterministic tests.

### Current implementation record

- Readable, versioned prompt: [`lib/ai-reporting/prompts/financial-explanation.ts`](../../lib/ai-reporting/prompts/financial-explanation.ts)
- Minimized request and strict schemas: [`lib/ai-reporting/financial-explanation-input.ts`](../../lib/ai-reporting/financial-explanation-input.ts), [`lib/ai-reporting/financial-explanation-schema.ts`](../../lib/ai-reporting/financial-explanation-schema.ts)
- Structural response checks: [`lib/ai-reporting/financial-explanation-validation.ts`](../../lib/ai-reporting/financial-explanation-validation.ts)
- Server-only provider and orchestration: [`lib/server/ai-reporting/provider.ts`](../../lib/server/ai-reporting/provider.ts), [`lib/server/ai-reporting/service.ts`](../../lib/server/ai-reporting/service.ts)
- Local-only route, dedicated laboratory UI, and connected Reports presentation: [`app/api/ai-reporting/explain/route.ts`](../../app/api/ai-reporting/explain/route.ts), [`app/ai-reporting/page.tsx`](../../app/ai-reporting/page.tsx), [`components/ai-reporting/local-demo-workspace.tsx`](../../components/ai-reporting/local-demo-workspace.tsx), [`components/ai-reporting/connected-demo-report.tsx`](../../components/ai-reporting/connected-demo-report.tsx)
- Security and demonstration limits: [`AI_EXPLANATION.md`](AI_EXPLANATION.md)

This slice makes a genuine provider request only when explicitly configured. It reuses main's shared budgeted Groq structured-completion gateway and `withAiCall` Technical log with feature slug `report-explain`; the reporting model is fixed to `openai/gpt-oss-20b`, requires a separate free-tier acknowledgement and per-feature dispatch authorization, and has no provider fallback. It minimizes evidence, rejects unknown citations, changed values, unsupported accounting labels and missing limitations, and always returns a review-required, non-publishable draft. Full AI-03 still requires a trusted server-side reporting population, approved provider/privacy posture, semantic evaluation over the gold set and teammate review.

### Acceptance criteria

- The model receives only the minimum evidence required for the requested report.
- Source text is delimited and explicitly treated as untrusted evidence.
- The model does not calculate financial values.
- Unknown evidence IDs fail validation.
- Numerical claims not represented by cited evidence fail validation.
- Mixed-currency or unavailable-interpretation claims fail validation.
- WARNING-derived claims retain required caveats.
- An ungrounded draft cannot become an approved artifact.
- Provider credentials and raw provider errors never reach client output or audit events.
- Controlled gold-set testing records zero unsupported financial claims before integration advances.

## Milestone AI-04 — Natural-language finance, security, and review workflow

Status: **Not started**

### Objective

Provide a constrained natural-language interface and report-review lifecycle over approved metrics and authenticated data.

### Deliverables

- Typed question intent and clarification contract.
- Allowlisted metric/source-value registry.
- Deterministic query planner and executor boundary.
- Evidence-bearing answer format.
- Safe refusal/clarification behavior for unsupported finance meanings.
- Draft, review, approval, and invalidation workflow.
- Integration with `authorize()` for report actions.
- Integration with `createSecurityAuditEvent()` and a team-approved audit sink.
- Organization and ownership binding supplied by trusted server state.
- Prompt-injection, cross-organization, role-denial, and draft-visibility tests.
- Rate-limit and abuse-handling design.

### Acceptance criteria

- Natural-language input cannot produce arbitrary SQL.
- Ambiguous questions request clarification or return an explicit exception.
- Questions such as “What was profit?” do not receive an answer without an approved profit definition and reporting population.
- Finance Analysts can generate drafts only within their authorized organization and scope.
- Management Reviewers can read only approved reports.
- Denied, generated, read, and downloaded actions produce identifier-only audit records.
- Source values, filenames, prompts, tokens, provider errors, and report bodies are not placed in security audit events.
- Cross-organization, forged-role, forged-resource, and prompt-injection tests fail closed.

## Milestone AI-05 — Controlled evaluation and application integration

Status: **Not started**

### Objective

Evaluate the research question and integrate only the reviewed, evidence-backed workflow into the application.

### Deliverables

- Preregistered or otherwise fixed evaluation protocol.
- Manual/template baseline condition.
- Grounded AI condition.
- Blind or independently reviewed claim annotations where practical.
- Timing and user-error instrumentation.
- Completeness and exception-handling scoring.
- Results analysis for speed and safety.
- Reviewed replacement of mock report generation with the real draft workflow.
- Approved report preview and download integration.
- User-facing evidence, warning, currency, and exception presentation.
- Deployment and rollback checklist.

### Acceptance criteria

- The evaluation dataset, participants, tasks, and exclusions are documented before result analysis.
- The primary efficiency measure is defined consistently for baseline and AI conditions.
- Unsupported financial claims are counted at claim level with traceable adjudication.
- Citation validity and required-section completeness are reported.
- User errors and analyst correction time are measured.
- Inter-rater agreement is reported where multiple claim reviewers are used.
- The AI condition demonstrates the agreed report-time improvement threshold.
- The agreed safety constraint is met; the recommended default is zero unsupported financial claims.
- Mock figures and the existing mock 81% reduction are not treated as experimental evidence.
- UI integration cannot expose unapproved drafts to Management Reviewers.
- Production release remains gated on security, privacy, teammate review, and deployment approval.

## Testing strategy

### Unit and contract tests

- Contract field allowlists and rejection of unknown fields.
- Version gating before record traversal.
- Exact decimal preservation beyond JavaScript safe-integer limits.
- Warning include/exclude behavior without source mutation.
- Currency/source-default distinction.
- Mixed-currency and missing-currency exceptions.
- Ledger interpretation `AVAILABLE`, `UNAVAILABLE`, and `NOT_APPLICABLE` states.
- Evidence-ID stability and uniqueness.
- Claim-to-evidence reference integrity.
- Numeric and percentage claim validation.
- Untrusted source-text/prompt-injection fixtures.
- Natural-language intent clarification and refusal behavior.

### Integration tests

- Real synthetic ingestion fixtures -> C1 -> analytics -> evidence bundle.
- Reprocessing replaces the retained dataset and invalidates stale report evidence.
- Warning-policy changes invalidate or version dependent drafts.
- Persistence read DTO -> evidence equivalence, once a read boundary exists.
- Finance Analyst generation and Management Reviewer approval/read paths.
- Cross-organization and wrong-owner denial.
- Audit actions contain identifiers only.
- Unknown provider result, timeout, malformed structured output, and safe retry behavior.

### Golden and adversarial tests

- Supported claim fixtures with exact evidence IDs.
- Unsupported revenue/expense/profit/cash-flow claims over raw values.
- Currency-mixing attempts.
- Missing-warning caveat attempts.
- Fabricated evidence IDs and numbers.
- Instructions embedded in descriptions, counterparties, filenames, and warning messages.
- Stale batch, ambiguous reporting population, and unavailable interpretation cases.
- All-WARNING, no-data, all-rejected-count, and insufficient-history cases.

### Coverage expectations

Before AI-03 integration, the team should decide and configure measurable line/branch thresholds for the new module. At minimum, every exception code, authorization decision, and claim-validation failure path must have an executable test. Existing repository coverage currently has no numeric threshold.

## Research evaluation approach

### Experimental comparison

- **Control:** the agreed manual or template-based report workflow.
- **Treatment:** the grounded AI Reporting workflow using the same approved evidence population.
- **Primary efficiency outcome:** median end-to-end task completion time, with generation time and analyst active-review time also recorded separately.
- **Primary safety constraint:** unsupported financial claims per report; recommended release threshold is zero.

### Secondary measures

- Claim grounding precision: supported factual claims divided by all factual claims.
- Evidence citation validity: claims whose cited evidence exists and supports the stated value/context.
- Completeness: required rubric items satisfied without unsupported additions.
- Exception accuracy: unsafe or unavailable requests correctly surfaced.
- User error rate: predefined wrong selections, missed warnings, incorrect approvals, or incorrect corrections per task.
- Analyst correction count and correction time.
- Report approval rate and reasons for rejection.
- Inter-rater agreement for claim-support annotation.

### Evaluation safeguards

- Fix the rubric and claim taxonomy before examining treatment results.
- Separate synthetic consultation evidence from future client evidence.
- Do not train prompts on the held-out evaluation tasks.
- Preserve model, prompt, contract, evidence, and analytics versions.
- Record exclusions and failed generations.
- Do not use an LLM judge as the sole authority for financial claim support.
- Require human adjudication for semantic support that deterministic checks cannot decide.

## Dependencies on teammates

### Chia

- Stability and change notification for schema/ruleset `0.1`.
- Review of accepted-data consumption and provenance handling.
- Decision on external transport validation/versioning.
- Rejected-evidence handoff and retention requirements.

### Frederick

- Approval of analytics functions and their narrative-safe interpretations.
- Definition of the boundary between deterministic financial semantics and narrative generation.
- Approval and binding requirements for ledger interpretation metadata.
- Decision on allowed metrics, warning eligibility, anomaly wording, and forecast claims.

### Celester

- Authoritative reporting population and supersession rules.
- Versioned server read DTO/API.
- Organization/owner binding for persistence attempts and batches.
- Report, claim, evidence, and approval storage design.
- Hosted migration and read-model readiness.
- Rejected-evidence persistence/retrieval decision.

### Jason

- Authentication and trusted membership/resource resolution.
- Route/service authorization composition.
- Persistent audit sink.
- Provider privacy, redaction, retention, and secret-management policy.
- Rate limits, abuse controls, and incident behavior.
- Access policy for evidence versus approved narratives.

## Decisions requiring team confirmation

- Final ownership split between analytics interpretation and AI narrative/query work.
- AI/reporting transport version and runtime validation boundary.
- Reporting batch selection and supersession rules.
- Report persistence schema and artifact lifecycle.
- Evidence ID stability and input-snapshot identity.
- Warning inclusion policies by report type.
- Minimum required provenance exposed to end users.
- Whether rejected evidence is available to the AI worker or only to authorized human drill-down.
- Which deterministic metrics are approved for narratives.
- Whether anomaly findings may appear in management reports and required wording.
- Which model providers and deployment regions are permitted.
- Whether any real financial data may leave the approved infrastructure.
- Human approval requirements before download or publication.
- Numeric code-coverage thresholds for the new module.

## Decisions requiring client confirmation

- Source-specific debit/credit and amount conventions.
- Chart-of-accounts and financial-statement mappings.
- Required date basis by source/report.
- Accepted currencies, default-currency rules, and any conversion scope.
- Budget source and variance rules.
- Mandatory report sections, language, tone, and recipients.
- Warnings that may be included versus those that must block a report.
- Retention and deletion requirements for inputs, evidence, prompts, and reports.
- Confidentiality requirements for model processing.
- Expected explanation and source-drill-down depth.
- Success thresholds for report speed, completeness, and user error.

## Progress checklist

- [ ] AI-01 — Contracts, grounding policy, and research baseline — **Implementation complete; teammate/client review pending**
  - [x] Provider-independent contracts and stable exception policy implemented.
  - [x] Exact-decimal, currency, warning, rejected-count, interpretation, and claim-grounding policies tested with synthetic evidence.
  - [x] Completeness rubric, manual/template baseline, task-time measures, user-error taxonomy, and task-completion definition documented.
  - [ ] Chia, Frederick, Celester, and Jason complete boundary reviews.
  - [ ] Team/client confirms accounting, report, warning, currency, experimental threshold, and runtime transport decisions.
- [ ] AI-02 — Deterministic evidence compiler — **Partial local-development demonstration slice implemented; full milestone not complete**
  - [x] One selected trusted C1 dataset and its actual analytics run can produce row-lineage and deterministic aggregate evidence locally.
  - [x] Rejected contents remain excluded while warning/rejected counts and policy exceptions remain visible.
  - [ ] Server-side trusted DTO, immutable artifact boundary, approved financial interpretations, full deterministic/golden guarantees, and teammate review remain pending.
- [ ] AI-03 — Grounded narrative worker and claim validation — **Partial local synthetic-only slice implemented; production milestone incomplete**
  - [x] Versioned source-visible prompt, provider interface, shared Groq strict-output gateway and server-only secret handling implemented.
  - [x] Minimized deterministic evidence request and strict input/output validation implemented.
  - [x] Unknown evidence, changed values, unsupported accounting language, prompt-injection exclusion, missing credentials and provider failure paths tested.
  - [x] Dedicated local AI Reporting laboratory and connected Reports workflow expose a separate review-required explanation and never substitute a hardcoded response; Data processing remains unchanged and the current Reports summary remains supporting evidence.
  - [ ] Credentialed external model response must be successfully demonstrated before claiming live-provider verification.
  - [ ] Trusted server-side evidence reconstruction, authentication/authorization, privacy approval, production rate limits/telemetry, semantic gold-set evaluation and teammate review remain pending.
- [ ] AI-04 — Natural-language finance, security, and review workflow — **Not started**
- [ ] AI-05 — Controlled evaluation and application integration — **Not started**

Supporting prerequisites:

- [ ] Team confirms AI Reporting versus analytics ownership boundary.
- [ ] Team confirms authoritative reporting population and read boundary.
- [ ] Team confirms report lifecycle and persistence ownership.
- [ ] Security/privacy review approves the intended provider and data boundary.
- [ ] Client confirms source accounting conventions and reporting requirements.
- [x] AI-01 evaluation definitions are fixed in the versioned evaluation protocol.
- [ ] Team/client confirms experiment design details and success thresholds before implementation results are assessed.

AI-01 implementation is complete but is not closed until the listed reviews are recorded. The authorized local demonstration slices do not close AI-02 or AI-03 and do not authorize AI-04, production enablement, or real client data.
