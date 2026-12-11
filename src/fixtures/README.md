# Framework fixture API

Import `test` and `expect` from `src/fixtures/test.fixture.ts` in application suites. Framework unit tests use Playwright's native `test` and don't require the marketplace. All credentials and data are synthetic.

| Fixture           | API and purpose                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tenant`          | Read-only `{ tenantId, merchantToken, buyerToken, productId, priceInCents }` created for the test. Never print token fields.                                                               |
| `product`         | Read-only initial `{ id, tenantId, priceInCents }` derived from the seed, not the actual lookup response.                                                                                  |
| `catalogPage`     | Already signed in and displaying the owned product; `price` and `error` locators, `updatePrice(productId, priceInCents)` and `reload()`. Keep business assertions in the test.             |
| `catalogClient`   | Merchant `getProduct(id)`, `updatePrice(id, cents)`, and corresponding `getProductStatus` / `updatePriceStatus` for explicit negative cases.                                               |
| `buyerClient`     | Buyer `createOrder(productId, idempotencyKey)`, `getOrder(id)`, and corresponding `createOrderStatus` / `getOrderStatus`. Detailed reads require `paymentEvents` at the contract boundary. |
| `providerClient`  | Simulator `deliverPayment({ eventId, orderId, status })` and `deliverPaymentStatus(event)`.                                                                                                |
| `tenantFactory`   | Use `createTenant()` for additional tenants. Tracks in-flight provisioning and releases every known owned tenant at teardown.                                                              |
| `controlClient`   | Low-level control-plane `createTenant()` and `deleteTenant(id)`; prefer the cleanup-managed factory for setup.                                                                             |
| `frameworkConfig` | Validated target origin, request timeout, local-only capabilities. Do not include this object in diagnostics.                                                                              |

Transport wrappers validate happy-path status and Zod contracts independently. Negative status methods return the code without reading a potentially sensitive error body. API contexts are per test and per role; stable endpoint labels, status and a random request ID are the only transport diagnostic context. Raw Playwright trace files may contain synthetic auth material; keep them private unless independently sanitized.

Set `QE_BASE_URL` to an origin, `QE_REQUEST_TIMEOUT_MS` to an integer from 100 to 30000, and override the built-in synthetic `QE_CONTROL_TOKEN` or `QE_PROVIDER_TOKEN` only on a literal loopback target. Neither test control nor simulator capabilities may be used against a non-loopback target.
