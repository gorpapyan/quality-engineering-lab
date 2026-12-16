import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  comparePromptManifests,
  validateInitialPromptManifest,
} from '../evals/prompt-change-policy.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const file = 'agents/prompts/manifest.json';
// Only this reviewed pre-registry commit may initialize the manifest.
const initialBase = '2db47d0555e67b4602525a92075fcbcb55159ece';
const [base, extra] = process.argv.slice(2);
try {
  if (!base || !/^[a-f0-9]{40}$/u.test(base) || extra !== undefined)
    throw new Error('A single full reviewed base commit is required');
  const candidate: unknown = JSON.parse(
    readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'),
  );
  const git = (args: string[]): string =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  if (git(['rev-parse', `${base}^{commit}`]) !== base)
    throw new Error('Reviewed base commit not found');
  let problems: string[];
  // The initial baseline is immutable. Any later missing/deleted manifest fails closed.
  if (base === initialBase) {
    problems = validateInitialPromptManifest(candidate);
  } else {
    const original: unknown = JSON.parse(git(['show', `${base}:${file}`]));
    problems = comparePromptManifests(original, candidate);
  }
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else console.log('Reviewed prompt manifest revision check passed');
} catch {
  console.error(
    'Prompt manifest revision check failed: invalid manifest or unavailable reviewed base',
  );
  process.exitCode = 1;
}
