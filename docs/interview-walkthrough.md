# Five-minute interview walkthrough

**The story:** A checkout retry returned the right order ID while silently creating extra rows. The
lab detects the defect because it checks what was persisted, not just what the API returned.

## Before the call

Use the documented Node runtime and a supported local environment. Install dependencies and
Chromium ahead of time; don't spend interview time waiting for installs or CI.

```sh
npm ci
npx playwright install --with-deps chromium
npm test -- --project=api --grep 'ORD-1 repeated order replay'
```

Open the [order spec](../tests/api/orders.spec.ts), the
[controlled defect registry](../contracts/business-risks.json), and the
[verified GitHub Actions run](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49107681999)
in advance. If the local environment is unavailable, show the hosted evidence instead.

## 0:00–0:40 | Set the scene

> I built a small marketplace to demonstrate how I design and verify a test framework.
> The marketplace and payment provider are synthetic, but the browser, HTTP requests, and
> PostgreSQL persistence are real. I'll show you how I tested a retry that could look successful
> while creating duplicate orders.

Show the [architecture overview](architecture-overview.md). Point out the disposable database,
test-owned fixtures, and separate browser sessions. Save the rest of the diagram for questions.

## 0:40–2:00 | Show the defect a weak test would miss

Open the order spec and find **ORD-1 repeated order replay**. Point to the replay ID assertions,
then the scoped SQL count. Open the registry and show the
`order-replay-hides-duplicate` mapping.

> The test creates an order and repeats the request with the same idempotency key. I check that
> every response returns the original ID. But matching IDs do not prove that there's only one
> order. So I check the database independently, scoped to the product and tenant created by this
> test. The controlled defect returns the original ID but writes extra rows. The IDs still match;
> the SQL assertion fails. The runner also checks that the failure came from that assertion,
> not from a timeout or a broken test environment.

Use the pre-run single test to show the baseline. If asked how to reproduce the fault detection,
run `npm run verify:defects` after the demo; this runs all registered cases and needs Chromium.

## 2:00–3:00 | Explain the browser layer and evidence

Open [checkout recovery](../tests/ui/checkout-recovery.spec.ts) and the main CI summary.

> The browser tests cover the same risk from the user's side. One case loses the response after
> the order is already committed. We check the exact error, retry with the same key, and verify
> that the user sees the original order. The database confirms that we still have one order and
> one payment effect. In CI, I compare what Playwright discovered with what both shards actually
> ran. I don't accept a green build if an expected test was skipped, missing, or passed only on
> retry.

If asked why both tests exist: the API test proves the persistence invariant without a browser;
the UI test proves the customer can recover from a lost response without creating another order.

## 3:00–4:10 | Explain the AI boundary

Open the [evaluation diagrams](archify/README.md#evaluation-engineering), [declarative plan](../evals/executable-plan.ts) and
[trusted executor](../scripts/run-executable-plan.ts).

> Agents can propose test plans, but they don't get to run arbitrary code or choose the target.
> A trusted runner validates each plan and executes a fixed set of operations in a fresh lab.
> An independent rubric counts a defect only when the intended assertion fails. The repeatable
> study uses scripted fixture proposals. It demonstrates that the evaluation harness works,
> not that a live model writes better tests.

## 4:10–5:00 | Close with the tradeoff

> My design choice was to keep business assertions visible in the tests, put reusable actions in
> page objects and clients, and keep the strongest expected results independent. That makes it
> easier to tell which business behavior failed and why. The same structure also lets me verify
> cleanup, run in parallel, and compare what the test suite was expected to cover with what ran.

Use the [evidence links](architecture-overview.md#verified-evidence) for the counts. Do not imply
real-provider resilience, production load, staging deployment, native mobile testing, live-model
accuracy, or completed independent human calibration.
