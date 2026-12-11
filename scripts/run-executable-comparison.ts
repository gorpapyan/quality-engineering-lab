import { runExecutionComparison } from '../evals/executable-comparison.ts';
import { executableFixtureProvider } from '../evals/executable-fixture.ts';
import { runDeclarativePlan } from './run-executable-plan.ts';

if (process.argv.length > 2) {
  console.error('Usage: npm run eval:execute (scripted provider only)');
  process.exitCode = 2;
} else {
  const report = await runExecutionComparison(executableFixtureProvider, runDeclarativePlan, {
    deadlineMs: 120_000,
    providerCalls: 3,
    outputBytes: 16_000,
  });
  console.log(JSON.stringify(report, null, 2));
  if (!report.rows.length || report.rows.some((row) => !row.passed)) process.exitCode = 1;
}
