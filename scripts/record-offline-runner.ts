import { appendFile } from 'node:fs/promises';
import { captureRunnerEvidence } from './capture-evidence-provenance.ts';
import { runnerDescription } from './evidence-provenance.ts';

try {
  const destination = process.env.GITHUB_STEP_SUMMARY;
  const runner = await captureRunnerEvidence('offline');
  const description = runnerDescription(runner);
  if (destination)
    await appendFile(destination, `## Observed runner environment\n\n${description}\n`);
  else console.log(description);
} catch {
  console.error('Could not collect allowlisted offline runner evidence');
  process.exitCode = 2;
}
