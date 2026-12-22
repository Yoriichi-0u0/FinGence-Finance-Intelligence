# AI Financial Explanation — local synthetic slice

Updated 13 November 2026.

## Status

The dedicated local `/ai-reporting` laboratory can request one structured explanation after its deterministic registered-synthetic report exists. The implementation uses main's shared Groq structured-completion gateway; it does not create a second provider client or bypass the Technical log.

This remains an AI-03 development slice. It is not production reporting, semantic approval, accounting interpretation, a publication workflow or evidence that an external model response has succeeded.

## Model boundary

The model receives:

- a versioned system prompt;
- a minimized deterministic evidence package;
- a deterministic output policy and claim plan;
- exact values as strings, currency and monetary-basis labels, warning context and limitations.

It does not receive raw rows, descriptions, counterparties, rejected contents, the private workbook, credentials or arbitrary instructions from source text. The output schema allows only the prompt version and a bounded management summary without digits. FinGence—not the model—attaches exact values, evidence IDs, currency, caveats and limitations.

The output remains `AI_DRAFT_REQUIRES_REVIEW`. Structural validation does not prove semantic entailment and never authorizes publication.

## Shared gateway integration

[`lib/server/ai-reporting/provider.ts`](../../lib/server/ai-reporting/provider.ts) calls `structuredCompletion()` from main's server AI gateway with feature slug `report-explain`. That gateway:

- sends the request through `withAiCall`;
- records metadata only in the Technical log;
- uses the shared Groq key rotation and strict JSON schema path;
- performs zero SDK retries;
- returns provider errors through stable safe codes.

[`app/api/ai-reporting/explain/route.ts`](../../app/api/ai-reporting/explain/route.ts) additionally enforces loopback/local isolation, same-origin bounded JSON, the workspace processing/AI gate, caller attribution, a shared spend budget, one in-process request at a time and a registered-synthetic SHA-256 allowlist.

## Local configuration

All of these settings are required for a genuine local request:

```sh
FINGENCE_AI_REPORTING_LOCAL=1
FINGENCE_AI_EXPLANATION_LOCAL=1
FINGENCE_AI_EXPLANATION_PROVIDER=groq
FINGENCE_AI_EXPLANATION_MODEL=openai/gpt-oss-20b
FINGENCE_AI_EXPLANATION_DISPATCH_AUTHORIZED=1
FINGENCE_AI_EXPLANATION_GROQ_FREE_TIER_CONFIRMED=1
FINGENCE_AI_GATEWAY=1
GROQ_API_KEY=your-local-untracked-key
```

`FINGENCE_AI_REPORTING_LOCAL=1` enables the deterministic local workspace. `FINGENCE_AI_EXPLANATION_LOCAL=1` is a separate, additional dispatch boundary; leaving it off does not disable deterministic reporting.

The free-tier flag is an operator acknowledgement, not a billing guarantee. Provider setup and dispatch require their own authorization. No key is created, loaded or tested by the automated suite.

Hosted use remains denied by the AI Reporting local guard even if these flags are accidentally present. Production enablement, provider/privacy approval and real financial data are out of scope.

## Validation and failure behavior

The route returns no hardcoded explanation. It refuses or withholds when:

- the local/loopback, workspace, AI switch or budget gate fails;
- the source hash is not registered;
- the request or provider output fails strict validation;
- evidence IDs, exact values, currencies, warning caveats or limitations do not match;
- unsupported accounting/evaluative language or numeric model prose appears;
- provider dispatch fails or returns incomplete output.

Raw provider errors, prompts, answers, document contents, amounts and keys are never written to the Technical log.

## Verification

Automated tests use an injected transport and do not contact Groq. Run:

```sh
corepack pnpm exec vitest run tests/ai-reporting tests/ai-calls
corepack pnpm check:server-boundary
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm build
```

A live response may be claimed only after a separately authorized credentialed local request succeeds and its returned generation metadata identifies `GROQ` with `actualModelRequest: true`. No such response is claimed here.
