# Security and privacy

The lab is an isolated synthetic testing environment. Use synthetic identities and credentials,
disposable local targets, parameterized queries, tenant authorization, protected simulator routes,
and cleanup scoped to test-owned records. Never expose the control API or intentional defect variants
to a shared, public, or live environment. The explicitly selected staging profile is read-only.
Do not send credentials, contract data from private projects, or real customer records to agents.

## Source and release screening

```sh
npm run secrets:check
npm run secrets:check -- --history
npm run secrets:check -- --artifacts integration-inventory.json shard-summary.json
```

- The first command checks tracked Git index blobs and their current worktree files. It catches a
  staged secret even if the worktree was repaired afterward. Stage intended new files before using
  the gate; neither ignored nor untracked files are included.
- The history command requires a full clone. It scans commit-tree paths and blobs reachable via local
  refs plus HEAD, including files deleted later. It does not inspect remote-only refs, commit or
  tag messages, reflogs, unreachable objects, or filenames outside those trees.
- Artifact mode checks explicit repository-relative JSON paths. It rejects invalid or unreadable JSON,
  symlinks, paths outside the tree, and inputs over 1 MiB. It permits only the strict schema of
  an inventory, shard summary, merged summary, or approved defect metadata. Test identity strings
  must be opaque test hashes and known project names. Canonical serialization rejects duplicate
  keys and hidden values discarded by JSON parsing. Known secret shapes are checked in raw and
  normalized JSON. These controls do not prove provenance, authenticity, or absence of all PII.
- The guard recognizes specific credential formats and sensitive filenames. It rejects source binaries,
  submodules, symlinks, unresolved stages, and oversized/unreadable files for explicit review. It
  does not find all secrets, encoded archives, arbitrary passwords, or personal data. It prints
  categories and safe paths, never matching values. Use independently maintained secret scanning
  and manual history/evidence review for publication.

If a genuine credential may have been exposed, report it privately, revoke or rotate it, evaluate the
scope (commits, logs, caches, workflow artifacts, and forks), and then remove affected references with
the repository owner's approval. Deleting a line or rewriting Git history does not revoke a credential
or remove copies.

## Workflow trust boundaries

- Fork pull requests use read-only workflow permissions and no privileged checkout, deployment
  credentials, protected secrets, or shared mutable caches. Do not switch to
  `pull_request_target` to run PR code with authority.
- Pin actions to reviewed full commit SHAs. Review upstream action and container provenance and
  pin container digests for stable hosted repeatability where supported. The CI service and
  Compose template use the same official PostgreSQL 18.7 OCI index. For updates, fetch the index
  from Docker Hub, verify its digest and supported runner architectures, and update both pins. Exact dependency versions,
  the lockfile, dependency update review, and high-severity advisory checks address different risks;
  none replaces source/provenance review. Treat updates to workflow paths and lockfiles as sensitive.
- Run only allowlisted report writers in CI. Evidence uploads are metadata summaries, test
  inventories, and deliberate-defect summaries, not raw Playwright reports, traces, screenshots,
  request/response bodies, environment dumps, or copied service logs. Treat stdout/stderr from
  untrusted workflows as potentially public too. Keep artifact retention short and independently
  review every new artifact schema and upload path.
- Agent context is untrusted. Agents propose changes only; validation hooks must be isolated and
  cannot visit production or expose protected credentials/eval keys. Normal QA jobs are offline
  with respect to model providers and do not require API keys.

See [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use) and
the [release checklist](release-checklist.md).
