import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = 'evals/trace-fixture-manifest.ts';
const root = fileURLToPath(new URL('../', import.meta.url));
// Exactly one reviewed pre-manifest commit may introduce exactly the seven reviewed cases.
const initialBase = '736f7bab4d8df58d85a125a635329b3c8f079b0b';
const initialDigest = '820ca2b500bd4b53f87e4a5941bdcfea1bec291d83ffce9b8db3f902e59c12b9';
const digest = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
const git = (args: string[]): Buffer =>
  execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
const [base, extra] = process.argv.slice(2);

try {
  if (
    !base ||
    !/^[a-f0-9]{40}$/u.test(base) ||
    extra !== undefined ||
    git(['rev-parse', `${base}^{commit}`])
      .toString('utf8')
      .trim() !== base
  )
    throw new Error('invalid-reviewed-base');

  const candidate = digest(readFileSync(new URL(`../${file}`, import.meta.url)));
  const reviewed = base === initialBase ? initialDigest : digest(git(['show', `${base}:${file}`]));
  if (candidate !== reviewed) throw new Error('changed-reviewed-inventory');
  console.log('Reviewed trace fixture manifest unchanged or exact approved bootstrap');
} catch {
  console.error(
    'Trace fixture manifest gate failed: changed inventory or unavailable reviewed base',
  );
  process.exitCode = 1;
}
