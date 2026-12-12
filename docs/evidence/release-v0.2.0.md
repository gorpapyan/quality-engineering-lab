# v0.2.0 release candidate evidence

The independently built synthetic lab is distributed under the existing MIT license. This is a
GitHub reference project, not an npm distribution or production deployment. The version change
does not change the dependency versions.

## Verified implementation baseline

Main commit [314030096288b3fafb157f0be026d0f37fba4348](https://github.com/gorpapyan/quality-engineering-lab/commit/314030096288b3fafb157f0be026d0f37fba4348)
exactly matched reviewed PR #16 head
[19bf8b2bf3b7c2c2338197eefcc6a932a6e680ff](https://github.com/gorpapyan/quality-engineering-lab/commit/19bf8b2bf3b7c2c2338197eefcc6a932a6e680ff)
with zero file differences. These are the implementation results, not proof that a newer release
candidate ran.

| Evidence                                                                                                    | Observed                                                                                                                                                                                                         |
| ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Final main quality CI](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49022518817)      | 134 framework + 52 agent + 42 first-attempt integration checks = 228; exact 21+21 inventory, 20/20 registered risks observed, 8/8 intended controlled defects, zero exemptions and zero residual test-owned rows |
| [PR quality CI](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49022154223)              | 21 prior style negatives, 22 typed assertion negatives, 5 positive controls, 4 compiler diagnostics; reviewed-base OpenAPI check and pinned PostgreSQL                                                           |
| [Compatibility](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49022230485)              | 39 first-attempt identities across desktop Chromium, Firefox and WebKit and targeted mobile browser emulation; zero DB residue                                                                                   |
| [Scripted offline benchmark](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49022154177) | 48 isolated invocations, 36 known-good passes and 12 precise controlled fault detections; each arm 6/6 accepted tasks, zero live model calls or model spend                                                      |

All controlled defect names and failure markers are in the [reviewed registry](../../contracts/business-risks.json).
The hidden-duplicate mutant returns matching order IDs despite inserting extra rows; the scoped
SQL row count detects it. The incorrect checkout-error mutant fails at the intended exact-copy
assertion. This does not establish comprehensive mutation coverage.

## Governance and publication scope

[Main branch ruleset](https://github.com/gorpapyan/quality-engineering-lab/settings/rules/29380712)
was activated and read back on December 12, 2026 UTC: PR-only changes, current-base checks,
five required always-run GitHub Actions job contexts, no deletion/force push or bypass actor.
The independent code audit found no concrete runtime release blocker in the reviewed baseline;
architecture and discovery checks passed. That audit was not an exhaustive security assessment.

The release preparation adds an independent Gitleaks v8.30.1 tracked-source and reachable-history
scan to the quality workflow. The Linux x64 archive is pinned to the
[upstream published SHA-256](https://github.com/gitleaks/gitleaks/releases/expanded_assets/v8.30.1).
CI output reports only the outcome; raw scanner logs are deleted, never uploaded. The release
candidate must pass this gate and the other hosted workflows on its own revision. The current
implementation baseline's built-in screening is not a claim of a fresh independent scan.

Before publishing: verify the new candidate and merged main results, artifact and hosted-publication
boundaries, exact tag/tree and owner approval; see [release checklist](../release-checklist.md).
No private source, raw test reports, scanner logs, credentials, or release attachments are included.

## Limits

The synthetic provider and marketplace exercise real browser, REST and database behavior, not
live payment availability, performance at production scale, staging deployment or native devices.
The offline AI harness uses scripted plans; no live-model efficacy or independent human-review
agreement is established. Human rubric calibration is an unperformed, separate study using two
independent qualified participants. The original v0.1.0 tag and evidence are unchanged.
