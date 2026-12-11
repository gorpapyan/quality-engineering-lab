# Risk-based test strategy

| Risk ID    | Requirement                                                                       | Oracle / test                                                                                               |
| ---------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| CAT-1      | Valid merchant price change persists                                              | UI display, reload, independent API GET                                                                     |
| CAT-2      | Invalid price rejected without modifying stored price                             | HTTP or UI error and independent GET                                                                        |
| AUTH-1     | Tenant cannot read/modify another tenant's product                                | Exact 403, owner GET unchanged                                                                              |
| ORD-1      | Same idempotency key and same product returns same order                          | Stable order ID; duplicate payload mismatch rejected                                                        |
| PAY-1      | Provider replay does not produce duplicate effect                                 | Same order state and payment effect count remains one                                                       |
| PAY-2      | Provider failure reports failed order, no duplicate effect                        | Explicit status and count                                                                                   |
| PAY-4      | Buyer sees pending before delayed provider delivery and can safely retry checkout | Browser creation and replay use same order ID; API and SQL verify pending then paid with exactly one effect |
| CONTRACT-1 | Contract defines required fields/statuses independent of runtime echo             | OpenAPI baseline, runtime schema and status tests                                                           |

No fake passing results, no mock core business logic. Third-party payment delivery is a controlled
simulator. Unit and framework tests cover configuration, contracts, lifecycle and diagnostics.
API checks and contract checks are fast; browser checks cover business behaviors not duplicated
unnecessarily. Full browser journey tests use a real backend. Nonfunctional coverage is scoped to
compatibility, accessible semantics and lightweight controlled performance smoke; this is not a
full security assessment or load benchmark.

Defect variants exist only in the disposable SUT and independently change selected behavior.
Known-good tests must pass; variant tests must fail on the intended assertion, not startup.

The integration merge gate compares every executed project/test ID to an independently generated discovery inventory from the same checkout. Duplicate, missing, unexpected, skipped and flaky results fail; a smaller green shard set is not sufficient.

## CI lanes

| Lane                    | Trigger                                        | Scope                                                                                                                                             |
| ----------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fast quality gates      | PR, main, scheduled/manual                     | Toolchain, source/privacy guards, lint, types, architecture, framework and offline agent unit tests; reviewed-base OpenAPI compatibility on PRs.  |
| Sharded integration     | After quality gates                            | API and contract regression together with Chromium UI smoke and journeys; exact discovery inventory must match executed tests across both shards. |
| Controlled defects      | After quality gates                            | Expected assertion failures against fresh deliberately defective local applications, with a known-good baseline and cleanup audit.                |
| Browser compatibility   | Weekday nights and manual runs                 | Chromium, Firefox and WebKit UI smoke. Weekdays balance feedback with CI minutes; use manual dispatch for release candidates.                     |
| Optional staging health | Explicit local invocation with approved origin | Isolated, read-only HTTPS health check. Never mixed with local suites or included in public CI.                                                   |

Sharding distributes the complete integration inventory, rather than using changed-file heuristics
to omit checks. A smaller green subset is not equivalent to a complete green run.
