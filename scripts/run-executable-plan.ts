import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { parseDeclarativePlan } from '../evals/executable-plan.js';
import type { Outcome } from '../evals/quality-score.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const marker =
  /^(?:Error: )?QE_EVAL_ASSERTION:(replay-id|payment-effects|order-status|db-payment)(?:\r?\n|$)/u;
const trustedTest = 'trusted declarative evaluation';
const cleanupLine = 'Independent database cleanup audit: 0 remaining test-owned rows';
const PLAN_BYTES = 16_384;
const REPORT_BYTES = 524_288;
const RUN_TIMEOUT_MS = 25_000;
const defectSchema = z.enum([
  'order-replay-creates-duplicate',
  'duplicate-payment-effect',
  'pending-after-failed-payment',
]);
const reportSchema = z.object({
  stats: z.object({
    expected: z.number(),
    unexpected: z.number(),
    skipped: z.number(),
    flaky: z.number(),
  }),
  errors: z.array(z.unknown()),
  suites: z.array(z.unknown()),
});
const runSchema = z.object({
  status: z.string(),
  workerIndex: z.number().int().nonnegative(),
  errors: z.array(z.object({ message: z.string().optional() })).default([]),
});
const suiteSchema = z.object({
  suites: z.array(z.unknown()).default([]),
  specs: z
    .array(
      z.object({
        title: z.string(),
        file: z.string(),
        tests: z.array(
          z.object({
            projectName: z.string(),
            expectedStatus: z.string(),
            results: z.array(runSchema),
          }),
        ),
      }),
    )
    .default([]),
});

type Spec = z.infer<typeof suiteSchema>['specs'][number];
type ProcessResult = { code: number | null; interrupted: boolean; output: string };

function collectSpecs(suites: unknown[]): Spec[] {
  return suites.flatMap((item) => {
    const suite = suiteSchema.parse(item);
    return [...suite.specs, ...collectSpecs(suite.suites)];
  });
}

function hasConflictingConfiguration(env: Readonly<NodeJS.ProcessEnv>): boolean {
  if (
    (env.QE_EXTERNAL !== undefined && env.QE_EXTERNAL !== '0') ||
    env.DATABASE_URL !== undefined ||
    env.QE_VERIFY_DB_URL !== undefined ||
    env.QE_DISPOSABLE_DATABASE !== undefined ||
    env.QE_STAGING_MODE !== undefined ||
    env.QE_EVAL_MODE !== undefined ||
    env.QE_EVAL_PLAN !== undefined ||
    env.QE_DEFECT !== undefined
  ) {
    return true;
  }
  if (env.QE_BASE_URL === undefined) return false;
  try {
    const url = new URL(env.QE_BASE_URL);
    return (
      url.protocol !== 'http:' ||
      url.hostname !== '127.0.0.1' ||
      url.username !== '' ||
      url.password !== '' ||
      url.pathname !== '/' ||
      url.search !== '' ||
      url.hash !== ''
    );
  } catch {
    return true;
  }
}

async function reserveLoopbackPort(): Promise<number> {
  const reservation = createServer();
  await new Promise<void>((resolve, reject) => {
    reservation.once('error', reject);
    reservation.listen(0, '127.0.0.1', resolve);
  });
  const address = reservation.address();
  await new Promise<void>((resolve, reject) =>
    reservation.close((error) => (error ? reject(error) : resolve())),
  );
  if (!address || typeof address === 'string') throw new Error('Loopback port unavailable');
  return address.port;
}

function runChild(
  env: Readonly<NodeJS.ProcessEnv>,
  artifactDir: string,
  signal: AbortSignal,
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      resolve({ code: null, interrupted: true, output: '' });
      return;
    }
    // The plan is data in the environment, never a program, path, argument, or shell string.
    const child = spawn(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/run-playwright.ts',
        '--project=evaluation',
        '--retries=0',
        '--reporter=json',
        '--workers=1',
        '--output',
        artifactDir,
      ],
      { cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    let output = '';
    let interrupted = false;
    let killed: ReturnType<typeof setTimeout> | undefined;
    let settled = false;

    function terminate(groupSignal: NodeJS.Signals): void {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, groupSignal);
      } catch {
        // Already exited. A missing cleanup audit invalidates the evaluation.
      }
    }
    function finish(code: number | null, error?: Error): void {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      clearTimeout(killed);
      signal.removeEventListener('abort', cancel);
      if (interrupted) terminate('SIGKILL');
      if (error) reject(error);
      else resolve({ code, interrupted, output });
    }
    function cancel(): void {
      if (interrupted || settled) return;
      interrupted = true;
      terminate('SIGTERM');
      killed = setTimeout(() => finish(null), 1_000);
    }
    const deadline = setTimeout(cancel, RUN_TIMEOUT_MS);
    signal.addEventListener('abort', cancel, { once: true });
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
      if (Buffer.byteLength(output, 'utf8') > 16_384) {
        output = '';
        cancel();
      }
    });
    child.once('error', (error) => finish(null, error));
    child.once('close', (code) => finish(code));
    if (signal.aborted) cancel();
  });
}

