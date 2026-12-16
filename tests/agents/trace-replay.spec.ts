import { expect, test } from '@playwright/test';

import { roleSchemaFingerprint } from '../../agents/coordinator.ts';
import { coordinatorPolicyRevision } from '../../agents/guardrails/coordinator-policy.ts';
import type { TraceEventInput } from '../../agents/observability/events.ts';
import { getPrompt } from '../../agents/prompts/registry.ts';
import { replayFixtureTrace, tracePromptManifestSha256 } from '../../evals/trace-replay.ts';

const approvalFixture: TraceEventInput[] = [
  { event: 'enter', stage: 'plan' },
  {
    event: 'provider-request',
    stage: 'plan',
    role: 'analyst',
    call: 1,
    promptId: 'coordinator.analyst',
    promptRevision: getPrompt('coordinator.analyst').revision,
    promptSha256: getPrompt('coordinator.analyst').sha256,
    outputSchemaVersion: 'risk-analysis.v1',
    schemaSha256: roleSchemaFingerprint('analyst'),
  },
  { event: 'provider-result', stage: 'plan', role: 'analyst', call: 1, outcome: 'accepted' },
  { event: 'policy', stage: 'plan', check: 'grounding', outcome: 'allow' },
  { event: 'enter', stage: 'plan-approval' },
  { event: 'host-request', stage: 'plan-approval', action: 'approve-plan' },
  { event: 'host-result', stage: 'plan-approval', action: 'approve-plan', outcome: 'denied' },
  {
    event: 'terminal',
    stage: 'plan-approval',
    reason: 'plan-not-approved',
    outcome: 'stopped',
    calls: 1,
    outputBytes: 126,
  },
];

const manifest = {
  version: 1,
  sourceRevision: 'a'.repeat(40),
  datasetSha256: 'c'.repeat(64),
  policyRevision: coordinatorPolicyRevision,
  promptManifestSha256: tracePromptManifestSha256,
  schemaSha256ByRole: {
    analyst: roleSchemaFingerprint('analyst'),
    engineer: roleSchemaFingerprint('engineer'),
    reviewer: roleSchemaFingerprint('reviewer'),
    investigator: roleSchemaFingerprint('investigator'),
    maintainer: roleSchemaFingerprint('maintainer'),
  },
  runnerSha256: 'd'.repeat(64),
  rubricSha256: 'e'.repeat(64),
};

function envelope(events: readonly TraceEventInput[], observed: boolean) {
  const runId = observed
    ? '01234567-89ab-4def-9234-56789abcdef0'
    : '11234567-89ab-4def-9234-56789abcdef0';
  return events.map((event, index) => ({
    ...event,
    version: 1,
    policyRevision: coordinatorPolicyRevision,
    runId,
    sequence: index + 1,
    durationMs: observed ? index + 2 : index,
  }));
}

const expected = { manifest, events: envelope(approvalFixture, false) };

test('replays a fixture denial while normalizing only run identity and timing', () => {
  expect(
    replayFixtureTrace({ manifest, events: envelope(approvalFixture, true) }, expected),
  ).toEqual({
    outcome: 'stopped',
    reason: 'plan-not-approved',
    calls: 1,
    outputBytes: 126,
  });
});

test('rejects altered result, reason and budget evidence instead of accepting a valid-looking trace', () => {
  const events = envelope(approvalFixture, true);
  for (const changed of [
    events.map((event) =>
      event.event === 'terminal' ? { ...event, reason: 'workflow-error' } : event,
    ),
    events.map((event) => (event.event === 'terminal' ? { ...event, outputBytes: 1 } : event)),
    events.map((event) =>
      event.event === 'host-result' ? { ...event, outcome: 'approved' } : event,
    ),
  ]) {
    expect(() => replayFixtureTrace({ manifest, events: changed }, expected)).toThrow(
      'trace-fixture-mismatch',
    );
  }
});

test('rejects malformed, incomplete, cross-run and out-of-sequence evidence', () => {
  const events = envelope(approvalFixture, true);
  const corruptions = [
    events.filter((event) => event.event !== 'provider-result'),
    events.filter((event) => event.event !== 'terminal'),
    events.map((event) => (event.event === 'terminal' ? { ...event, durationMs: 0 } : event)),
    events.map((event) => (event.event === 'host-result' ? { ...event, sequence: 1 } : event)),
    events.map((event) =>
      event.event === 'host-result' ? { ...event, raw: 'synthetic-canary' } : event,
    ),
    events.map((event) =>
      event.event === 'host-result'
        ? { ...event, runId: '21234567-89ab-4def-9234-56789abcdef0' }
        : event,
    ),
  ];
  for (const changed of corruptions)
    expect(() => replayFixtureTrace({ manifest, events: changed }, expected)).toThrow();
});

