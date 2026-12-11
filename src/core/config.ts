import { z } from 'zod';

export const LOCAL_BASE_URL = 'http://127.0.0.1:3100';
export const LOCAL_CONTROL_TOKEN = 'qe-local-control-token';
export const LOCAL_PROVIDER_TOKEN = 'qe-local-provider-token';

const token = z.string().regex(/^[A-Za-z0-9._~+/=-]{1,512}$/);
const timeout = z.coerce.number().int().min(100).max(30_000);

export type FrameworkConfig = Readonly<{
  baseURL: string;
  local: boolean;
  requestTimeoutMs: number;
  controlToken?: string;
  providerToken?: string;
}>;

function parseTarget(value: string): { url: URL; local: boolean } {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('QE_BASE_URL must be an HTTP(S) origin');
  }

  const local = ['127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && (!local || url.protocol !== 'http:')) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('QE_BASE_URL must be an HTTPS origin or a literal HTTP loopback origin');
  }

  return { url, local };
}

export function readConfig(env: Readonly<Record<string, string | undefined>>): FrameworkConfig {
  const { url, local } = parseTarget(env.QE_BASE_URL ?? LOCAL_BASE_URL);
  const requestTimeout = timeout.safeParse(env.QE_REQUEST_TIMEOUT_MS ?? '5000');
  if (!requestTimeout.success) {
    throw new Error('QE_REQUEST_TIMEOUT_MS must be an integer between 100 and 30000');
  }

  function readToken(value: string | undefined, name: string): string | undefined {
    if (value === undefined) {
      return undefined;
    }
    const result = token.safeParse(value);
    if (!result.success) {
      throw new Error(`${name} is not a valid bearer token`);
    }
    return result.data;
  }

  // These are test-only capabilities. Refuse them for all non-loopback targets.
  if (!local && (env.QE_CONTROL_TOKEN !== undefined || env.QE_PROVIDER_TOKEN !== undefined)) {
    throw new Error('Test control and simulator tokens require an explicit loopback target');
  }

  const controlToken = readToken(
    env.QE_CONTROL_TOKEN ?? (local ? LOCAL_CONTROL_TOKEN : undefined),
    'QE_CONTROL_TOKEN',
  );
  const providerToken = readToken(
    env.QE_PROVIDER_TOKEN ?? (local ? LOCAL_PROVIDER_TOKEN : undefined),
    'QE_PROVIDER_TOKEN',
  );
  return Object.freeze({
    baseURL: url.origin,
    local,
    requestTimeoutMs: requestTimeout.data,
    ...(controlToken === undefined ? {} : { controlToken }),
    ...(providerToken === undefined ? {} : { providerToken }),
  });
}

export function requireLocalCapability(
  configuration: FrameworkConfig,
  capability: 'controlToken' | 'providerToken',
): string {
  const { local } = parseTarget(configuration.baseURL);
  const credential = token.safeParse(configuration[capability]);
  if (!local || !configuration.local || !credential.success) {
    throw new Error('Test-only capability is unavailable outside the disposable local environment');
  }
  return credential.data;
}
