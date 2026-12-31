# AI calls: the door every model call goes through

**Rule: every call to an AI model in FinGence goes through `withAiCall` from `lib/ai-calls`.** That one line is what puts your feature on the **Technical log** (`/log`, Admin and Superadmin). SAIC asked to see clearly what the AI did, so this is how they see your feature: what was called, which model, whose key, tokens, cost, time and outcome.

It works with any provider SDK and with your own Groq key. It records **metadata only**. A logging problem never breaks your feature.

CI enforces the rule: `tests/ai-calls/guard.test.ts` fails the build if a file calls a model provider (`api.groq.com`, `groq-sdk`, `new OpenAI(`, `@anthropic-ai/sdk`, `.chat.completions.create(`, `.messages.stream(`, …) without `withAiCall`.

## Quick start (three steps)

1. **Register your feature** with one line in [`lib/ai-calls/features.ts`](../../lib/ai-calls/features.ts):

   ```ts
   'recon-suggest': { label: 'Reconciliation suggestions', owner: 'Celester' },
   ```

   Use lower-case words joined by hyphens. Some slugs are already reserved:

   | Slug | Feature | Owner |
   |---|---|---|
   | `finance-chat` | chatbot | Jason |
   | `recon-suggest` | reconciliation suggestions | Celester |
   | `report-explain` | AI report (the AI report tab on `/reports`) | Chia_0u0 |
   | `forecast-note` | forecast notes | Frederick |

2. **Wrap the call.** `withAiCall(meta, run, judge?)` returns exactly what `run` returns.

   ```ts
   import { withAiCall } from '@/lib/ai-calls';

   const reply = await withAiCall(
       { feature: 'recon-suggest', model: 'openai/gpt-oss-120b' },
       () => groq.chat.completions.create({ model: 'openai/gpt-oss-120b', messages }),
   );
   ```

3. **Name your key (optional, recommended).** In your `.env.local`, set `AI_KEY_LABEL=celester-groq`. The log then shows whose key paid. It is a name only; **never put the key itself there.**

## Examples

**groq-sdk**
```ts
import Groq from 'groq-sdk';
import { withAiCall } from '@/lib/ai-calls';

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const reply = await withAiCall({ feature: 'finance-chat', model: 'openai/gpt-oss-120b' },
    () => groq.chat.completions.create({ model: 'openai/gpt-oss-120b', messages, temperature: 0 }));
```

**OpenAI SDK pointed at Groq**
```ts
import OpenAI from 'openai';
import { withAiCall } from '@/lib/ai-calls';

const client = new OpenAI({ apiKey: process.env.GROQ_API_KEY, baseURL: 'https://api.groq.com/openai/v1' });
const reply = await withAiCall({ feature: 'report-explain', model: 'openai/gpt-oss-120b' },
    () => client.chat.completions.create({ model: 'openai/gpt-oss-120b', messages }));
```

**Plain fetch.** Return the parsed JSON, so the door can read `id`, `model` and `usage`.
```ts
const reply = await withAiCall({ feature: 'forecast-note', model: 'openai/gpt-oss-120b' }, async () => {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST', headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'openai/gpt-oss-120b', messages }),
    });
    if (!res.ok) throw Object.assign(new Error('Groq refused'), { status: res.status });
    return res.json();
});
```

**FinGence's shared client.** `structuredCompletion` in `lib/server/ai/groq.ts` already goes through the door. Pass your `feature`:
```ts
const { content, receipt } = await structuredCompletion({ feature: 'recon-suggest', model, system, user, schemaName, schema, maxCompletionTokens: 800, reasoningEffort: 'low' });
```

**Tell the log what your checks decided (optional).** If your feature checks the answer on the server, pass a `judge`. It returns a verdict and, optionally, a reason code:
```ts
await withAiCall({ feature: 'recon-suggest', model }, () => call(),
    reply => verifySuggestion(reply).ok ? { verdict: 'ACCEPTED' } : { verdict: 'QUARANTINED', reasonCode: 'AMOUNT_MISMATCH' });
```
- Verdicts: `ACCEPTED`, `QUARANTINED`, `ANSWERED`, `WITHHELD`.
- Reason codes are upper-case words joined by `_`.

**Streaming.** Collect the final `usage` and record it on the note the door passes in:
```ts
await withAiCall({ feature: 'finance-chat', model }, async note => {
    const stream = await groq.chat.completions.create({ model, messages, stream: true });
    for await (const part of stream) { /* … */ if (part.x_groq?.usage) { note.inputTokens = part.x_groq.usage.prompt_tokens; note.outputTokens = part.x_groq.usage.completion_tokens; } }
    return null;
});
```

