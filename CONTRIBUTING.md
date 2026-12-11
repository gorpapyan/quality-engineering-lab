# Contributing

Read [AGENTS.md](AGENTS.md), [architecture](docs/architecture.md), [test strategy](docs/test-strategy.md) and [coding standards](docs/coding-standards.md). Keep diffs scoped, use the test runner's native lifecycle, and provide evidence for behavioral changes. Run npm run verify followed by the affected integration projects. Never alter test expectations merely to pass an existing failure; investigate and document whether it is a product, infrastructure or framework defect. Review all changes to contracts, security paths and agent policies.

For a quick local smoke with a disposable lab:
`npm test -- --project=api --grep PERF-1`. The runner starts the local service and isolated
PostgreSQL automatically; this checks readiness, not production performance.
See [the runbook](docs/runbook.md) for verification and recovery.

## Review routing

The [CODEOWNERS candidate](docs/codeowners.example) shows suggested review ownership for the
framework, CI, and evaluation policies. It is deliberately not an active GitHub CODEOWNERS file.
Before activating it, confirm reviewers have appropriate repository access,
a backup maintainer is available, and review settings are documented. Branch protection remains
a repository setting; this candidate does not enforce approval.
