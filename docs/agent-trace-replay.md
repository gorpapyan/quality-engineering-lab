# Sanitized coordinator trace and deterministic fixture replay

M3 adds a second, structured trace to the existing coordinator result without changing the
legacy audit shape. It captures decisions and actual attempted dispatches from the trusted
coordinator. It is not a distributed tracing system, a signed event log, a real-model
evaluation, or security sandbox. The legacy audit includes candidate digests and is not a
public trace format; only the strict new trace and allowlisted summaries are eligible for sharing.

## Trace boundary and lifecycle

Each trace event uses schema version 1, a coordinator-generated opaque run UUID, contiguous
one-based sequence, elapsed monotonic milliseconds (clipped to the coordinator's 60-second
maximum), stage, exact policy revision and a finite event-specific payload. Provider requests
carry the intended registry prompt identity, revision, instruction digest, output-contract label
and canonical JSON Schema fingerprint of the runtime Zod role schema. This binds the intended
contract, not proof an external provider received or followed the registered instructions.
JSON Schema cannot represent every Zod refinement or transform; exact reviewed source remains
part of the evidence. No raw context, proposal body, candidate-content digest, arbitrary error
message, credential, approval token, or host log enters this trace.

A request is recorded before the protected dispatch, and a result after it finishes or is
rejected. Policy events distinguish grounded plan, permitted proposal, evidence citation,
repair permission and reviewer acceptance from schema validity. Host events distinguish
plan/merge approval and trusted validation outcomes. There is one terminal event with a
finite reason, actual dispatched provider-call count and observed JSON output bytes (including
a received over-limit response); these are not tokens, monetary cost, or provider-side usage.
Recorder failures do not authorize a protected dispatch. The recorder is in-memory only;
it is not crash-safe storage. Durable research checkpoints are a separate milestone.

## Offline replay

    npm run eval:replay

The CLI requires a clean Git checkout and rejects source mutation during the study. A separate
reviewed fixture inventory binds all seven case IDs and expected terminal stages and reasons.
Missing, duplicate, substituted or empty inventories fail before dispatch, and the PR base gate
rejects silent inventory changes. The always-run evaluation aggregate rejects any non-success
result from either evaluation job; configuring it as a required branch check is a separate
owner-approved ruleset change. It binds
the source revision, exact bytes of the public fixture dataset, fixed runner dependencies and
lockfile, evaluator and expected-fixture implementation, policy, registry prompt metadata and
all five role schema fingerprints. It runs seven scripted coordinator scenarios: healthy
approval, denied plan, forbidden path, deadline, unsupported diagnosis, authorized single
repair and exhausted call budget. The fixture independently declares the expected ordered
events and terminal result; a proposal never sees expected events or manifest. Fixture output
bytes are calculated from the scripted responses, not copied from a trace. Replay validates
strict schema, legal sequence and request/result correspondence, and compares the exact
normalized trace with the independent expectation, ignoring only run UUID and elapsed time.
Corruption or revision mismatch fails closed; no missing or failed case is removed.

The CLI prints a sanitized structured summary with each case's status, metrics and manifest,
not raw trace payloads; a replay rejection has unknown output bytes. Public fixtures are not
a secret holdout. The CLI doesn't read a provider key, call a model, execute proposed code,
perform an external merge or change a rubric. Replay of known fixture decisions is not replay
of arbitrary real agent runs. For research promotion, separately review source provenance,
adversarial cases, full regression and any independently approved held-out benchmark.

## Retention and sharing

The coordinator returns an ephemeral trace to its trusted caller. The normal CI job retains
only its allowlisted summary in logs; no runtime trace artifact, raw prompts, responses or
external credential-derived data is collected. Any future persistence requires explicit
retention and access policy plus strict schema and secret screening. Do not report these
events as evidence of live model performance, production deployment or cryptographic
authenticity.
