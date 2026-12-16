# Synthetic marketplace

`createApp` opens a PostgreSQL pool, applies its migration transactionally under a database advisory lock, and returns an unlistened Fastify application. Its readiness endpoint probes the database. The runner owns start/stop and must close the application before stopping the database.

The merchant page offers a deliberately narrow catalog flow. The buyer checkout records the order attempt and its idempotency key in the browser session before submission. Retrying reuses the key after a reload, while starting a new order creates a new attempt. The buyer can explicitly refresh the persisted payment status. Tokens and tenant data are generated for each fixture. API access is tenant-scoped and price changes require a merchant identity. An order stores its purchase-price snapshot. Idempotency keys apply per tenant, and an event can apply the pending-to-terminal payment transition only once. Reusing a payment event ID for a different order/status produces a conflict. Authentication, provider callback handling and test fixtures are local demo infrastructure, not integrations with real accounts or payment providers.

Fixture routes are absent when the explicitly supplied control token is not present. The runner must target only an owned, disposable database with locally generated credentials. Do not enable fixture endpoints or synthetic defect modes in a deployed application.

`POST /__test/tenants` seeds one synthetic tenant with role credentials and a product.
`POST /__test/tenants/:tenantId/products` adds at most one additional product to an existing fixture;
setup is serialized on the tenant row, scoped to the fixture control capability and removed by cascading cleanup.
`DELETE /__test/tenants/:tenantId` removes that tenant and its dependent records. `PATCH /__test/tenants/:tenantId/orders/:orderId/payment-outage` schedules one to three
failed delivery attempts for that pending order. All require the local control capability. There is no global reset route: the runner starts an empty disposable
database, fixtures clean only their owned tenants, and an independent audit verifies zero rows remain.

The provider simulator delivers callbacks explicitly. Scenarios can leave an order pending and
delay delivery until after the pending assertion, replay the same event, or deliver a failed
status. This controls ordering without a wall-clock sleep. The health endpoint independently checks
database readiness.

The separate lab-only `POST /__test/provider-deliveries` route requires the provider token,
returns a real temporary 503 before payment mutation while the order-scoped counter is positive,
and otherwise uses the same transaction as the normal callback. Counters are persisted and
removed by cascading owned-tenant cleanup. The ordinary webhook is not modified by the simulator
fault schedule. The sender policy retries only explicit 503s with at most three attempts and
a stable event identity; unknown network outcomes and permanent errors are not retried. The
test scheduler observes the exact schedule without waiting for wall-clock time.

## Synthetic regression modes

The harness can select one variant at startup and must explicitly enable a disposable test environment:

- `price-not-persisted` returns the proposed price without committing the update.
- `authorization-status-drift` returns 404 instead of the specified 403; tenant data remains inaccessible and unchanged.
- `duplicate-payment-effect` increments the synthetic payment-effect counter on an identical replay.
- `order-replay-creates-duplicate` creates a new order when the same idempotency key is replayed.
- `pending-after-failed-payment` incorrectly leaves an order pending after a failed payment event.
- `provider-recovery-drops-event` acknowledges recovered synthetic delivery without persisting its effect.
- `order-replay-hides-duplicate` persists a second order but returns the original public order ID.
- `checkout-connection-error-copy` displays incorrect checkout connection error copy after a browser transport interruption.

- `order-replay-uses-current-price` returns current catalog price for an accepted order replay without mutating the stored order.
- `failed-payment-rendered-as-paid` changes only the failed payment label in the synthetic buyer UI.

`contracts/openapi.json` describes the correct behavior only. Test scenarios should assert expected business outcomes independently of that schema.
