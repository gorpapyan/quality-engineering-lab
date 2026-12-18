import type { APIRequest, APIRequestContext, APIResponse } from '@playwright/test';

import type { FrameworkConfig } from '../core/config.js';
import { releaseAfter } from '../core/resource.js';

type RawResponse = Pick<APIResponse, 'status' | 'json' | 'dispose'>;
type RawContext = Pick<APIRequestContext, 'dispose'> & {
  fetch(url: string, options: Parameters<APIRequestContext['fetch']>[1]): Promise<RawResponse>;
};
type RawContextFactory = {
  newContext(options: Parameters<APIRequest['newContext']>[0]): Promise<RawContext>;
};

type RawOperation =
  | Readonly<{ kind: 'readProduct'; productId: string }>
  | Readonly<{ kind: 'updatePrice'; productId: string; priceInCents: number | string }>
  | Readonly<{ kind: 'readOrder'; orderId: string }>
  | Readonly<{ kind: 'placeOrder'; productId: string; idempotencyKey: string }>
  | Readonly<{
      kind: 'seedAdditionalProduct';
      tenantId: string;
      productId: string;
      priceInCents: number;
    }>
  | Readonly<{ kind: 'deliverPayment'; eventId: string; orderId: string; status: 'paid' }>
  | Readonly<{
      kind: 'deliverWebhook';
      eventId: string;
      orderId: string;
      status: 'paid' | 'failed' | 'pending';
    }>;

export type RawContractRequest = (
  bearer: string,
  operation: RawOperation,
  readBody?: boolean,
) => Promise<Readonly<{ status: number; body: unknown }>>;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

function checkedIdentifier(value: string): string {
  if (typeof value !== 'string' || !uuid.test(value)) {
    throw new Error('Raw contract request requires a UUID identifier');
  }
  return value;
}

function checkedOrigin(config: FrameworkConfig): URL {
  const url = URL.canParse(config.baseURL) ? new URL(config.baseURL) : undefined;
  if (
    !config.local ||
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    !['127.0.0.1', '[::1]'].includes(url.hostname) ||
    (config.baseURL !== url.origin && config.baseURL !== `${url.origin}/`)
  ) {
    throw new Error('Raw contract requests require a canonical literal loopback origin');
  }
  return url;
}

function describeOperation(operation: RawOperation) {
  switch (operation.kind) {
    case 'readProduct':
      return { method: 'GET', path: `/products/${checkedIdentifier(operation.productId)}` };
    case 'updatePrice':
      return {
        method: 'PATCH',
        path: `/products/${checkedIdentifier(operation.productId)}`,
        data: { priceInCents: operation.priceInCents },
      };
    case 'readOrder':
      return { method: 'GET', path: `/orders/${checkedIdentifier(operation.orderId)}` };
    case 'placeOrder':
      return {
        method: 'POST',
        path: '/orders',
        headers: { 'Idempotency-Key': checkedIdentifier(operation.idempotencyKey) },
        data: { productId: checkedIdentifier(operation.productId) },
      };
    case 'seedAdditionalProduct':
      return {
        method: 'POST',
        path: `/__test/tenants/${checkedIdentifier(operation.tenantId)}/products`,
        data: {
          productId: checkedIdentifier(operation.productId),
          priceInCents: operation.priceInCents,
        },
      };
    case 'deliverPayment':
      return {
        method: 'POST',
        path: '/__test/provider-deliveries',
        data: {
          eventId: checkedIdentifier(operation.eventId),
          orderId: checkedIdentifier(operation.orderId),
          status: operation.status,
        },
      };
    case 'deliverWebhook':
      return {
        method: 'POST',
        path: '/webhooks/payments',
        data: {
          eventId: checkedIdentifier(operation.eventId),
          orderId: checkedIdentifier(operation.orderId),
          status: operation.status,
        },
      };
    default:
      throw new Error('Unknown raw contract operation');
  }
}

/**
 * Independent wire oracle: intentionally does not import domain endpoints, transport or schemas.
 * A caller selects a reviewed operation, never a URL, header, or transport option.
 */
export function rawContractRequester(
  request: RawContextFactory,
  config: FrameworkConfig,
): RawContractRequest {
  return async (bearer, operation, readBody = true) => {
    const origin = checkedOrigin(config);
    const timeout = config.requestTimeoutMs;
    if (!Number.isInteger(timeout) || timeout < 100 || timeout > 30_000) {
      throw new Error('Raw contract request timeout is outside the supported range');
    }
    if (typeof bearer !== 'string' || !/^[A-Za-z0-9._~+/=-]{1,512}$/u.test(bearer)) {
      throw new Error('Raw contract request requires a valid bearer token');
    }
    const { method, path, data, headers } = describeOperation(operation);
    const target = new URL(path, origin);
    if (
      target.origin !== origin.origin ||
      target.pathname !== path ||
      target.search ||
      target.hash
    ) {
      throw new Error('Raw contract request must stay on its assigned endpoint');
    }

    let context: RawContext;
    try {
      context = await request.newContext({
        timeout,
        ignoreHTTPSErrors: false,
        extraHTTPHeaders: { authorization: `Bearer ${bearer}` },
      });
    } catch {
      throw new Error('Could not initialize raw contract request session');
    }

    return releaseAfter(
      async () => {
        let response: RawResponse;
        try {
          response = await context.fetch(target.href, {
            method,
            ...(data === undefined ? {} : { data }),
            ...(headers === undefined ? {} : { headers }),
            timeout,
            maxRedirects: 0,
            maxRetries: 0,
            failOnStatusCode: false,
          });
        } catch {
          throw new Error('Raw contract request failed');
        }
        return releaseAfter(
          async () => {
            try {
              const body: unknown = readBody ? await response.json() : undefined;
              return { status: response.status(), body };
            } catch {
              throw new Error('Could not read raw contract response');
            }
          },
          () => response.dispose(),
          () => new Error('Could not dispose raw contract response'),
        );
      },
      () => context.dispose(),
      () => new Error('Could not dispose raw contract request session'),
    );
  };
}