async function classify(result: ProcessResult, path: string): Promise<Outcome> {
  if (
    result.interrupted ||
    !result.output.split(/\r?\n/u).includes(cleanupLine) ||
    (result.code !== 0 && result.code !== 1)
  ) {
    return { status: 'skipped' };
  }
  if ((await stat(path)).size > REPORT_BYTES) return { status: 'skipped' };
  const value: unknown = JSON.parse(await readFile(path, 'utf8'));
  const { errors, stats, suites } = reportSchema.parse(value);
  const specs = collectSpecs(suites);
  const spec = specs[0];
  const test = spec?.tests[0];
  const attempt = test?.results[0];
  if (
    errors.length !== 0 ||
    specs.length !== 1 ||
    spec?.title !== trustedTest ||
    spec.file.replaceAll('\\', '/').split('/').slice(-2).join('/') !==
      'evaluation/declarative-plan.spec.ts' ||
    spec.tests.length !== 1 ||
    test?.projectName !== 'evaluation' ||
    test.expectedStatus !== 'passed' ||
    test.results.length !== 1 ||
    !attempt ||
    stats.skipped !== 0 ||
    stats.flaky !== 0
  ) {
    return { status: 'skipped' };
  }
  if (
    result.code === 0 &&
    attempt.status === 'passed' &&
    attempt.errors.length === 0 &&
    stats.expected === 1 &&
    stats.unexpected === 0
  ) {
    return { status: 'passed' };
  }
  if (
    result.code === 1 &&
    attempt.status === 'failed' &&
    attempt.errors.length === 1 &&
    stats.expected === 0 &&
    stats.unexpected === 1
  ) {
    const failureId = marker.exec(attempt.errors[0]?.message ?? '')?.[1];
    return failureId ? { status: 'failed', observedFailureId: failureId } : { status: 'failed' };
  }
  return { status: 'skipped' };
}

export function canRunDeclarativeLab(env: Readonly<NodeJS.ProcessEnv> = process.env): boolean {
  return process.platform !== 'win32' && !hasConflictingConfiguration(env);
}

/** Execute a validated, data-only plan in a fresh trusted local lab. */
export async function runDeclarativePlan(
  plan: unknown,
  defect: unknown,
  signal: AbortSignal,
): Promise<Outcome> {
  if (signal.aborted || !canRunDeclarativeLab()) {
    return { status: 'skipped' };
  }
  let directory: string | undefined;
  try {
    const json = JSON.stringify(parseDeclarativePlan(plan));
    if (Buffer.byteLength(json, 'utf8') > PLAN_BYTES) return { status: 'skipped' };
    const mode = defect === undefined ? '' : defectSchema.parse(defect);
    if (signal.aborted) return { status: 'skipped' };
    const port = await reserveLoopbackPort();
    if (signal.aborted) return { status: 'skipped' };
    directory = await mkdtemp(join(tmpdir(), 'qe-exec-plan-'));
    const path = join(directory, 'result.json');
    const result = await runChild(
      {
        PATH: process.env.PATH,
        HOME: directory,
        TMPDIR: directory,
        LANG: 'C.UTF-8',
        NO_COLOR: '1',
        QE_WORKERS: '1',
        QE_EVAL_MODE: 'declarative',
        QE_EVAL_PLAN: json,
        QE_BASE_URL: `http://127.0.0.1:${port}`,
        QE_EXTERNAL: '0',
        QE_DEFECT: mode,
        PLAYWRIGHT_JSON_OUTPUT_FILE: path,
      },
      join(directory, 'artifacts'),
      signal,
    );
    return await classify(result, path);
  } catch {
    // Invalid input, crash, timeout, malformed/missing evidence, and no marker are never detection.
    return { status: 'skipped' };
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}
