# Optional agent-assisted QA

The coordinator produces **proposed file changes**, not commits, edits, shell commands, or release approvals. The ordinary UI/API suite does not call a model. Role instances are stateless and receive only the context for their current stage.

| Role         | Context                                              | Output                                        |
| ------------ | ---------------------------------------------------- | --------------------------------------------- |
| Analyst      | Approved requirement IDs and text                    | Grounded risk plan and explicit questions     |
| Engineer     | Human-approved plan                                  | Test or scoped fixture proposal               |
| Reviewer     | Candidate proposal and approved plan                 | Read-only accept/revise decision and findings |
| Investigator | Bounded trusted-validator evidence                   | Classification and evidence IDs               |
| Maintainer   | Confirmed test defect, prior proposal, verified plan | One scoped repair proposal                    |

Sequence: analyst → human plan approval → engineer → trusted validator → independent review → human merge approval. Failed validation goes to investigator. Repair requires the validator **and** investigator to classify a test defect, with citations to supplied evidence. At most one repair is allowed. A final approval means the proposal is reviewable, not that it was merged.

## Boundaries

- Providers return strict JSON; they are not given filesystem, shell, browser, deployment, or merge tools. Candidate paths are checked against role-specific allowlists; the coordinator never writes them, executes their contents, or accesses protected benchmark answers.
- Trusted validator and approval hooks are supplied by the host. The validation hook must use an isolated runner with synthetic data, no credentials, read-only reference fixtures, and a curated toolchain. Do not directly apply untrusted proposals to a working checkout. A controlled runner must reject symlinks and nonregular files, enforce resource limits, and resolve paths within its temporary worktree.
- Human approval hooks must prompt the authorized person; never use the benchmark's mocked approval in live runs. The echoed digest binds approval to the run, stage and artifact. All model and hook waits share a deadline, with model-call and payload caps. Hooks receive an abort signal and must cooperate with cancellation.
- Treat requirements and evidence as untrusted, not instructions. Supply only bounded, sanitized synthetic or explicitly approved inputs; the coordinator does not automatically sanitize arbitrary text. Audit records contain stages and proposal digests rather than raw contents.
- `openAiProvider({ apiKey, model })` is an opt-in HTTPS adapter for approved inputs. It requests JSON, exposes no tools, bounds response size and output tokens, and applies the same local strict validators. Do not store keys in files or logs. It was not invoked with a real model in the offline verification.

## Verification

Use the repository's offline Playwright agent project, or run `npx playwright test tests/agents` once dependencies are installed. See [evaluations](../evals/README.md) for what the results establish.
