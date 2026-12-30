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

The owner-approved [active ruleset](https://github.com/gorpapyan/quality-engineering-lab/settings/rules/29380712)
was read back on December 30, 2026 UTC. It requires a pull request and a current base, with six
always-run GitHub Actions job contexts:

- `quality-gates`
- `integration (1)`
- `integration (2)`
- `merged-summary`
- `defect-detection`
- `evaluation-gates`

The offline aggregate succeeds only when both evaluation jobs report success. Zero mandatory
third-party approvals support the solo-maintainer workflow; actual review findings must still
be evaluated and addressed. Confirm the live ruleset again immediately before merging. Never
bypass branch protection or silently weaken required checks.

The scheduled/manual browser compatibility job remains intentionally optional for PRs;
do not add its conditional context to the unconditional ruleset. Run the manual compatibility
workflow for the exact release candidate independently.
