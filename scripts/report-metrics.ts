import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
  digestInventory,
  runProvenanceSchema,
  runnerEvidenceSchema,
  type RunProvenance,
} from './evidence-provenance.ts';
import { identitySchema, inventorySchema, verifyInventory } from './test-inventory.ts';

const count = z.int().nonnegative();
const duration = z.number().nonnegative();
const outcomeSchema = z.enum(['expected', 'unexpected', 'flaky', 'skipped']);
const expectedSchema = z.enum(['passed', 'failed', 'skipped']);
const statusSchema = z.enum(['passed', 'failed', 'timedOut', 'skipped', 'interrupted']);
const statsSchema = z.strictObject({
  duration,
  expected: count,
  unexpected: count,
  flaky: count,
  skipped: count,
});
const shardSchema = z
  .strictObject({ current: z.int().positive(), total: z.int().positive() })
  .refine(({ current, total }) => current <= total);
const attemptSchema = z.strictObject({
  retry: count,
  status: statusSchema.or(z.literal('notReported')),
  durationMs: duration.nullable(),
  errorCount: count,
});
const rowsSchema = z.array(
  z.strictObject({
    ...identitySchema.shape,
    status: outcomeSchema,
    expectedStatus: expectedSchema,
    attempts: z.array(attemptSchema),
  }),
);
const firstSchema = z.strictObject({
  passed: count,
  failed: count,
  timedOut: count,
  skipped: count,
  interrupted: count,
  notReported: count,
  missing: count,
});
const metricsSchema = z.strictObject({
  firstAttempt: firstSchema,
  retryAttempts: count,
  testsRetried: count,
  recoveredToPass: count,
  failureSignals: z.strictObject({
    reportedFailed: count,
    reportedTimedOut: count,
    reportedInterrupted: count,
    statusNotReported: count,
    noAttempts: count,
    globalErrors: count,
  }),
  timing: z.strictObject({
    knownAttemptDurationMs: duration.nullable(),
    attemptsWithDuration: count,
    attemptsWithoutDuration: count,
  }),
});
export const shardSummarySchema = z.strictObject({
  schemaVersion: z.literal(2),
  provenance: z.strictObject({ run: runProvenanceSchema, runner: runnerEvidenceSchema }).nullable(),
  shard: shardSchema.nullable(),
  stats: statsSchema,
  globalErrors: count,
  tests: rowsSchema,
  metrics: metricsSchema,
});

type Attempt = z.infer<typeof attemptSchema>;
type Row = z.infer<typeof rowsSchema>[number];
type Stats = z.infer<typeof statsSchema>;
type Metrics = z.infer<typeof metricsSchema>;
export type ShardSummary = z.infer<typeof shardSummarySchema>;

const rawAttempt = z.object({
  retry: count,
  status: statusSchema.optional(),
  duration: duration.or(z.literal(-1)),
  errors: z.array(z.unknown()),
});
const rawTest = z.object({
  projectName: identitySchema.shape.project,
  status: outcomeSchema,
  expectedStatus: expectedSchema,
  results: z.array(rawAttempt),
});
const rawSuite = z
  .object({
    specs: z
      .array(z.object({ id: identitySchema.shape.id, tests: z.array(rawTest).min(1) }))
      .optional(),
    suites: z.array(z.unknown()).optional(),
  })
  .refine(({ specs, suites }) => Boolean(specs?.length || suites?.length));
const rawReport = z.object({
  stats: z.object(statsSchema.shape),
  config: z.object({ shard: shardSchema.nullable() }),
  suites: z.array(z.unknown()),
  errors: z.array(z.unknown()),
});

export class ReportingError extends Error {}

function validate<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ReportingError(`${label}: invalid or unsupported schema`);
  return result.data;
}

export async function readReportJson(file: string, label: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    throw new ReportingError(`${label}: missing, unreadable, or invalid JSON`);
  }
}