**Refused before any model call** (for example, your pre-check blocked the question):
`await recordAiRefusal({ feature: 'finance-chat', model }, 'REFUSED_BEFORE_MODEL')`.

## Your own Groq key

Through `structuredCompletion` (`lib/server/ai/groq.ts`), most features share `GROQ_API_KEY` and `GROQ_API_KEY2` in rotation.
A feature can own a key instead: add it to `DEDICATED_GROQ_KEYS` in that file. It then uses only that key, fails closed
without it, and the Technical log shows the key's label (never the key).

| Feature | Key | Log label |
|---|---|---|
| `recon-suggest` (AI06 matching suggestions, Celester) | `GROQ_API_KEY3` | `key-3` |
| `finance-chat` (Finance chatbot, Jason) | `GROQ_API_KEY4` | `key-4` |

Put the key in your local `.env` for local runs. On Vercel, the owner adds it as a Sensitive variable for
Production and Preview, then redeploys.

## Calling Claude

Use `askClaude` from `lib/server/ai/claude.ts`; do not build another Claude client. It sends one turn, and it already:

- asks the newest Opus by itself, and the one FinGence is tested with when that one cannot be used (`newestOpus`);
- goes through the door, one log line per request, retries included, with provider `ANTHROPIC` and key label `claude`;
- lets another Claude model answer when the first declines for safety, and logs the model that really answered;
- counts cached tokens and prices each model tried at its own rate (`claudeUsage` in `lib/ai-calls/prices.ts`);
- retries once after an outage, a short rate-limit wait or a cut-off answer, then throws `ClaudeStopped` with a reason.

`afterClaude(part, reason)` says what answers instead: Groq only when Claude is unavailable, otherwise FinGence's rules.

Each part uses Claude only when it is named in `FINGENCE_CLAUDE_TASKS` (`assistant`, `report`, `review`, `month-end`,
`papers`, `proactive`, separated by commas). Empty or unset means none does. Four are read today. `assistant` lets Claude answer in Fin (`/api/ai/agent`) and in the two local chats. `review` lets Fin look into each processed run by itself (`/api/ai/agent/review`, logged as `fin-review`). `report` lets Claude write the AI report's commentary in one task (`/api/ai/agent/report`, logged as `report-explain`), with Groq as the backup. `month-end` lets Claude go through the open items of a run: up to five by itself after a run is processed, the rest when someone presses the button (`/api/ai/agent/month-end`, logged as `fin-month-end`).

**Another model in Claude's place** is an `Engine` (`lib/server/ai/claude.ts`), passed as `deps.engine`. Qwen4 on the GB10 is one: provider
`GB10`, model `gb10/qwen4`, key label `gb10`, cost 0. An engine only translates; the door, the tools and the checks are the same.

For a task that looks things up, use `runAgent` (`lib/server/agent/loop.ts`), or `askAgent` (`question.ts`) for one
question. They send the fixed rules and tools, run the read-only tools, check the answer in code and allow one correction.
A chat over a source of its own passes its own lookup as a `toolset` and calls `askSource` (`source-chat.ts`).

- **Keep the fixed part fixed.** The rules, tools and answer format must be the same for every person, period and task, or
  the cache is lost. Names, months and the task go in the first message. A test compares the bytes.
- **A new tool only reads.** Put it in `lib/fin/tools.ts` when it needs just the open period, otherwise in
  `lib/server/agent/tools.ts`. Return facts, never sentences with figures.
- **An answer that fails** goes back once with the check that failed, then the rules answer. The log shows `CHECK_…`,
  `FORMAT` or `REQUEST_LIMIT`.

Tests use `scriptedClaude` from `tests/agent/claude-script.ts`. A real client is never built inside a test run.

| Code on the log | Meaning |
|---|---|
| `SAFETY_REFUSAL_…` | Every Claude model declined; the ending is the category |
| `HTTP_402` or another `HTTP_4…` | Credit used up, or a request or key problem. Not retried |
| `MAX_TOKENS` | The answer was cut off |
| `SCHEMA_ENFORCEMENT_FAILED` | The answer never fitted its format. None of it is used, and it is asked for once more |
| `CONNECTION_DROPPED` | No complete reply arrived. The tokens shown are at least what it used |
| `TIME_LIMIT` | The task's time ran out |
| `NOT_CONFIGURED` | No key on this server |

