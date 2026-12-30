# v0.3.0 release candidate evidence

The Quality Engineering Lab exercises a fictional marketplace using real browser, REST and
PostgreSQL behavior. This is a GitHub reference project under MIT, not a production deployment
or an npm distribution. The following results identify the verified implementation baseline.
The release PR must link its own exact SHA and fresh required checks before publication.

## 1. Checkout: matching IDs do not prove one persisted order

The independent [ORD-1 test](../../tests/api/orders.spec.ts) first creates an order and verifies
that two identical replays return its original ID. Then it verifies the database using the
isolated tenant and product:

```ts
expect(
  await databaseVerifier.ownedOrderCount(product.tenantId, product.id),
  'ORD-1 exactly one persisted order',
).toBe(1);
```

| Check                           | Healthy control         | Seeded duplicate variant                        |
| ------------------------------- | ----------------------- | ----------------------------------------------- |
| Response identity               | Pass: original order ID | Pass: original order ID, duplicate not detected |
| Independent persisted row count | Pass: exactly one       | Fail at `ORD-1 exactly one persisted order`     |

This is a **historical synthetic example**, not an independent run of two tests: the identity
and SQL rows describe two checks in the same test. The [original finding card](../finding-verification.md)
links the [historical tested commit](https://github.com/gorpapyan/quality-engineering-lab/commit/9c2aa17cea436ea1cff373005471a141cdfe31f0)
and [hosted run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49107681999).
Use the independent oracle when an important persisted outcome can be wrong despite a valid API
response; response-format checks do not require an extra database read. This example alone does
not establish payment effects or production behavior.

## 2. CI: green is meaningful only with exact evidence

The reconciler checks discovered versus observed identities and fails closed for duplicate,
missing or mismatched inventory. [Framework tests](../../tests/framework/report-metrics.spec.ts)
reject a shard from a different run, attempt, commit or tree even when its counts match.
[Local evidence checks](../../tests/framework/local-evidence-checkout.spec.ts) reject untracked test
sources and dirty tracked files. First-attempt passes, retry recoveries and skips are distinct.
The merged-summary and defect-detection jobs are separate evidence sources.

## 3. Offline AI: distinguish the outcome from its cause

In the [scripted study regression](../../tests/agents/execution-study.spec.ts), a runner that
returns an infrastructure skip on a seeded defect earns no precise detection credit; the
attempt stays in the denominator. An unexpected timeout or malformed evaluation is not the
intended assertion. Alternating which arm goes first per task and repetition reduces
order-related bias; it is not independent human calibration. Public scripted cases are not
a blind holdout and do not measure live-model efficacy. The harness runs without live provider
calls or API spend.

## Verified implementation baseline (not final candidate)

Main [f4158726385b60791c5fb9d1bfcbf0c08c2a99e1](https://github.com/gorpapyan/quality-engineering-lab/commit/f4158726385b60791c5fb9d1bfcbf0c08c2a99e1)
was verified on December 30, 2026 UTC.

| Source                                                                                                                        | Verified observation                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Quality CI](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/52801135677)                                   | 161 framework and 102 agent tests, 51 first-attempt integration passes (26 + 25); 23/23 registered risks discovered; zero residual test-owned rows in both integration shards                         |
| [Controlled defects](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/52801135677/job/163439373994)          | 10/10 selected defects detected for the expected reason                                                                                                                                               |
| [Offline evaluations](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/52801135788)                          | 48 scripted runner calls across two repetitions; 36 known-good passes and 12 precise controlled detections, zero live model calls and zero model API spend                                            |
| [Quality and dependency gate](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/52801135677/job/163438632231) | Secret screening and independent tracked-source/history scan passed; high-severity npm audit gate passed; one moderate transitive minimatch advisory remained and must be reviewed before publication |

The candidate lockfile updates the affected development-only minimatch dependency from 11.0.12
to 11.0.31 and its two required transitive dependencies. The direct manifest dependencies are
unchanged. Verify the candidate audit rather than assuming the patch resolves the advisory.

The ordinary main push does not run the scheduled/manual compatibility matrix. Do not infer
fresh Firefox or WebKit results from Chromium integration. The final release candidate must be
verified on its own revision with the full [release checklist](../release-checklist.md), including
manual compatibility dispatch and audit review. Link the candidate jobs and exact tested SHA in
the release PR description; do not change the candidate tree to embed its own SHA.

No tag, release, release attachment or external post is authorized by this document.
