import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
const schema = z.object({
  stats: z.object({
    duration: z.number(),
    expected: z.number(),
    unexpected: z.number(),
    skipped: z.number(),
    flaky: z.number(),
  }),
  globalErrors: z.number(),
  tests: z.array(
    z.object({
      id: z.string(),
      project: z.string(),
      status: z.string(),
      firstAttempt: z.string(),
      durationMs: z.number(),
    }),
  ),
});
const [output, ...inputs] = process.argv.slice(2);
if (!output || inputs.length < 2) throw new Error('Use output and at least two summary inputs');
const reports = await Promise.all(
  inputs.map(async (file) => schema.parse(JSON.parse(await readFile(file, 'utf8')))),
);
const tests = reports.flatMap((report) => report.tests);
const keys = tests.map((test) => `${test.project}/${test.id}`);
if (new Set(keys).size !== keys.length) throw new Error('Duplicate test execution across shards');
const failureCount = reports.reduce(
  (sum, report) => sum + report.stats.unexpected + report.stats.flaky + report.globalErrors,
  0,
);
const merged = {
  tests: tests.length,
  firstAttemptPasses: tests.filter((test) => test.firstAttempt === 'passed').length,
  failuresOrFlakes: failureCount,
  skipped: reports.reduce((sum, report) => sum + report.stats.skipped, 0),
  testsById: tests,
};
await writeFile(output, JSON.stringify(merged, null, 2) + '\n');
console.log(`Merged ${tests.length} unique tests from ${reports.length} shards`);
if (failureCount || merged.skipped) process.exitCode = 1;