function extract(suites: unknown[]): Row[] {
  return suites.flatMap((raw) => {
    const suite = validate(rawSuite, raw, 'Playwright suite');
    const rows = (suite.specs ?? []).flatMap((spec) =>
      spec.tests.map((test) => ({
        id: spec.id,
        project: test.projectName,
        status: test.status,
        expectedStatus: test.expectedStatus,
        attempts: test.results.map(
          ({ retry, status, duration, errors }) =>
            ({
              retry,
              status: status ?? 'notReported',
              durationMs: duration === -1 ? null : duration,
              errorCount: errors.length,
            }) as const,
        ),
      })),
    );
    return [...rows, ...extract(suite.suites ?? [])];
  });
}

function expectedOutcome(attempts: Attempt[], expected: Row['expectedStatus']): Row['status'] {
  // Mirrors the pinned Playwright JSON reporter's outcome treatment of skip/interruption.
  const skippedAsExpected = attempts.some(
    ({ status }) => status === 'skipped' && expected === 'skipped',
  );
  const executed = attempts.filter(
    ({ status }) => status !== 'skipped' && status !== 'interrupted',
  );
  if (executed.length === 0) return 'skipped';
  if (executed.every(({ status }) => status === expected)) return 'expected';
  if (executed.some(({ status }) => status === expected) || skippedAsExpected) return 'flaky';
  return 'unexpected';
}

function validateRows(rows: Row[], stats: Stats): void {
  const keys = new Set<string>();
  const statuses = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
  for (const row of rows) {
    const key = JSON.stringify([row.project, row.id]);
    if (keys.has(key)) throw new ReportingError('Duplicate test identity in summary');
    keys.add(key);
    // Inventory uses project/id as a printable identifier; disallow ambiguous separators.
    if (row.id.includes('/') || row.project.includes('/')) {
      throw new ReportingError('Test identity contains an unsupported separator');
    }
    if (row.attempts.some(({ retry }, index) => retry !== index)) {
      throw new ReportingError('Test attempts must have contiguous zero-based retry indexes');
    }
    if (row.status !== expectedOutcome(row.attempts, row.expectedStatus)) {
      throw new ReportingError('Reported test outcome disagrees with observed attempts');
    }
    statuses[row.status] += 1;
  }
  for (const status of outcomeSchema.options) {
    if (stats[status] !== statuses[status]) {
      throw new ReportingError('Report counters disagree with enumerated test outcomes');
    }
  }
}

function computeMetrics(tests: Row[], globalErrors: number): Metrics {
  const counts: Metrics = {
    firstAttempt: {
      passed: 0,
      failed: 0,
      timedOut: 0,
      skipped: 0,
      interrupted: 0,
      notReported: 0,
      missing: 0,
    },
    retryAttempts: 0,
    testsRetried: 0,
    recoveredToPass: 0,
    failureSignals: {
      reportedFailed: 0,
      reportedTimedOut: 0,
      reportedInterrupted: 0,
      statusNotReported: 0,
      noAttempts: 0,
      globalErrors,
    },
    timing: {
      knownAttemptDurationMs: null,
      attemptsWithDuration: 0,
      attemptsWithoutDuration: 0,
    },
  };
  for (const { attempts, expectedStatus, status } of tests) {
    const first = attempts[0]?.status ?? 'missing';
    counts.firstAttempt[first] += 1;
    const retries = attempts.slice(1);
    counts.retryAttempts += retries.length;
    if (retries.length > 0) counts.testsRetried += 1;
    if (first === 'missing') counts.failureSignals.noAttempts += 1;
    if (
      expectedStatus === 'passed' &&
      status === 'flaky' &&
      (first === 'failed' || first === 'timedOut') &&
      retries.some((attempt) => attempt.status === 'passed')
    ) {
      counts.recoveredToPass += 1;
    }
    for (const attempt of attempts) {
      if (attempt.status === 'failed') counts.failureSignals.reportedFailed += 1;
      if (attempt.status === 'timedOut') counts.failureSignals.reportedTimedOut += 1;
      if (attempt.status === 'interrupted') counts.failureSignals.reportedInterrupted += 1;
      if (attempt.status === 'notReported') counts.failureSignals.statusNotReported += 1;
      if (attempt.durationMs === null) counts.timing.attemptsWithoutDuration += 1;
      else {
        counts.timing.attemptsWithDuration += 1;
        counts.timing.knownAttemptDurationMs =
          (counts.timing.knownAttemptDurationMs ?? 0) + attempt.durationMs;
      }
    }
  }
  return counts;
}

