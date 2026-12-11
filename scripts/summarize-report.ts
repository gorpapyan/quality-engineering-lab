import { writeFile } from 'node:fs/promises';
import { readReportJson, ReportingError, summarizeReport } from './report-metrics.ts';

const input = process.argv[2] ?? 'test-results/results.json';
const output = process.argv[3] ?? 'test-results/summary.json';

try {
  const summary = summarizeReport(await readReportJson(input, 'Playwright report'));
  await writeFile(output, JSON.stringify(summary, null, 2) + '\n');
  console.log(`Saved metadata-only summary of ${summary.tests.length} tests`);
} catch (error) {
  console.error(error instanceof ReportingError ? error.message : 'Could not write shard summary');
  process.exitCode = 2;
}
