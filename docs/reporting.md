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
