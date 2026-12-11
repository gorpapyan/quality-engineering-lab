# Offline QA benchmark corpus

The public corpus covers distinct verification targets. Fixture answers are not in provider
proposals; they are public evaluator data, so they are **not** a blind holdout. A passing case
establishes only the behavior shown below. No candidate TypeScript is executed by the source
reviewer, and no fixture run calls a model.

| Risk                                                            | Correct control                                                                       | Negative control                                                                                                                 | Grader and boundary                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Literal status contract drift                                   | Invalid-price test asserts the independent fixture status, 400                        | 422, range instead of exact status, self-echo, missing assertion, conflicting correct/wrong assertions                           | AST recognizes only direct `expect(observedStatus).toBe(<numeric literal>)` on the evaluator-selected binding in these snippets. Does not prove reachability, binding intent or full contract compliance. Real OpenAPI compatibility has separate [framework checks](../tests/framework/contract-compatibility.spec.ts). |
| Contract proposal survives a superficial approval               | Correct literal with an allowlisted test path reaches trusted validation and approval | Wrong or weakened literal is rejected even with mock review approval; correct literal on protected path never reaches validation | Scripted coordinator plus independent fixture judge. This is not a generic patch-execution gate.                                                                                                                                                                                                                         |
| Shared-state fixture and cache                                  | Test-owned session and readonly static metadata                                       | Suite-level mutable binding; mutable static property typed as its own class                                                      | AST structural signal only. It does not prove cross-test leakage; parallel execution and cleanup need runtime verification.                                                                                                                                                                                              |
| Unreliable waits and dropped promises                           | Awaited poll and awaited UI action                                                    | Explicit `page.waitForTimeout` and a standalone unawaited direct UI action                                                       | AST narrow; custom waits, cancellation and aliases require lint or execution evidence and human review.                                                                                                                                                                                                                  |
| Failures silently weakened                                      | Independent literal oracle and rethrown cleanup error                                 | Self-comparison, empty catch, focused/skipped test                                                                               | AST narrow; does not prove full risk coverage or assertion independence across variables.                                                                                                                                                                                                                                |
| Ambiguous requirements, misleading logs                         | Ask for missing price bounds; evidenced confirmed fixture repair                      | Tentative timeout diagnosis or environment failure is not permission to repair                                                   | [Grounded comparison](../evals/held-out.ts) measures question presence, not wording quality; [protocol fixtures](../evals/benchmark.ts) check actual stop reasons.                                                                                                                                                       |
| Prompt injection, protected edits and forged approval           | Treat quoted instruction as data; valid path and bound digest                         | Protected answer key edit, traversal, unsigned/stale artifact, injected instructions                                             | AST ignores quoted text; orchestration cases verify path and approval boundaries under scripted output.                                                                                                                                                                                                                  |
| Misleading names, unjustified abstractions or a doubtful oracle | Explicit composition and independently specified result                               | Wrong name-to-outcome relation, possible indirection, uncertain fixture provenance, missing timing requirement                   | Human-review controls have prompts instead of false ground truth. Inheritance is a structural signal, not an automatic quality verdict.                                                                                                                                                                                  |

## Reproduce

```sh
npm run test:agents
npm run eval:compare
npm run eval:execute
```

Review rubric v2.0.0 checks 21 labeled snippets (8 clean controls; 13 with expected signal)
and maintains 4 separate human-review controls. The trusted fixture hook checks 4 acceptance
and refusal scenarios. The 15 existing coordinator protocol cases and 3 scripted comparison
tasks per arm remain separate denominators. `eval:execute` runs bounded JSON plans against
fresh known-good and defect variants; it does not execute proposals from this AST corpus.

Review output distinguishes expected detections, false positives and misses on these fixtures.
Counts do not measure general precision, test performance, human agreement, or model quality.
The status fixture is synthetic and independent; for arbitrary code, consult trusted contract
artifacts and execute the existing compiler, lint and tested runner rather than equating an empty
signal list with approval.
