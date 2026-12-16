# Publication and release checklist

The lab is independently built and synthetic. It does not contain private project source,
contracts, reports, business data, or credentials. Use this checklist for the exact revision and
evidence package being considered, not the current default branch unless they match.

- [ ] Record the candidate revision and review its diff, full tracked file list, reachable history,
      releases, attribution, and license scope. Public visibility is not an open-source license.
- [ ] From a full fresh checkout, run `npm ci`, `npm run verify`,
      `npm run secrets:check -- --history`, and `npm audit --audit-level=high`.
      Inspect staged/worktree guards before commits; review every finding rather than bypassing it.
- [ ] Review older refs and service-hosted materials not covered by the scanner: commit/tag messages,
      PR discussions, cached artifacts, and release attachments. Use an independent credential
      scanner and a manual publication-boundary review; do not treat regex matches as exhaustive.
- [ ] Confirm GitHub workflows pass on the exact revision, including isolated shards, required
      inventory and merged results, deliberate-defect checks, and the official pinned browser matrix.
      Record unsupported platforms and unverified outcomes separately.
- [ ] Review action pins, container provenance, lockfile changes, the effective workflow token
      permissions, fork behavior, and branch protection settings. Do not allow unreviewed code to
      run with write privileges or scoped environment secrets.
- [ ] Review generated evidence fields and paths. Use `npm run secrets:check -- --artifacts`
      followed by the exact repository-relative JSON artifact paths. Attach only reviewed
      metadata-only evidence; no traces, screenshots, raw logs, or request bodies.
- [ ] Verify the README and release notes distinguish synthetic workload, offline scripted
      evaluations, and genuinely measured model runs. Live evaluation requires separately
      authorized provider access and an enforced spend budget.
- [ ] Obtain explicit approval for external publication, new release attachments, licensing, and
      LinkedIn communication as applicable. Verify the resulting assets and access after any
      approved publication.

Do not release if a scope, security, or provenance check is unresolved. Capture the blocker and the
evidence needed to resolve it.

## Main branch policy (active)

Before enabling protection, confirm the exact GitHub Actions status check names on a green
PR. The always-run quality workflow should require `quality-gates`, `integration (1)`,
`integration (2)`, `merged-summary` and `defect-detection`. Require pull requests and an
up-to-date branch; prohibit force pushes and deletion. Keep bypass permissions narrow and
do not add an independent approval count that would make a solo-maintained repository
impossible to update. Automated review is valuable but not a substitute for owner review.

The owner approved the [active ruleset](https://github.com/gorpapyan/quality-engineering-lab/settings/rules/29380712)
on December 12, 2026 UTC. The previously verified configuration requires a PR and a current
base, blocks force pushes and deletion, and requires the five quality job contexts above.
Zero mandatory third-party approvals support the solo-maintainer workflow.

The offline agent workflow runs for every PR, main push and manual dispatch. Its
`evaluation-gates` job succeeds only when both offline evaluation jobs report success. It is
**not yet required by the ruleset**. After observing a successful `evaluation-gates` on a PR
and obtaining owner approval, add that exact GitHub Actions check context to the ruleset.
Verify that a failed or missing aggregate blocks merge and that a healthy PR, including a
docs-only PR, receives a successful context. Until then, confirm both offline evaluation
jobs and the aggregate on the exact candidate before merging or releasing.

The scheduled/manual browser compatibility job remains intentionally optional for PRs;
do not add its conditional context to the unconditional ruleset.
