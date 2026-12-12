import type { Page, Request, Response } from '@playwright/test';
import { z } from 'zod';

import { orderEndpoints } from '../../src/domains/orders/order.endpoints.js';

const orderPayload = z.strictObject({ productId: z.string().uuid() });
const checkoutKey = z.uuidv4();

export function checkoutEndpoint(origin: string): string {
  return new URL(orderEndpoints.create.route, origin).href;
}

export async function checkoutRequestKey(
  request: Request,
  page: Page,
  endpoint: string,
  productId: string,
): Promise<string | undefined> {
  if (
    request.url() !== endpoint ||
    request.method() !== orderEndpoints.create.method ||
    request.serviceWorker() ||
    request.frame() !== page.mainFrame() ||
    request.redirectedFrom()
  )
    return undefined;
  const key = checkoutKey.safeParse(await request.headerValue('idempotency-key'));
  if (!key.success) return undefined;
  try {
    const payload: unknown = request.postDataJSON();
    const parsed = orderPayload.safeParse(payload);
    return parsed.success && parsed.data.productId === productId ? key.data : undefined;
  } catch {
    return undefined;
  }
}

export function orderResponseFor(
  page: Page,
  origin: string,
  productId: string,
  expectedKey?: string,
) {
  const endpoint = checkoutEndpoint(origin);
  return async (response: Response): Promise<boolean> => {
    if (response.url() !== endpoint) return false;
    const key = await checkoutRequestKey(response.request(), page, endpoint, productId);
    return key !== undefined && (expectedKey === undefined || key === expectedKey);
  };
}
