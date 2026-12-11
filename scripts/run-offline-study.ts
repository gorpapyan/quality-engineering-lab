import { execFileSync } from 'node:child_process';

import { runOfflineExecutionStudy } from '../evals/execution-study.ts';
import { runDeclarativePlan } from './run-executable-plan.ts';

const [flag, count, extra] = process.argv.slice(2);
if (flag !== '--repeat' || !['2', '3'].includes(count ?? '') || extra !== undefined) {
  console.error('Usage: npm run eval:study -- --repeat <2|3> (scripted only)');
  process.exitCode = 2;
} else {
  try {
    const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const isClean = (): boolean =>
      execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], {
        encoding: 'utf8',
      }).trim() === '';
    const trackedTreeClean = isClean();
    if (!trackedTreeClean) throw new Error('study-requires-clean-tree');
    const report = await runOfflineExecutionStudy(runDeclarativePlan, Number(count), {
      revision,
      trackedTreeClean,
    });
    const sourceUnchanged =
      execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() === revision &&
      isClean();
    const passed = report.passed && sourceUnchanged;
    console.log(JSON.stringify({ ...report, sourceUnchanged, passed }, null, 2));
    if (!passed) process.exitCode = 1;
  } catch {
    console.error('Offline study could not complete; verify the clean repository and lab.');
    process.exitCode = 2;
  }
}
