# Optional Archify visualization integration

The existing [architecture overview](../architecture-overview.md) and
[five-minute walkthrough](../interview-walkthrough.md) work without any additional software.
Archify is an optional **authoring and visualization** tool, not part of the quality runner,
a product dependency, or a test oracle.

## View the diagrams

These static SVG previews are generated independently from our authored JSON, implementation
responsibilities and executable dependency policy, and checked into the repo. They render directly on GitHub, without installing or running Archify.

### Framework implementation layers

![Framework layers and test-scoped composition](framework-layers.svg)

Read this as a responsibility and composition view, not an exhaustive import graph. The
[source architecture](../architecture.md), [fixture composition](../../src/fixtures/test.fixture.ts)
and [domain modules](../../src/domains) describe the implementations.

### Enforced dependency boundaries

![Matrix of area-level dependency permissions](dependency-policy.svg)

This matrix is generated directly from the area-level allowlist in the
[architecture checker](../../scripts/check-architecture.ts). Green cells mean area-level permission,
not observed imports; file-level rules, domain ownership, selector restrictions and cycle detection
further constrain allowed edges. The contracts directory contains reference JSON, not a source importer.

### Runtime and verification

![Architecture showing test composition, execution paths, independent SQL and CI evidence](runtime-architecture.svg)

### Order replay and independent persistence verification

![Sequence showing a repeated order request with matching IDs, then independent SQL count](order-replay.svg)

### Evaluation engineering

![Evaluation evidence map with distinct benchmark denominators](evaluation-evidence.svg)

The [evaluation guide](../../evals/README.md), [offline corpus](../offline-corpus.md) and
[v0.2.0 evidence](../evidence/release-v0.2.0.md) distinguish protocol, grounded proposal,
static review and actual runtime evidence. Their denominators are deliberately not pooled.

![Executable evaluation architecture from requirement to independent score](executable-evaluation.svg)

The [comparison implementation](../../evals/executable-comparison.ts), [strict plan schema](../../evals/executable-plan.ts),
[trusted runner](../../scripts/run-executable-plan.ts), [scorer](../../evals/quality-score.ts) and
[repeatability study](../../evals/execution-study.ts) demonstrate the evidence path. The role-separated
executable arm is analyst/planner/reviewer, distinct from the five-role patch-proposal coordinator.
The study's 48 invocations are scripted fixture evidence, not live-model performance.

![Human calibration and optional live evaluation safeguarded workflows](reviewer-calibration.svg)

The [calibration protocol](../calibration.md) and [live evaluation protocol](../live-evaluation.md)
describe two separate follow-up evidence paths. Neither real independent human ratings nor
live-model results have been collected, and the default CI remains offline-only.

Regenerate with `npm run visuals:render` and check exact consistency with
`npm run visuals:check`. The layouts are deliberately static and reviewable. The matrix automatically tracks the checked-in allowlist. Interactive
Archify HTML is still pending review of the upstream bundle.

## Included candidates

- [Runtime and verification architecture](runtime.architecture.json): 11 components, including
  independently scoped browser/API/SQL paths, risk/CI evidence and the separate offline evaluator.
- [Order replay sequence](order-replay.sequence.json): explains why matching API IDs cannot
  establish persisted uniqueness. It shows the baseline and deliberately injected false-green
  variant; vertical spacing is illustrative, not measured latency.

The lab owns these authored JSON inputs. Their source citations use the exact public v0.2.0
commit `0bc73eb4d7cb19ce42c609215a99432833666d3e`, not the latest moving branch.

## Integration version and review status

Target [Archify v3.3.5](https://github.com/tt-a1i/archify/releases/tag/v3.3.5), upstream commit
[`9045d28304f325409b5170198633bb653fc203b9`](https://github.com/tt-a1i/archify/commit/9045d28304f325409b5170198633bb653fc203b9).
The authored inputs follow the published [architecture schema](https://github.com/tt-a1i/archify/blob/9045d28304f325409b5170198633bb653fc203b9/archify/schemas/architecture.schema.json)
and [sequence schema](https://github.com/tt-a1i/archify/blob/9045d28304f325409b5170198633bb653fc203b9/archify/schemas/sequence.schema.json).
Archify itself retains the upstream license and notices. No upstream executable, templates or
skill instructions are installed or copied into this repository.

Run `npm run archify:check` from a full checkout containing v0.2.0. This dependency-free
repository-side check verifies the intended source tree, declared references, graph endpoints,
sequence ordering, local drilldown and artifact targets. It does **not** replace the upstream
schema, layout, delivery or browser checks; no generated HTML is claimed until those pass.

A complete, extracted, pinned skill bundle must first undergo a read-only review in a separate
trusted workspace outside skill discovery paths. The review must include all runtime scripts,
templates, dependency declarations and installation/update behavior. Until that is complete, do
not activate the skill, run its code or publish generated artifacts.

## Optional render workflow after complete review and explicit execution approval

Use a fresh **public-only** clone of this lab, a separately reviewed local Archify v3.3.5 bundle,
no credentials, shell/agent hooks, third-party uploads or external service access. Disable vendor
update checks and notices, do not install the companion PR skill, and do not run global or latest
installers. A network-isolated workspace is required; environment flags alone are not a sandbox.

The published upstream CLI provides validate/deliver commands. After authorized review, point
`ARCHIFY_CLI` to the reviewed extracted `archify/bin/archify.mjs` outside the lab:

```sh
export ARCHIFY_UPDATE_CHECK_DISABLED=1
export ARCHIFY_UPDATE_NOTICE_DISABLED=1
mkdir -p .qe/archify
node "$ARCHIFY_CLI" validate architecture docs/archify/runtime.architecture.json --quality showcase --json
node "$ARCHIFY_CLI" deliver architecture docs/archify/runtime.architecture.json .qe/archify/runtime-architecture.html --quality showcase --json
node "$ARCHIFY_CLI" validate sequence docs/archify/order-replay.sequence.json --quality showcase --json
node "$ARCHIFY_CLI" deliver sequence docs/archify/order-replay.sequence.json .qe/archify/order-replay.html --quality showcase --json
```

Commands are a planned invocation, not evidence of execution. Confirm the exact flags against the
reviewed version and verify its native validation and artifact provenance before opening the
generated file. Inspect the diagrams at presentation size; the accepted output should preserve
all node paths and source links and show no private data or external requests. Keep outputs under
ignored `.qe/`; do not publish generated HTML, SVG, screenshots, source excerpts or video without
content and license review. Code-analysis, PR attachment, hosting and any automatic publication
are out of scope for the initial integration.
