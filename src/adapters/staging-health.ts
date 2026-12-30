import { z } from 'zod';

import { releaseAfter } from '../core/resource.js';

export type StagingTarget = Readonly<{ origin: string; timeoutMs: number }>;

function parseOrigin(value: string | undefined): string {
  if (!value) throw new Error('A staging HTTPS origin and exact allowlist are required');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid staging origin');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'Staging target must be an HTTPS origin without credentials, path, query or fragment',
    );
  }
  return url.origin;
}

/** Separate, opt-in read-only target. No test-control or provider credentials can be attached. */
export function readStagingTarget(
  env: Readonly<Record<string, string | undefined>>,
): StagingTarget {
  if (env.QE_STAGING_MODE !== 'read-only')
    throw new Error('Explicit QE_STAGING_MODE=read-only is required');
  if (
    env.QE_CONTROL_TOKEN !== undefined ||
    env.QE_PROVIDER_TOKEN !== undefined ||
    env.QE_VERIFY_DB_URL !== undefined
  ) {
    throw new Error(
      'Local fixture, provider and database capabilities are prohibited in staging smoke checks',
    );
  }
  const origin = parseOrigin(env.QE_STAGING_URL);
  if (origin !== parseOrigin(env.QE_STAGING_ALLOWED_ORIGIN))
    throw new Error('Staging origin is not allowlisted');
  const timeout = z.coerce
    .number()
    .int()
    .min(100)
    .max(15000)
    .safeParse(env.QE_STAGING_TIMEOUT_MS ?? '5000');
  if (!timeout.success) throw new Error('Invalid staging request timeout');
  return Object.freeze({ origin, timeoutMs: timeout.data });
}

const healthSchema = z.object({ status: z.literal('ok') }).strict();
export type HealthResult = Readonly<{ status: number; healthy: boolean }>;
interface HealthResponse {
  status(): number;
  json(): Promise<unknown>;
  dispose(): Promise<void>;
}
interface HealthContext {
  get(path: '/health', options: { maxRedirects: 0 }): Promise<HealthResponse>;
  dispose(): Promise<void>;
}
/** Minimal capability accepted from Playwright; permits deterministic adapter testing. */
export interface HealthRequester {
  newContext(options: {
    baseURL: string;
    timeout: number;
    ignoreHTTPSErrors: false;
  }): Promise<HealthContext>;
}

/** Only the health operation is exposed. Redirects are refused; no mutation or arbitrary path. */
export async function checkStagingHealth(
  request: HealthRequester,
  env: Readonly<Record<string, string | undefined>>,
): Promise<HealthResult> {
  const target = readStagingTarget(env);
  const context = await request.newContext({
    baseURL: target.origin,
    timeout: target.timeoutMs,
    ignoreHTTPSErrors: false,
  });

  return releaseAfter(
    async () => {
      const response = await context.get('/health', { maxRedirects: 0 });
      return releaseAfter(
        async () => {
          const status = response.status();
          if (status !== 200) return { status, healthy: false };
          let body: unknown;
          try {
            body = await response.json();
          } catch {
            return { status, healthy: false };
          }
          return { status, healthy: healthSchema.safeParse(body).success };
        },
        () => response.dispose(),
        () => new Error('Staging health response cleanup failed'),
      );
    },
    () => context.dispose(),
    () => new Error('Staging health context cleanup failed'),
  );
}
