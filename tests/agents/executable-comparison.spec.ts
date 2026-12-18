import { expect, test } from '@playwright/test';
import { parseExternalDataset, runExecutionComparison } from '../../evals/executable-comparison.ts';
import type {
  ExecutableProvider,
  ExecutableRequest,
  ExecutionRunner,
} from '../../evals/executable-comparison.ts';
import { executableFixtureProvider } from '../../evals/executable-fixture.ts';
import { parseDeclarativePlan } from '../../evals/executable-plan.ts';
import type { DefectName } from '../../evals/executable-plan.ts';

const validReplay = {
  steps: [{ action: 'create-order' }, { action: 'replay-order' }, { action: 'assert-replay-id' }],
};
const failureByDefect = {
  'order-replay-creates-duplicate': 'replay-id',
  'duplicate-payment-effect': 'payment-effects',
  'pending-after-failed-payment': 'order-status',
} as const;
const scriptedRunner: ExecutionRunner = (_plan, defect) =>
  Promise.resolve(
    defect
      ? { status: 'failed', observedFailureId: failureByDefect[defect] }
      : { status: 'passed' },
  );

test('plans reject extra fields, unapproved actions, stale reads, and invalid ordering', () => {
  expect(parseDeclarativePlan(validReplay)).toEqual(validReplay);
  expect(() => parseDeclarativePlan({ ...validReplay, shell: 'true' })).toThrow();
  expect(() =>
    parseDeclarativePlan({
      steps: [
        { action: 'create-order', url: 'https://example.test' },
        ...validReplay.steps.slice(1),
      ],
    }),
  ).toThrow();
  expect(() =>
    parseDeclarativePlan({
      steps: [
        { action: 'create-order' },
        { action: 'read-order' },
        { action: 'deliver-payment', status: 'paid' },
        { action: 'assert-status', expected: 'paid' },
      ],
    }),
  ).toThrow();
  expect(() =>
    parseDeclarativePlan({
      steps: [{ action: 'create-order' }, { action: 'assert-replay-id' }],
    }),
  ).toThrow();
  expect(() =>
    parseDeclarativePlan({
      steps: [{ action: 'create-order' }, { action: 'read-order' }, { action: 'read-order' }],
    }),
  ).toThrow();
  expect(() =>
    parseDeclarativePlan({
      steps: [{ action: 'create-order' }, { action: 'exec', code: 'literal' }],
    }),
  ).toThrow();
});

test('compares three cases per arm with three good runs and one precise defect per candidate', async () => {
  const requests: ExecutableRequest[] = [];
  const defects: (DefectName | undefined)[] = [];
  const provider: ExecutableProvider = {
    ...executableFixtureProvider,
    propose: (request, signal) => {
      requests.push(request);
      return executableFixtureProvider.propose(request, signal);
    },
  };
  const runner: ExecutionRunner = (plan, defect, signal) => {
    defects.push(defect);
    return scriptedRunner(plan, defect, signal);
  };
  const report = await runExecutionComparison(provider, runner);
  expect(report.rows).toHaveLength(6);
  expect(report.aggregate).toEqual([
    {
      arm: 'single',
      tasks: 3,
      validCandidates: 3,
      fullyPassed: 3,
      preciseDetections: 3,
      providerCalls: 3,
      runnerCalls: 12,
    },
    {
      arm: 'role-separated',
      tasks: 3,
      validCandidates: 3,
      fullyPassed: 3,
      preciseDetections: 3,
      providerCalls: 9,
      runnerCalls: 12,
    },
  ]);
  expect(defects.filter((defect) => defect === undefined)).toHaveLength(18);
  expect(defects.filter((defect) => defect !== undefined)).toHaveLength(6);
  expect(JSON.stringify(requests)).not.toMatch(
    /seededDefect|rubric|expectedFailureId|duplicate-payment-effect/u,
  );
});

const unrelatedFailure: ExecutionRunner = (_plan, defect) =>
  Promise.resolve(defect ? { status: 'skipped', reason: 'infrastructure' } : { status: 'passed' });

