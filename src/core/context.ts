import type { APIRequest, APIRequestContext } from '@playwright/test';

import type { FrameworkConfig } from './config.js';
import { releaseAfter } from './resource.js';
import { Transport } from './transport.js';

/** Each authenticated capability has its own isolated cookie jar and immutable headers. */
export async function withTransport(
  request: APIRequest,
  config: FrameworkConfig,
  bearer: string,
  use: (transport: Transport) => Promise<void>,
): Promise<void> {
  let context: APIRequestContext;
  try {
    context = await request.newContext({
      baseURL: config.baseURL,
      extraHTTPHeaders: { authorization: `Bearer ${bearer}` },
      timeout: config.requestTimeoutMs,
      ignoreHTTPSErrors: false,
    });
  } catch {
    throw new Error('Could not initialize isolated API session');
  }

  await releaseAfter(
    () => use(new Transport(context, config.requestTimeoutMs)),
    () => context.dispose(),
    () => new Error('Could not dispose isolated API session'),
  );
}