export function summarizeReport(
  input: unknown,
  provenance: ShardSummary['provenance'] = null,
): ShardSummary {
  const report = validate(rawReport, input, 'Playwright report');
  const tests = extract(report.suites);
  validateRows(tests, report.stats);
  const globalErrors = report.errors.length;
  return validate(
    shardSummarySchema,
    {
      schemaVersion: 2,
      provenance,
      shard: report.config.shard,
      stats: report.stats,
      globalErrors,
      tests,
      metrics: computeMetrics(tests, globalErrors),
    },
    'Shard summary',
  );
}

export const mergedSummarySchema = z.strictObject({
  schemaVersion: z.literal(2),
  run: runProvenanceSchema,
  expectedTests: count,
  tests: count,
  firstAttemptPasses: count,
  failuresOrFlakes: count,
  skipped: count,
  missing: z.array(z.string().min(1)),
  unexpected: z.array(z.string().min(1)),
  testsById: rowsSchema,
  shardWallDurationsMs: z.array(
    z.strictObject({ shard: z.int().positive(), durationMs: duration }),
  ),
  shardRunners: z.array(
    z.strictObject({ shard: z.int().positive(), runner: runnerEvidenceSchema }),
  ),
  metrics: metricsSchema,
  gatePassed: z.boolean(),
});
type MergeResult = z.infer<typeof mergedSummarySchema>;

export function mergeSummaries(
  inventoryInput: unknown,
  inputs: unknown[],
  expectedRun?: RunProvenance,
): MergeResult {
  const inventory = validate(inventorySchema, inventoryInput, 'Expected test inventory');
  if (inputs.length < 2) throw new ReportingError('At least two shard summaries are required');
  const summaries = inputs.map((input, index) =>
    validate(shardSummarySchema, input, `Shard summary ${index + 1}`),
  );
  const run = summaries[0]?.provenance?.run;
  if (!run || summaries.some((summary) => !isDeepStrictEqual(summary.provenance?.run, run))) {
    throw new ReportingError('Shard provenance is missing or comes from different run attempts');
  }
  if (run.inventorySha256 !== digestInventory(inventory.tests)) {
    throw new ReportingError('Shard inventory digest disagrees with independent discovery');
  }
  if (expectedRun && !isDeepStrictEqual(run, expectedRun)) {
    throw new ReportingError('Shard provenance disagrees with the current run and checkout');
  }
  const shards = new Set<number>();
  const shardRunners: MergeResult['shardRunners'] = [];
  const shardWallDurationsMs: MergeResult['shardWallDurationsMs'] = [];
  for (const { shard, provenance, tests, stats, metrics, globalErrors } of summaries) {
    if (!shard || shard.total !== summaries.length) {
      throw new ReportingError(
        'Shard coordinates are missing or do not cover the declared shard total',
      );
    }
    if (shards.has(shard.current)) throw new ReportingError('Duplicate shard coordinate');
    if (!provenance) throw new ReportingError('Shard runner provenance is missing');
    shards.add(shard.current);
    shardRunners.push({ shard: shard.current, runner: provenance.runner });
    shardWallDurationsMs.push({ shard: shard.current, durationMs: stats.duration });
    validateRows(tests, stats);
    if (!isDeepStrictEqual(metrics, computeMetrics(tests, globalErrors))) {
      throw new ReportingError('Summary metrics disagree with observed attempts');
    }
  }
  const tests = summaries.flatMap((report) => report.tests);
  let mismatch: ReturnType<typeof verifyInventory>;
  try {
    mismatch = verifyInventory(inventory.tests, tests);
  } catch {
    throw new ReportingError('Duplicate test identity in inventory or across shards');
  }
  const globalErrors = summaries.reduce((sum, report) => sum + report.globalErrors, 0);
  const metrics = validate(metricsSchema, computeMetrics(tests, globalErrors), 'Merged metrics');
  const failuresOrFlakes = summaries.reduce(
    (sum, report) => sum + report.stats.unexpected + report.stats.flaky + report.globalErrors,
    0,
  );
  const skipped = summaries.reduce((sum, report) => sum + report.stats.skipped, 0);
  const gatePassed =
    mismatch.missing.length === 0 &&
    mismatch.unexpected.length === 0 &&
    failuresOrFlakes === 0 &&
    skipped === 0 &&
    metrics.firstAttempt.passed === tests.length &&
    metrics.retryAttempts === 0;
  return validate(
    mergedSummarySchema,
    {
      schemaVersion: 2,
      run,
      expectedTests: inventory.tests.length,
      tests: tests.length,
      firstAttemptPasses: metrics.firstAttempt.passed,
      failuresOrFlakes,
      skipped,
      ...mismatch,
      testsById: tests.sort(
        (a, b) => a.project.localeCompare(b.project) || a.id.localeCompare(b.id),
      ),
      shardWallDurationsMs: shardWallDurationsMs.sort((a, b) => a.shard - b.shard),
      shardRunners: shardRunners.sort((a, b) => a.shard - b.shard),
      metrics,
      gatePassed,
    },
    'Merged summary',
  );
}

