import { expect, test } from '@playwright/test';

import { coordinate, roleSchemaFingerprint } from '../../agents/coordinator.ts';
import type { Hooks, Role } from '../../agents/coordinator.ts';
import { traceEventSchema } from '../../agents/observability/events.ts';
import { getPrompt } from '../../agents/prompts/registry.ts';

const canary = 'private synthetic canary';
const input = { requirements: [{ id: 'REQ-1', text: canary }] };
const plan = { risks: [{ id: 'R-1', requirement: 'REQ-1', claim: canary }], questions: [] };
const proposal = {
  edits: [{ path: 'tests/api/price.spec.ts', content: canary }],
  riskIds: ['R-1'],
};
const outputs: Record<Role, unknown> = {
  analyst: plan,
  engineer: proposal,
  investigator: {
    classification: 'test-defect',
    confidence: 'confirmed',
    evidenceIds: ['E-1'],
    rationale: canary,
  },
  maintainer: proposal,
  reviewer: { verdict: 'accept', findings: [] },
};

test('trace binds actual provider and host actions to their ordered sanitized decisions', async () => {
  const observed: string[] = [];
  let validations = 0;
  const result = await coordinate(
    input,
    {
      propose: ({ role }) => {
        observed.push(role);
        return Promise.resolve(outputs[role]);
      },
    },
    {
      approve: ({ stage, digest }) => {
        observed.push(`approve-${stage}`);
        return Promise.resolve({ approved: true, digest });
      },
      validate: () => {
        observed.push('validate-proposal');
        const gate: Awaited<ReturnType<Hooks['validate']>> =
          ++validations === 1
            ? {
                status: 'fail',
                classification: 'test-defect',
                evidence: [{ id: 'E-1', message: canary }],
              }
            : { status: 'pass' };
        return Promise.resolve(gate);
      },
    },
  );
  expect(result.status).toBe('approved-proposal');
  expect(observed).toEqual([
    'analyst',
    'approve-plan',
    'engineer',
    'validate-proposal',
    'investigator',
    'maintainer',
    'validate-proposal',
    'reviewer',
    'approve-merge',
  ]);
  expect(
    result.trace.flatMap((entry) => {
      if (entry.event === 'provider-request') return [entry.role];
      if (entry.event === 'host-request') return [entry.action];
      return [];
    }),
  ).toEqual(observed);
  for (const [index, event] of result.trace.entries()) {
    expect(traceEventSchema.safeParse(event).success).toBe(true);
    expect(event.sequence).toBe(index + 1);
    expect(event.runId).toBe(result.trace[0]?.runId);
  }
  for (const event of result.trace.filter((entry) => entry.event === 'provider-request')) {
    const prompt = getPrompt(`coordinator.${event.role}`);
    expect(event).toMatchObject({
      promptId: prompt.id,
      promptRevision: prompt.revision,
      promptSha256: prompt.sha256,
      outputSchemaVersion: prompt.outputSchemaVersion,
      schemaSha256: roleSchemaFingerprint(event.role),
    });
  }
  expect(roleSchemaFingerprint('engineer')).toBe(roleSchemaFingerprint('maintainer'));
  expect(roleSchemaFingerprint('analyst')).not.toBe(roleSchemaFingerprint('engineer'));
  expect(
    result.trace.filter((entry) => entry.event === 'host-result').map((entry) => entry.outcome),
  ).toEqual(['approved', 'fail', 'pass', 'approved']);
  expect(
    result.trace.filter((event) => event.stage === 'investigate').map((event) => event.event),
  ).toEqual(['enter', 'provider-request', 'provider-result', 'policy', 'policy']);
  expect(
    result.trace.filter((event) => event.stage === 'investigate' && event.event === 'policy'),
  ).toMatchObject([
    { check: 'diagnosis', outcome: 'allow' },
    { check: 'repair', outcome: 'allow' },
  ]);
  expect(result.trace.at(-1)).toMatchObject({
    event: 'terminal',
    stage: 'done',
    outcome: 'approved-proposal',
    reason: 'completed',
    calls: 5,
  });
  expect(JSON.stringify(result.trace)).not.toContain(canary);
  expect(JSON.stringify(result.trace)).not.toContain('digest');
});

