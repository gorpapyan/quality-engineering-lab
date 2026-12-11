# v0.1.0 evidence pack

The first MIT-licensed release is a standalone synthetic lab. The immutable tag
[`v0.1.0`](https://github.com/gorpapyan/quality-engineering-lab/releases/tag/v0.1.0)
and the checked main revision were `188bf88f936add456d90ae8973025548d71f2628` on
December 11, 2026. Its source tree exactly matched the reviewed licensing candidate.
The license applies to the standalone lab; third-party dependencies keep their own terms.
This record is a baseline, not a claim about later commits.

| Verification                                                                                                  | Observed result                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Final main quality CI](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48846036221)        | Passed; 107 normal checks (65 framework, 26 agent and 16 integration); exact 16-test inventory, zero remaining test-owned rows.                    |
| [Release candidate quality CI](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48845517316) | Passed; all five controlled defects failed for the expected assertion.                                                                             |
| [Official browser matrix](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48845623633)      | 12 additional checks across Chromium, Firefox and WebKit; 0 remaining test-owned DB rows.                                                          |
| [Offline agent CI](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/48845517365)             | 24 actual isolated scripted-provider invocations: 18 known-good passes and 6 intended defect detections.                                           |
| Fresh full public clone on Dec 11                                                                             | Locked install and static, framework and agent gates passed. Source/history scanner passed. npm audit reported zero known advisories at that time. |
| Independent credential scan                                                                                   | Checksum-verified Gitleaks 8.30.1 reported zero findings in all locally fetched reachable refs and tracked-tree export of the release.             |

## Reviewable example

1. [Architecture](../architecture.md) and [design patterns](../design-patterns.md) explain ownership boundaries.
2. [PAY-1 test](../../tests/api/orders.spec.ts) checks duplicate payment processing with an
   independent database oracle. [Controlled defect evidence](readiness-defects.json) illustrates
   the exact expected assertion; it is historical evidence, not a raw trace.
3. [CI inventory](../../scripts/test-inventory.ts) and [result reconciliation](../../scripts/report-metrics.ts)
   establish the expected versus observed denominator. See [reporting](../reporting.md)
   for the data definitions.
4. [Agent evaluation](../../evals/README.md) separates model proposals from independent execution
   and scoring. The public fixtures exercise tooling and guardrails, not live-model efficacy.

## Bounded public-surface review

The release tracked 133 paths. Selected known private-project identifiers, common personal
email domains and internal-connection patterns were not found in that tracked tree. Public commit
metadata uses GitHub service/no-reply email domains. A review of returned public PR titles,
descriptions and comments found two references to an unrelated private project's name only in
descriptions; the descriptions were minimized to generic private-product wording. No unrelated
private source, secret or customer records were copied. This cannot establish absence of every
form of private or third-party material, and previously observed external copies are outside the audit.

For the three release quality workflow runs, artifact metadata listed only inventory, two shard
summaries, merged summary and controlled defect evidence, each retained for seven days.
The offline agent run had no downloadable artifact. The workflow performs explicit schema and
secret screening before uploads. The release contains only GitHub's source ZIP and tar archive;
raw traces, logs and credentials are not attached. Artifact metadata does not independently prove
the payload bytes, and transient hosted logs, caches, third-party forks and every possible PII
format are not exhaustively audited.

The public code, current publication scope and release license were approved by the owner.
Actual staging, live provider efficacy, production-scale load and independently calibrated
human review are separate work. No claim of those outcomes is made.
