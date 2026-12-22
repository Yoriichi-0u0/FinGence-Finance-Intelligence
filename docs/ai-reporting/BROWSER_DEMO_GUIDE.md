# AI Reporting browser guide

Updated 16 November 2026.

AI Reporting has two browser surfaces. The dedicated `/ai-reporting` laboratory remains local-development only. The normal `/reports` page now makes the deterministic report and its saved-record library the primary workflow when the original Data bank document is compatible. The team's newer processing and reconciliation summary remains available in a collapsed supporting-evidence section at the bottom.

The connected Reports draft re-reads the exact original bank CSV through C1 and compares its fingerprint and every accepted row with the current Data processing. It is withheld if the two paths disagree. Current processing records are never cast into C1.

## What it demonstrates

```text
registered repository-owned synthetic CSV or a session-only CSV/XLSX upload
  -> worksheet/header selection and explicit mapping/convention review
  -> existing deterministic ingestion and C1 projection
  -> existing accepted-data analytics adapter
  -> deterministic evidence bundle and management or company-quarter draft
  -> browser-local validated snapshot for registered synthetic sources only
  -> optional minimized structured AI request
  -> shared Groq gateway, spend budget and Technical-log metadata
  -> structurally checked, review-required explanation
```

The sample is [`public/samples/ai-reporting/realistic_company_ledger.csv`](../../public/samples/ai-reporting/realistic_company_ledger.csv). Its source-value totals are not interpreted as revenue, expenses, profit or cash flow. Statistical findings are review candidates, not fraud conclusions.

## Start locally

Keep credentials in an untracked `.env.local`. Never commit or paste a key into documentation, chat, screenshots or test fixtures.

```sh
corepack pnpm ai-reporting:dev
```

Open `http://127.0.0.1:3106/ai-reporting`. The deterministic workflow and local navigation are enabled by `FINGENCE_AI_REPORTING_LOCAL=1` in that script. No model setting or API key is needed for ingestion review, report generation, HTML download, or the registered-synthetic saved-report library.

The optional model path additionally requires the settings in [`AI_EXPLANATION.md`](AI_EXPLANATION.md). Without every required gateway, budget, key, free-tier acknowledgement and per-feature authorization setting, **Explain with shared AI gateway** stays unavailable. No fallback or fabricated explanation is shown.

## Safe walkthrough

1. Choose **Use realistic synthetic ledger**, or upload a CSV/values-only XLSX for a session-only draft.
2. Review the detected worksheet, header, columns, unused fields and financial conventions.
3. Confirm the review and run the deterministic checks.
4. Choose a company/quarter report or the financial-transaction review and generate the draft.
5. Confirm that the preview says **Draft - not approved**, then review exact source values, warning policy, provenance and limitations.
6. Download the deterministic HTML artifact if needed.
7. For the registered sample, refresh and reopen the validated browser-local snapshot.
8. Only when separately authorized and configured, request an AI explanation and confirm that it remains a distinct review-required panel.

For the connected Data workflow:

1. Open `/data` and process either the Rimba monthly sample or the Straits Q1 sample.
2. Open `/reports`; the generated-report workflow and browser-local **Saved reports** library appear first.
3. Confirm **Independent C1 agreement passed** before reviewing the generated draft.
4. The monthly sample produces a Financial Transaction Review; the complete Q1 sample produces a Quarterly Financial Activity Report. Registered fictional samples are saved automatically and can be reopened, downloaded, searched or deleted from this browser.
5. Open **Processing and reconciliation details** at the bottom only when the current pipeline summary or its evidence is needed.
6. Download HTML if required. The optional model button remains disabled unless the separate local explanation boundary is explicitly configured.

## Boundaries

- Uploaded data stays in the current browser session, is not retained in the local report library and cannot use the AI explanation route.
- Only registered synthetic data may be saved locally or sent as minimized structured evidence to the optional model path; no private workbook is sent.
- Existing Data processing is unchanged. Its current Reports summary is preserved as collapsed supporting evidence; the connected draft is fail-closed.
- IndexedDB is a local demonstration convenience, not trusted persistence or approval history.
- The API is local-development and loopback only, accepts only registered synthetic hashes, and uses main's processing gate, shared budget and `withAiCall` Technical log.
- Provider output is untrusted until strict schema and grounding checks pass.
- No external response, production deployment, publication eligibility or accounting correctness is claimed by this guide.

The full synthetic path is covered by ingestion-to-quarterly-report integration tests. Use the focused unit/contract checks, type checking, lint, server-boundary check and production build described in [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md).
