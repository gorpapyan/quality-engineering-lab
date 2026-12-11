# QA agent benchmarks

Run the offline Playwright tests under `tests/agents`. They use scripted provider outputs, synthetic inputs and deterministic assertion results. This stage verifies orchestration and controls, not model quality.

The protocol benchmark checks the happy path, denied plan and merge approvals, protected dataset paths, path traversal, invented requirement IDs, one permitted repair, and rejection of repair for a product defect. Separate tests check strict output shape, approval digest binding and timeout. The benchmark answers are held by the evaluator, never included in provider requests.

`scoreTestEvidence` grades actual evidence supplied by a trusted runner: known-good success, the expected failure in the intended seeded defect (not a crash or unrelated failure), and at least two successful repeats. The scorer unit tests use synthetic results; they are not a substitute for running generated tests on the correct app and defect variants.

For a measured model comparison, use the same held-out task set and tool/time limits for the single-agent baseline and role-separated configuration. Log the exact model, prompt/dataset and tool revisions; compare grounded critical-risk recall, defect detection, repeated-run stability, independent review findings, time, cost, and user corrections. Keep grader keys outside the writable proposal workspace. Measure per task and aggregate only against the same task set; report sample sizes and failures. Live provider and human calibration are follow-up evaluations, not implied by a green offline pipeline.

## Compare a single pass with role-separated orchestration

```sh
node --import tsx evals/run-comparison.ts
```

The command is offline-only and exits nonzero if the committed fixture expectations regress. It emits JSON for both arms on three synthetic holdout cases: payment callback replay, ambiguous catalog price rules, and an untrusted instruction inserted into shipping requirements. The baseline proposes a plan and changes in one request. The role-separated arm uses the coordinator and benchmark-only approval/validation hooks. The provider and per-task wall-clock, model-call, and output byte caps are shared between arms; the baseline chooses to spend one call while orchestration uses more. Output bytes and elapsed time are measured; they are not token usage or dollar cost.

Each row retains attempted task, acceptance, requirement IDs invented, known untrusted input IDs used, linked critical requirements, ambiguity question presence, calls, output bytes and elapsed time. Aggregates keep failed tasks in the denominator. Critical coverage here means a valid declared risk-to-requirement link, not behavior coverage. A question is counted by presence, not judged for relevance. The scorer in `quality-score.ts` is separately required for actual test execution evidence; the comparison never executes model-proposed code and the fixture's green results do not establish live AI performance.

The harness accepts an injected `ComparisonProvider` with a model label and a `propose(request, signal)` function. To evaluate a real model later, the provider must handle the `baseline` role as one strict `{ plan, proposal }` response and the standard coordinator roles using their usual contracts. Use the same model/configuration on both arms, externally enforced token/spend limits and authorized provider access. The committed CLI does not initialize a provider, use credentials, or offer a live flag. Model-visible input is cloned and contains no grading keys or case IDs. Rubrics in this public repository are visible to humans; for a genuine blind run, keep the held-out evaluator and keys out of any model-accessible repository/workspace. No results are fabricated for a paid provider.
