# Finding verification

Use this card for a suspected functional defect in the synthetic marketplace. A failed check is
not necessarily a product defect. Record the business rule and show that the suspect case failed
for the intended reason while the healthy control passed.

## Verdicts

- **Confirmed:** A cited rule is violated in a reproducible run, the intended business assertion
  fails, and the healthy control passes.
- **Suspected:** A cited rule suggests a defect, but evidence is missing or inconclusive. State
  what would settle it.
- **Needs clarification:** The expected behavior is missing or contradictory. Record the decision
  the team needs to make before writing an assertion.

Record setup errors, timeouts unrelated to the behavior under test, and failed controls as
verification blockers. Do not count them as confirmed product defects.

## Finding card template

- **Title and impact:** What happened, and what could it cost the user or business?
- **Verdict and scope:** Which verdict applies, and which environment or controlled variant?
- **Expected behavior:** Link the requirement, contract, or registered business risk.
- **Actual behavior:** Describe the observed business outcome without raw payloads.
- **Evidence:** Link the exact tested commit and run. Name the test and expected assertion marker.
- **Healthy control:** State what passed and why it rules out a broken repro.
- **Coverage limits:** State what the run did not establish, and why.
- **Fix verification:** Rerun the original case and one neighboring case. Record the outcome
  and leave closure to the reviewer.

Use links and sanitized summaries. Do not attach private traces, screenshots, payloads,
credentials, or raw reports.

## Worked example: Checkout replays mask duplicate orders

- **Impact:** A buyer can see the original order ID even when the synthetic store has created
  more than one order. An API-only identity check would miss the duplicate.
- **Verdict and scope:** Confirmed in the seeded `order-replay-hides-duplicate` variant only.
- **Expected behavior:** The [ORD-1 risk register](https://github.com/gorpapyan/quality-engineering-lab/blob/9c2aa17cea436ea1cff373005471a141cdfe31f0/contracts/business-risks.json)
  requires identical order replays to preserve one persisted order.
- **Actual behavior:** Both replay responses returned the original order ID. The independent
  PostgreSQL count for the test-owned tenant and product exceeded one.
- **Evidence:** [Tested commit](https://github.com/gorpapyan/quality-engineering-lab/commit/9c2aa17cea436ea1cff373005471a141cdfe31f0)
  and [hosted quality run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49107681999).
  The [order spec](https://github.com/gorpapyan/quality-engineering-lab/blob/9c2aa17cea436ea1cff373005471a141cdfe31f0/tests/api/orders.spec.ts)
  ran `ORD-1 repeated order replay preserves one persisted order`. The controlled variant failed
  at `ORD-1 exactly one persisted order`, not at the response identity checks.
- **Healthy control:** The same test passed without the seeded variant: identical replays returned
  the original ID and the scoped database count was exactly one.
- **Coverage limits:** This is historical evidence from the disposable lab, not a live bug report.
  This check alone does not establish payment effects, browser recovery, or production behavior.
- **Fix verification:** For a real regression, rerun the identical replay and separately verify
  that changing to another valid product under the same accepted key is rejected without
  creating an extra order. That neighboring case is a review step, not a new run claimed here.

See the [walkthrough](interview-walkthrough.md) and [verification record](verification.md) for
the original evidence and its limits. The confirmation and reporting pattern was inspired by
[QA Bug Hunter](https://github.com/MartinHar/qa-bug-hunter/blob/master/CONTRIBUTING.md#what-counts-as-a-bug).
This card does not add a plugin, executor, or CI requirement.
