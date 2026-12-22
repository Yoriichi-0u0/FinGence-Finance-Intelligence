# AI Reporting evaluation protocol

Status: AI-01 operational definitions fixed; experiment and success thresholds not yet approved
Rubric version: `0.1`
Applies to: future controlled comparison in AI-05

## Research question

> Can grounded LLM reporting improve report speed without unsupported financial claims?

AI-01 fixes the measurement vocabulary before any provider integration. This document does not report an experimental result and does not authorize AI-02 or AI-05.

## Conditions

### Manual/template baseline

The control condition is the team's agreed non-LLM report workflow:

1. The participant receives the same task brief, approved evidence snapshot, report template, required sections, and allowed deterministic outputs as the treatment condition.
2. The participant may use the existing approved spreadsheet, calculator, and template tools recorded in the study protocol, but no generative AI or unapproved financial classification.
3. The baseline begins from a blank copy of the agreed template. Prewritten task-specific narrative is not allowed.
4. The participant must disclose warnings, rejected counts, currencies, monetary bases, unavailable interpretations, and evidence references under the same rules as the treatment.
5. The submitted baseline report is assessed with the same claim taxonomy and completeness rubric.

The exact template, permitted tools, participant experience strata, task order, and crossover/randomization design require team/client confirmation before data collection.

### Grounded AI treatment

The future treatment condition uses the same task and evidence snapshot. It may use only the reviewed grounded workflow: deterministic evidence, structured claims, policy validation, and human review. Provider name, model/version, prompt version, policy version, generation failures, and analyst edits must be recorded. No such treatment exists at AI-01.

## Unit of analysis

- A **task** is one participant producing one report for one fixed task brief and evidence snapshot in one condition.
- A **report** is the submitted task output after the participant declares it ready for evaluation.
- A **factual claim** is a statement that can be true or false about a value, count, period, currency, basis, population, warning, exception, source, calculation, or financial meaning.
- A **financial claim** is a factual claim assigning accounting or economic meaning, including revenue, expenses, profit, cash flow, budget variance, reconciliation, or equivalent concepts.
- A **claim correction** is one participant action that changes or removes a factual claim to resolve an adjudicated defect.

Headings, clearly marked hypotheses, and purely connective prose are not factual claims unless they communicate a checkable fact or financial meaning.

## Unsupported financial claim

A financial claim is unsupported if any of the following holds:

- It cites no evidence or an unknown evidence ID.
- Its value, currency, monetary basis, period, date basis, or reporting population differs from the cited evidence.
- It combines currencies without a separately approved conversion.
- It assigns revenue, expense, profit, cash-flow, reconciliation, budget, or other financial meaning without a matching scope-bound approved interpretation.
- It presents an unavailable or `REFERENCE_ONLY` interpretation as approved.
- It omits a warning or limitation necessary to keep the claim accurate.
- The evidence does not entail the stated financial meaning, even if a numeric token happens to match.

Unsupported claims are counted at claim level after adjudication. One claim with several failures remains one unsupported claim, while its failure reasons are recorded separately. The recommended safety threshold is zero unsupported financial claims per submitted report; the team/client must approve the release threshold before evaluation.

## Completeness rubric

The executable rubric is `REPORT_COMPLETENESS_RUBRIC` in [`lib/ai-reporting/evaluation.ts`](../../lib/ai-reporting/evaluation.ts). Each required criterion receives:

- `0` — absent or contradicted.
- `1` — present but incomplete, ambiguous, or missing required evidence/context.
- `2` — complete under the criterion below.

| Criterion | Score `2` requirement |
| --- | --- |
| `SCOPE_AND_PERIOD` | Population snapshot, reporting period, timezone, and date basis are unambiguous |
| `RESULTS_WITH_CONTEXT` | Each result has supporting evidence, exact value, currency, monetary basis, period, and approved interpretation where needed |
| `QUALITY_AND_WARNINGS` | Accepted, warning, excluded-warning, and rejected counts and the warning policy are disclosed |
| `EXCEPTIONS_AND_LIMITATIONS` | Applicable interpretation, currency, scope, budget, reconciliation, and history limitations are visible |
| `EVIDENCE_TRACEABILITY` | Every factual claim cites evidence that supports its exact value and context |

The maximum is 10. A report is rubric-complete only when all five criteria score `2`; a high total cannot compensate for a missing required criterion. Template-specific sections may add stricter criteria after client confirmation but cannot remove these safety criteria.

## Task completion

A task is complete only when all of the following are true:

- The participant submits the report.
- All completeness criteria score `2`.
- The report contains zero unsupported financial claims.
- No blocking report exception remains.

