import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { parseDeclarativePlan } from '../evals/executable-plan.js';
import { failureIdSchema, incomplete } from '../evals/executable-outcome.js';
import type { ExecutionOutcome } from '../evals/executable-outcome.js';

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
type Interruption = 'deadline' | 'cancelled' | 'invalid-evidence';
type ProcessResult = { code: number | null; interruption: Interruption | null; output: string };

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
      resolve({ code: null, interruption: 'cancelled', output: '' });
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
    let interruption: Interruption | null = null;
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
      if (interruption !== null) terminate('SIGKILL');
      if (error) reject(error);
      else resolve({ code, interruption, output });
    }
    function stop(reason: Interruption): void {
      if (interruption !== null || settled) return;
      interruption = reason;
      terminate('SIGTERM');
      killed = setTimeout(() => finish(null), 1_000);
    }
    const cancel = (): void => stop('cancelled');
    const deadline = setTimeout(() => stop('deadline'), RUN_TIMEOUT_MS);
    signal.addEventListener('abort', cancel, { once: true });
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
      if (Buffer.byteLength(output, 'utf8') > 16_384) {
        output = '';
        stop('invalid-evidence');
      }
    });
    child.once('error', (error) => finish(null, error));
    child.once('close', (code) => finish(code));
    if (signal.aborted) cancel();
  });
}

export async function classifyDeclarativeEvidence(
  result: ProcessResult,
  path: string,
): Promise<ExecutionOutcome> {
  if (result.interruption !== null) return incomplete(result.interruption);
  const lines = result.output.split(/\r?\n/u);
  if (lines.includes('Independent database cleanup audit failed')) return incomplete('cleanup');
  if (result.code !== 0 && result.code !== 1) return incomplete('infrastructure');
  if (!lines.includes(cleanupLine)) return incomplete('infrastructure');

  let evidence: z.infer<typeof reportSchema>;
  let specs: Spec[];
  try {
    if ((await stat(path)).size > REPORT_BYTES) return incomplete('invalid-evidence');
    const value: unknown = JSON.parse(await readFile(path, 'utf8'));
    evidence = reportSchema.parse(value);
    specs = collectSpecs(evidence.suites);
  } catch {
    return incomplete('invalid-evidence');
  }
  const { errors, stats } = evidence;
  const spec = specs[0];
  const test = spec?.tests[0];
  const attempt = test?.results[0];
  if (errors.length !== 0) return incomplete('infrastructure');
  if (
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
    return incomplete('invalid-evidence');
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
  if (attempt.status === 'timedOut') return incomplete('deadline');
  if (attempt.status === 'interrupted') return incomplete('cancelled');
  if (
    result.code === 1 &&
    attempt.status === 'failed' &&
    attempt.errors.length === 1 &&
    stats.expected === 0 &&
    stats.unexpected === 1
  ) {
    const failureId = failureIdSchema.safeParse(marker.exec(attempt.errors[0]?.message ?? '')?.[1]);
    return failureId.success
      ? { status: 'failed', observedFailureId: failureId.data }
      : incomplete('infrastructure');
  }
  return incomplete('invalid-evidence');
}

export function canRunDeclarativeLab(env: Readonly<NodeJS.ProcessEnv> = process.env): boolean {
  return process.platform !== 'win32' && !hasConflictingConfiguration(env);
}

/** Execute a validated, data-only plan in a fresh trusted local lab. */
export async function runDeclarativePlan(
  plan: unknown,
  defect: unknown,
  signal: AbortSignal,
): Promise<ExecutionOutcome> {
  if (signal.aborted) return incomplete('cancelled');
  if (!canRunDeclarativeLab()) return incomplete('invalid-runner-configuration');
  let json: string;
  try {
    json = JSON.stringify(parseDeclarativePlan(plan));
  } catch {
    return incomplete('invalid-plan');
  }
  if (Buffer.byteLength(json, 'utf8') > PLAN_BYTES) return incomplete('invalid-plan');
  const parsedDefect = defectSchema.optional().safeParse(defect);
  if (!parsedDefect.success) return incomplete('invalid-runner-configuration');
  const mode = parsedDefect.data ?? '';
  if (signal.aborted) return incomplete('cancelled');

  let directory: string | undefined;
  let outcome: ExecutionOutcome;
  try {
    const port = await reserveLoopbackPort();
    if (signal.aborted) return incomplete('cancelled');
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
    outcome = await classifyDeclarativeEvidence(result, path);
  } catch {
    outcome = incomplete(signal.aborted ? 'cancelled' : 'infrastructure');
  }
  if (directory) {
    try {
      await rm(directory, { recursive: true, force: true });
    } catch {
      return incomplete('cleanup');
    }
  }
  return outcome;
}
