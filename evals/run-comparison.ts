import { compare } from './compare.ts';
import { scriptedProvider } from './scripted-provider.ts';

if (process.argv.length > 2) {
  console.error('Usage: node --import tsx evals/run-comparison.ts (offline only)');
  process.exitCode = 2;
} else {
  const report = await compare(scriptedProvider);
  console.log(JSON.stringify(report, null, 2));
  if (report.rows.some((row) => !row.accepted || row.criticalCovered !== row.criticalTotal)) {
    process.exitCode = 1;
  }
}
