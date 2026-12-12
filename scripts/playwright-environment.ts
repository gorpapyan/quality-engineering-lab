import { z } from 'zod';

const flag = z.enum(['0', '1']).optional();
const schema = z.object({
  QE_WORKERS: z
    .string()
    .regex(/^[1-9]$/)
    .default('2')
    .transform(Number),
  QE_BASE_URL: z.url({ protocol: /^https?$/ }).optional(),
  QE_CHROMIUM_EXECUTABLE: z.string().trim().min(1).optional(),
  QE_BLOB: flag,
  QE_CROSS_BROWSER: flag,
  QE_EXTERNAL: flag,
  QE_LOCAL_DIAGNOSTICS: flag,
  QE_STAGING_MODE: z.literal('read-only').optional(),
  QE_EVAL_MODE: z.literal('declarative').optional(),
});

export const SUITE_GLOBAL_TIMEOUT_MS = 5 * 60_000;
export const COMPATIBILITY_GLOBAL_TIMEOUT_MS = 6 * 60_000;

export function readPlaywrightEnvironment(env: Readonly<NodeJS.ProcessEnv>): {
  workers: number;
  baseURL: string;
  chromiumExecutable: string | undefined;
  blob: boolean;
  crossBrowser: boolean;
  staging: boolean;
  evaluation: boolean;
} {
  const result = schema.safeParse(env);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error(`Invalid Playwright environment variable(s): ${keys.join(', ')}`);
  }

  const value = result.data;
  const staging = value.QE_STAGING_MODE === 'read-only';
  const evaluation = value.QE_EVAL_MODE === 'declarative';
  const crossBrowser = value.QE_CROSS_BROWSER === '1';
  if ((staging && evaluation) || (crossBrowser && (staging || evaluation))) {
    throw new Error('Staging, evaluation and browser compatibility modes cannot be combined');
  }
  if (value.QE_LOCAL_DIAGNOSTICS === '1') {
    throw new Error('Raw diagnostics are disabled; use sanitized reporting instead');
  }
  const baseURL = value.QE_BASE_URL ?? 'http://127.0.0.1:3100';
  const url = new URL(baseURL);
  if (url.username || url.password) throw new Error('QE_BASE_URL must not contain credentials');
  return {
    workers: value.QE_WORKERS,
    baseURL,
    chromiumExecutable: value.QE_CHROMIUM_EXECUTABLE,
    blob: value.QE_BLOB === '1',
    crossBrowser,
    staging,
    evaluation,
  };
}
