# Optional agent-assisted QA

The coordinator produces **proposed file changes**, not commits, edits, shell commands, or release approvals. The ordinary UI/API suite does not call a model. Role instances are stateless and receive only the context for their current stage.

| Role         | Context                                              | Output                                        |
| ------------ | ---------------------------------------------------- | --------------------------------------------- |
| Analyst      | Approved requirement IDs and text                    | Grounded risk plan and explicit questions     |
| Engineer     | Human-approved plan                                  | Test or scoped fixture proposal               |
| Reviewer     | Candidate proposal and approved plan                 | Read-only accept/revise decision and findings |
| Investigator | Bounded trusted-validator evidence                   | Classification, confidence and evidence IDs   |
| Maintainer   | Confirmed test defect, prior proposal, verified plan | One scoped repair proposal                    |

Sequence: analyst → human plan approval → engineer → trusted validator → independent review → human merge approval. Failed validation goes to investigator. Repair requires the validator **and** investigator to classify a test defect, with distinct citations to supplied evidence and confirmed investigator confidence. Tentative or insufficient evidence stops repair. At most one repair is allowed. A final approval means the proposal is reviewable, not that it was merged.

## Boundaries

The [deterministic policy](guardrails/coordinator-policy.ts) admits known role/stage pairs and trusted host operations only at their designated stages. Approval digests bind policy revision, run, stage and exact artifact. Agent modules may import local agent contracts, `node:crypto` and `zod` only; architecture/lint rules reject direct host capabilities. These are development-time boundaries, not an operating-system sandbox. The finite DSL runner independently refuses ambient external target, database, defect and evaluation configuration before resource allocation. See the [threat model](../docs/agent-threat-model.md).

- Providers return strict JSON; they are not given filesystem, shell, browser, deployment, or merge tools. Candidate paths are checked against role-specific allowlists; the coordinator never writes them, executes their contents, or accesses protected benchmark answers.
- Trusted validator and approval hooks are supplied by the host. The validation hook must use an isolated runner with synthetic data, no credentials, read-only reference fixtures, and a curated toolchain. Do not directly apply untrusted proposals to a working checkout. A controlled runner must reject symlinks and nonregular files, enforce resource limits, and resolve paths within its temporary worktree.
- Human approval hooks must prompt the authorized person; never use the benchmark's mocked approval in live runs. The echoed digest binds approval to the run, stage and artifact. All model and hook waits share a deadline, with model-call, per-response and cumulative output-byte caps. Hooks receive an abort signal and must cooperate with cancellation. A monotonic admission check before each protected dispatch and after each callback result prevents late results from authorizing later work; it does not forcibly interrupt same-thread blocking callbacks.
- Treat requirements and evidence as untrusted, not instructions. Supply only bounded, sanitized synthetic or explicitly approved inputs; the coordinator does not automatically sanitize arbitrary text. Audit records contain stages, proposal digests, provider role/call ordinal and schema acceptance or rejection rather than raw contents. An accepted provider result means schema-valid, not permission to apply a proposal.
- [Role prompts](role-prompts.ts) are pure instruction text for a trusted host-supplied provider. The legacy direct HTTP patch provider is removed: the patch coordinator has only offline/scripted providers in this repository. The separately [approved-budget executable-plan adapter](../docs/live-evaluation.md) is the only optional live path; it cannot submit arbitrary code patches.

## Trusted context admission

[Run-scoped context envelopes](context/provenance.ts) bind a schema version, opaque artifact and
run UUID, SHA-256 of the validated payload, origin, permitted recipient role and purpose. The
coordinator issues and consumes them once before a provider call. A cross-run, forged, replayed,
misrouted, duplicate or oversized envelope fails closed. The provider receives only the existing
role-specific JSON projection, not provenance metadata or unrelated host evidence. This is an
in-process trust boundary: it assumes the host and validation hook supply authorized synthetic
content. A digest is not a signature, the envelope version is not a source revision, and validation
does not detect every sensitive value or malicious instruction in free text.

## Versioned prompts

The [prompt registry](prompts/registry.ts) binds each shipped coordinator and executable-adapter
prompt to an immutable ID, explicit revision, exact instruction SHA-256, output contract version and
required evaluation case IDs. Only rendered instructions reach the provider; evaluation IDs and
rubrics stay host-side. The live executable adapter keeps its independent strict request/output
schemas and tools-disabled transport. Registry validation rejects unknown IDs, stale instruction
bytes and invalid metadata. Independent tests cross-check required case mappings and exercise
scripted results. The reviewed-base manifest comparison requires a revision increment for a change
in instruction digest, output contract version or evaluation bindings and rejects removed IDs.

Proof is offline: the tests establish registry and protocol integrity, not a prompt's effectiveness
on an actual model. Changes to real models or live transport require separate authorization.

## Verification

Use the repository's offline Playwright agent project, or run `npx playwright test tests/agents` once dependencies are installed. See [evaluations](../evals/README.md) for what the results establish.

## Structured observability

Coordinator results include a versioned, sanitized `trace` in addition to their compatible
legacy audit. Trace events bind each attempted provider dispatch to its intended prompt and
actual JSON Schema projection, and record host decisions, policy outcomes, budgets and the
terminal reason. Use the [fixture replay protocol](../docs/agent-trace-replay.md) to check
ordered evidence without a model call. Keep legacy audit and candidate contents out of
public reports.
