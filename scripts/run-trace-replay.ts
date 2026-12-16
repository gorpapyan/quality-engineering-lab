import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { buildFixtureManifest, runTraceFixtureStudy } from '../evals/trace-fixture-study.ts';

const source = (): string =>
  execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const clean = (): boolean =>
  execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], {
    encoding: 'utf8',
  }).trim() === '';
const digest = (path: string): string =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const combine = (paths: readonly string[]): string =>
  createHash('sha256')
    .update(JSON.stringify(paths.map((path) => ({ path, sha256: digest(path) }))))
    .digest('hex');

try {
  if (process.argv.length !== 2 || !clean()) throw new Error('replay-requires-clean-tree');
  const revision = source();
  const manifest = buildFixtureManifest(
    revision,
    digest('evals/trace-fixture-dataset.ts'),
    combine([
      'agents/coordinator.ts',
      'agents/observability/events.ts',
      'agents/context/artifacts.ts',
      'agents/context/provenance.ts',
      'agents/guardrails/coordinator-policy.ts',
      'agents/prompts/registry.ts',
      'agents/prompts/manifest.json',
      'agents/prompts/text.ts',
      'package-lock.json',
      'scripts/run-trace-replay.ts',
    ]),
    combine([
      'evals/trace-fixture-manifest.ts',
      'evals/trace-fixture-study.ts',
      'evals/trace-replay.ts',
    ]),
  );
  const report = await runTraceFixtureStudy(manifest);
  const sourceUnchanged = clean() && source() === revision;
  const passed = report.passed && sourceUnchanged;
  console.log(JSON.stringify({ ...report, manifest, sourceUnchanged, passed }, null, 2));
  if (!passed) process.exitCode = 1;
} catch {
  console.error(
    'Offline trace replay could not complete; verify the exact clean source and fixture protocol.',
  );
  process.exitCode = 2;
}