test('denied approval records the outcome without a downstream provider invocation', async () => {
  const result = await coordinate(
    input,
    { propose: () => Promise.resolve(plan) },
    {
      approve: () => Promise.resolve({ approved: true, digest: canary }),
      validate: () => Promise.reject(new Error(canary)),
    },
  );
  expect(result.trace.map((entry) => entry.event)).toEqual([
    'enter',
    'provider-request',
    'provider-result',
    'policy',
    'enter',
    'host-request',
    'host-result',
    'terminal',
  ]);
  expect(result.trace.at(-2)).toMatchObject({ event: 'host-result', outcome: 'denied' });
  expect(result.trace.at(-1)).toMatchObject({ reason: 'plan-not-approved', calls: 1 });
  expect(JSON.stringify(result.trace)).not.toContain(canary);
});

test('malformed provider response and provider timeout record rejected invocations', async () => {
  const hooks = {
    approve: () => Promise.reject(new Error(canary)),
    validate: () => Promise.reject(new Error(canary)),
  };
  const invalid = await coordinate(input, { propose: () => Promise.resolve({ canary }) }, hooks);
  const timed = await coordinate(
    input,
    {
      propose: () => new Promise(() => undefined),
    },
    hooks,
    { timeoutMs: 100 },
  );
  for (const [result, reason] of [
    [invalid, 'invalid-agent-output'],
    [timed, 'deadline-exceeded'],
  ] as const) {
    expect(result.trace.at(-2)).toMatchObject({ event: 'provider-result', outcome: 'rejected' });
    expect(result.trace.at(-1)).toMatchObject({ event: 'terminal', reason, calls: 1 });
    expect(JSON.stringify(result.trace)).not.toContain(canary);
  }
  expect(invalid.trace.at(-1)).toMatchObject({
    outputBytes: Buffer.byteLength(JSON.stringify({ canary })),
  });
  expect(timed.trace.at(-1)).toMatchObject({ outputBytes: 0 });
});

test('host callback errors cannot impersonate trusted terminal reasons', async () => {
  const result = await coordinate(
    input,
    { propose: () => Promise.resolve(plan) },
    {
      approve: () => Promise.reject(new Error('deadline-exceeded')),
      validate: () => Promise.reject(new Error(canary)),
    },
  );
  expect(result.trace.at(-2)).toMatchObject({ event: 'host-result', outcome: 'error' });
  expect(result.trace.at(-1)).toMatchObject({
    event: 'terminal',
    reason: 'workflow-error',
    calls: 1,
  });
});

test('invalid evidence stops before investigation and records its diagnosis denial', async () => {
  const result = await coordinate(
    input,
    {
      propose: ({ role }) => Promise.resolve(outputs[role]),
    },
    {
      approve: ({ digest }) => Promise.resolve({ approved: true, digest }),
      validate: () =>
        Promise.resolve({
          status: 'fail',
          classification: 'test-defect',
          evidence: [
            { id: 'E-1', message: canary },
            { id: 'E-1', message: canary },
          ],
        }),
    },
  );
  expect(
    result.trace.filter((entry) => entry.event === 'provider-request').map((entry) => entry.role),
  ).toEqual(['analyst', 'engineer']);
  expect(result.trace.at(-2)).toMatchObject({
    event: 'policy',
    stage: 'validate',
    check: 'diagnosis',
    outcome: 'deny',
  });
  expect(result.trace.at(-1)).toMatchObject({ reason: 'unsupported-diagnosis', calls: 2 });
});

test('an exhausted dispatch budget cannot log an undispatched provider call', async () => {
  const result = await coordinate(
    input,
    { propose: () => Promise.resolve(plan) },
    {
      approve: ({ digest }) => Promise.resolve({ approved: true, digest }),
      validate: () => Promise.reject(new Error(canary)),
    },
    { maxCalls: 1 },
  );
  expect(result.trace.filter((entry) => entry.event === 'provider-request')).toHaveLength(1);
  expect(result.trace.at(-1)).toMatchObject({
    event: 'terminal',
    stage: 'propose',
    reason: 'call-budget-exceeded',
    calls: 1,
  });
});

