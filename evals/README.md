# QA agent benchmarks

[Evaluation architecture diagrams](../docs/archify/README.md#evaluation-engineering) show the evidence map, executable evaluation and follow-up human/live safeguards.

The [prompt registry](../agents/prompts/registry.ts) tracks exact instruction digests, revisions, output contract versions and required case IDs. The base-comparison gate rejects silent prompt or binding changes. The case-binding tests use offline scripted fixtures; the separate executable study still runs the real synthetic lab and remains the source of executed assertion evidence.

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

## Execute proposed test designs against the real lab

```sh
npm run eval:execute
```

This offline entry point compares a direct plan proposal with a three-stage analyst/planner/reviewer
proposal on the same three order/payment requirements: idempotent order replay, duplicate payment
notifications and failed payment state. It uses the committed scripted provider for both arms. The
provider supplies a bounded JSON plan; there is no generated TypeScript, shell, file write, network
target selection, control token, or database URL in that schema.

The evaluator independently validates action order, required behavior and assertion semantics before
execution. A trusted Playwright interpreter uses existing typed clients and scoped fixtures to run
the plan against a new real Fastify/PostgreSQL lab. For each accepted task/arm, run one known-good
baseline, two additional known-good repetitions, and one evaluator-selected defect variant. Each
process must emit exactly one trusted test result and a zero-residual-row cleanup audit; only the
specific intended assertion failure earns defect-detection credit. Invalid plans, unexpected
failures, infrastructure errors, missing results, skips and timeouts do not earn credit or disappear
from the denominator.

The runner is Linux/POSIX-oriented and opt-in. It passes only bounded plan data and fixed lab
configuration to a fresh child process, disables traces/screenshots and uses a separate temporary
report per run. It refuses external databases or staging and never invokes arbitrary model-proposed
code. The normal framework/agent suites and integration inventory do not discover the evaluation
project. The separate agent workflow runs this offline comparison with no API key.

This is a deliberately small order/payment DSL, not a general TypeScript test generator or a
security sandbox for untrusted code. A plan that uses a different assertion than the supported
rubric may need human review. These three public tasks and the scripted fixtures exercise the
evaluation pipeline; they are not a secret holdout or proof one model/workflow is better. A real
model comparison needs independently reviewed, unseen tasks, matched budgets, repeated samples,
and human review of rejected alternatives. Model API access and the approved spend/token budget
must be established separately; see the [live protocol](../docs/live-evaluation.md). The default command never calls a live service.

## Offline review-control benchmark

The versioned review fixtures contain small synthetic TypeScript samples with evaluator-owned labels.
An AST-only inspector emits precise review signals without importing, compiling or executing proposal
source. It differentiates false positives from misses, and includes good controls for a literal
contract assertion, composition, and quoted instructions. This is a deliberately narrow regression
corpus: receiver aliases, custom assertions, cross-file mutable state, and the appropriateness of
inheritance require broader review. A matching signal is not a substitute for compiler, lint,
architecture or executed tests. The checked-in labels are public, not blind.

### Human calibration before a model-quality claim

1. Freeze task IDs, source revisions, runner and rubric version before any model call. Use a
   separate unpublished set containing good, defective and genuinely ambiguous controls. Keep
   expected outcomes and reviewer notes outside the provider's workspace and prompts.
2. Have two reviewers label the same samples independently, blinded to provider/arm. Score **oracle
   independence**, **lifecycle isolation**, **abstraction fit** and **test conventions** separately:
   0 = unsafe/incorrect, 1 = uncertain or partially supported, 2 = supported by a cited code location
   or runtime observation. For a missing acceptance criterion, asking a specific question is
   preferable to inventing one. Use a distinct not-applicable value for absent scope.
3. Record each reviewer's label and one evidence location before reconciliation. Report raw
   agreement and disagreement counts per dimension; publish only adjudicated aggregate results.
   Inspect disagreements and false positives/negatives against deterministic and executed evidence.
   Revise the rubric only on calibration samples, then freeze it for a separate holdout.
4. Treat forbidden edits, skipped critical checks or missed controlled defects as hard failures;
   subjective aggregate scores cannot compensate for them. Count rejections, ambiguity/abstention,
   infrastructure errors and timeouts separately without dropping tasks from the denominator.

The live entry point accepts a strictly validated, hash-bound external dataset with all three supported controlled defects; only requirement data reaches the provider. A different file requires new approval. See the [live protocol](../docs/live-evaluation.md). No independent human ratings, live model comparison or genuine blind evaluation have been performed.

## Repeatability and independent review (offline)

```sh
npm run eval:study -- --repeat 2
```

The study repeats both scripted workflows over the same public three-task dataset in two
complete samples. It preserves the task denominator, expected and observed known-good and defect
runs, per-arm fixture calls and runner calls, elapsed observations, per-sample acceptance counts
and population variance of sample pass rates. It records the checked-out Git revision and
requires the same clean working tree before and after the study before reporting a pass. The fixture provider has no external
model calls or model API charges; CI compute and local elapsed time are separate. This checks
repeatability of the harness and real controlled SUT, not model efficacy or a blind comparison.

Use the [versioned offline corpus](../docs/offline-corpus.md) for negative and positive review
controls, and the [blinded reviewer calibration workflow](../docs/calibration.md) for subjective
judgments about oracle independence, justified composition, ownership, isolation and coding
style. No real human calibration dataset or rating has yet been collected. Do not report fixture
ratings as human agreement. The default CI and portfolio evidence remain offline-only.

## Coordinator trace replay

`npm run eval:replay` runs the seven public scripted M3 trace fixtures on a clean checkout.
An independent expected event sequence is compared against the actual coordinator trace with
strict source, prompt, policy, schema, runner and rubric identities. Only opaque run IDs and
elapsed timing are normalized. See [trace replay](../docs/agent-trace-replay.md) for details
and scope limits. This is an offline protocol-integrity check, not live model quality.