test('rejects changed runner and output schema identities', () => {
  const events = envelope(approvalFixture, true);
  expect(() =>
    replayFixtureTrace(
      { manifest: { ...manifest, runnerSha256: 'f'.repeat(64) }, events },
      expected,
    ),
  ).toThrow('trace-manifest-mismatch');
  expect(() =>
    replayFixtureTrace(
      {
        manifest,
        events: events.map((event) =>
          event.event === 'provider-request' ? { ...event, schemaSha256: 'f'.repeat(64) } : event,
        ),
      },
      expected,
    ),
  ).toThrow('trace-prompt-schema-mismatch');
});

test('rejects structurally impossible evidence even when the fixture repeats it', () => {
  const events = envelope(
    approvalFixture.filter((event) => event.event !== 'policy'),
    true,
  );
  const forged = { manifest, events };
  expect(() => replayFixtureTrace(forged, forged)).toThrow('trace-illegal-transition');
  const wrongManifest = {
    ...manifest,
    schemaSha256ByRole: { ...manifest.schemaSha256ByRole, reviewer: 'f'.repeat(64) },
  };
  const wrong = { manifest: wrongManifest, events: envelope(approvalFixture, true) };
  expect(() => replayFixtureTrace(wrong, wrong)).toThrow('trace-manifest-mismatch');
});

test('repair requires prior diagnosis approval even if observed and expected traces agree', () => {
  const diagnosis = {
    event: 'policy',
    stage: 'investigate',
    check: 'diagnosis',
    outcome: 'allow',
  } as const;
  const repair = {
    event: 'policy',
    stage: 'investigate',
    check: 'repair',
    outcome: 'allow',
  } as const;
  const prefix: TraceEventInput[] = [
    ...approvalFixture.slice(0, 6),
    { event: 'host-result', stage: 'plan-approval', action: 'approve-plan', outcome: 'approved' },
    { event: 'enter', stage: 'propose' },
    {
      event: 'provider-request',
      stage: 'propose',
      role: 'engineer',
      call: 2,
      promptId: 'coordinator.engineer',
      promptRevision: getPrompt('coordinator.engineer').revision,
      promptSha256: getPrompt('coordinator.engineer').sha256,
      outputSchemaVersion: 'test-edits.v1',
      schemaSha256: roleSchemaFingerprint('engineer'),
    },
    { event: 'provider-result', stage: 'propose', role: 'engineer', call: 2, outcome: 'accepted' },
    { event: 'policy', stage: 'propose', check: 'proposal', outcome: 'allow' },
    { event: 'enter', stage: 'validate' },
    { event: 'host-request', stage: 'validate', action: 'validate-proposal' },
    { event: 'host-result', stage: 'validate', action: 'validate-proposal', outcome: 'fail' },
    { event: 'enter', stage: 'investigate' },
    {
      event: 'provider-request',
      stage: 'investigate',
      role: 'investigator',
      call: 3,
      promptId: 'coordinator.investigator',
      promptRevision: getPrompt('coordinator.investigator').revision,
      promptSha256: getPrompt('coordinator.investigator').sha256,
      outputSchemaVersion: 'diagnosis.v1',
      schemaSha256: roleSchemaFingerprint('investigator'),
    },
    {
      event: 'provider-result',
      stage: 'investigate',
      role: 'investigator',
      call: 3,
      outcome: 'accepted',
    },
  ];
  const suffix: TraceEventInput[] = [
    { event: 'enter', stage: 'repair' },
    {
      event: 'terminal',
      stage: 'repair',
      reason: 'call-budget-exceeded',
      outcome: 'stopped',
      calls: 3,
      outputBytes: 400,
    },
  ];
  const replay = (checks: readonly TraceEventInput[]) => {
    const events = [...prefix, ...checks, ...suffix];
    return replayFixtureTrace(
      { manifest, events: envelope(events, true) },
      { manifest, events: envelope(events, false) },
    );
  };
  expect(replay([diagnosis, repair])).toMatchObject({ reason: 'call-budget-exceeded' });
  expect(() => replay([repair])).toThrow('trace-invalid-policy-check');
  expect(() => replay([repair, diagnosis])).toThrow('trace-invalid-policy-check');
});
