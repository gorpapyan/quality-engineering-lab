import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readPlaywrightEnvironment } from './playwright-environment.ts';
import { startLab } from '../infra/lab.ts';

const args = process.argv.slice(2);
readPlaywrightEnvironment(process.env);
if (
  args.some((arg) => arg === '--trace' || (arg.startsWith('--trace=') && arg !== '--trace=off'))
) {
  throw new Error('Raw traces are disabled; use sanitized reporting instead');
}
const external = process.env.QE_EXTERNAL === '1';
const selected = args.filter((arg) => arg.startsWith('--project='));
const staging = selected.includes('--project=staging');
const evaluation = selected.includes('--project=evaluation');
if (
  evaluation &&
  (selected.length !== 1 ||
    process.env.QE_EVAL_MODE !== 'declarative' ||
    external ||
    process.env.DATABASE_URL !== undefined ||
    process.env.QE_STAGING_MODE !== undefined)
) {
  throw new Error('Run the declarative evaluation project alone in a fresh disposable lab');
}
if (
  !evaluation &&
  (process.env.QE_EVAL_MODE !== undefined || process.env.QE_EVAL_PLAN !== undefined)
) {
  throw new Error('Declarative evaluation mode and plan may run only the evaluation project');
}

if (staging && (selected.length !== 1 || process.env.QE_STAGING_MODE !== 'read-only')) {
  throw new Error('Run the staging project alone with explicit read-only mode');
}
if (!staging && process.env.QE_STAGING_MODE !== undefined)
  throw new Error('Staging mode may run only the staging project');
const offline =
  selected.length > 0 &&
  selected.every((arg) => arg === '--project=framework' || arg === '--project=agents');
const lab = external || offline || staging ? undefined : await startLab();
function failCleanup(error: unknown): never {
  if (evaluation) console.log('Independent database cleanup audit failed');
  throw error;
}
let auditedRows: number | undefined;
try {
  const exitCode = await new Promise<number>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        fileURLToPath(new URL('../node_modules/@playwright/test/cli.js', import.meta.url)),
        'test',
        ...args,
      ],
      {
        stdio: 'inherit',
        env: {
          ...process.env,
          QE_EXTERNAL: '1',
          QE_RUN_ID: randomUUID(),
          ...(lab ? { QE_VERIFY_DB_URL: lab.verifierUrl } : {}),
        },
      },
    );
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
  if (lab) {
    try {
      auditedRows = await lab.remainingRows();
      if (auditedRows !== 0) throw new Error('Test data leaked after execution');
    } catch (error) {
      failCleanup(error);
    }
  }
  process.exitCode = exitCode;
} finally {
  await lab?.close().catch(failCleanup);
  if (auditedRows !== undefined) {
    console.log(`Independent database cleanup audit: ${auditedRows} remaining test-owned rows`);
  }
}
