# Verification evidence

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

## Buyer checkout and evaluation-harness extension (proposed)

Local checks on the follow-up change passed: 48/48 tests with two workers (23 framework,
9 agent, 16 API/contract/UI/journey), zero remaining test-owned rows, all three original
seeded defects detected, and the runtime/type and tracked-source high-confidence secret
guards. The new buyer test observes pending before provider delivery, replays the same order
after a reload, and verifies the paid state and exactly one payment effect independently in SQL.
The offline agent harness has 12 protocol cases plus three held-out comparison tasks per arm;
scripted results establish harness mechanics, not comparative model quality. Official browser
matrix results for this change are pending hosted PR/dispatch verification.

## Contract, shard completeness and staging isolation (proposed)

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
defect variants remain detectable. Hosted checks on this follow-up are pending.
