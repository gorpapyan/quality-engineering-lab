# Interface and release policy

Quality Engineering Lab is a standalone, pre-1.0 reference framework, not an npm distribution or
production service. The package is private to prevent accidental registry publication. A public
GitHub repository is not itself a grant of additional software license rights. The owner
selected the [MIT license](../LICENSE) for the standalone lab; third-party dependencies retain
their own licenses.

## Public interfaces and compatibility

Treat documented npm commands, explicit environment flags, fixture extension guidance, reviewed
OpenAPI definitions, and versioned CI/agent JSON artifacts as the supported interfaces. Page
objects, domain client internals, fixture implementation details and scripts not documented for
external use may change as the lab evolves.

- Document breaking or changed behavior in the changelog, including required configuration
  migration and any affected test or report consumer.
- Maintain runtime/API response schemas separately from the observed SUT data. Compare the
  versioned OpenAPI baseline with the reviewed PR base and require human review of unsupported
  compatibility changes. The supported-subset guard is not exhaustive.
- Version report shapes when consumers must change. Do not silently reinterpret metrics; preserve
  the test identity, denominator and timing semantics. Old evidence records keep their original
  schema and are not rewritten to masquerade as newer results.
- Coordinate runtime/compiler/type/browser dependency upgrades in one reviewed change. Require
  clean installation, all affected checks, and migration notes rather than trusting the update
  bot's green status alone.

## Candidate and release

During 0.x development, a new minor version may introduce incompatible interface changes; a patch
version repairs behavior without deliberately breaking documented interfaces. Before a 1.0 release,
define the stable interface and its migration/deprecation policy.

A candidate must link the exact reviewed commit, successful required CI, official browser matrix,
metadata-only evidence and release checklist. Do not tag a local-only or unmerged candidate as a
verified release. Tag only the approved main revision; publish a release note with the version,
scope, tested platforms, limitations and any migration steps. A rollback uses a reviewed revert
or a previously verified tag; never rewrite the public history to hide a defect.

License selection and release publication require the repository owner's explicit decision.
See [publication and release checklist](release-checklist.md).
