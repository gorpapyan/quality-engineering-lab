# CI reporting and failure signals

CI compares the expected integration test inventory from Playwright discovery with metadata-only summaries from every shard. For a local reproduction, write each shard's JSON reporter output to a separate fresh path, collect the discovery inventory with the same project selection, then run:

```sh
node --import tsx scripts/test-inventory.ts discovery.json inventory.json
node --import tsx scripts/summarize-report.ts shard-1-results.json shard-1-summary.json
node --import tsx scripts/summarize-report.ts shard-2-results.json shard-2-summary.json
node --import tsx scripts/merge-summaries.ts merged.json inventory.json shard-1-summary.json shard-2-summary.json
```

Use artifacts from the same checkout and workflow run. Do not mix summaries from different executions: the merger verifies complete shard coordinates and exact test identities, not cryptographic provenance.

## Reading the evidence

- **First attempt:** counts Playwright statuses at retry index zero. Skipped, missing attempts and an absent status are separate from failure. First-attempt counts describe outcomes, not a success-rate claim with an implicit denominator.
- **Retries:** `retryAttempts` counts all observed rows after index zero; `testsRetried` counts unique tests with at least one subsequent row. `recoveredToPass` counts tests expected to pass with an initial failure/timeout followed by a reported pass, even though the merge gate remains red.
- **Failure signals:** count reported failed, timed-out, interrupted and unreported-status attempts, tests with no attempts, and global reporter errors separately. Failed attempt counts can include expected failures. Status and error counts do not identify a product, framework, or infrastructure root cause.
- **Duration:** Playwright's reported wall duration per shard is separate from the sum of known attempt durations. The attempt sum is not elapsed time: parallel attempts overlap, failed attempts consume time, and unreported durations are excluded and counted. A null sum means there was no observation; zero means a reported zero.
- **Gate:** a complete inventory must match with no failures, flakes, skips, global errors or retries, and every expected test must pass on its first attempt. Valid evidence is written before exit 1 on a failed gate. Invalid, duplicate, unreadable or missing inputs exit 2; no new merged artifact is written. Use a fresh output path to avoid mistaking stale output for new evidence.

Both artifacts are versioned and use strict allowlists. They contain project names, test IDs, enum statuses, attempt counters and measured durations only. Neither script emits error strings, stacks, test titles, raw logs, attachments, request data, or traces. Keep the raw Playwright report local to the job. The summary is an execution record, not a history or baseline comparison.

## Private diagnostics and trace policy

Transport errors classify network failures, non-expected HTTP status, invalid JSON, runtime-contract
mismatch, and response cleanup. They include the runner-generated run ID, request UUID, fixed route
template (or an unclassified marker), method, a bounded numeric status (when available), and the
request's outer shape only (none, object, array or scalar). No payload fields or values, concrete paths,
cookies, headers, keys, schema issue messages or underlying exceptions are included. The synthetic
SUT echoes a well-formed v4 request UUID in the response or generates one itself for direct browser
requests. That UUID correlates one request; it is not authentication or independent proof of provenance.
Classify product vs. test vs. infrastructure only after inspecting independent evidence.

The credential-bearing framework disables Playwright traces, screenshots and video in every
project, including local, staging and evaluation. Raw opt-in is not supported. Inspect sanitized
transport diagnostics, private attempt metadata and screened CI summaries. Business tests annotate
the opaque attempt identity automatically through the custom fixture; failing attempts may attach
a schema-validated status and bounded error count. Native business steps name phases in the private
report without using request data, credentials or concrete IDs. The metadata-only publication
summary deliberately excludes annotations, attachments, step text and exception details. For a synthetic
loopback reproduction only, use Playwright Inspector locally without recording raw evidence.
CI publishes screened metadata for seven days. Raw HTML/JSON reports may contain error
details and session data: do not upload or commit them. Remove local artifacts after triage.

## Flakiness review and quarantine

A retry is diagnostic, not repair. First-attempt failures, retries, skips, missing identities and global
errors remain release-gate failures. Record a known flaky integration test in `config/quarantine.json`
only for triage, with its exact screened project and opaque ID, GitHub owner login, positive repository
issue number, short reason, UTC recorded date and exclusive UTC expiry (maximum 30 days). The exact
inventory merge validates entry identities and expiry; owner and issue assignment are verified by
reviewers, not by this offline checker. Remove the entry after repairing and verifying the test, or
re-review it before expiry. The manifest has **no mechanism to suppress a test or turn a failed gate
green**, including for critical journeys.

For a comparable history series, collect one screened merged summary per workflow run in chronological
order and save the timestamp/commit/run provenance separately. Run locally:

```sh
node --import tsx scripts/reliability-history.ts trend.json older-merged.json newer-merged.json
```

The history validator rederives attempt counters and the gate, rejecting forged or internally
inconsistent evidence. It emits ordered per-run counters, the max reported shard wall duration
(not total workflow duration), and an expected-execution-weighted first-attempt rate. The denominator
includes missing required tests and excludes unexpected successes. Do not combine unrelated suites,
or cherry-pick successful runs. Collection, ordering and provenance remain the operator's
responsibility; the history CLI does not fetch, publish, or retain remote artifacts.
