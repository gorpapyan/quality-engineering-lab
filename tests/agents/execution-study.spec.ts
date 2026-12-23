import { expect, test } from '@playwright/test';

import type { ExecutionRunner } from '../../evals/executable-comparison.ts';
import { runOfflineExecutionStudy } from '../../evals/execution-study.ts';

const failureIds = {
  'order-replay-creates-duplicate': 'replay-id',
  'duplicate-payment-effect': 'payment-effects',
  'pending-after-failed-payment': 'order-status',
} as const;
const source = { revision: 'a'.repeat(40), trackedTreeClean: true };

const correctRunner: ExecutionRunner = (_plan, defect) =>
  Promise.resolve(
    defect ? { status: 'failed', observedFailureId: failureIds[defect] } : { status: 'passed' },
  );
const crashRunner: ExecutionRunner = (_plan, defect) =>
  Promise.resolve(defect ? { status: 'skipped', reason: 'infrastructure' } : { status: 'passed' });

test('two scripted repetitions preserve each task and execution denominator', async () => {
  const study = await runOfflineExecutionStudy(correctRunner, 2, source);
  expect(study.passed).toBe(true);
  expect(study.mode).toBe('scripted-repeatability');
  expect(study.externalModelCalls).toBe(0);
  expect(study.modelApiSpendUsd).toBe(0);
  expect(study.runs).toHaveLength(2);
  expect(study.aggregate).toMatchObject([
    {
      arm: 'single',
      attemptedTasks: 6,
      acceptedTasks: 6,
      preciseDefections: 6,
      expectedKnownGoodRuns: 18,
      observedKnownGoodRuns: 18,
      expectedDefectRuns: 6,
      observedDefectRuns: 6,
      knownGoodPasses: 18,
      runnerCalls: 24,
      providerCalls: 6,
      samplePassCounts: [3, 3],
      samplePassRateVariance: 0,
    },
    {
      arm: 'role-separated',
      attemptedTasks: 6,
      acceptedTasks: 6,
      preciseDefections: 6,
      expectedKnownGoodRuns: 18,
      observedKnownGoodRuns: 18,
      expectedDefectRuns: 6,
      observedDefectRuns: 6,
      knownGoodPasses: 18,
      runnerCalls: 24,
      providerCalls: 18,
      samplePassCounts: [3, 3],
      samplePassRateVariance: 0,
    },
  ]);
});

test('each repeated task swaps which arm runs first and retains observed order', async () => {
  const study = await runOfflineExecutionStudy(correctRunner, 3, source);
  expect(study.orderPolicy).toBe('alternate-by-task-and-repetition');
  const [first, second, third] = study.runs.map((run) =>
    run.rows.map(({ taskId, arm }) => ({ taskId, arm })),
  );
  expect(first).toEqual(third);
  expect(first?.map(({ taskId }) => taskId)).toEqual(second?.map(({ taskId }) => taskId));
  expect(first?.map(({ arm }) => arm)).toEqual([
    'single',
    'role-separated',
    'role-separated',
    'single',
    'single',
    'role-separated',
  ]);
  expect(second?.map(({ arm }) => arm)).toEqual([
    'role-separated',
    'single',
    'single',
    'role-separated',
    'role-separated',
    'single',
  ]);
});

test('unexpected failure is not a precise detection and remains in sample denominator', async () => {
  const study = await runOfflineExecutionStudy(crashRunner, 2, source);
  expect(study.passed).toBe(false);
  expect(study.aggregate).toMatchObject([
    { attemptedTasks: 6, acceptedTasks: 0, preciseDefections: 0, samplePassCounts: [0, 0] },
    { attemptedTasks: 6, acceptedTasks: 0, preciseDefections: 0, samplePassCounts: [0, 0] },
  ]);
});

test('uncommitted source and out-of-bounds repeats cannot count as a verified study', async () => {
  const study = await runOfflineExecutionStudy(correctRunner, 2, {
    ...source,
    trackedTreeClean: false,
  });
  expect(study.passed).toBe(false);
  await expect(runOfflineExecutionStudy(correctRunner, 4, source)).rejects.toThrow();
});