/** Reject forged counters before combining previously collected runs. */
export function validateMergedSummary(input: unknown): MergeResult {
  const report = validate(mergedSummarySchema, input, 'Historical merged summary');
  const rows = report.testsById;
  const stats: Stats = { duration: 0, expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
  for (const row of rows) stats[row.status] += 1;
  validateRows(rows, stats);
  const metrics = computeMetrics(rows, report.metrics.failureSignals.globalErrors);
  const observed = new Set(rows.map(({ project, id }) => `${project}/${id}`));
  const missing = new Set(report.missing);
  const unexpected = new Set(report.unexpected);
  const failuresOrFlakes = stats.unexpected + stats.flaky + metrics.failureSignals.globalErrors;
  const expectedTests = rows.length + missing.size - unexpected.size;
  const gatePassed =
    missing.size === 0 &&
    unexpected.size === 0 &&
    failuresOrFlakes === 0 &&
    stats.skipped === 0 &&
    metrics.firstAttempt.passed === rows.length &&
    metrics.retryAttempts === 0;
  if (
    report.shardWallDurationsMs.length < 2 ||
    report.shardRunners.length !== report.shardWallDurationsMs.length ||
    report.shardRunners.some(({ shard }, index) => shard !== index + 1) ||
    report.shardWallDurationsMs.some(({ shard }, index) => shard !== index + 1) ||
    expectedTests === 0 ||
    report.tests !== rows.length ||
    report.expectedTests !== expectedTests ||
    report.firstAttemptPasses !== metrics.firstAttempt.passed ||
    report.failuresOrFlakes !== failuresOrFlakes ||
    report.skipped !== stats.skipped ||
    report.gatePassed !== gatePassed ||
    !isDeepStrictEqual(report.metrics, metrics) ||
    missing.size !== report.missing.length ||
    unexpected.size !== report.unexpected.length ||
    [...missing].some((key) => observed.has(key)) ||
    [...unexpected].some((key) => !observed.has(key))
  ) {
    throw new ReportingError('Historical summary disagrees with observed evidence');
  }
  const expected = rows.filter(({ project, id }) => !unexpected.has(`${project}/${id}`));
  const missingRows = [...missing].map((key) => {
    const [project, id, ...extra] = key.split('/');
    if (!project || !id || extra.length) {
      throw new ReportingError('Historical summary disagrees with observed evidence');
    }
    return { project, id };
  });
  if (report.run.inventorySha256 !== digestInventory([...expected, ...missingRows])) {
    throw new ReportingError('Historical inventory digest disagrees with observed evidence');
  }
  return report;
}
