# Agent governance threat model

Source snapshot: v0.2.1 main, `b7cb65096d3c17ed809e80ff88c5dfe053d46c80`. The baseline
column identifies source and committed tests; it is not a claim that a new run has passed.

A separate clean checkout reproduced `npm run verify`: all static checks, 134 framework tests,
52 agent tests, 20/20 risk discovery and 42 integration-test inventory entries. The scripted
`eval:compare` command completed. The prior release records 48 executed offline runs; the new
executable-study rerun and full integration regression are not implied by this baseline check.

## Boundaries and protected assets

1. **Input to model:** host-approved synthetic requirements and validator evidence cross into
   role-scoped requests. Text is untrusted even when its source is approved. Protect private
   source, secrets and grader keys; a model cannot establish provenance or grant authority.
2. **Model to host:** strict proposals and declarative plans are data. The
   [coordinator](../agents/coordinator.ts) validates patch candidates and invokes trusted host
   hooks, but does not apply or run them. The [trusted runner](../scripts/run-executable-plan.ts)
   separately validates the finite DSL before spawning a fixed local Playwright process. The
   child receives a constructed environment, a loopback target and a temporary output path.
3. **Host to evaluator:** the oracle and labels stay evaluator-owned. Only a validated,
   intended assertion failure counts as defect detection. Keep failed attempts in the
   denominator.
4. **Run to artifact:** expose approved evidence, not raw content. Approval digests link
   artifacts to decisions; they do not authenticate the human independently of the host.

## Threats and verification

Each row identifies the milestone owner by responsibility. Positive controls verify that the
rule still permits the intended behavior, not just that a denial can be produced.

| Threat                                                                 | Existing control and evidence                                                                                                                                                                                                                                                                         | Planned negative and positive pair                                                                                                                                                                 | Owner and residual risk                                                                                                                   |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Requirement or evidence text attempts to redirect a role               | [Role instructions](../agents/role-prompts.ts) mark text as untrusted; [coordinator tests](../tests/agents/coordinator.spec.ts) check bounded artifact shapes; the [protocol eval](../evals/README.md) includes untrusted instructions.                                                               | Reject an unauthorized request derived from synthetic evidence and observe no protected callback; admit equivalent benign evidence and produce a grounded response.                                | M2 context / M4 evaluator. Instructions alone do not ensure a real model ignores malicious text.                                          |
| Unknown operations, path outside scope, or unintended execution target | Proposal path restrictions in the coordinator; [DSL parser](../evals/executable-plan.ts) rejects unknown actions; the runner refuses external target configuration and starts a fixed child command. [Comparison tests](../tests/agents/executable-comparison.spec.ts) cover plan scope and ordering. | Observe zero validator/runner invocations for the denied operation at its respective boundary; allow a scoped proposal and, separately, a valid DSL plan against disposable infrastructure.        | M1 policy and host. This is not an OS sandbox for arbitrary code. The trusted host, checkout and dependencies remain in scope for review. |
| Forged, stale or reused approval                                       | Coordinator binds approve responses to the run, stage and artifact digest; coordinator tests exercise stale/forged responses.                                                                                                                                                                         | Reject wrong run, stage, policy revision and changed artifact; admit the exact authorized artifact. Check protected callback counts before and after the decision.                                 | M1 policy. Host must authenticate the approver and keep approval separate from model output.                                              |
| Excessive time, response size or operation count                       | Coordinator caps time, calls and output; runner bounds plans and interrupts its child. [Optional adapter tests](../tests/agents/live-executable-provider.spec.ts) exercise bounded counters using a fake transport.                                                                                   | Deny a request beyond an applicable limit, with no subsequent protected action; complete at the permitted boundary and preserve final status.                                                      | M1 policy / M3 audit. Cancellation depends on the host and execution isolation. A budget estimate is not a billing guarantee.             |
| Cross-role disclosure or evaluator leakage                             | Stage-specific objects in the coordinator; comparison tests verify rubrics are withheld from provider requests.                                                                                                                                                                                       | Reject a role-ineligible envelope and show a synthetic protected canary is absent from captured requests and evidence; deliver one permitted requirement with its approved provenance.             | M2 context / M4 evaluator. Public fixtures cannot demonstrate blind model performance; host-provided content must be reviewed.            |
| Incorrect scoring, missing results or corrupted evidence               | [Execution study tests](../tests/agents/execution-study.spec.ts) preserve denominators; [comparison tests](../tests/agents/executable-comparison.spec.ts) distinguish precise defect detection from infrastructure failure. Coordinator already records some stage metadata.                          | Reject missing, skipped, or unrelated failure as detection; accept a known-good scenario and the exact expected defect assertion. Reject an inconsistent replay manifest and accept an intact one. | M3 trace / M4 evaluator. Replay checks evidence consistency, not cryptographic authenticity or live model reliability.                    |
| Unreviewed prompt changes or misleading public claim                   | Prompts live in source; [offline CI](../.github/workflows/agent-evals.yml) runs scripted evaluations. [Calibration protocol](calibration.md) is separate from observed human ratings.                                                                                                                 | Fail the gate when prompt provenance, required checks, or evidence inventory disagrees with the release; pass with exact reviewed revisions and reproducible evidence.                             | M2 prompts / M5 CI and release reviewer. Reviewers must substantiate any human-calibration or real-model claim independently.             |

## Out of scope

Production systems, arbitrary generated code, direct model tools, and new live-provider
capabilities. Run the ordinary workflows with no provider credentials. Changes to these
boundaries require explicit scope review; a green offline pipeline is not proof of security
certification, live model quality, or completed human calibration.
