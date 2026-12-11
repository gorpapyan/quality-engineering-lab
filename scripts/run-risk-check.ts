import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = resolve(root, '.qe');
const discovery = resolve(directory, 'risk-discovery.json');
const output = resolve(directory, 'risk-coverage.json');
await mkdir(directory, { recursive: true });

const listed = spawnSync(
  process.execPath,
  [
    resolve(root, 'node_modules/@playwright/test/cli.js'),
    'test',
    '--list',
    '--project=api',
    '--project=contracts',
    '--project=ui',
    '--project=journeys',
    '--reporter=json',
  ],
  {
    cwd: root,
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, QE_STAGING_MODE: undefined, QE_EVAL_MODE: undefined },
  },
);
if (listed.error || listed.status !== 0) throw new Error('Risk discovery failed');
await writeFile(discovery, listed.stdout, { encoding: 'utf8', mode: 0o600 });
const report = spawnSync(
  process.execPath,
  [
    '--import',
    'tsx',
    resolve(root, 'scripts/risk-inventory.ts'),
    discovery,
    output,
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: 'inherit', timeout: 60_000 },
);
if (report.error || report.status !== 0) throw new Error('Risk evidence gate failed');