test('infrastructure failure receives no defect detection credit', async () => {
  const report = await runExecutionComparison(executableFixtureProvider, unrelatedFailure);
  expect(report.rows.filter((row) => row.preciseDetection || row.passed)).toEqual([]);
  expect(report.rows.filter((row) => row.note === 'execution-evidence-incomplete')).toHaveLength(6);
});

test('a valid-looking but unrelated plan remains in denominator and never runs', async () => {
  const provider: ExecutableProvider = {
    ...executableFixtureProvider,
    propose: () =>
      Promise.resolve({
        steps: [
          { action: 'create-order' },
          { action: 'read-order' },
          { action: 'assert-status', expected: 'pending' },
        ],
      }),
  };
  const report = await runExecutionComparison(provider, scriptedRunner);
  expect(report.rows.filter((row) => row.candidate === 'rejected')).toHaveLength(6);
  expect(report.rows.filter((row) => row.runnerCalls !== 0)).toEqual([]);
  expect(report.aggregate.map(({ tasks, fullyPassed }) => [tasks, fullyPassed])).toEqual([
    [3, 0],
    [3, 0],
  ]);
});

const externalCases: ReturnType<typeof parseExternalDataset> = {
  schemaVersion: 1,
  cases: [
    {
      requirement: { id: 'HOST-A', text: 'Synthetic replay example A' },
      rubric: {
        defect: 'order-replay-creates-duplicate',
        expectedFailureId: 'replay-id',
        actions: parseDeclarativePlan(validReplay).steps,
      },
    },
    {
      requirement: { id: 'HOST-B', text: 'Synthetic payment example B' },
      rubric: {
        defect: 'duplicate-payment-effect',
        expectedFailureId: 'payment-effects',
        actions: [
          { action: 'create-order' },
          { action: 'deliver-payment', status: 'paid' },
          { action: 'replay-payment' },
          { action: 'read-order' },
          { action: 'assert-payment-effects', expected: 1 },
        ],
      },
    },
    {
      requirement: { id: 'HOST-C', text: 'Synthetic terminal example C' },
      rubric: {
        defect: 'pending-after-failed-payment',
        expectedFailureId: 'order-status',
        actions: [
          { action: 'create-order' },
          { action: 'deliver-payment', status: 'failed' },
          { action: 'read-order' },
          { action: 'assert-status', expected: 'failed' },
        ],
      },
    },
  ],
};

test('host-owned dataset validates distinct cases and defect-specific rubric before provider access', async () => {
  expect(parseExternalDataset(externalCases).cases).toHaveLength(3);
  expect(() =>
    parseExternalDataset({
      ...externalCases,
      cases: [...externalCases.cases.slice(0, 2), externalCases.cases[0]],
    }),
  ).toThrow('invalid-external-dataset');
  const invalid = structuredClone(externalCases);
  invalid.cases[1]!.rubric.actions = invalid.cases[1]!.rubric.actions.filter(
    (step) => step.action !== 'replay-payment',
  );
  expect(() => parseExternalDataset(invalid)).toThrow('invalid-external-dataset');
  await expect(
    runExecutionComparison(
      {
        mode: 'scripted',
        modelId: 'fixture',
        propose: () => Promise.reject(new Error('must not contact provider')),
      },
      scriptedRunner,
      undefined,
      invalid,
    ),
  ).rejects.toThrow('invalid-external-dataset');
});

function hostFixtureProvider(requests: ExecutableRequest[]): ExecutableProvider {
  const plans = new Map(externalCases.cases.map((row) => [row.requirement.id, row.rubric.actions]));
  return {
    mode: 'scripted',
    modelId: 'host-fixture',
    propose: (request) => {
      requests.push(request);
      if (request.role === 'analyst')
        return Promise.resolve({
          requirementId: request.requirement.id,
          risk: 'Independent synthetic risk',
        });
      if (request.role === 'reviewer') return Promise.resolve({ accepted: true });
      return Promise.resolve({ steps: plans.get(request.requirement.id) });
    },
  };
}

