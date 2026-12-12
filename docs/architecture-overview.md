# Quality Engineering Lab at a glance

A synthetic marketplace for demonstrating test design, an independent test oracle, and honest
execution evidence. Normal Playwright testing does not depend on AI.

```mermaid
flowchart LR
  subgraph Tests["1 · Risk-based Playwright checks"]
    Specs["UI, API, contract and journey specs"]
    Fixtures["Scoped fixtures, data and cleanup"]
    Roles["Merchant and buyer browser contexts"]
    Clients["Typed API clients and bounded transport"]
    Oracle["Independent wire and read-only SQL verifiers"]
    Specs --> Fixtures
    Fixtures --> Roles
    Fixtures --> Clients
    Specs --> Oracle
  end

  subgraph Lab["2 · Disposable synthetic marketplace"]
    App["Fastify API and browser UI"]
    DB[("Real PostgreSQL")]
    App --> DB
  end
  Roles --> App
  Clients --> App
  Oracle -->|Wire response| App
  Oracle -->|Persisted state| DB

  subgraph Gates["3 · Evidence"]
    Inventory["Reviewed risk register and discovered test identities"]
    CI["First-attempt and exact shard reconciliation"]
    Faults["Known-good vs controlled-defect runs"]
    Inventory --> CI
    Inventory --> Faults
  end
  Specs -->|Discovery and results| CI
  Lab -->|Isolated variants| Faults

  subgraph Study["4 · Separate offline evaluation"]
    Proposal["Scripted test-plan proposals"]
    Executor["Validated plan, fixed trusted runner"]
    Scoring["Independent rubric and complete results"]
    Proposal --> Executor
    Executor --> Scoring
  end
  Executor -->|Fresh lab per invocation| Lab
```

- **Test code decides what to assert.** Page objects and workflows perform actions; typed clients
  validate responses. Explicit expectations and independent raw HTTP or SQL checks can reveal
  failures a convenient wrapper or response alone would miss.
- **CI checks execution, not just discovery.** The risk register assigns expected owners. The
  shard gate reconciles actual test identities and first-attempt outcomes. Controlled defects
  show that selected assertions detect intended faults; they don't measure all possible failures.
- **AI proposes; deterministic code runs.** In the offline study, fixture proposals go through the
  same plan validator and independent scoring. They cannot select arbitrary commands, credentials,
  a target or the defect variant. No live models or paid model calls are used.

## Verified evidence

On the verified main snapshot `314030096288b3fafb157f0be026d0f37fba4348` and its exact-tree
candidate:

| Run                                                                                                    | What passed                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Main CI](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49022518817)               | 228 core checks: 134 framework, 52 agent, 42 first-attempt integration; 20 registered risks with observed execution, 8 intended controlled defects, zero remaining test-owned rows           |
| [Browser compatibility](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49022230485) | 39 first-attempt compatibility tests across Chromium, Firefox, WebKit and selected emulated mobile browsers; not native mobile testing                                                       |
| [Offline evaluation](https://github.com/gorpapyan/quality-engineering-lab/actions/runs/49022154177)    | 48 isolated invocations: 36 passing known-good runs and 12 intended detections, zero external model calls or model spend; not evidence of live-model accuracy or independent human agreement |

For the design rationale, see [architecture](architecture.md) and [assertion design](assertion-and-test-design.md).
For a live explanation, see the [five-minute walkthrough](interview-walkthrough.md).
