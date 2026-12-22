# AI-01 contracts and grounding policy

Status: implementation complete; teammate and client review pending
Contract version: `0.1`
Evidence bundle version: `0.1`
Grounding policy version: `0.1`

## Scope

AI-01 defines provider-independent TypeScript contracts and conservative grounding rules. It does not compile C1 data into evidence, call a model, expose an API, persist a report, authorize a user, or implement a report UI. Those capabilities remain later milestones.

The public entry point is [`lib/ai-reporting/index.ts`](../../lib/ai-reporting/index.ts). The implementation is split into:

- [`contracts.ts`](../../lib/ai-reporting/contracts.ts) for the report, evidence, claim, exception, question, and answer types.
- [`exceptions.ts`](../../lib/ai-reporting/exceptions.ts) for the stable exception-policy table.
- [`grounding-policy.ts`](../../lib/ai-reporting/grounding-policy.ts) for exact-decimal checks and deterministic bundle, claim, and draft decisions.
- [`evaluation.ts`](../../lib/ai-reporting/evaluation.ts) for executable completeness, timing, user-error, and task-completion definitions.

These are trusted in-process contracts, not runtime validation for externally supplied JSON. A transport schema and validation boundary require team approval before an API exists.

## Evidence classifications

| Classification | What it proves | What it does not prove |
| --- | --- | --- |
| `VERIFIED_SOURCE_STRUCTURE` | The value and lineage were preserved from an approved upstream structure | Revenue, expense, profit, cash-flow, reconciliation, audit, or economic meaning |
| `DETERMINISTIC_CALCULATION` | A named and versioned function reproduced a value from cited evidence | That the result is an approved financial statement metric |
| `APPROVED_FINANCIAL_INTERPRETATION` | A trusted, organization- and snapshot-bound approval supplies the named meaning | Meanings outside the approval definition or scope |

Raw `debit`, `credit`, `source_amount`, `balance`, and direction labels remain in the first classification unless a separate trusted approval produces a new approved-interpretation item. The original source item is never relabelled.

The analytics adapter's current in-memory `approvalReference` is represented conservatively as `REFERENCE_ONLY` when it lacks trusted actor, organization, timestamp, definition, and snapshot binding. It is not automatically upgraded to `APPROVED`.

## Contract ownership and failure behavior

| Contract | Field source and meaning | Owner/reviewer boundary | Missing or unsafe behavior | Sensitivity |
| --- | --- | --- | --- | --- |
| `ReportRequest` | Period, template, audience, explicit population, warning policy, and approval IDs for one report task | Izzat owns the contract; Celester must review population identity; Jason must review trusted actor/organization resolution | Population ambiguity is `AMBIGUOUS_REPORTING_BATCH`; actor and organization must not be accepted from an untrusted body | Internal identifiers; no financial rows |
| `EvidenceItem` | Exact value, value kind, currency, monetary basis, warning context, period, lineage, and interpretation state | Chia reviews source projection; Frederick reviews derivations and interpretation semantics; Jason reviews sensitivity handling | Missing currency and unavailable interpretation stay explicit; no default accounting meaning is manufactured | Per-item `UNCLASSIFIED`, `INTERNAL`, `CONFIDENTIAL`, or `RESTRICTED`; taxonomy awaits Jason's review |
| `EvidenceBundle` | Versioned snapshot, selected items, warning policy, currency scope, and quality counts | Izzat owns assembly in AI-02; Celester must define authoritative read snapshot | Rejected contents are structurally excluded (`rejectedRecordsInEvidence: 0`), while rejected count remains visible; declared currency scope must equal the scope derived from actual items | Bundle carries the maximum required sensitivity selected by the future compiler |
| `GroundedClaim` | Narrative claim plus exact evidence IDs, value assertions, financial-meaning reference, caveats, and structural policy result | Izzat owns claim grounding; Frederick reviews semantic approval boundary | Unknown or uncited assertion evidence, mismatched exact value/context, unapproved meaning, label/snapshot mismatch, or omitted required caveat makes the claim structurally unsupported | Narrative may inherit cited evidence sensitivity; release policy is pending |
| `ReportException` | Stable code, safe message, severity, publication effect, resolution, and relevant evidence IDs | Izzat owns this catalog; affected teammate reviews domain policy | Exceptions preserve unavailable facts instead of substituting answers | Must not contain full rows, credentials, provider errors, or arbitrary source text |
| `ReportDraft` | Unapproved sections and grounded claims tied to request, evidence bundle, and snapshot | Izzat owns draft contract; Celester/Jason review lifecycle and authorization | Failed or unvalidated drafts cannot satisfy `canApproveDraft()` | Financial narrative; at least as sensitive as its evidence |
| `ReportArtifact` | Human-approved immutable report representation and trusted reviewer context | Persistence lifecycle belongs to Celester; authorization/audit belongs to Jason | AI-01 defines the type only; no artifact can currently be created or stored by an application workflow | Approved financial output; retention policy pending |
| `QuestionIntent` | Ready, clarification-required, or unsupported intent; only typed filters and an allowlisted metric ID | Izzat owns language intent; Frederick must approve metrics; Jason reviews query scope | Ambiguous financial meaning returns clarification or an exception; no arbitrary SQL exists | Original questions may contain sensitive text; handling policy pending |
| `GroundedAnswer` | Evidence-bearing answer, clarification, or unavailable result | Izzat owns the contract; publication and access remain later integrations | No answer is required when interpretation or evidence is unavailable | Inherits evidence and question sensitivity |

## Exact decimal and currency rules