test('external dataset is fingerprinted and rubric never travels to the provider', async () => {
  const requests: ExecutableRequest[] = [];
  const provider = hostFixtureProvider(requests);
  const report = await runExecutionComparison(provider, scriptedRunner, undefined, externalCases);
  expect(report.dataset).toMatch(/^host-dataset-v1:[0-9a-f]{64}$/);
  expect(report.rows).toHaveLength(6);
  expect(report.rows.every((row) => row.passed)).toBe(true);
  expect(requests.map((r) => r.requirement.id).every((id) => id.startsWith('HOST-'))).toBe(true);
  expect(JSON.stringify(requests)).not.toMatch(
    /rubric|expectedFailureId|duplicate-payment-effect/u,
  );
});

test('a late synchronous runner result cannot schedule repetition or defect runs', async () => {
  const runner: ExecutionRunner = () => {
    const resumeAt = performance.now() + 150;
    // Stall the timer but not the monotonic clock.
    while (performance.now() < resumeAt) {
      // No-op.
    }
    return Promise.resolve({ status: 'passed' });
  };
  const report = await runExecutionComparison(executableFixtureProvider, runner, {
    deadlineMs: 100,
    providerCalls: 3,
    outputBytes: 16_000,
  });
  expect(report.rows).toHaveLength(6);
  expect(
    report.rows.map(({ runnerCalls, note, passed, knownGood }) => ({
      runnerCalls,
      note,
      passed,
      knownGood,
    })),
  ).toEqual(
    Array.from({ length: 6 }, () => ({
      runnerCalls: 1,
      note: 'deadline',
      passed: false,
      knownGood: { status: 'skipped', reason: 'deadline' },
    })),
  );
});

test('the asynchronous proposal timeout never dispatches the runner', async () => {
  const provider: ExecutableProvider = {
    ...executableFixtureProvider,
    propose: () => new Promise(() => undefined),
  };
  const report = await runExecutionComparison(provider, scriptedRunner, {
    deadlineMs: 100,
    providerCalls: 3,
    outputBytes: 16_000,
  });
  expect(report.rows).toHaveLength(6);
  expect(
    report.rows.map(({ providerCalls, runnerCalls, note, passed }) => ({
      providerCalls,
      runnerCalls,
      note,
      passed,
    })),
  ).toEqual(
    Array.from({ length: 6 }, () => ({
      providerCalls: 1,
      runnerCalls: 0,
      note: 'deadline',
      passed: false,
    })),
  );
});

const failingDispatchRunner = (): ExecutionRunner => {
  let calls = 0;
  return () => {
    const slot = calls++ % 4;
    if (slot === 0) return Promise.resolve({ status: 'passed' });
    if (slot === 1) return Promise.reject(new Error('invalid-plan'));
    if (slot === 2) return Promise.resolve({ status: 'skipped', reason: 'cleanup' });
    return Promise.resolve({ status: 'skipped', reason: 'invalid-evidence' });
  };
};

test('retains every dispatched runner outcome and never trusts thrown diagnostic text', async () => {
  const runner = failingDispatchRunner();
  const report = await runExecutionComparison(executableFixtureProvider, runner);
  expect(
    report.rows.map(
      ({
        candidate,
        runnerCalls,
        knownGood,
        repetitions,
        seededDefect,
        passed,
        preciseDetection,
      }) => ({
        candidate,
        runnerCalls,
        knownGood,
        repetitions,
        seededDefect,
        passed,
        preciseDetection,
      }),
    ),
  ).toEqual(
    Array.from({ length: 6 }, () => ({
      candidate: 'valid',
      runnerCalls: 4,
      knownGood: { status: 'passed' },
      repetitions: [
        { status: 'skipped', reason: 'infrastructure' },
        { status: 'skipped', reason: 'cleanup' },
      ],
      seededDefect: { status: 'skipped', reason: 'invalid-evidence' },
      passed: false,
      preciseDetection: false,
    })),
  );
});

test('uses host-owned provider diagnostics even when an exception names a budget', async () => {
  const provider: ExecutableProvider = {
    ...executableFixtureProvider,
    propose: () => Promise.reject(new Error('provider-call-budget')),
  };
  const report = await runExecutionComparison(provider, scriptedRunner);
  expect(
    report.rows.map(({ note, providerCalls, runnerCalls }) => ({
      note,
      providerCalls,
      runnerCalls,
    })),
  ).toEqual(
    Array.from({ length: 6 }, () => ({ note: 'provider-error', providerCalls: 1, runnerCalls: 0 })),
  );
});
