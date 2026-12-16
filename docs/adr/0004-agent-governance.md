# ADR 0004: Govern proposals at the execution boundary

Status: proposed for v0.3.0. Extends [ADR 0003](0003-ai-boundaries.md).

## Context

The coordinator accepts structured model output and returns a reviewable proposal, not a
commit. The separate executable evaluation accepts only a finite order/payment plan and runs
it in a disposable synthetic lab. These are distinct entry points with distinct permissions;
an accepted patch proposal is not an executable plan.

## Decision

- Keep orchestration responsible for transitions. Extract pure policy decisions and apply
  them where each protected operation is invoked, not just where output is first parsed.
- Give model roles no direct tools. The host owns context admission, authorization, approval,
  credentials, execution and evidence collection. The evaluator owns grading keys and oracles.
- Bind decisions to the exact artifact, stage, run and policy revision. Preserve the
  public coordinator API where possible; do not interpret its output as a command.
- Record bounded, schema-validated decision metadata. Replay scripted fixtures offline
  and keep raw inputs, provider responses and grading keys out of public evidence.
- Treat the checked-in prompts as versioned contracts. Couple changes to the relevant
  evals instead of relying on instruction text as an enforceable control.

## Alternatives and consequences

Adding a generic tool registry would create permissions the lab does not need. Reliance on
prompts alone cannot enforce authorization. Duplicating checks in unrelated implementations
can cause drift; use shared pure policy where semantics match, with independent tests at
each entry point. More explicit contracts and audit events add maintenance work, so keep
them small and require a concrete failure case for each new control.

No live calls, arbitrary generated code execution, remote lab targets, or autonomous merge
are added by this decision. Any future expansion needs a separate review. See the
[threat model](../agent-threat-model.md) for evidence, test expectations and residual risks.
