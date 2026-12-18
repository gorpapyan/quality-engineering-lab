import { writeFile } from 'node:fs/promises';
import { captureRunProvenance, captureRunnerEvidence } from './capture-evidence-provenance.ts';
import { readReportJson, ReportingError, summarizeReport } from './report-metrics.ts';

const input = process.argv[2] ?? 'test-results/results.json';
const output = process.argv[3] ?? 'test-results/summary.json';
const inventoryPath = process.argv[4];

try {
  if (!inventoryPath) throw new ReportingError('An independent discovery inventory is required');
  const inventory = await readReportJson(inventoryPath, 'Expected test inventory');
  const summary = summarizeReport(await readReportJson(input, 'Playwright report'), {
    run: captureRunProvenance(inventory),
    runner: await captureRunnerEvidence(),
  });
  await writeFile(output, JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
  console.log(`Saved metadata-only summary of ${summary.tests.length} tests`);
} catch (error) {
  console.error(error instanceof ReportingError ? error.message : 'Could not write shard summary');
  process.exitCode = 2;
}