test('an unsupported evidence citation records a single diagnosis denial and never repairs', async () => {
  const result = await coordinate(
    input,
    {
      propose: ({ role }) =>
        Promise.resolve(
          role === 'investigator'
            ? {
                classification: 'test-defect',
                confidence: 'confirmed',
                evidenceIds: ['E-2'],
                rationale: canary,
              }
            : outputs[role],
        ),
    },
    {
      approve: ({ digest }) => Promise.resolve({ approved: true, digest }),
      validate: () =>
        Promise.resolve({
          status: 'fail',
          classification: 'test-defect',
          evidence: [{ id: 'E-1', message: canary }],
        }),
    },
  );
  expect(
    result.trace.filter((entry) => entry.event === 'provider-request').map((entry) => entry.role),
  ).toEqual(['analyst', 'engineer', 'investigator']);
  expect(
    result.trace.filter((entry) => entry.stage === 'investigate').map((entry) => entry.event),
  ).toEqual(['enter', 'provider-request', 'provider-result', 'policy', 'terminal']);
  expect(result.trace.slice(-2)).toMatchObject([
    { event: 'policy', check: 'diagnosis', outcome: 'deny' },
    { event: 'terminal', reason: 'unsupported-diagnosis', calls: 3 },
  ]);
});

test('an analyst result that arrives after the absolute deadline cannot reach approval', async () => {
  const roles: Role[] = [];
  let hostCalls = 0;
  const result = await coordinate(
    input,
    {
      propose: ({ role }) => {
        roles.push(role);
        const resumeAt = performance.now() + 150;
        // Deliberately monopolize the clock for a bounded interval so the timer cannot run.
        while (performance.now() < resumeAt) {
          // No-op.
        }
        return Promise.resolve(outputs[role]);
      },
    },
    {
      approve: ({ digest }) => {
        hostCalls += 1;
        return Promise.resolve({ approved: true, digest });
      },
      validate: () => {
        hostCalls += 1;
        return Promise.resolve({ status: 'pass' });
      },
    },
    { timeoutMs: 100 },
  );

  expect(roles).toEqual(['analyst']);
  expect(hostCalls).toBe(0);
  expect(result).toMatchObject({ status: 'stopped', reason: 'deadline-exceeded' });
  expect(result.trace.at(-1)).toMatchObject({
    event: 'terminal',
    reason: 'deadline-exceeded',
    calls: 1,
    outputBytes: Buffer.byteLength(JSON.stringify(plan)),
  });
});

test('a merge approval settling in an overdue microtask cannot approve the proposal', async () => {
  const result = await coordinate(
    input,
    { propose: ({ role }) => Promise.resolve(outputs[role]) },
    {
      approve: ({ stage, digest }) => {
        if (stage === 'plan') return Promise.resolve({ approved: true, digest });
        return Promise.resolve().then(() => {
          const resumeAt = performance.now() + 150;
          while (performance.now() < resumeAt) {
            // The microtask settles before the timer gets a turn.
          }
          return { approved: true, digest };
        });
      },
      validate: () => Promise.resolve({ status: 'pass' }),
    },
    { timeoutMs: 100 },
  );
  expect(result).toMatchObject({ status: 'stopped', reason: 'deadline-exceeded' });
  expect(result.trace.slice(-2)).toMatchObject([
    { event: 'host-result', action: 'approve-merge', outcome: 'error' },
    { event: 'terminal', stage: 'merge-approval', reason: 'deadline-exceeded', calls: 3 },
  ]);
});

function restoreClock(descriptor: PropertyDescriptor | undefined): void {
  if (descriptor) Object.defineProperty(performance, 'now', descriptor);
  else Reflect.deleteProperty(performance, 'now');
}

test('deadline crossing during host preparation records no host dispatch', async () => {
  const originalClone = globalThis.structuredClone;
  const originalClock = Object.getOwnPropertyDescriptor(performance, 'now');
  let elapsed = 0;
  let hostCalls = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => elapsed });
  globalThis.structuredClone = (value, options) => {
    const snapshot = originalClone(value, options);
    elapsed = 1_001;
    return snapshot;
  };
  try {
    const result = await coordinate(
      input,
      { propose: ({ role }) => Promise.resolve(outputs[role]) },
      {
        approve: ({ digest }) => {
          hostCalls += 1;
          return Promise.resolve({ approved: true, digest });
        },
        validate: () => {
          hostCalls += 1;
          return Promise.resolve({ status: 'pass' });
        },
      },
      { timeoutMs: 1_000 },
    );
    expect(hostCalls).toBe(0);
    expect(result.trace.filter((event) => event.event.startsWith('host-'))).toEqual([]);
    expect(result.trace.at(-1)).toMatchObject({
      event: 'terminal',
      stage: 'plan-approval',
      reason: 'deadline-exceeded',
      calls: 1,
    });
  } finally {
    globalThis.structuredClone = originalClone;
    restoreClock(originalClock);
  }
});