- Monetary values use branded `ExactDecimalString` values.
- `exactDecimal()` validates canonical decimal text and returns it unchanged. It does not trim, round, normalize, or convert through a JavaScript `number`.
- Scientific notation, leading plus signs, whitespace, and ambiguous leading-zero forms are rejected by the AI-01 constructor.
- Currency text is preserved. The contract does not assert ISO 4217 membership.
- `currencyBasis` preserves `SOURCE`, `DATASET_DEFAULT`, or `null`.
- A bundle records known currency strings separately from `hasMissingCurrency`.
- More than one known currency produces `MIXED_CURRENCY`; a missing monetary currency produces `CURRENCY_UNSPECIFIED`.
- `evaluateEvidenceBundle()` independently derives currency scope from the evidence items. If the declared `currencyScope` differs in status, currencies, or missing-currency state, it emits blocking `EVIDENCE_METADATA_INCONSISTENT`; it never silently substitutes trust in the declaration.
- AI-01 defines no exchange-rate or conversion policy.

## Warning and rejected-row rules

- `INCLUDE_WITH_CAVEATS` keeps warning-derived evidence eligible but emits `WARNING_RECORDS_INCLUDED` and requires claim caveats where warning evidence is cited.
- `EXCLUDE` emits `WARNING_RECORDS_EXCLUDED` when warnings existed upstream.
- The evidence bundle keeps accepted, valid, warning, excluded-warning, and rejected counts separately.
- Rejected row contents cannot appear in the normal bundle. A positive rejected count emits `REJECTED_ROWS_PRESENT` for disclosure.
- The future AI-02 compiler must prove that its output follows these contracts without mutating C1 input.

## Stable exception policy

The stable code catalog is `REPORT_EXCEPTION_CODES`; defaults are in `REPORT_EXCEPTION_POLICY`.

| Code | Default effect |
| --- | --- |
| `EVIDENCE_METADATA_INCONSISTENT` | Block because declared bundle metadata disagrees with its evidence items |
| `UNSUPPORTED_FINANCIAL_MEANING` | Block and require an approved interpretation |
| `INTERPRETATION_UNAVAILABLE` | Block and require an approved interpretation |
| `CURRENCY_UNSPECIFIED` | Block until currency is provided or the unsafe claim is removed |
| `MIXED_CURRENCY` | Block combined reporting; separate values unless conversion is approved later |
| `WARNING_RECORDS_INCLUDED` | Allow with visible disclosure and claim caveats |
| `WARNING_RECORDS_EXCLUDED` | Disclose the exclusion |
| `REJECTED_ROWS_PRESENT` | Disclose the count; rejected contents remain excluded |
| `CLAIM_NOT_GROUNDED` | Reject the claim and block publication |
| `AMBIGUOUS_REPORTING_BATCH` | Block until scope is clarified |
| `INSUFFICIENT_HISTORY` | Block the history-dependent request |
| `BUDGET_SOURCE_UNAVAILABLE` | Block the budget-dependent request |
| `RECONCILIATION_UNAVAILABLE` | Block reconciliation claims |

Default policy can be made stricter by a reviewed report template. It must not be weakened ad hoc by a caller.

## Grounding decision

`groundClaim()` performs deterministic checks over a proposed claim and one evidence bundle:

1. Every evidence ID exists.
2. Every `ClaimValueAssertion.evidenceId` is also present in the claim's explicit `evidenceIds`; an evidence item being present in the bundle is not enough.
3. Every asserted decimal, currency, and monetary basis exactly matches its evidence.
4. A financial-interpretation claim cites an `APPROVED_FINANCIAL_INTERPRETATION` item whose interpretation ID, label, and snapshot binding all match the claim and current bundle.
5. Missing or mixed currencies become blocking exceptions.
6. Warning, interpretation, currency, and rejected-count caveats are present when required.
7. A blocking exception makes the claim `UNSUPPORTED`.

### Structural-only assurance

`groundClaim()` is an initial structural validator, not a natural-language entailment engine. Its `ClaimSupport.assurance` is always `STRUCTURAL_ONLY`. A `SUPPORTED` or `SUPPORTED_WITH_CAVEAT` result means only that the declared evidence references, structured values, approved-interpretation identity/label/snapshot, and caveats passed the implemented checks.

It does not prove that arbitrary prose in `ClaimProposal.text` is semantically entailed by the evidence. Adversarial or unsupported narrative can still pass structural checks if its structured fields are valid. Such text must not receive authoritative approval merely because `groundClaim()` passed. AI-03 must add reviewed structured-output and claim-content validation without weakening these AI-01 rules; human semantic review remains required where deterministic validation cannot decide support.

### Draft helper is not authorization

`canApproveDraft()` is only a local structural policy precheck. A `true` result is necessary but not sufficient for publication, does not authenticate a reviewer, does not authorize an action, and must never create an approved artifact by itself.

A future trusted server-side approval service must re-resolve the organization and actor, load trusted evidence, verify the input snapshot and provenance, validate all claim content including semantic support, re-run current policy, enforce authorization, record approval/audit state, and only then create a `ReportArtifact`. Those server, persistence, security, and semantic-validation integrations are not implemented in AI-01.

## Pending reviews and decisions

- Chia: confirm that the proposed lineage fields and rejected-content exclusion match the C1 contract.
- Frederick: confirm which deterministic outputs may receive which interpretation states, and whether the current ledger approval reference can ever meet trusted approval requirements.
- Celester: define authoritative snapshot, persistence-attempt, batch, supersession, report, and approval identities.
- Jason: approve sensitivity levels, trusted identity binding, data minimization, retention, audit, and future provider boundary.
- Client/team: approve accounting definitions, report sections, warning rules, currencies, conversion scope, and experimental thresholds.

Until those decisions are recorded, `REFERENCE_ONLY`, `UNAVAILABLE`, clarification, or a blocking exception is the correct outcome.
