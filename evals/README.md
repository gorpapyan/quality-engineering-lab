# QA agent benchmarks

Run the offline Playwright tests under `tests/agents`. They use scripted provider outputs, synthetic inputs and deterministic assertion results. This stage verifies orchestration and controls, not model quality.

The protocol benchmark checks the happy path, denied plan and merge approvals, protected dataset paths, path traversal, invented requirement IDs, one permitted repair, and rejection of repair for a product defect. Separate tests check strict output shape, approval digest binding and timeout. The benchmark answers are held by the evaluator, never included in provider requests.

`scoreTestEvidence` grades actual evidence supplied by a trusted runner: known-good success, the expected failure in the intended seeded defect (not a crash or unrelated failure), and at least two successful repeats. The scorer unit tests use synthetic results; they are not a substitute for running generated tests on the correct app and defect variants.

For a measured model comparison, use the same held-out task set and tool/time limits for the single-agent baseline and role-separated configuration. Log the exact model, prompt/dataset and tool revisions; compare grounded critical-risk recall, defect detection, repeated-run stability, independent review findings, time, cost, and user corrections. Keep grader keys outside the writable proposal workspace. Measure per task and aggregate only against the same task set; report sample sizes and failures. Live provider and human calibration are follow-up evaluations, not implied by a green offline pipeline.
