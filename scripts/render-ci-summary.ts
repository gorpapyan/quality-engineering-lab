import { appendFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerDescription } from './evidence-provenance.ts';
import { mergedSummarySchema } from './report-metrics.ts';

export function renderCiSummary(input: unknown, screened: boolean): string {
  if (!screened) {
    return [
      '## Integration evidence unavailable',
      'No screened merged report. Check the earliest failing job; coverage is unknown.',
      '',
    ].join('\n');
  }
  const result = mergedSummarySchema.safeParse(input);
  if (!result.success) throw new Error('Invalid reliability summary');
  const report = result.data;
  const counters: [string, number][] = [
    ['Required integration tests', report.expectedTests],
    ['Reported test IDs', report.tests],
    ['First-attempt passes', report.firstAttemptPasses],
    ['Tests retried', report.metrics.testsRetried],
    ['Recovered to pass', report.metrics.recoveredToPass],
    ['Failures, flakes or global errors', report.failuresOrFlakes],
    ['Skipped', report.skipped],
    ['Missing IDs', report.missing.length],
    ['Unexpected IDs', report.unexpected.length],
  ];
  return [
    '## Integration evidence',
    '',
    `Test-result gate: ${report.gatePassed ? 'passed' : 'failed'}`,
    'See job conclusions separately for setup, cleanup and infrastructure failures.',
    '',
    '| Metric | Count |',
    '| --- | ---: |',
    ...counters.map(([label, value]) => `| ${label} | ${value} |`),
    '',
    '### Observed runner environments',
    ...report.shardRunners.map(
      ({ shard, runner }) => `- Shard ${shard}: ${runnerDescription(runner)}`,
    ),
    '',
  ].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [input] = process.argv.slice(2);
  const output = process.env.GITHUB_STEP_SUMMARY;
  if (!input || !output)
    throw new Error('Report input and GitHub summary destination are required');
  const screened = process.env.SCREENED === 'success';
  let report: unknown;
  if (screened) {
    try {
      report = JSON.parse(await readFile(input, 'utf8'));
    } catch {
      throw new Error('Screened report cannot be read');
    }
  }
  await appendFile(output, renderCiSummary(report, screened));
}
