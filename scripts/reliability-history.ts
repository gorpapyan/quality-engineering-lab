import { open, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isAllowedPublicArtifact } from './artifact-policy.ts';
import { executionKey, type RunProvenance } from './evidence-provenance.ts';
import { ReportingError, validateMergedSummary } from './report-metrics.ts';

type Run = Readonly<{
  provenance: RunProvenance;
  shardRunners: ReturnType<typeof validateMergedSummary>['shardRunners'];
  gatePassed: boolean;
  expectedTests: number;
  firstAttemptPasses: number;
  firstAttemptPassRate: number;
  retryAttempts: number;
  recoveredToPass: number;
  missing: number;
  unexpected: number;
  failedAttempts: number;
  timedOutAttempts: number;
  interruptedAttempts: number;
  notReportedAttempts: number;
  noAttemptTests: number;
  globalErrors: number;
  maxShardWallDurationMs: number;
}>;

export function buildReliabilityHistory(inputs: readonly unknown[]): {
  schemaVersion: 2;
  runs: Run[];
  rollup: { gatePasses: number; expectedTestExecutions: number; firstAttemptPassRate: number };
} {
  if (inputs.length < 2 || inputs.length > 100) {
    throw new ReportingError('Provide two to 100 chronological merged summaries');
  }
  const seen = new Set<string>();
  const runs = inputs.map((input): Run => {
    if (!isAllowedPublicArtifact(input)) throw new ReportingError('Historical input not screened');
    const report = validateMergedSummary(input);
    const key = executionKey(report.run.execution);
    if (seen.has(key)) throw new ReportingError('Duplicate historical run attempt');
    seen.add(key);
    const firstAttemptPasses =
      report.firstAttemptPasses -
      report.testsById.filter(
        (row) =>
          report.unexpected.includes(`${row.project}/${row.id}`) &&
          row.attempts[0]?.status === 'passed',
      ).length;
    return {
      provenance: report.run,
      shardRunners: report.shardRunners,
      gatePassed: report.gatePassed,
      expectedTests: report.expectedTests,
      firstAttemptPasses,
      firstAttemptPassRate: firstAttemptPasses / report.expectedTests,
      retryAttempts: report.metrics.retryAttempts,
      recoveredToPass: report.metrics.recoveredToPass,
      missing: report.missing.length,
      unexpected: report.unexpected.length,
      failedAttempts: report.metrics.failureSignals.reportedFailed,
      timedOutAttempts: report.metrics.failureSignals.reportedTimedOut,
      interruptedAttempts: report.metrics.failureSignals.reportedInterrupted,
      notReportedAttempts: report.metrics.failureSignals.statusNotReported,
      noAttemptTests: report.metrics.failureSignals.noAttempts,
      globalErrors: report.metrics.failureSignals.globalErrors,
      maxShardWallDurationMs: Math.max(
        ...report.shardWallDurationsMs.map(({ durationMs }) => durationMs),
      ),
    };
  });
  const expectedTestExecutions = runs.reduce((sum, run) => sum + run.expectedTests, 0);
  return {
    schemaVersion: 2,
    runs,
    rollup: {
      gatePasses: runs.filter((run) => run.gatePassed).length,
      expectedTestExecutions,
      firstAttemptPassRate:
        runs.reduce((sum, run) => sum + run.firstAttemptPasses, 0) / expectedTestExecutions,
    },
  };
}

async function readHistoryInput(path: string): Promise<unknown> {
  const file = await open(path, 'r');
  try {
    const maximumBytes = 256 * 1024;
    const stats = await file.stat();
    if (!stats.isFile() || stats.size > maximumBytes) {
      throw new ReportingError('History input must be a regular file no larger than 256 KiB');
    }
    const data = Buffer.alloc(stats.size + 1);
    let consumed = 0;
    while (consumed < data.length) {
      const { bytesRead } = await file.read(data, consumed, data.length - consumed, consumed);
      if (bytesRead === 0) break;
      consumed += bytesRead;
    }
    if (consumed !== stats.size)
      throw new ReportingError('History input size changed while reading');
    return JSON.parse(data.toString('utf8', 0, consumed));
  } finally {
    await file.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [output, ...paths] = process.argv.slice(2);
    if (!output || paths.length < 2 || paths.length > 100) {
      throw new ReportingError('Provide an output and two to 100 merged summaries (oldest first)');
    }
    const unique = new Set(paths.map((path) => resolve(path)));
    if (unique.size !== paths.length || unique.has(resolve(output))) {
      throw new ReportingError('Historical inputs and output must be distinct paths');
    }
    const inputs: unknown[] = [];
    for (const path of paths) inputs.push(await readHistoryInput(path));
    const report = buildReliabilityHistory(inputs);
    await writeFile(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    console.log(`Combined ${report.runs.length} validated reliability observations`);
  } catch (error) {
    console.error(
      error instanceof ReportingError ? error.message : 'Could not read or write history',
    );
    process.exitCode = 2;
  }
}
