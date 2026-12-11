import { randomUUID } from 'node:crypto';

import type { APIRequestContext, APIResponse } from '@playwright/test';
import type { z } from 'zod';

import { releaseAfter } from './resource.js';
import { diagnosticRunId } from './run-id.js';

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

const knownRoutes = new Set([
  '/products/:id',
  '/__test/tenants',
  '/__test/tenants/:id',
  '/webhooks/payments',
  '/orders',
  '/orders/:id',
]);
export type TransportFailure =
  'network' | 'unexpected-status' | 'invalid-json' | 'invalid-contract' | 'cleanup';

type PayloadShape = 'none' | 'array' | 'object' | 'scalar';

export type RequestEvidence = Readonly<{
  runId: string;
  requestId: string;
  method: Method | 'unknown';
  route: string;
  payloadShape: PayloadShape;
}>;

function requestEvidence(request: RequestSpec): RequestEvidence {
  const data = request.data;
  return Object.freeze({
    runId: diagnosticRunId,
    requestId: randomUUID(),
    method: (['GET', 'POST', 'PATCH', 'DELETE'] as const).some(
      (method) => method === request.method,
    )
      ? request.method
      : 'unknown',
    route: knownRoutes.has(request.route) ? request.route : '(unclassified)',
    payloadShape:
      data === undefined
        ? 'none'
        : Array.isArray(data)
          ? 'array'
          : data !== null && typeof data === 'object'
            ? 'object'
            : 'scalar',
  });
}

/** Expose a bounded failure category and correlation evidence without request or response bodies. */
export class TransportError extends Error {
  readonly kind: TransportFailure;
  readonly status: number | undefined;
  readonly evidence: RequestEvidence;

  constructor(kind: TransportFailure, evidence: RequestEvidence, status?: number) {
    const safeStatus =
      status !== undefined && Number.isInteger(status) && status >= 100 && status <= 599
        ? status
        : undefined;
    const detail = safeStatus === undefined ? '' : ` status=${safeStatus}`;
    super(
      `${evidence.method} ${evidence.route}: ${kind}${detail} requestId=${evidence.requestId} runId=${evidence.runId} payload=${evidence.payloadShape}`,
    );
    this.name = 'TransportError';
    this.kind = kind;
    this.status = safeStatus;
    this.evidence = evidence;
  }
}

/** Identifier segments are never accepted as paths or encoded path traversal. */
export function pathSegment(identifier: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(identifier)) {
    throw new Error('Invalid resource identifier');
  }
  return identifier;
}

/** Send same-origin requests without redirect or retry, and dispose every received response. */
export class Transport {
  readonly #context: RequestContext;
  readonly #timeoutMs: number;

  constructor(context: RequestContext, timeoutMs: number) {
    this.#context = context;
    this.#timeoutMs = timeoutMs;
  }

  /** Validate both the expected HTTP status and response shape before exposing parsed data. */
  async json<T>(
    request: RequestSpec,
    expectedStatuses: readonly number[],
    schema: z.ZodType<T>,
  ): Promise<T> {
    return this.#use(request, async (response, evidence) => {
      const status = response.status();
      if (!expectedStatuses.includes(status)) {
        throw new TransportError('unexpected-status', evidence, status);
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new TransportError('invalid-json', evidence, status);
      }
      const result = schema.safeParse(payload);
      if (!result.success) {
        // Never log response data or Zod issue messages: they can contain PII or auth tokens.
        throw new TransportError('invalid-contract', evidence, status);
      }
      return result.data;
    });
  }

  /** Read the response status for a caller-owned assertion without parsing its body. */
  async status(request: RequestSpec): Promise<number> {
    return this.#use(request, (response) => response.status());
  }

  /** Require an explicitly allowed status for operations with no relevant response body. */
  async expectStatus(request: RequestSpec, expectedStatuses: readonly number[]): Promise<void> {
    await this.#use(request, (response, evidence) => {
      const status = response.status();
      if (!expectedStatuses.includes(status)) {
        throw new TransportError('unexpected-status', evidence, status);
      }
    });
  }

  async #use<T>(
    request: RequestSpec,
    consume: (response: ResponseHandle, evidence: RequestEvidence) => T | Promise<T>,
  ): Promise<T> {
    if (!/^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/.test(request.path)) {
      throw new Error('Only explicit same-origin API paths are permitted');
    }

    const evidence = requestEvidence(request);
    const headers: Record<string, string> = { 'x-request-id': evidence.requestId };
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
      throw new TransportError('network', evidence);
    }

    return releaseAfter(
      () => consume(response, evidence),
      () => response.dispose(),
      () => new TransportError('cleanup', evidence),
    );
  }
}
