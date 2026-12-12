# Technical portfolio walkthrough

Review this project as a quality engineering system, not as a collection of browser scripts.
The marketplace is synthetic; the Fastify service, PostgreSQL transactions, Playwright browser/API
checks, contract validation and CI execution are real. No production traffic or real customer data
is involved.

## Two-minute reviewer path

### 1. A payment regression with an independent oracle

Open [PAY-1 in orders.spec.ts](../tests/api/orders.spec.ts). The test creates an order, delivers the
same payment event repeatedly, then checks the order status and exactly one payment effect through
a typed API client. It independently verifies persisted status, effect count and unique event count
through [the scoped SQL adapter](../src/adapters/marketplace-db.ts).

The important assertion is not merely that the response says "paid." A repeated callback could
still cause a duplicate financial effect. The controlled defective application actually increments
the count on replay. The historical [initial defect evidence](evidence/readiness-defects.json) records failure at the
expected business assertion, rather than a startup failure or unrelated exception. The
PAY-5 recovery scenario extends this pattern: two real synthetic 503 responses leave the
order pending with no effects, the third attempt uses the same event identity, a replay
does not reapply the effect, and exhaustion leaves the order pending. A controlled dropped
recovery event tests that accepting a request is insufficient proof of persistence.
This is a bounded synthetic sender, not a production payment-provider integration.

### 2. A green build is not proof of complete execution

Open [test-inventory.ts](../scripts/test-inventory.ts) and [report-metrics.ts](../scripts/report-metrics.ts).
Playwright discovery produces the required test identities independently of the two integration
shards. The merge gate matches project/test IDs exactly, rejects duplicate, missing and unexpected
IDs, and fails retries, flakes and skips. Adding a required ID to an otherwise-green inventory
experiment produced exit 1 and a missing-count report. See
[the recorded hosted contract/inventory run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48819304246)
and [updated reliability evidence](verification.md).

### 3. Optional AI design without trusting generated code

Open [the declarative schema](../evals/executable-plan.ts), [trusted runner](../scripts/run-executable-plan.ts)
and [independent comparison](../evals/executable-comparison.ts). A bounded plan can create and replay an
order, deliver and replay a payment, read current state and make independent assertions. It cannot
select the environment, credentials, arbitrary commands or defect variant. The validator uses a new
disposable lab per run and only credits the intended assertion failure.

The initial three-task scripted comparison ran 24 actual lab invocations. The current repeated
offline study completed 48 actual invocations (36 successful known-good runs and 12 precise defects);
see [latest verified implementation](evidence/release-v0.2.0.md). Both arms used fixture designs, so a tie verifies
the harness rather than establishing that roles improve a live model.

## Reproduce locally

With the documented Node runtime, locked dependencies and a supported Linux/POSIX test environment:

```sh
npm ci
npm run verify
npm test -- --project=api --grep 'PAY-1 duplicate provider'
npm run verify:defects
npm run eval:execute
```

To see the browser journey as well, install the Playwright browser and run:

```sh
npx playwright install chromium
npm run test:ui
```

No external model credential or deployed service is needed. See [the architecture](architecture.md),
[engineering standards](coding-standards.md), [runbook](runbook.md) and [measured evidence](verification.md).

## What the evidence does and does not establish

The project demonstrates deterministic framework architecture, data isolation, risk-oriented
assertions, independent response/state verification, selected defect sensitivity, evidence-driven CI
and bounded AI-assisted test design. It does not establish production scale, exhaustive security,
a deployed staging environment, live model accuracy, independent human rubric calibration or the
effectiveness of a specific agent organization in general. Those claims require separate evidence.
