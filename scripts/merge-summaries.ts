import { writeFile } from 'node:fs/promises';
import { captureRunProvenance } from './capture-evidence-provenance.ts';
import { loadQuarantineManifest, validateQuarantine } from './quarantine-policy.ts';
import { mergeSummaries, readReportJson, ReportingError } from './report-metrics.ts';
import { inventorySchema } from './test-inventory.ts';

try {
  const [output, inventoryPath, ...inputs] = process.argv.slice(2);
  if (!output || !inventoryPath || inputs.length < 2) {
    throw new ReportingError('Use output, expected inventory and at least two summary inputs');
  }
  const inventory = await readReportJson(inventoryPath, 'Expected test inventory');
  const reports = await Promise.all(
    inputs.map((file, index) => readReportJson(file, `Shard summary ${index + 1}`)),
  );
  const merged = mergeSummaries(inventory, reports, captureRunProvenance(inventory));
  const tracked = validateQuarantine(
    await loadQuarantineManifest(),
    inventorySchema.parse(inventory).tests,
    new Date(),
  );
  await writeFile(output, JSON.stringify(merged, null, 2) + '\n', { flag: 'wx' });
  console.log(`Triage-only quarantine entries: ${tracked}; no tests exempted`);
  console.log(`Merged ${merged.tests} unique tests from ${reports.length} shards`);
  if (!merged.gatePassed) {
    console.error(
      `Quality gate failed: ${merged.missing.length} missing; ${merged.unexpected.length} unexpected identities; ` +
        `${merged.failuresOrFlakes} unexpected/flaky outcomes or global errors; ${merged.skipped} skipped; ` +
        `${merged.firstAttemptPasses} first-attempt passes; ${merged.metrics.retryAttempts} retry attempts`,
    );
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof ReportingError ? error.message : 'Could not write merged summary');
  process.exitCode = 2;
}
