# Risk-based test strategy

The versioned [business risk register](../contracts/business-risks.json) records the requirement,
independent oracle, and expected owning integration specs. It is maintained separately from
Playwright discovery and therefore cannot be regenerated from a smaller test suite to hide missing
tests. A test in the API, contract, UI, or journey project must begin its leaf title with one
registered risk ID and a space. A risk can have multiple file/project owners and multiple distinct
tests per owner. Registered owner minimums must be met on discovery.

A **discovered** risk has every registered owner present in the selected Playwright inventory. This
does not mean tests ran or establish quality of coverage. Any planned risks have a stated gap, remain uncovered, and count in the registered denominator. A discovery
failure, unregistered risk ID, wrong owner, duplicated test, or missing required owner fails the gate.
Run `npm run risk:check` for a portable discovery-only report; the quality, merged-summary and
defect jobs validate their applicable evidence independently.

Controlled defects bind a risk to one registered API or UI test, one title filter, and one expected failure marker.
Discovery checks that the filter selects that exact test; the controlled-defect runner consumes the
same map and compares a clean baseline with the disposable defective version. Selector validation
probes do not count as controlled SUT defects.

```sh
mkdir -p .qe
node node_modules/@playwright/test/cli.js test --list --project=api --project=contracts --project=ui --project=journeys --reporter=json > .qe/discovery.json
node --import tsx scripts/risk-inventory.ts .qe/discovery.json .qe/risk-coverage.json
```

Optional `--merged-summary merged-summary.json` validates exact first-attempt green execution
identities against discovery. Optional `--defect-evidence .qe/defect-evidence.json` checks the
complete set of confirmed assertion markers against the registry. Supply only evidence from the
same checkout and execution under review; the report has no external provenance signature. Without
those inputs the report makes neither execution nor defect-detection claims. Keep the discovery
and detailed risk report local to the job; they are not covered by the public artifact allowlist.

No fake passing results, no mock core business logic. Third-party payment delivery is a controlled
simulator. Unit and framework tests cover configuration, contracts, lifecycle and diagnostics.
API checks and contract checks are fast; browser checks cover business behaviors not duplicated
unnecessarily. Full browser journey tests use a real backend. Nonfunctional coverage is scoped to
compatibility, accessible semantics and lightweight controlled performance smoke; this is not a
full security assessment or load benchmark.

PAY-5 covers a scoped synthetic provider-delivery boundary: configure a bounded number of
HTTP 503s for a pending, tenant-owned order; use an explicit sender policy with at most three
attempts and an immutable event ID. The integration tests inject a logical scheduler rather
than sleeping, observe pending API/SQL state with zero effects after each failure, observe
recovery and replay, and verify one final effect independently. Exhaustion leaves the order
pending, and another order remains unaffected. The public webhook accepts the same event
transactionally; its contract is unchanged. This is not a production provider, durable
redelivery service, process-restart guarantee, or wall-clock backoff benchmark.

PAY-6 adds browser-side transport recovery rather than replacing PAY-5 or normal E2E.
Target only the owned checkout request. Exercise a pre-commit interruption and an
acknowledgment loss after real database commit; verify stable retry identity and one persisted
order/payment effect. A11Y-2 uses the native Playwright accessibility tree to protect stable
checkout semantics; it complements, not replaces, the scoped Axe scan. Browser/device
compatibility results are separate from the base exact risk inventory, not additional
business-risk credit.

Defect variants exist only in the disposable SUT and independently change selected behavior.
Known-good tests must pass; variant tests must fail on the intended assertion, not startup.
See [assertion and scenario design](assertion-and-test-design.md) for boundary analysis, authorization decision tables, state-transition partitions and independent test oracle review. Controlled UI defects run using pinned Chromium; the exact project, test and first-attempt failure marker must match.

The integration merge gate compares every executed project/test ID to an independently generated discovery inventory from the same checkout. Duplicate, missing, unexpected, skipped and flaky results fail; a smaller green shard set is not sufficient.

## CI lanes

| Lane                    | Trigger                                        | Scope                                                                                                                                                                                                          |
| ----------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fast quality gates      | PR, main, scheduled/manual                     | Toolchain, source/privacy guards, lint, types, architecture, framework and offline agent unit tests; reviewed-base OpenAPI compatibility on PRs.                                                               |
| Sharded integration     | After quality gates                            | API and contract regression together with Chromium UI smoke and journeys; exact discovery inventory must match executed tests across both shards.                                                              |
| Controlled defects      | After quality gates                            | Expected assertion failures against fresh deliberately defective local applications, with a known-good baseline and cleanup audit.                                                                             |
| Browser compatibility   | Weekday nights and manual runs                 | Chromium, Firefox and WebKit desktop UI; critical journeys on Firefox/WebKit; focused checkout checks in emulated mobile Chrome/Safari. Exact first-attempt compatibility results reconcile against discovery. |
| Optional staging health | Explicit local invocation with approved origin | Isolated, read-only HTTPS health check. Never mixed with local suites or included in public CI.                                                                                                                |

Sharding distributes the complete integration inventory, rather than using changed-file heuristics
to omit checks. A smaller green subset is not equivalent to a complete green run.

The mobile projects emulate device characteristics; they are not real handset or native iOS/Android
tests. The checkout ARIA snapshot complements, rather than replaces, the separately owned Axe scan.
The snapshots check the blank signed-in form and stable pending-order controls without recording dynamic order values in the expectations.
