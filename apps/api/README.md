# Synthetic marketplace

`createApp` opens a PostgreSQL pool, applies its migration transactionally under a database advisory lock, and returns an unlistened Fastify application. Its readiness endpoint probes the database. The runner owns start/stop and must close the application before stopping the database.

The merchant page offers a deliberately narrow catalog flow. The buyer checkout records the order attempt and its idempotency key in the browser session before submission. Retrying reuses the key after a reload, while starting a new order creates a new attempt. The buyer can explicitly refresh the persisted payment status. Tokens and tenant data are generated for each fixture. API access is tenant-scoped and price changes require a merchant identity. An order stores its purchase-price snapshot. Idempotency keys apply per tenant, and an event can apply the pending-to-terminal payment transition only once. Reusing a payment event ID for a different order/status produces a conflict. Authentication, provider callback handling and test fixtures are local demo infrastructure, not integrations with real accounts or payment providers.

Fixture routes are absent when the explicitly supplied control token is not present. The runner must target only an owned, disposable database with locally generated credentials. Do not enable fixture endpoints or synthetic defect modes in a deployed application.

## Synthetic regression modes

The harness can select one variant at startup and must explicitly enable a disposable test environment:

- `price-not-persisted` returns the proposed price without committing the update.
- `authorization-status-drift` returns 404 instead of the specified 403; tenant data remains inaccessible and unchanged.
- `duplicate-payment-effect` increments the synthetic payment-effect counter on an identical replay.

`contracts/openapi.json` describes the correct behavior only. Test scenarios should assert expected business outcomes independently of that schema.
