# Quality Engineering Lab

A production-oriented Playwright/TypeScript quality engineering framework for a fictional marketplace.
It is independently runnable against a real Fastify REST service, merchant and buyer web UI, PostgreSQL and
a controlled payment simulator. It demonstrates architecture and evidence, not production traffic.

## Review the engineering decisions

| Evidence to inspect                                                | What it demonstrates                                                                              |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| [Five-minute technical walkthrough](docs/interview-walkthrough.md) | Payment replay, independent SQL oracle, incomplete-green-run detection and bounded AI test design |
| [Architecture overview and design](docs/architecture-overview.md)  | Layer boundaries, disposable runtime and deterministic evaluation                                 |
| [Verified execution evidence](docs/verification.md)                | Exact measured results, links to hosted CI and limitations                                        |
| [Runbook and reliability reporting](docs/runbook.md)               | Reproduction, triage, first-attempt and retry evidence                                            |

Start with the five-minute walkthrough. It follows a checkout retry that returns the original
order ID but creates extra database rows. Then open the architecture and evaluation diagrams to
see how the independent assertion and controlled-defect runner fit together.

v0.2.1 adds the diagrams shown below. They are not part of the earlier
[v0.2.0 release](https://github.com/gorpapyan/quality-engineering-lab/releases/tag/v0.2.0).

## Why this framework

- Domain-oriented page components, shared and domain-owned selector modules, typed API clients, independent Zod/OpenAPI contracts and scoped fixtures.
- Test-owned data, capability-specific API sessions, independent merchant/buyer browser contexts, parallel execution and independent SQL cleanup audits.
- A versioned risk register distinguishes discovered coverage, observed execution, uncovered risks, and controlled defect detection.
- Native Playwright steps, safe attempt diagnostics, exact semantic locator contracts, strict request correlation, scoped browser recovery faults and targeted cross-browser/mobile-web projects exercise the runner without replacing independent business oracles.
- CI enforces naming, import grouping, selector and implementation boundaries, framework tests, risk ownership, sharded integration, exact inventory reconciliation, controlled defects and scheduled browser compatibility. Retained reports contain screened metadata only.
- Five-role AI workflow proposes reviewable work, with typed artifacts, bounded execution and digest-bound approval. Normal tests run without model credentials. Scripted comparisons of single-pass and role-separated workflows exercise the same tasks; the executable evaluator runs bounded plans against the correct and deliberately defective lab.

For a code-level explanation of patterns and tradeoffs, see [design patterns](docs/design-patterns.md).
The initial [v0.1.0 evidence pack](docs/evidence/release-v0.1.0.md) remains unchanged.
The [v0.2.0 verification record](docs/evidence/release-v0.2.0.md) describes its verified implementation baseline and the release gates.
The latest verified mainline snapshot is recorded in [verification evidence](docs/verification.md).
The [v0.3.0 release candidate evidence](docs/evidence/release-v0.3.0.md) explains the independent
checkout assertion, CI provenance and offline evaluation boundaries.
[Framework layers, dependency boundaries, runtime and order-replay visuals](docs/archify/README.md) document the public implementation;
GitHub displays the static previews directly and the test runner does not depend on Archify.

![Framework implementation architecture](docs/archify/framework-layers.svg)

[View framework and runtime diagrams](docs/archify/README.md) · [Evaluation engineering visuals](docs/archify/README.md#evaluation-engineering).

## Quick start

Requirements: Node 24 (see `package.json`), npm, and a supported Playwright browser. Local tests use
a portable real PostgreSQL cluster. In CI the same runner can use a dedicated service container.

```bash
npm ci
npx playwright install chromium
npm run verify
npm test
npm run verify:defects
```

On a fresh Linux runner, use `npx playwright install --with-deps chromium` if required. If you already
have a supported Chromium executable, set `QE_CHROMIUM_EXECUTABLE` to its path. The bundled Chromium
from Playwright is the preferred default. The toolchain is pinned in the lockfile. The portable
PostgreSQL wrapper has beta-tagged releases; the PostgreSQL engine is a real stable version.

Useful commands:

| Command                          | Purpose                                                                                               |
| -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| npm run verify                   | formatting, lint, types, dependency graph, negative lint fixtures, framework and offline agent checks |
| npm run risk:check               | discover and validate the independent risk register; show uncovered risks                             |
| npm run test:api                 | API and independent OpenAPI response checks                                                           |
| npm run test:ui                  | UI and UI-to-API business journeys, accessibility smoke                                               |
| npm test -- --workers=1          | serial diagnostic run                                                                                 |
| npm test -- --shard=1/2          | a shard with its own disposable database                                                              |
| npm run eval:execute             | Real disposable-lab execution of scripted declarative plans; no provider credentials required         |
| npm run eval:study -- --repeat 2 | Repeatable offline comparison with complete denominators, clean-source and timing evidence            |
| npm run eval:compare             | Offline-only comparative harness; not evidence of live model performance                              |
| npm run verify:defects           | known-good vs seeded defect runs; fails if detection evidence is wrong                                |
| npm run serve:dev                | manual local demonstration on 127.0.0.1:3100                                                          |

`QE_CROSS_BROWSER=1 npm test -- --project=ui-firefox --project=ui-webkit` enables those browser
projects after the browsers are installed. The compatibility matrix also selects
`journeys-firefox`, `journeys-webkit`, `checkout-mobile-chrome`, and `checkout-mobile-safari`,
with exact first-attempt inventory reconciliation in CI. Device projects emulate mobile browsers,
not native app execution. For a dedicated external local DB (e.g. Docker Compose
under infra), set `DATABASE_URL` to the loopback `/qe` database and `QE_DISPOSABLE_DATABASE=1`.
The runner rejects other databases and checks the test tables are empty before and after the run.

The optional `QE_EXTERNAL=1` mode assumes a separately started compatible server and does not start
or stop it. The independent SQL verification case additionally needs an explicitly provided
`QE_VERIFY_DB_URL` pointing at that disposable loopback lab database. Test-only mutation capabilities are restricted to literal loopback targets. Use a
separate approved data-management adapter for another system. Do not run destructive tests against
production or shared environments.

## Design

```text
apps/api/           independent SUT and SQL migrations
src/core/           config, safe transport, resource lifecycle, bounded polling
src/domains/        page/components, clients, schemas, endpoint and selector contracts
src/ui/             shared UI selector contracts
src/data/           test data factory and cleanup
src/workflows/      narrow cross-domain business actions
src/adapters/       scoped read-only independent database checks
src/fixtures/       dependency injection and test-scoped composition
tests/              framework, API, contract, UI, journey and agent checks
contracts/          independent OpenAPI baseline and business risk register
infra/              disposable runtime lifecycle; PostgreSQL service template
agents/, evals/     optional AI protocol, structured artifacts and benchmark
scripts/            architecture and evidence checks
docs/               ADRs, strategy, standards and runbook
```

Read [architecture](docs/architecture.md), [coding standards](docs/coding-standards.md),
[test strategy](docs/test-strategy.md), [fixture extension guide](src/fixtures/README.md),
[agent workflow](agents/README.md) and [evaluation](evals/README.md).
See the [offline benchmark corpus](docs/offline-corpus.md) and [blinded human-review workflow](docs/calibration.md) for review safeguards.
See [role browser isolation](docs/role-isolation.md), [runtime selector contracts](docs/selector-runtime.md), and [domain endpoints](docs/api-endpoints.md).
Read [reporting and failure signals](docs/reporting.md), [verification evidence](docs/verification.md) for observed results and limitations, and the [operations runbook](docs/runbook.md) for failure triage and recovery.

## Safety and evidence

All data and credentials are synthetic; UI/API traces can still contain disposable session tokens.
Never publish raw traces, cookies, test reports or secrets. Hosted CI uploads metadata-only summaries.
The SUT is a testing environment, not an application to deploy publicly. See [security](SECURITY.md).

The optional OpenAI provider is not invoked by normal tests. Offline benchmark results verify
workflow controls, not live model accuracy. Reference hosted CI and three-browser results are recorded in the [verification evidence](docs/verification.md); live-model comparison remains unverified. No performance or production scalability claim
is implied by a small local smoke suite.

## Optional read-only staging smoke

Only after an actual staging origin is authorized, configure the exact HTTPS origin and run the isolated project (do not use a real production system or expose test controls):

```bash
QE_STAGING_MODE=read-only \
QE_STAGING_URL=https://staging.example.test \
QE_STAGING_ALLOWED_ORIGIN=https://staging.example.test \
npm run test:staging
```

The example domain is a placeholder, not a deployed environment. Local fixture/provider/database credentials are rejected. No staging request is executed by normal CI or local regression runs.

## Versioning and contribution

See the [interface and release policy](docs/versioning.md), [contribution guidance](CONTRIBUTING.md), and [release checklist](docs/release-checklist.md). See the [v0.2.0 verification record](docs/evidence/release-v0.2.0.md) for the checked implementation and remaining release decisions; the [initial readiness review](docs/release-readiness.md) is historical. The project remains a pre-1.0 reference lab; no production deployment or npm package publication is implied.

## License

The standalone framework is available under the [MIT license](LICENSE). Third-party dependencies retain their respective licenses.
