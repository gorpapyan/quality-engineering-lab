# Assertion and scenario design

An assertion must distinguish the required outcome from a plausible faulty outcome. A green suite
or a large assertion count is not evidence that a requirement is adequately tested. Keep the
reviewed requirement, arranged input and oracle visible in each named scenario.

## Match the observation to the assertion

| Observation                                         | Preferred assertion                                                                                                             |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| DOM state, visible copy, role, value, count, URL    | Await native locator/page matcher; it re-observes until the expected condition or timeout                                       |
| Extracted identifier needed for another operation   | First assert the live locator's required shape, then extract and validate the captured value before using it                    |
| Completed HTTP response, validated body, SQL result | Exact status, typed fields, structural equality or specific business predicate; synchronous observation after awaited operation |
| Documented eventually consistent read model         | Bounded read-only polling with an explicit budget and expected outcome, never retry the mutation                                |
| Negative operation                                  | Exact rejection and independent re-read of the original persisted state                                                         |
| Intentionally malformed contract control            | Assert rejection and the expected validation keyword/path, not merely a generic throw                                           |

Avoid `expect(await locator.isVisible()).toBe(true)`, `expect(await locator.count()).toBe(1)`,
and checking a captured text snapshot instead of the live locator. Do not mechanically replace API,
SQL, browser context identity or primitive-value assertions with web assertions. Never silently
catch failures, assert constants against themselves, assert only truthiness for a known business
value, or use a soft result to continue a consequential scenario. A matcher must fail for an
incorrect response, not just for an absent response. Keep cleanup in fixtures or finally blocks;
do not force a test to end literally with an expect.

## Scenario data and numeric values

Name operational budgets with units (e.g. `READINESS_SMOKE_BUDGET_MS`) and distinct transport
and business deadlines. Name contract limits, policy delays, and reusable scenario inputs. Local
named Arrange data is often better than a global constants bag. Exact HTTP statuses, zero/one
effect counts and explicit reviewed boundary examples are inherently meaningful. Do not replace
every number with a generic constant or make the expectation depend on the implementation.

When the test arranges integer cents, derive expected USD display through a small independent
test oracle, never through the browser/application's formatter. Independently controlled format
examples should detect a faulty test oracle. Do not use the actual result to generate its expected
value, and never import application implementation values to decide expected outcomes. Independent
contract checks use checked-in reviewed OpenAPI and deliberately invalid controls rather than
examples generated from a live response.

## Design techniques and review matrix

| Risk           | Technique                                  | Required cases                                                                                                                                                         |
| -------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CAT-1/2        | Boundary values and equivalence partitions | min/max valid, zero, negative, fractional, above max, numeric string; exact durable state or unchanged state                                                           |
| AUTH-1/2       | Role × tenant × operation decision table   | owning buyer vs merchant, foreign ownership, unrecognized bearer; permitted read and forbidden write/create, owner state unchanged                                     |
| ORD-1          | Idempotency partition and concurrency      | concurrent same-key/same-product, sequential same-key replay, changed product under accepted key; independent scoped SQL row counts                                    |
| PAY-1/2/3      | State transition and event identity        | pending to paid/failed, identical duplicate, opposite terminal transitions and event ID conflict across orders; exact results and API/SQL state                        |
| PAY-5/6        | Fault and recovery scenarios               | bounded outage/retry and exhaustion, pre-commit failure, lost acknowledgment after commit; intended customer-visible error, stable retry key, exactly one order/effect |
| CONTRACT-1/2/3 | Independent positive/negative controls     | reviewed success/error responses, missing/wrong/extra fields, enum and numeric boundaries; verify validator rejects malformed cases for their intended reason          |

These are selected business-risk partitions, not exhaustive Cartesian coverage or claims about a
real payment provider. Maintain independent named scenario rows when new behavior is agreed. Keep
one business purpose per test; multiple correlated assertions are appropriate to prove that purpose.
Prefer meaningful static step names, and keep spec code visible rather than hiding expected outcomes
inside reusable workflows. A helper may extract observations or check its own invariant without
silently swallowing a failure.

## Quality gates and human review

Use lint for mechanically recognizable errors, type-aware checks for real Playwright values and
positive/negative probes for every new diagnostic. For asynchronous UI behavior, verify the actual
locator first; tests with delayed rendering should use native retries, not blanket timeout increases.
Lint cannot prove that a business expected value is correct or that a test covers every risk.
Review the scenario against the requirement and independent contract, check exact first-attempt
inventory, then verify controlled defects at the intended assertion. A false-green response ID with
duplicate persisted rows and an incorrect checkout error are separately mapped controlled SUT
defects. A good baseline must pass, and the faulty variant must fail at the specific marker;
startup failure, cleanup failure, a different assertion or missing browser evidence never counts.

For AI-generated test proposals, the reviewer must explicitly answer: what fault would this test
detect; is its expected result independent; is synchronization appropriate; are rejected side
effects checked; can test inputs or ordering hide failures; are coverage and cleanup evidenced?
Use the same deterministic gates for human- and agent-authored code. No claims about live-model
accuracy, production or native-mobile coverage follow from these offline tests.

References: [Playwright assertions](https://playwright.dev/docs/test-assertions),
[Playwright best practices](https://playwright.dev/docs/best-practices),
[Playwright lint rules](https://github.com/mskelton/eslint-plugin-playwright#rules),
[TypeScript ESLint numeric literal rule](https://typescript-eslint.io/rules/no-magic-numbers/).