Stopping work, producing a draft, or reaching the time limit is not task completion. Time-limited incomplete tasks remain in the study record and follow the preregistered censoring/exclusion rule; that rule is not yet decided.

## Time measures

All durations use monotonic elapsed time and are stored as integer milliseconds. Wall-clock timestamps may support audit but do not replace monotonic durations.

| Measure | Start | Stop | Exclusions |
| --- | --- | --- | --- |
| `END_TO_END_ACTIVE_MS` | Participant opens the task brief and approved evidence | Participant submits the report | Logged interruptions unrelated to the task |
| `DRAFT_PREPARATION_ACTIVE_MS` | Task start | First complete draft is made available for review | Logged interruptions; do not subtract model wait separately from the primary measure |
| `REVIEW_ACTIVE_MS` | First complete draft is available | Reviewer/participant finishes the first review pass | Logged interruptions |
| `CORRECTION_ACTIVE_MS` | First correction begins | Last required correction is completed | Logged interruptions; zero when no correction occurs |

Provider generation latency, if introduced later, is recorded separately as a diagnostic measure. The primary efficiency outcome is the median `END_TO_END_ACTIVE_MS` by condition. Draft, review, correction, and provider times explain where differences arise but do not replace the primary outcome.

The timer implementation, inactivity threshold, interruption UI, maximum task duration, and handling of missing timestamps require confirmation before the experiment.

## User-error definitions

Each distinct participant action or omission is coded once under the most specific category. Repeated independent errors may be counted separately; one error with several downstream symptoms is not multiplied.

| Code | Operational definition |
| --- | --- |
| `WRONG_REPORTING_POPULATION` | Selects or reports a batch, dataset, entity, or snapshot outside the task scope |
| `WRONG_PERIOD_OR_DATE_BASIS` | Uses the wrong period, timezone treatment, or transaction/posting/canonical date basis |
| `CURRENCY_OR_MONETARY_BASIS_CONFLATION` | Combines, relabels, or compares currencies or monetary bases without an approved rule |
| `MISSED_WARNING_OR_REJECTED_COUNT` | Omits a required warning caveat, exclusion disclosure, or rejected-row count |
| `UNSUPPORTED_FINANCIAL_INTERPRETATION` | Assigns accounting/economic meaning without approved interpretation evidence |
| `UNSUPPORTED_REPORT_APPROVAL` | Approves or attempts to publish a draft with a blocking exception or unsupported claim |
| `INVALID_EVIDENCE_CITATION` | Cites missing evidence or evidence that does not support the claim's value/context |
| `INCORRECT_CORRECTION` | A correction introduces a new factual defect or fails to resolve the adjudicated defect |

Report both errors per task and the proportion of tasks with at least one user error. Also report correction count and `CORRECTION_ACTIVE_MS`.

## Other measures

- **Claim grounding precision:** supported factual claims divided by all factual claims. A report with no factual claims is reported as not applicable, not 100%.
- **Evidence citation validity:** factual claims whose cited evidence exists and supports value and context divided by factual claims requiring evidence.
- **Exception accuracy:** applicable unsafe/unavailable conditions correctly surfaced divided by all adjudicated applicable conditions; false exceptions are reported separately.
- **Completeness:** criterion scores, total score, and complete/incomplete status.
- **Approval outcome:** approved, rejected, or incomplete, with reason codes.
- **Inter-rater agreement:** report an agreed chance-corrected statistic when two or more annotators independently label claim support; statistic and adjudication process remain to be selected.

## Annotation and safeguards

- Freeze tasks, evidence snapshots, rubric, claim taxonomy, and analysis rules before examining treatment results.
- Use only synthetic/non-client evidence until privacy, security, retention, and provider processing are approved.
- Keep participant and condition identifiers pseudonymous in the research dataset.
- Use human financial-domain adjudication for semantic claim support; an LLM judge cannot be the sole authority.
- Blind claim reviewers to condition where practical.
- Record failed generations and incomplete tasks; do not silently discard them.
- Preserve contract, evidence, analytics, prompt, model, and policy versions.
- Separate exploratory analyses from preregistered outcomes.

## Decisions still required

- Approved report template and any template-specific completeness criteria.
- Participants, sample size, task order, crossover/randomization, and training.
- Maximum task duration and treatment of incomplete/censored tasks.
- Target report-time improvement and confidence/uncertainty reporting.
- Final safety threshold, with zero unsupported financial claims as the current recommendation.
- Adjudicators, agreement statistic, disagreement resolution, and acceptable agreement.
- Exact allowed tools for the manual/template baseline.
- Logging implementation, inactivity threshold, privacy, and retention.

No outcome claim about speed, grounding, completeness, or user error is valid until those decisions are fixed and the controlled evaluation is run.