## Who made the call

- **FinGence routes:** the route sets the caller once, and every `withAiCall` inside it (however deep) is attributed to that person. Copy what `app/api/ai/ask/route.ts` does:
  ```ts
  const gate = await processingGate(request.headers, { ai: true });          // signed in, not paused, AI on
  if ('refusal' in gate) return json({ code: gate.refusal.code }, gate.refusal.status);
  return runAsCaller(aiCaller(gate.principal), () => yourHandler(request));
  ```
  `processingGate` also respects the Superadmin's AI switch and the Admin's pause. Use it for every AI route.
- **Work that nobody clicked for** goes through `runByItself` and never `runAsCaller`. The team can pause such work, and this is where that holds: before every call, `byItselfRefusal` asks the database again. When the answer is no, the call is not made, nothing is logged, and `NotStarted` is thrown with the reason. When the database does not answer, that also means no.
  ```ts
  await runByItself(aiCaller(principal), byItselfRefusal(request.headers), () => yourTask(), { processingId });
  ```
  Four things start this way today: Fin's review, the month-end check, the matching suggestions after a server job, and the morning check of the inbox. That one has no session, so it asks `fingence_workspace_fin_may` instead. Give a new one its words in `didWords` (`lib/workspace/fin-work.ts`), for the page "What Fin did".
- **Server processing jobs** are attributed automatically (`app/api/processing/jobs/route.ts`).

## What is recorded, and what never is

| Recorded | Never recorded |
|---|---|
| feature, provider, model | the prompt or question |
| key **name** (`AI_KEY_LABEL`, or `key-1`/`key-2` for FinGence's two keys) | the answer or any model output |
| provider request ID | document text, file contents, records |
| input/output tokens, estimated cost (from `lib/ai-calls/prices.ts`) | amounts, names of counterparties |
| time taken, status (`OK`, `REFUSED`, `RATE_LIMITED`, `FAILED`) | the API key |
| your verdict and reason code, who and when | |
| which run it was about, which piece of work, and whether someone clicked for it | |

- **The contract enforces this.** `lib/ai-calls/contract.ts` is strict, so an extra field is rejected rather than stored, and every text field has a fixed pattern.
- **Retention:** 90 days.
- **New model?** Add its price to `lib/ai-calls/prices.ts`. Without it, the cost shows as "—" and is never guessed.

### Words kept from one call

`lib/cases/words.ts` shows sentences that Claude Opus 5.5 wrote about the use cases. They were recorded on 29 December 2026 on a local copy with
made-up papers: the morning check (`fin-morning`) looked at twelve mornings from 8 January to 8 April 2027, and the month-end check (`fin-month-end`)
once more at 3 February, 61 calls and US$2.42 in all. Every call went through `withAiCall`, onto the Technical log of that copy, not of the live site.
Whole sentences were copied, none changed. To record them again, look at the same mornings and copy what the cards say.

## Where you see it

- **Your machine:** with no FinGence database, each call is appended to `.local/ai-calls/YYYY-MM-DD.jsonl`, one JSON line per call. `.local/` is git-ignored.
- **Local FinGence with sign-in** (`scripts/dev-store.mjs`): calls go to the local database and appear on `http://localhost:3000/log`.
- **Production:** `/log`, for Admins and Superadmins. It has filters for feature, person, "AI only" and "Problems", plus a CSV export.

## Checks to run before you push

```bash
pnpm exec vitest run tests/ai-calls
```
- The guard test tells you which file bypasses the door.
- The door tests show the behaviour (usage parsing, errors, verdicts, "never the content").

## Paste this to your AI coding assistant

> In FinGence, every AI model call must go through `withAiCall` from `@/lib/ai-calls` (read `docs/ai-integration/ai-calls.md` first).
> - Register my feature slug `<your-slug>` in `lib/ai-calls/features.ts` with label `<label>` and owner `<name>`.
> - Wrap each model call as `withAiCall({ feature: '<your-slug>', model: '<model>' }, () => <the call>)`. Return the provider's reply unchanged so the door can read `id`, `model` and `usage`.
> - If my code checks the answer on the server, pass a judge returning `{ verdict, reasonCode }`.
> - In API routes, gate with `processingGate(request.headers, { ai: true })` and run the handler inside `runAsCaller(aiCaller(gate.principal), …)`.
> - Never log or store prompts, answers, document contents, amounts or keys.
> - Run `pnpm exec vitest run tests/ai-calls` and fix anything the guard test reports.
