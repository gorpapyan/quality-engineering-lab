import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { inventorySchema, verifyInventory } from './test-inventory.ts';

const schema = z.object({
  stats: z.object({
    duration: z.number(),
    expected: z.number().int().nonnegative(),
    unexpected: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    flaky: z.number().int().nonnegative(),
  }),
  globalErrors: z.number().int().nonnegative(),
  tests: z.array(
    z.object({
      id: z.string().min(1),
      project: z.string().min(1),
      status: z.enum(['expected', 'unexpected', 'flaky', 'skipped']),
      firstAttempt: z.enum(['passed', 'failed', 'timedOut', 'skipped', 'interrupted', 'missing']),
      durationMs: z.number().nonnegative(),
    }),
  ),
});

const [output, inventoryPath, ...inputs] = process.argv.slice(2);
if (!output || !inventoryPath || inputs.length < 2)
  throw new Error('Use output, expected inventory and at least two summary inputs');
const inventory = inventorySchema.parse(JSON.parse(await readFile(inventoryPath, 'utf8')));
const reports = await Promise.all(
  inputs.map(async (file) => schema.parse(JSON.parse(await readFile(file, 'utf8')))),
);
const tests = reports.flatMap((report) => report.tests);
const mismatch = verifyInventory(inventory.tests, tests);
for (const report of reports) {
  const total =
    report.stats.expected + report.stats.unexpected + report.stats.skipped + report.stats.flaky;
  if (total !== report.tests.length)
    throw new Error('Report counters differ from enumerated test identities');
  for (const status of ['expected', 'unexpected', 'flaky', 'skipped'] as const) {
    if (report.stats[status] !== report.tests.filter((test) => test.status === status).length)
      throw new Error(`Report counters disagree with ${status} test statuses`);
  }
}
const firstAttemptFailures = tests.filter((test) => test.firstAttempt !== 'passed').length;
const failureCount = reports.reduce(
  (sum, report) => sum + report.stats.unexpected + report.stats.flaky + report.globalErrors,
  0,
);
const merged = {
  expectedTests: inventory.tests.length,
  tests: tests.length,
  firstAttemptPasses: tests.length - firstAttemptFailures,
  failuresOrFlakes: failureCount,
  skipped: reports.reduce((sum, report) => sum + report.stats.skipped, 0),
  missing: mismatch.missing,
  unexpected: mismatch.unexpected,
  testsById: tests,
};
await writeFile(output, JSON.stringify(merged, null, 2) + '\n');
if (mismatch.missing.length || mismatch.unexpected.length) {
  console.error(
    `Test inventory mismatch: ${mismatch.missing.length} missing; ${mismatch.unexpected.length} unexpected`,
  );
  process.exitCode = 1;
} else {
  console.log(
    `Merged ${tests.length} unique tests from ${reports.length} shards; exact discovery inventory matched`,
  );
}
if (failureCount || merged.skipped || firstAttemptFailures) process.exitCode = 1;
