import { randomUUID } from 'node:crypto';

import type { APIRequestContext, APIResponse } from '@playwright/test';
import type { z } from 'zod';

import { releaseAfter } from './resource.js';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
type ResponseHandle = Pick<APIResponse, 'status' | 'json' | 'dispose'>;
type RequestContext = {
  fetch(path: string, options: Parameters<APIRequestContext['fetch']>[1]): Promise<ResponseHandle>;
};

export type RequestSpec = Readonly<{
  method: Method;
  route: string;
  path: string;
  data?: unknown;
  idempotencyKey?: string;
}>;

export type TransportFailure =
  'network' | 'unexpected-status' | 'invalid-json' | 'invalid-contract';

export class TransportError extends Error {
  readonly kind: TransportFailure;
  readonly status: number | undefined;

  constructor(
    kind: TransportFailure,
    request: Pick<RequestSpec, 'method' | 'route'>,
    requestId: string,
    status?: number,
  ) {
    const detail = status === undefined ? '' : ` status=${status}`;
    super(`${request.method} ${request.route}: ${kind}${detail} requestId=${requestId}`);
    this.name = 'TransportError';
    this.kind = kind;
    this.status = status;
  }
}

/** Identifier segments are never accepted as paths or encoded path traversal. */
export function pathSegment(identifier: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(identifier)) {
    throw new Error('Invalid resource identifier');
  }
  return identifier;
}

export class Transport {
  readonly #context: RequestContext;
  readonly #timeoutMs: number;

  constructor(context: RequestContext, timeoutMs: number) {
    this.#context = context;
    this.#timeoutMs = timeoutMs;
  }

  async json<T>(
    request: RequestSpec,
    expectedStatuses: readonly number[],
    schema: z.ZodType<T>,
  ): Promise<T> {
    return this.#use(request, async (response, requestId) => {
      const status = response.status();
      if (!expectedStatuses.includes(status)) {
        throw new TransportError('unexpected-status', request, requestId, status);
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new TransportError('invalid-json', request, requestId, status);
      }
      const result = schema.safeParse(payload);
      if (!result.success) {
        // Never log response data or Zod issue messages: they can contain PII or auth tokens.
        throw new TransportError('invalid-contract', request, requestId, status);
      }
      return result.data;
    });
  }

  async status(request: RequestSpec): Promise<number> {
    return this.#use(request, (response) => response.status());
  }

  async expectStatus(request: RequestSpec, expectedStatuses: readonly number[]): Promise<void> {
    await this.#use(request, (response, requestId) => {
      const status = response.status();
      if (!expectedStatuses.includes(status)) {
        throw new TransportError('unexpected-status', request, requestId, status);
      }
    });
  }

  async #use<T>(
    request: RequestSpec,
    consume: (response: ResponseHandle, requestId: string) => T | Promise<T>,
  ): Promise<T> {
    if (!/^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/.test(request.path)) {
      throw new Error('Only explicit same-origin API paths are permitted');
    }

    const requestId = randomUUID();
    const headers: Record<string, string> = { 'x-request-id': requestId };
    if (request.idempotencyKey !== undefined) {
      if (!/^[A-Za-z0-9_.:-]{1,128}$/.test(request.idempotencyKey)) {
        throw new Error('Invalid idempotency key');
      }
      headers['idempotency-key'] = request.idempotencyKey;
    }

    let response: ResponseHandle;
    try {
      response = await this.#context.fetch(request.path, {
        method: request.method,
        headers,
        ...(request.data === undefined ? {} : { data: request.data }),
        failOnStatusCode: false,
        maxRedirects: 0,
        maxRetries: 0,
        timeout: this.#timeoutMs,
      });
    } catch {
      // Do not rethrow Playwright errors; they can print the outgoing Authorization header.
      throw new TransportError('network', request, requestId);
    }

    return releaseAfter(
      () => consume(response, requestId),
      () => response.dispose(),
      () => new TransportError('network', request, requestId),
    );
  }
}
