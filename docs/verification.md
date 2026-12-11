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

Outstanding: hosted CI and browser matrix (Firefox, WebKit and matching official Chromium binary),
expanded buyer UI/delayed-callback cases, external staging data adapters, comprehensive automated secret scanning, live model performance comparison, and human rubric
calibration. The AI result is offline protocol evidence only. No deployment or production-load
claim is made.
