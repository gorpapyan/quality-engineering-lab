# Opt-in executable-plan model evaluation

The default benchmark and CI remain offline. `liveExecutableProvider` is a library adapter with injected transport. Its tests use only fake transport. The separate live command below requires explicit approval and a scoped credential; CI never invokes it. There is no automatic credential retrieval, token purchase, or live result. The adapter does not execute or write plans. Any separate execution benchmark must still use the deterministic, isolated synthetic runner.

Before using a real model, get explicit human approval for the dataset, provider/project, exact model identifier and all limits. The host supplies a narrowly scoped authenticated transport separately and must honor the fixed OpenAI origin, abort signals, no redirects, and no retries. The adapter neither retrieves nor accepts a credential. Keep private data and grader answers outside prompt data and outside the model's accessible workspace. Use a dedicated provider project and independently configure a financial limit if required; the token budget below is not a dollar limit.

## Required limits for one comparison

Pass the approved limits and transport to `liveExecutableProvider({ approval, fetch })`. The approval object must include `approved: true`, `model`, and all of these fields:

| Field                                           | Boundary                                                                                                                                                              |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maxHttpCalls`                                  | Total dispatched HTTP requests, counting token preflight and generation separately.                                                                                   |
| `maxRequestBytes`                               | Aggregate UTF-8 request bodies, including the preflight copy.                                                                                                         |
| `maxResponseBytes`                              | Aggregate response body bytes read before decode. Over-limit chunks are rejected without buffering them into the payload; a transport chunk can already have arrived. |
| `maxArtifactBytes`                              | Aggregate candidate JSON text bytes before parsing role-specific output.                                                                                              |
| `maxInputTokens`                                | Aggregate generation input tokens admitted by the provider's preflight.                                                                                               |
| `maxOutputTokens`, `maxOutputTokensPerProposal` | Aggregate and per-proposal generator allowance, including reasoning and formatting tokens.                                                                            |
| `proposalTimeoutMs`, `totalTimeMs`              | Combined preflight/generation wait per proposal, and global time window from provider creation.                                                                       |

The adapter counts the scoped prompt with the [Responses input-token endpoint](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count), then admits generation only when the counted input and full requested output allowance fit the remaining run budget. It sets [`max_output_tokens`](https://developers.openai.com/api/reference/resources/responses/methods/create). It never refunds reserved tokens after a cancelled, incomplete, or unverified response. Valid usage must match the preflight input and stay below the requested output cap; mismatch stops further requests. This depends on the provider honoring the documented endpoints and approved model matching the reported model. Token preflight is itself transmission to the service and counts against the call and byte budgets, even if generation is denied.

The role input shape is validated and not augmented with rubric data. Responses must match the role contract and contain one complete JSON object with no tool outputs. Refusals, malformed JSON, timeouts, missing usage on completed responses, HTTP and transport errors return fixed error codes without content.

## Measuring fairly

Create a fresh approved adapter for each full comparison run. Both arms use the same model and the same adapter-wide budgets, and the benchmark applies its own per-arm call, byte and time limits. One completed pass over the current three-case dataset requires up to 12 proposals (24 HTTP requests). Provision both arms before measurement; if a global budget or deadline is exhausted, report the affected arms/cases and treat the run as incomplete rather than comparing partial scores as equivalent. Rotate run order in experimental variants if assessing order effects.

Record exact model, repository and dataset revisions, limits, per-arm attempt counts and elapsed times, and the adapter's aggregate `usage()` counters. Those counters separate reservations from verified usage; they do not attribute token usage to individual arms. Report sample sizes, known-good pass and stability, precise seeded-defect detection, omitted and refused candidates, and repeat-run variation. Report spend only if verified independently from provider billing or a separately documented pricing calculation. Do not include prompts, credentials, refusals, or raw responses in shared evidence.

## Explicit local command

Only after approving the dataset, exact model and financial/token limits, save an approved JSON
budget (the fields above plus `approved: true`), and supply a scoped API key via the local
environment. Do not put the key in the budget, command line, repository, or chat.

```sh
npm run eval:live -- --confirm-live --budget /path/to/approved-budget.json
```

The command checks the explicit flags, requires a local budget file and key, sends requests only
to the two fixed provider endpoints, and runs candidate plans in the credential-free lab child
process. The output contains structured benchmark results and aggregate provider usage only.
It can incur real provider charges; neither file flags nor token estimates by themselves enforce a
monetary cap. No live invocation was made during implementation or CI. A missing or malformed
approval, missing key, refusal, budget exhaustion or failed test must not be reported as a live pass.
