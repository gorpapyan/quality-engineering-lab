# Quality Engineering Lab

A production-oriented Playwright/TypeScript quality engineering framework for a fictional marketplace.
It is independently runnable against a real Fastify REST service, merchant and buyer web UI, PostgreSQL and
a controlled payment simulator. It demonstrates architecture and evidence, not production traffic.

## Review the engineering decisions

| Evidence to inspect                                          | What it demonstrates                                                                              |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| [Two-minute technical walkthrough](docs/portfolio-review.md) | Payment replay, independent SQL oracle, incomplete-green-run detection and bounded AI test design |
| [Architecture and design decisions](docs/architecture.md)    | Layer boundaries, disposable runtime and deterministic evaluation                                 |
| [Verified execution evidence](docs/verification.md)          | Exact measured results, links to hosted CI and limitations                                        |
| [Runbook and reliability reporting](docs/runbook.md)         | Reproduction, triage, first-attempt and retry evidence                                            |

Start with the payment assertion and the CI inventory gate. Both show why the quality
architecture exists, not simply how many tests it contains.

## Why this framework

- Domain-oriented page components, typed API clients, independent Zod/OpenAPI contracts and scoped fixtures.
- Test-owned data, immutable credentials, parallel execution and an independent SQL cleanup audit.
- Controlled defect variants demonstrate whether critical tests actually detect broken behavior.
- CI enforces static checks, framework tests, sharded integration jobs, exact inventory reconciliation, controlled defect detection and scheduled browser compatibility. Retained reports contain screened metadata only.
- Five-role AI workflow proposes reviewable work, with typed artifacts, bounded execution and digest-bound approval. Normal tests run without model credentials. Scripted comparisons of single-pass and role-separated workflows exercise the same tasks; the executable evaluator runs bounded plans against the correct and deliberately defective lab.

For a code-level explanation of patterns and tradeoffs, see [design patterns](docs/design-patterns.md).
The first release has a [reviewable evidence pack](docs/evidence/release-v0.1.0.md) linked to its exact CI runs.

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
projects after the browsers are installed. For a dedicated external local DB (e.g. Docker Compose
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
src/domains/        page/components, clients, schemas
src/data/           test data factory and cleanup
src/workflows/      narrow cross-domain business actions
src/adapters/       scoped read-only independent database checks
src/fixtures/       dependency injection and test-scoped composition
tests/              framework, API, contract, UI, journey and agent checks
contracts/          reviewed OpenAPI baseline
infra/              disposable runtime lifecycle; PostgreSQL service template
agents/, evals/     optional AI protocol, structured artifacts and benchmark
scripts/            architecture and evidence checks
docs/               ADRs, strategy, standards and runbook
```

Read [architecture](docs/architecture.md), [coding standards](docs/coding-standards.md),
[test strategy](docs/test-strategy.md), [fixture extension guide](src/fixtures/README.md),
[agent workflow](agents/README.md) and [evaluation](evals/README.md).
See the [offline benchmark corpus](docs/offline-corpus.md) and [blinded human-review workflow](docs/calibration.md) for review safeguards.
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

See the [interface and release policy](docs/versioning.md), [contribution guidance](CONTRIBUTING.md), and [release checklist](docs/release-checklist.md). See the [candidate readiness review](docs/release-readiness.md) for the exact checked revision and remaining decisions. The project remains a pre-1.0 reference lab; no production deployment or npm package publication is implied.

## License

The standalone framework is available under the [MIT license](LICENSE). Third-party dependencies retain their respective licenses.
