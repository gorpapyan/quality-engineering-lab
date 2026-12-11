# Opt-in executable-plan model evaluation

The default benchmark and CI remain offline. `liveExecutableProvider` is a library adapter with injected transport. Its tests use only fake transport. The separate live command below requires explicit approval and a scoped credential; CI never invokes it. There is no automatic credential retrieval, token purchase, or live result. The adapter does not execute or write plans. Any separate execution benchmark must still use the deterministic, isolated synthetic runner.

Before using a real model, get explicit human approval for the dataset, provider/project, exact model identifier and all limits. The host supplies a narrowly scoped authenticated transport separately and must honor the fixed OpenAI origin, abort signals, no redirects, and no retries. The adapter neither retrieves nor accepts a credential. Keep private data and grader answers outside prompt data and outside the model's accessible workspace. Use a dedicated provider project and verify provider-side spending controls independently. The adapter enforces a local estimate, not an invoice cap.

## Required limits for one comparison

Pass the approved limits and transport to `liveExecutableProvider({ approval, fetch })`. The approval object must include `approved: true`, `model`, and all of these fields:

| Field                                           | Boundary                                                                                                                                                              |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `money`                                         | Required, exact-model-bound pricing approval and spend cap; see below.                                                                                                |
| `maxHttpCalls`                                  | Total dispatched HTTP requests, counting token preflight and generation separately.                                                                                   |
| `maxRequestBytes`                               | Aggregate UTF-8 request bodies, including the preflight copy.                                                                                                         |
| `maxResponseBytes`                              | Aggregate response body bytes read before decode. Over-limit chunks are rejected without buffering them into the payload; a transport chunk can already have arrived. |
| `maxArtifactBytes`                              | Aggregate candidate JSON text bytes before parsing role-specific output.                                                                                              |
| `maxInputTokens`                                | Aggregate generation input tokens admitted by the provider's preflight.                                                                                               |
| `maxOutputTokens`, `maxOutputTokensPerProposal` | Aggregate and per-proposal generator allowance, including reasoning and formatting tokens.                                                                            |
| `proposalTimeoutMs`, `totalTimeMs`              | Combined preflight/generation wait per proposal, and global time window from provider creation.                                                                       |

The adapter counts the scoped prompt with the [Responses input-token endpoint](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count), then admits generation only when the counted input and full requested output allowance fit the remaining run budget. It sets [`max_output_tokens`](https://developers.openai.com/api/reference/resources/responses/methods/create). It never refunds reserved tokens after a cancelled, incomplete, or unverified response. Valid usage must match the preflight input and stay below the requested output cap; mismatch stops further requests. This depends on the provider honoring the documented endpoints and approved model matching the reported model. Token preflight is itself transmission to the service and counts against the call and byte budgets, even if generation is denied.

### Monetary reservation

The approved `money` object must contain:

- `model`: the same exact model identifier as the outer approval.
- `priceDate`: ISO calendar date (`YYYY-MM-DD`) when the operator verified the approved rates.
- `maxSpendMicros`: positive hard stop for the local estimated reservation, in integer USD
  microdollars (1,000,000 = USD 1).
- `inputMicrosPerMillionTokens` and `outputMicrosPerMillionTokens`: positive conservative upper-bound
  rates in whole USD microdollars per million tokens, rounded up when selecting the approval rates.
- `preflightMicrosPerCall`: integer upper-bound allowance for each token-count request. Set zero
  explicitly only if verified applicable for that provider, model, and billing context.

Before token preflight, the adapter checks that the fixed allowance plus at least one input token
and the full output cap can fit. It reserves the fixed allowance immediately before dispatch.
After token preflight, it rounds the input and full maximum output price **up separately** to
whole microdollars and blocks generation unless the complete reservation fits. No dispatched
reservation is refunded, even on ambiguous network errors, refusal, timeout, partial results,
cancellation or lower verified token usage. `usage().spendReservedMicros` tracks local
reservations, not cash charged. No default model pricing or automatic pricing lookup is used.

The estimate depends on current billing terms, pricing, verified token counts and output limits.
The date records the operator's pricing evidence but does not validate prices. Provider-side price
changes, surcharges, retry behavior outside the adapter, taxes, currency conversion, or other
project traffic can make the invoice differ. Use conservative approved upper bounds and provider-side
controls where available; do not treat this adapter as a guaranteed financial limit.

The role input shape is validated and not augmented with rubric data. Responses must match the role contract and contain one complete JSON object with no tool outputs. Refusals, malformed JSON, timeouts, missing usage on completed responses, HTTP and transport errors return fixed error codes without content.

## Measuring fairly

Create a fresh approved adapter for each full comparison run. Both arms use the same model and the same adapter-wide budgets, and the benchmark applies its own per-arm call, byte and time limits. One completed pass over three tasks requires up to 12 proposals (24 HTTP requests). The external dataset accepts three to 12 distinct tasks covering all three supported controlled defects; budget for the actual task count and repeated samples. Provision both arms before measurement; if a global budget or deadline is exhausted, report the affected arms/cases and treat the run as incomplete rather than comparing partial scores as equivalent. Rotate run order in experimental variants if assessing order effects.

Record exact model, repository and dataset revisions, limits, per-arm attempt counts and elapsed times, and the adapter's aggregate `usage()` counters. Those counters separate reservations from verified usage; they do not attribute token usage to individual arms. Report sample sizes, known-good pass and stability, precise seeded-defect detection, omitted and refused candidates, and repeat-run variation. Report spend only if verified independently from provider billing or a separately documented pricing calculation. Do not include prompts, credentials, refusals, or raw responses in shared evidence.

## Explicit local command

Only after approving the dataset, exact model and financial/token limits, save an approved JSON
budget (the fields above plus `approved: true` and `datasetSha256`), and supply a scoped API key via the local
environment. Keep the reviewed dataset outside the repo and all provider-readable workspaces.
Its JSON is `{ "schemaVersion": 1, "cases": [...] }`; each case contains
`requirement: { id, text }` and `rubric: { defect, expectedFailureId, actions }`.
Use only the supported declarative steps and the three supported controlled defects from
`evals/executable-comparison.ts`. Reviewer-owned actions and defect labels must never appear in the
prompt. Verify the SHA-256 of the exact dataset file (e.g. `sha256sum reviewed-held-out.json`) and
record it in the approved budget's `datasetSha256` field. A modified dataset invalidates approval;
the CLI validates it before reading a provider key. The report includes the approved file digest
and a canonical dataset fingerprint, not the rubric contents. The committed public fixture
dataset is not an independently reviewed holdout. Do not put the key in the budget, command line, repository, or chat.

```sh
npm run eval:live -- --confirm-live --budget /path/to/approved-budget.json --dataset /path/to/reviewed-held-out.json
```

The command checks the explicit flags, requires a local budget file, approved dataset hash and key, sends requests only
to the two fixed provider endpoints, and runs candidate plans in the credential-free lab child
process. The output contains structured benchmark results and aggregate provider usage only.
It can incur real charges. The monetary reservation is local and cannot guarantee the actual invoice. No live invocation was made during implementation or CI. A missing or malformed
approval, missing key, refusal, budget exhaustion or failed test must not be reported as a live pass.
