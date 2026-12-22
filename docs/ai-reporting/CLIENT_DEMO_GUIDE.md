# AI Reporting AI-01 client demonstration

Status: local, synthetic, manual-template demonstration only
Prepared for: SAIC discussion on 28 October 2026
Milestone boundary: AI-01 only

## What is implemented

AI-01 provides provider-independent TypeScript contracts and policy helpers in `lib/ai-reporting/`. The implemented scope includes:

- explicit report request, reporting period, population, evidence, claim, exception, draft, artifact, question-intent, and grounded-answer contracts;
- exact decimal strings for monetary values;
- evidence classes that separate verified source structure, deterministic calculations, and approved financial interpretations;
- source lineage, sensitivity, warning policy, currency scope, and rejected-row disclosure;
- stable exceptions for missing or mixed currency, warnings, rejected rows, unavailable interpretations, unsupported financial meaning, and unsupported claims;
- structural checks for exact values, explicit evidence citations, required caveats, currency consistency, and interpretation approval ID, label, and snapshot matching; organization context is carried by the contracts but still requires future trusted server-side enforcement;
- an evaluation protocol for completeness, grounding, task time, and user error.

AI-01 does **not** implement an LLM, semantic verification of arbitrary prose, ingestion-to-evidence compilation, an API, persistence, authentication, approval authorization, a downloadable report, or chatbot UI.

## Run the local demonstration

From the repository root:

```bash
AI_REPORTING_DEMO=1 ./node_modules/.bin/vitest run tests/ai-reporting/client-demo.test.ts --reporter=verbose
```

The command uses the repository's existing Vitest dependency. It does not contact an AI provider or use client data.

The terminal prints a JSON demonstration record with three prominent labels:

- `SYNTHETIC_ONLY`
- `MANUAL_TEMPLATE_NOT_LLM`
- `DRAFT_NOT_AUTHORIZED_FOR_PUBLICATION`

## Demonstration story

The executable scenario uses synthetic September 2026 evidence:

1. A test-only approved interpretation provides a synthetic revenue metric of exactly `MYR 250`.
2. A separate synthetic source amount of exactly `MYR 125.5` carries a business warning and explicitly has no assigned accounting meaning.
3. The evidence bundle records its reporting period, snapshot, source references, warning policy, single-currency scope, and one rejected-row count. Rejected-row contents remain outside the evidence bundle.
4. A manual template prepares a two-section management preview: a synthetic management summary and an evidence/limitations section.
5. Structural grounding accepts the approved synthetic revenue claim with the required rejected-row caveat.
6. Structural grounding accepts the warning-flagged source fact only with warning, interpretation, and rejected-row caveats.
7. An adversarial claim that relabels the approved revenue value as `profit` is rejected with `UNSUPPORTED_FINANCIAL_MEANING` because no matching profit interpretation approval exists.
8. The draft can pass the AI-01 structural policy precheck, but the demonstration deliberately reports `publicationAuthorized: false`.

The figures above are fictional test values. The synthetic interpretation approval is not an SAIC accounting rule and must not be reused as one.

## What the demonstration proves

It proves that the current AI-01 components can represent a traceable reporting request, retain exact monetary text and provenance, propagate warnings and rejected counts, prepare a manual-template draft, and block a structured financial label that lacks the matching approved interpretation.

It does not prove that arbitrary narrative text is semantically true. `groundClaim()` checks structured references and fields only. A future workflow must separately validate trusted evidence, narrative content, provenance, reviewer authorization, and immutable snapshot binding before an approved report artifact can be created.

## Two-minute walkthrough

**0:00–0:20 — Set expectations.** “This is an AI Reporting foundation demo using synthetic data. The displayed summary is a manual template, not an LLM response, and it is not publication-ready.”

**0:20–0:45 — Show the input contract.** Point to the printed reporting period, `MYR` currency scope, snapshot ID, and evidence IDs. Explain that money remains exact text and every fact retains its source reference.

**0:45–1:15 — Show the management preview.** Point to the synthetic `MYR 250` test-only approved metric and the evidence/limitations section. Explain that the warning and rejected-row count remain visible instead of being silently discarded.

**1:15–1:40 — Show the rejection.** Point to `synthetic-unsupported-profit`. The same number cannot be relabelled as profit: the claim is `UNSUPPORTED` because the evidence has no matching approved profit interpretation.

**1:40–2:00 — Show the boundary and roadmap.** Point to `structuralPrecheckPasses: true` beside `publicationAuthorized: false`. Explain that later milestones will connect trusted analytics, generation, server-side authorization, downloadable reports, and chatbot UI, subject to teammate contracts and client-approved financial definitions.

## Planned integration with Issue #9

GitHub Issue #9 asks for connected frontend views, real or explicitly unavailable figures, downloadable management reports, and Jason's grounded chatbot UI. The safest next task is an **AI-01-to-Issue-#9 integration contract review**, not UI or LLM implementation yet:

- agree with Celester on the selected dataset/snapshot identifiers and persisted DTOs;
- agree with Frederick on which analytics outputs are deterministic and which financial labels have approved definitions;
- agree with Chia on ingestion provenance, warnings, rejected counts, currency, and authoritative reporting-population rules;
- agree with Jason on the authorized chatbot request/response and evidence-citation boundary;
- define the server-side reviewer authorization and immutable artifact/export boundary with the team lead.

Once those inputs are confirmed and the branch is safely synchronized, the next implementation slice should compile one trusted, single-currency analytics result into an `EvidenceBundle` and render a downloadable **draft** report with visible source, date basis, interpretation, and limitations. That work is outside AI-01 and requires separate authorization.

## Pending decisions and blockers

- Which persisted snapshot or ingestion batch is authoritative when more than one candidate exists?
- Which financial metrics and labels are client-approved, and where are their versioned definitions and approvals stored?
- What is the approved treatment for warning records in each report template?
- Are currency conversion, consolidation, and mixed-currency reports allowed? No approved conversion rule exists in AI-01.
- Who can approve a report, and which server-side authorization mechanism creates an immutable approved artifact?
- Which export format and template are required for the first downloadable management report?
- What are Jason's final chatbot endpoint and citation contracts?
- How should sensitive evidence be redacted for management reports and natural-language answers?

Until these questions are resolved, raw debit, credit, signed source amounts, balances, and generic deterministic totals must not be presented as revenue, expenses, profit, or cash flow.
