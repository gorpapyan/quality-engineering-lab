import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';

const statsSchema = z.object({
  duration: z.number(),
  expected: z.number(),
  unexpected: z.number(),
  skipped: z.number(),
  flaky: z.number(),
});
const testSchema = z.object({
  projectName: z.string(),
  status: z.string(),
  results: z.array(z.object({ status: z.string(), duration: z.number() })),
});
const suiteSchema = z.object({
  specs: z.array(z.object({ id: z.string(), tests: z.array(testSchema) })).optional(),
  suites: z.array(z.unknown()).optional(),
});
type SummaryTest = {
  id: string;
  project: string;
  status: string;
  firstAttempt: string;
  durationMs: number;
};
function extract(suites: unknown[]): SummaryTest[] {
  return suites.flatMap((raw) => {
    const suite = suiteSchema.parse(raw);
    return [
      ...(suite.specs ?? []).flatMap((spec) =>
        spec.tests.map((test) => ({
          id: spec.id,
          project: test.projectName,
          status: test.status,
          firstAttempt: test.results[0]?.status ?? 'missing',
          durationMs: test.results.reduce((sum, result) => sum + result.duration, 0),
        })),
      ),
      ...extract(suite.suites ?? []),
    ];
  });
}
const input = process.argv[2] ?? 'test-results/results.json';
const output = process.argv[3] ?? 'test-results/summary.json';
const report = z
  .object({ stats: statsSchema, suites: z.array(z.unknown()), errors: z.array(z.unknown()) })
  .parse(JSON.parse(await readFile(input, 'utf8')));
const tests = extract(report.suites);
await writeFile(
  output,
  JSON.stringify({ stats: report.stats, globalErrors: report.errors.length, tests }, null, 2) +
    '\n',
);
console.log(`Saved metadata-only summary of ${tests.length} tests`);
