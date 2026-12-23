import { z } from 'zod';

import { runExecutionComparison } from './executable-comparison.ts';
import type { ExecutableReport, ExecutionArm, ExecutionRunner } from './executable-comparison.ts';
import { executableFixtureProvider } from './executable-fixture.ts';

export type StudySource = Readonly<{ revision: string; trackedTreeClean: boolean }>;
type StudyArm = Readonly<{
  arm: ExecutionArm;
  attemptedTasks: number;
  acceptedTasks: number;
  preciseDefections: number;
  expectedKnownGoodRuns: number;
  observedKnownGoodRuns: number;
  expectedDefectRuns: number;
  observedDefectRuns: number;
  knownGoodPasses: number;
  providerCalls: number;
  runnerCalls: number;
  samplePassCounts: number[];
  samplePassRateVariance: number;
  minElapsedMs: number;
  maxElapsedMs: number;
  meanElapsedMs: number;
}>;

const sourceSchema = z.strictObject({
  revision: z.string().regex(/^[a-f0-9]{40}$/),
  trackedTreeClean: z.boolean(),
});
const repetitionsSchema = z.int().min(2).max(3);
const arms: ExecutionArm[] = ['single', 'role-separated'];

function summarizeArm(arm: ExecutionArm, runs: ExecutableReport[]): StudyArm {
  const rows = runs.flatMap((report) => report.rows.filter((row) => row.arm === arm));
  const durations = rows.map((row) => row.elapsedMs);
  const good = rows.flatMap((row) =>
    row.knownGood === null ? row.repetitions : [row.knownGood, ...row.repetitions],
  );
  const samplePassCounts = runs.map(
    (report) => report.rows.filter((row) => row.arm === arm && row.passed).length,
  );
  const samplePassRates = runs.map(
    (report) =>
      report.rows.filter((row) => row.arm === arm && row.passed).length /
      report.rows.filter((row) => row.arm === arm).length,
  );
  const meanPassRate =
    samplePassRates.reduce((sum, rate) => sum + rate, 0) / samplePassRates.length;
  return {
    arm,
    attemptedTasks: rows.length,
    acceptedTasks: rows.filter((row) => row.passed).length,
    preciseDefections: rows.filter((row) => row.preciseDetection).length,
    expectedKnownGoodRuns: rows.length * 3,
    observedKnownGoodRuns: good.length,
    expectedDefectRuns: rows.length,
    observedDefectRuns: rows.filter((row) => row.seededDefect !== null).length,
    knownGoodPasses: good.filter((outcome) => outcome.status === 'passed').length,
    providerCalls: rows.reduce((sum, row) => sum + row.providerCalls, 0),
    runnerCalls: rows.reduce((sum, row) => sum + row.runnerCalls, 0),
    samplePassCounts,
    samplePassRateVariance:
      samplePassRates.reduce((sum, rate) => sum + (rate - meanPassRate) ** 2, 0) /
      samplePassRates.length,
    minElapsedMs: Math.min(...durations),
    maxElapsedMs: Math.max(...durations),
    meanElapsedMs: durations.reduce((sum, value) => sum + value, 0) / durations.length,
  };
}

/** Fixed public fixture provider only: no model credential, request or billing capability. */
export async function runOfflineExecutionStudy(
  runner: ExecutionRunner,
  repetitions: number,
  source: StudySource,
): Promise<{
  schemaVersion: 1;
  mode: 'scripted-repeatability';
  source: StudySource;
  dataset: string;
  fixtureProvider: string;
  externalModelCalls: 0;
  modelApiSpendUsd: 0;
  orderPolicy: 'alternate-by-task-and-repetition';
  runs: ExecutableReport[];
  aggregate: StudyArm[];
  passed: boolean;
}> {
  const count = repetitionsSchema.parse(repetitions);
  const validatedSource = sourceSchema.parse(source);
  const runs: ExecutableReport[] = [];
  for (let index = 0; index < count; index += 1) {
    runs.push(
      await runExecutionComparison(
        executableFixtureProvider,
        runner,
        { deadlineMs: 120_000, providerCalls: 3, outputBytes: 16_000 },
        undefined,
        index % 2 === 0 ? 'single-first' : 'role-separated-first',
      ),
    );
  }
  const first = runs[0];
  if (!first || !first.rows.length) throw new Error('Study has no observations');
  const identities = first.rows
    .map(({ taskId, arm }) => `${taskId}/${arm}`)
    .sort()
    .join('|');
  const complete = runs.every(
    (run) =>
      run.mode === 'scripted' &&
      run.modelId === first.modelId &&
      run.dataset === first.dataset &&
      run.rows
        .map(({ taskId, arm }) => `${taskId}/${arm}`)
        .sort()
        .join('|') === identities,
  );
  return {
    schemaVersion: 1,
    mode: 'scripted-repeatability',
    source: validatedSource,
    dataset: first.dataset,
    fixtureProvider: first.modelId,
    externalModelCalls: 0,
    modelApiSpendUsd: 0,
    orderPolicy: 'alternate-by-task-and-repetition',
    runs,
    aggregate: arms.map((arm) => summarizeArm(arm, runs)),
    passed:
      complete &&
      validatedSource.trackedTreeClean &&
      runs.every((run) => run.rows.every((row) => row.passed)),
  };
}
