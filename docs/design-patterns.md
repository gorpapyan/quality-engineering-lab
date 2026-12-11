# Design patterns and implementation boundaries

Patterns are useful when they solve an actual ownership, lifecycle or change problem. The examples
below are current repository code, not prescriptions to introduce another layer.

| Pattern / decision           | Inspect                                                                                                                | Why it is present                                                                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page + Component Object      | [CatalogPage](../src/domains/catalog/catalog.page.ts), [PriceEditor](../src/domains/catalog/price-editor.component.ts) | Reuse a price editor by composition. User interaction stays behind semantic locators; tests retain business assertions.                                                      |
| Dependency injection         | [Playwright fixtures](../src/fixtures/test.fixture.ts), [context](../src/core/context.ts)                              | Authenticated clients receive test-owned capabilities from fixtures, never a mutable global session. Fixture teardown disposes each request context.                         |
| Factory and ownership ledger | [TenantFactory](../src/data/tenant.factory.ts)                                                                         | Each create registers its actual resource for cleanup; concurrent provisioning is awaited before teardown. This is not a singleton datastore.                                |
| Facade / workflow            | [CheckoutWorkflow](../src/workflows/checkout.workflow.ts)                                                              | Compose order creation and payment delivery without hiding the test oracle or returning an expected value manufactured by the SUT.                                           |
| Adapter                      | [MarketplaceDbVerifier](../src/adapters/marketplace-db.ts), [staging health](../src/adapters/staging-health.ts)        | Expose exactly the independent read operation or fixed staging health capability; no arbitrary SQL, HTTP action or external mutation.                                        |
| Decorated boundary behavior  | [Transport](../src/core/transport.ts), [context](../src/core/context.ts)                                               | Add bounded network operations, runtime contracts, sanitized failure context and guaranteed disposal at the HTTP boundary; no generic wrapper for the entire Playwright API. |
| Explicit state machine       | [agent coordinator](../agents/coordinator.ts)                                                                          | Restrict legal transitions, approvals, repair budget and terminal states. An agent cannot self-approve or write a file.                                                      |

## Worked extension: a merchant price regression

The fixture provides a fresh tenant, product and capability-specific catalog client. The
page/component handles input and click behavior, the API client owns the expected HTTP status and
runtime schema, and the test determines business expectations. The regression compares a chosen
price to a fresh independently retrieved value, rather than deriving the expected value from
the response under test. See [catalog UI checks](../tests/ui/catalog.spec.ts).

## Worked extension: a payment replay regression

The [payment test](../tests/api/orders.spec.ts) owns the order, event and expected status/count.
The buyer and provider clients perform the actions; the read-only database adapter independently
verifies the persisted state and unique events. The trusted controlled defect variant makes a
duplicate financial effect visible to the assertion. This is stronger than asserting only that
the provider returns success. Fixture cleanup runs even when the assertion fails.

## Patterns deliberately not forced

- **Builder:** current payloads are small typed object literals. A builder becomes useful when
  many optional combinations need shared valid defaults, but it must permit deliberate invalid
  data for negative tests and must not hide the expected result.
- **Strategy:** execution modes are explicit and independently configured; introduce a strategy
  only if genuinely interchangeable algorithms emerge. Do not make a single `run()` strategy per
  test suite or force unrelated live/staging adapters behind the same interface.
- **Singleton / deep inheritance:** rejected for mutable request/browser state, giant base pages
  and shared data. Separate test lifecycles and narrow composition make teardown and isolation
  independently testable.
- **Generic decorator chain:** sanitization is implemented at the actual transport boundary.
  Separate decorator objects would add indirection without a demonstrated independent behavior.

Extend one domain at a time. Read [architecture](architecture.md), [coding standards](coding-standards.md)
and the [fixture extension guide](../src/fixtures/README.md); in a PR show the new test, ownership
and cleanup, independent expectation, and actual evidence. The quality gates are not optional.
