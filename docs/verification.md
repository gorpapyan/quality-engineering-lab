# Verification evidence

## Verified mainline snapshot (PR #30)

Main commit [`60cce8e`](https://github.com/gorpapyan/quality-engineering-lab/commit/60cce8e3696eb7d1f51273d90ceb2662e5212da0)
contains the order-response and payment-webhook contract changes and exactly matches the reviewed
tree `ccdb60f4e7554caa339d0c68d25b98cafdc5ee93`.
The [main quality run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/50286265475)
passed 152 framework, 94 agent, and 48 first-attempt integration checks (294 total). The two
integration shards reconciled all 48 test identities and 22 registered risks. Eight controlled
defects failed at their intended assertions. The independent SQL cleanup audit reported no
test-owned rows after the integration run.

The [main offline evaluation run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/50286265468)
passed the required evaluation gate and the scripted 48-invocation study: 36 known-good passes,
12 precise defect detections, and zero external model calls. To reproduce the executable study,
check out the exact commit in a clean checkout, install the pinned dependencies with `npm ci`,
and run `npm run eval:study -- --repeat 2` against the disposable lab.

The optional browser compatibility job was skipped on this run. The cross-browser evidence
linked below applies to its recorded release, not this main commit. This is a synthetic-lab
snapshot, not a new release or evidence of live-model effectiveness.

## Verified mainline snapshot (PR #21)

Main commit [`9c2aa17`](https://github.com/gorpapyan/quality-engineering-lab/commit/9c2aa17cea436ea1cff373005471a141cdfe31f0)
contains the evaluation diagrams and exactly matches the reviewed candidate tree. The
[main quality run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49107681999)
passed 134 framework, 52 agent, and 42 first-attempt integration checks (228 total). It reconciled
all 42 integration identities, found all 20 registered risks, detected all eight controlled defects
at their intended assertions, and verified all seven static SVGs. Independent SQL cleanup found
zero test-owned rows; tracked-source and reachable-history credential scans reported no findings.

The [offline candidate run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49085616774)
used the identical tree: 48 scripted invocations, 36 known-good passes and 12 precise controlled
faults, with no live model calls or charges. The browser job was skipped on the diagram-only change.
The [v0.2.0 browser run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49024030240)
remains the source for the 39 compatibility checks, including emulated mobile browsers, not native
mobile apps. No independent human calibration, live-model effectiveness, or production deployment
is claimed. [View the diagrams](archify/README.md).

## Historical verified mainline snapshot (PR #16)

The December 12, 2026 UTC main commit `314030096288b3fafb157f0be026d0f37fba4348` exactly
matched reviewed head `19bf8b2bf3b7c2c2338197eefcc6a932a6e680ff`. The
[final main quality run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49022518817)
passed 134 framework + 52 agent + 42 first-attempt integration tests (228 core), exact 21+21 shard
inventory, 20/20 registered risks, 8/8 intended controlled defects, pinned PostgreSQL, zero
residual rows and exemptions. [Official browser matrix](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49022230485)
reconciled 39 first-attempt tests with zero DB rows. [Offline study](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49022154177)
completed 48 scripted invocations, 36 known-good and 12 precise faults, no live model/spend.
See the [v0.2.0 candidate evidence](evidence/release-v0.2.0.md) for release status and limits.

## Historical verified mainline snapshot (PR #15)

Main commit `91e8b336af63300713574e8b44ded8645f0b9f27` exactly matched corrected reviewed
candidate `13c3f1dac3f02b36821a9594c85516b316f43677`. The
[final main quality run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49020657701)
passed 131 framework + 52 agent + 26 integration tests (209 core), exact 13+13 first-attempt
reconciliation, 19/19 registered risks, 6/6 intended controlled defects, pinned PostgreSQL, zero
residual rows and zero exemptions. [Corrected browser matrix](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49020098624)
passed all 39 compatibility identities. [Offline comparison](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49020053384)
completed 48 actual isolated invocations (36 known-good passes, 12 precise controlled defects),
zero live model calls or model spend. The first failed lint/ARIA runs below remain historical evidence.
No new tag, live model, native mobile or real staging claims.

## Historical assertion and test-design upgrade candidate

See [assertion and scenario design](assertion-and-test-design.md). The local integrated code
passed 134 framework, 52 agent, 31 API/contract tests and independent zero-row cleanup.
The static gate detected all 21 earlier and 22 new typed assertion violations, alongside
five positive controls and four compiler diagnostics. The risk register discovered 20/20
registered risks and 42 base integration identities, with eight mapped controlled defects.
All seven API-controlled variants failed at their intended assertions in isolated local runs.
The hidden-duplicate response mutant returned the original ID yet persisted extra rows; the
new independent SQL assertion detected it at the intended marker. The eighth browser baseline
failed before execution because the pinned Chromium executable was missing; no browser defect
detection is claimed and the complete local defect gate correctly remains red. The incorrect
checkout-copy variant requires real hosted browser execution.
The official candidate and merged main workflows subsequently passed as recorded above.

## Historical verified mainline snapshot (PR #14)

Main commit `49e107bd6cb5f5a361036ccc61278d3e968583e8`, merged December 12, 2026 UTC,
exactly matched the reviewed candidate tree. It is not a new version tag.

| Evidence                                                                                                         | Observed result                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Main push quality run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49011405568)           | 114 framework, 52 agent and 23 integration checks (189 total); exact 12+11 first-attempt inventory, pinned database image, zero test-owned DB rows, no exemptions; 6/6 controlled defects |
| [Official cross-browser workflow](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49010204703) | 18 Chromium, Firefox and WebKit UI checks passed; zero residual rows                                                                                                                      |
| [PR quality run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49010136314)                  | 21 seeded lint violations, 2 positive controls and 4 compiler diagnostics; all 17 registered risks reconciled with observed integration execution                                         |
| [Offline study](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49010136407)                   | 48 isolated invocations, 36 known-good passes, 12 precise controlled fault detections, zero external model calls or model spend                                                           |

The provider-recovery risk (PAY-5) passed: controlled HTTP 503s before payment mutation,
explicit bounded retries, independent API and database state, stable event identity,
exhaustion and scope isolation. The ordinary webhook's contract is unchanged.
The separate recovered-event-loss variant failed at the expected persistence assertion.
The local Chromium installation was missing; the official hosted browser workflow supplied
the browser evidence. No real payment-provider availability, process-restart redelivery,
staging deployment, or live AI effectiveness is established. Human rubric calibration
remains unperformed. The historical v0.1.0 tag and evidence pack are unchanged.

## Playwright-native upgrade candidate (local checks)

The integrated upgrade adds exact POM selector contracts, stronger request correlation,
independent bounded raw HTTP oracles, automatic opaque attempt metadata and native steps,
two browser-side order recovery cases (PAY-6), a checkout ARIA contract (A11Y-2), and
targeted browser/device compatibility with its own discovery/execution gate.

Locally the integrated code passed 131 framework and 52 agent checks, 15/15 API/contract
scenarios with zero residual test-owned rows, and 6/6 established controlled defects at
their intended assertions. The separate risk register discovered 19/19 registered risks
and 26 base integration identities; all six controlled defects reconciled. Playwright
discovered 39 compatibility identities (three desktop UI projects with nine tests each,
two Firefox/WebKit journeys each, and four checkout scenarios per emulated mobile project).
No local browser binaries were available; these are discovered identities, not
browser execution claims. The official hosted tests must pass before merging.

The repeated offline study on clean code revision `59055e782bbf8681a7a54029bbdf7d4cdfa58287`
completed 48 real disposable-lab invocations (36 known-good passes, 12 precise faults,
both arms 6/6 tasks); only documentation/workflow trigger coverage changed subsequently.
No external model calls or spend. The hosted offline study will verify the exact final
candidate independently. The PR #15 candidate subsequently completed hosted verification as recorded above.

The first [candidate quality run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49019410180)
reported a flaky typed-lint probe. A process-local reproduction showed that linting virtual
contents at the actual shared selector-module path changed later import resolution from clean
to false source-provenance errors. The selector-module probes now run in a separate process;
the parent validates real imports afterwards. Three serial repetitions of all seven page-object
lint checks passed without retry. The first [official compatibility run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49019457085)
passed 34 of 39 tests; the five checkout ARIA cases rejected an independently incomplete
baseline that omitted the actual visible Product ID label and required input attribute.
The expectation is corrected against reviewed markup and observed accessibility semantics,
retaining exact children and strengthening the required attribute. The original failed runs
remain recorded. The corrected candidate subsequently passed every required hosted check; no gate
or assertion was waived.

## Historical hosted snapshot (PR #13)

The preceding main commit `c743c2f1a19d1c1b922c7574f6b3bebfa17071c2` exactly matched its
verified candidate. [Main quality](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48867784602),
[official browser matrix](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48867109591),
and [offline study](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48867000152)
passed: 180 core checks, 18 browser checks, 5/5 defects, 48 offline invocations, 16/17
registered risks, zero database residue. The first main attempt encountered a registry token error
before shard 1 started; retrying the failed jobs on the unchanged commit passed.

## Historical local pre-merge verification (PR #13)

Local offline verification of the follow-up candidate on December 12, 2026 Armenia time
completed with 109 framework, 52 agent and 19 integration checks (180 total). The two
integration shards passed 10 and 9 first attempts respectively, reconciled exactly to the
independently discovered 19-test inventory, and each left zero test-owned database rows.
The 16 discovered registered risks are supported by green observed execution; the planned
provider-outage recovery risk remains uncovered (16/17 in scope). All five registered
controlled defects were detected for their intended assertions, and the risk evidence gate
reconciled their markers. The locator missing/duplicate exercises are separate controls,
not extra controlled business defects.

The local UI runs used fallback Chromium from the previously installed isolated package.
The two-role UI journey proved independent contexts, same-origin storage/cookie markers
and shared business outcomes with independent API/SQL checks. Static gates accepted the
strengthened typed endpoint, fixture, assertion, naming, import and module-resolution
rules; regression probes verified both accepted and rejected examples. The original 21
lint-negative probes and four compiler diagnostics remain active. Repository
secret-history screening passed. No live model call or staging deployment occurred.
The separately verified hosted three-engine and offline execution evidence appears above.

## Historical local verification

Measured December 11, 2026 from a separate local clone of the implementation commit.
Node 24.24.0, Playwright 1.66.0, PostgreSQL 18.7. The official browser CDN returned HTTP 403
in this environment, so Chromium UI checks were executed using an independently installed
Chromium 158.0.1 executable from the npm package @sparticuz/chromium, not the pinned browser
binary. Standard browser installation remains the default in hosted CI.

| Check                                                  | Observed result                                                |
| ------------------------------------------------------ | -------------------------------------------------------------- |
| Fresh clone, locked dependency installation            | Passed                                                         |
| Prettier, ESLint, strict typecheck, architecture graph | Passed                                                         |
| Negative code-style checks                             | 4/4 known violations detected                                  |
| Framework self-tests                                   | 21 passed                                                      |
| Offline AI protocol tests                              | 5 passed, including 8 benchmark cases                          |
| Full suite, one worker                                 | 41 passed, 0 failed/flaky/skipped, 8.4s                        |
| Full suite, two workers                                | 41 passed, 0 failed/flaky/skipped, 7.5s                        |
| Sharded execution                                      | 21 + 20; 41 unique test IDs, identical to serial and parallel  |
| Independent SQL cleanup                                | 0 remaining business rows after each known-good run            |
| Seeded defect verification                             | 3/3 intended defects detected, with correct assertion failures |
| npm audit                                              | 0 advisories reported at check time                            |

Timings are observations, not a statistical benchmark or startup-inclusive comparisons.
The metadata-only [evidence files](evidence/) contain counts, project IDs and durations. The
defect evidence identifies the specific expected failing assertion. Raw test traces and
authentication data are intentionally excluded.

The tested browser includes merchant price persistence, rejected updates, a real UI-to-API order
journey and a scoped automated accessibility check. API tests include authorization, concurrent
idempotent orders, callback replay, independent SQL payment-state verification, contract
validation and a local readiness latency smoke budget.

Outstanding at local verification: hosted CI and official browser matrix, expanded buyer UI/delayed-callback cases, external staging data adapters, comprehensive automated secret scanning, live model comparison and human rubric calibration. Hosted evidence appears below. The AI result is offline protocol evidence only. No deployment or production-load
claim is made.

## Hosted baseline verification

[GitHub Actions run 1](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48813671822)
on the initial public commit completed successfully. The official Chromium installation, locked
dependency installation, static gates, npm audit, 21 framework checks, 5 offline agent checks,
and both integration shards (8 + 7) passed. The merged report contained 15 unique integration
test IDs, and the independent database cleanup audit found zero remaining rows in each shard.
The scheduled/manual-only defect and cross-browser job was intentionally skipped by the push
workflow. A separate manual workflow was then run on the same commit.

A dependency update PR demonstrated why major toolchain updates need coordination: TypeScript 7
was rejected by the pinned typescript-eslint peer dependency at npm ci. Node 26 types were also
proposed against the Node 24 runtime. The dependency policy now keeps such major changes as
explicit coordinated upgrade work rather than merging automated proposals merely because they appear.

[GitHub Actions manual run 4](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48814937719)
completed successfully: all three seeded defects failed at their intended assertions, and all
nine browser checks passed across official Chromium, Firefox and WebKit. The independent SQL cleanup
audit again reported zero remaining rows. This is evidence for the initial public commit; subsequent
changes require fresh CI verification.

## Buyer checkout and evaluation-harness extension (merged)

Local checks on the follow-up change passed: 48/48 tests with two workers (23 framework,
9 agent, 16 API/contract/UI/journey), zero remaining test-owned rows, all three original
seeded defects detected, and the runtime/type and tracked-source high-confidence secret
guards. The new buyer test observes pending before provider delivery, replays the same order
after a reload, and verifies the paid state and exactly one payment effect independently in SQL.
The offline agent harness has 12 protocol cases plus three held-out comparison tasks per arm;
scripted results establish harness mechanics, not comparative model quality. [PR #3 run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48816042325) passed. The [manual cross-browser run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48816167237) also passed 12 UI checks across three browser engines and all three established defect checks.

## Contract, shard completeness and staging isolation (merged)

The follow-up hardens the CI evidence gate:

- OpenAPI compatibility guard: 12 focused tests, including breaking and unsupported changes;
  the unchanged reviewed baseline passes. It is a conservative supported-subset check, not a
  substitute for API response validation.
- Integration discovery inventory: 16 discovered IDs matched 8 + 8 executed shard IDs exactly.
  Removing one test from an otherwise green shard and reconciling its counters failed the
  actual merge CLI with one missing test. Duplicate and unexpected identities are also tested.
- Explicit read-only staging: four configuration/adapter checks cover exact HTTPS allowlist,
  prohibited local credentials, fixed GET /health, redirects, schema and resource disposal.
  The explicit staging project was discovered without contacting the placeholder origin;
  no live staging environment has been authorized or tested.
- Browser dependency installation and pinned browser download now have separate bounded steps
  so a stalled runner reports infrastructure failure rather than hanging indefinitely.

The complete local suite passed 68/68 tests with two workers, zero residual database rows,
strict type/lint/architecture checks and high-confidence source guard. The three established
defect variants remain detectable. [PR #4 run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48819304246) passed 43 framework checks, 9 agent checks and exact reconciliation of 16 integration IDs. The [main post-merge push](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48820043904) passed quality gates and both shards; the scheduled/manual browser matrix was not invoked on this push.

## Production-readiness extension (PR #5)

Local December 11 verification used Node 24.24.0, locked dependencies, real disposable PostgreSQL,
two workers per integration shard and the alternate local Chromium executable described above.

- Static gates, 65 framework tests and 9 offline agent tests passed.
- Both integration shards passed (8 + 8); exact independent inventory matched all 16 first-attempt
  passes, with zero retries, skips, flakes, missing IDs and unexpected IDs. The independent SQL
  teardown audit found zero remaining test-owned rows in each shard.
- All five selected defect variants were caught by the intended business assertions (ten separate
  baseline/variant runs). No selected baseline failed.
- The new report gate wrote a failing metadata artifact and returned exit 1 when one synthetic
  required ID was added to the real inventory; the GitHub summary renderer reported one missing ID.
  Unscreened evidence is reported as unavailable, not as zero failures.
- High-confidence tracked/index and reachable-history screening passed; all four approved artifact
  shapes passed their strict metadata checks. Dependency audit reported no known advisories at
  check time. These are bounded controls, not exhaustive credential or privacy checks.

Screened local artifacts: [integration summary](evidence/readiness-summary.json) and
[controlled defect evidence](evidence/readiness-defects.json). See [reporting](reporting.md)
for timing semantics and [additional fault cases](evidence/marketplace-defect-extension.md).
[Hosted PR #5](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48822939166)
passed 65 framework, 9 agent and 16 integration checks, exact shard inventory, both zero-row
cleanup audits, screening gates and all five controlled defects. This is PR-branch evidence;
release publication and the scheduled/manual browser matrix remain separate.

## Executable agentic QA benchmark (PR #6)

The offline fixture-provider benchmark ran the same three order/payment tasks for direct-plan
and role-separated proposal workflows on December 11. Every candidate executed in a fresh
real Fastify/PostgreSQL lab through a trusted declarative Playwright interpreter.

| Arm                      | Valid candidates | Accepted tasks | Known-good executions | Intended defect detections | Provider fixture calls |
| ------------------------ | ---------------: | -------------: | --------------------: | -------------------------: | ---------------------: |
| Single pass              |              3/3 |            3/3 |                   9/9 |                        3/3 |                      3 |
| Analyst/planner/reviewer |              3/3 |            3/3 |                   9/9 |                        3/3 |                      9 |

All 24 runner invocations produced the required evidence: 18 known-good executions passed,
and the six controlled defective executions failed at the exact expected assertion
(order replay ID, payment effect count, or failed status). Every credited run included the
independent zero-residue cleanup audit. Invalid/unrelated plans, infrastructure failures and
unreviewed candidates remain in the task denominator; focused tests exercise these controls.

Static checks, 65 framework tests and 26 offline agent tests passed, including 13 fake-transport
live-provider budget and validation checks. The complete normal regression suite passed 107/107
(65 framework, 26 agent and 16 integration) with zero test-owned rows remaining after cleanup.
Local UI verification used the alternate Chromium executable described above. The executable plan runner rejects external database
and staging targets; the optional live entry point requires explicit confirmation, an approved
budget and a scoped credential. Its unconfirmed invocation rejected without a network request.

Identical fixture plans are intentionally used in both arms. The recorded results establish
execution and grading mechanics, not a live model's capability or the relative value of agent
roles. No live provider calls, paid tokens, secret holdout or independently calibrated human
rubric were exercised. See [executable evaluation](../evals/README.md) and
[live evaluation protocol](live-evaluation.md).

[Hosted quality workflow for PR #6](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48825268641)
also passed 65 framework, 26 agent and all 16 integration checks, exact shard inventory,
both zero-row cleanup audits, screened summaries and all five controlled defects.
The [hosted executable agent workflow](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48825268671)
passed both fixture comparisons, including 3/3 tasks per executable arm and 12 runner calls per
arm. These are verified PR-branch results, not yet a release or live-model comparison.

## Published v0.1.0 baseline

The [release evidence pack](evidence/release-v0.1.0.md) records the exact MIT-licensed tag,
final CI, candidate browser and offline evaluation evidence, independent scan and bounded
public-surface audit. Historic evidence above remains attributed to the measured revisions.

## Plan-closure candidate (local verification)

The integrated candidate extends diagnostics, reliability review, execution identities,
foundation safeguards, offline evaluation and the separately approved host-dataset contract.
It leaves the v0.1.0 tag intact.

- Locked dependency installation, strict compilation, lint, formatting and architecture passed.
  Six deliberate code-style violations were independently rejected by the actual lint rules.
- Local normal suite: 122/122 checks (73 framework, 33 agent, 16 integration), two workers,
  zero remaining test-owned rows. UI used the alternate Chromium 158.0.1 executable described
  above because the official browser CDN returned HTTP 403 locally.
- Five selected controlled defects were detected at their intended assertions. A separate
  synthetic CAT-1 failure with opted-in local diagnostics retained a private trace and zero
  residual rows; the trace was not uploaded.
- Two independently executed two-shard reliability runs from the reliability package yielded
  all 32 expected first-attempt passes with zero retries and zero residual rows; the validated
  history aggregator combines screened reports without treating them as cryptographic provenance.
- Offline protocol: 15 fixture cases; AST-review controls: ten labeled examples, eight expected
  findings, no false positives or missed fixture labels. These narrow checks are not a general
  code-review accuracy claim. Independent human calibration is still required.
- Executable comparison: both scripted arms passed three of three tasks, with 24 isolated
  runner invocations, 18 known-good passes and six precise seeded detections. Host-supplied
  dataset tests verified schema, distinct cases, defect-specific rubrics and provider-context
  isolation. No actual model call was made; the live CLI rejects a missing reviewed dataset.

The checked-in CI and Compose definitions pin the official PostgreSQL 18.7 OCI index digest
verified against registry manifest bytes; hosted execution of that digest and the official
browser matrix requires separate CI verification. Local tests use the disposable real PostgreSQL
lab. See [design patterns](design-patterns.md), [reporting](reporting.md) and the
[host-dataset and model protocol](live-evaluation.md). These are bounded synthetic-lab results,
not a deployed staging, production-scale or live-model benchmark.

## Offline evaluation extension (candidate)

The owner selected offline-only scope. The integrated local candidate passed 139/139 normal
checks (73 framework, 50 agent and 16 integration), all six negative lint probes, five
controlled defects and an independent zero-row cleanup audit. Local browser checks used
the alternate Chromium described above; hosted CI establishes the official pinned matrix.
The dependency audit reported zero known advisories at check time, and bounded independent
Gitleaks checks of the candidate tree/reachable history reported zero findings.

The [versioned corpus](offline-corpus.md) has 21 labeled snippets, 15 expected issue detections
with no false positives/misses on these public fixtures, and four separate human-review controls.
The offline [calibration workflow](calibration.md) creates blinded, hash-bound review assignments
and distinct rating/adjudication records with explicit denominators. Its fixture tests validate
mechanics; no actual human feedback or agreement rate has been collected. Future live pricing
reservation tests use fake transport only, with no API key or paid request.

The repeatability command in the study package was exercised over two complete scripted samples:
6/6 task attempts per arm accepted, 18/18 known-good runs per arm passed and 6/6 seeded defects
per arm failed for their intended reason, 48 isolated lab invocations in total. Both arms had
zero variance in fixture acceptance rates (two samples only); single and role-separated used
6 versus 18 scripted provider calls, 24 lab invocations each. External model API calls and
spend were zero. These observations demonstrate fixture repeatability and grader behavior,
not model quality or statistically generalizable performance. The separate hosted agent workflow
repeats the same study on the integrated candidate.
