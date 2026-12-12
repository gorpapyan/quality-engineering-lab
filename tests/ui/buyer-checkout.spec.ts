import { randomUUID } from 'node:crypto';

import type { Page, Response } from '@playwright/test';
import { z } from 'zod';

import { orderEndpoints } from '../../src/domains/orders/order.endpoints.js';
import { orderSchema } from '../../src/domains/orders/order.schema.js';
import { expect, test } from '../../src/fixtures/test.fixture.js';

// Keep the generated buyer credential out of recorded action parameters.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const orderPayload = z.strictObject({ productId: z.string().uuid() });
const checkoutKey = z.uuidv4();

function orderResponseFor(page: Page, origin: string, productId: string, expectedKey?: string) {
  const { method, path } = orderEndpoints.create.request({});
  const expectedUrl = new URL(path, origin).href;
  return async (response: Response): Promise<boolean> => {
    const request = response.request();
    if (
      response.url() !== expectedUrl ||
      request.url() !== expectedUrl ||
      request.method() !== method
    )
      return false;
    if (request.serviceWorker() || request.frame() !== page.mainFrame() || request.redirectedFrom())
      return false;
    const key = await request.headerValue('idempotency-key');
    if (!checkoutKey.safeParse(key).success || (expectedKey !== undefined && key !== expectedKey))
      return false;
    try {
      const payload: unknown = request.postDataJSON();
      const parsed = orderPayload.safeParse(payload);
      return parsed.success && parsed.data.productId === productId;
    } catch {
      return false;
    }
  };
}

test('PAY-4 browser checkout retries the same order and shows a delayed payment after refresh', async ({
  buyerBrowserPage,
  frameworkConfig,
  tenant,
  product,
  buyerPage,
  buyerClient,
  providerClient,
  databaseVerifier,
}) => {
  const origin = frameworkConfig.baseURL;
  const [creation] = await Promise.all([
    buyerBrowserPage.waitForResponse(orderResponseFor(buyerBrowserPage, origin, product.id)),
    buyerPage.placeOrder(product.id),
  ]);
  expect(creation.status()).toBe(201);
  const key = checkoutKey.parse(await creation.request().headerValue('idempotency-key'));
  const createdOrder = orderSchema.parse(await creation.json());
  expect(createdOrder).toMatchObject({ productId: product.id, status: 'pending' });
  const orderId = z.uuid().parse(createdOrder.id);
  await expect(buyerPage.status).toHaveText('pending');
  await expect(buyerPage.orderId).toHaveText(orderId);
  await expect(buyerPage.total).toHaveText('$15.00');

  await buyerPage.reload();
  await expect(buyerPage.status).toHaveText('pending');
  const [replay] = await Promise.all([
    buyerBrowserPage.waitForResponse(orderResponseFor(buyerBrowserPage, origin, product.id, key)),
    buyerPage.retryOrder(),
  ]);
  expect(replay.status()).toBe(200);
  expect(orderSchema.parse(await replay.json()).id).toBe(orderId);
  await expect(buyerPage.orderId).toHaveText(orderId);
  expect(await buyerClient.getOrder(orderId)).toMatchObject({
    id: orderId,
    productId: product.id,
    priceInCents: product.priceInCents,
    status: 'pending',
    paymentEvents: 0,
  });
  expect(await databaseVerifier.paymentState(tenant.tenantId, orderId)).toEqual({
    status: 'pending',
    paymentEffects: 0,
    uniqueEvents: 0,
  });

  const eventId = randomUUID();
  await providerClient.deliverPayment({ eventId, orderId, status: 'paid' });
  await providerClient.deliverPayment({ eventId, orderId, status: 'paid' });
  await buyerPage.refreshStatus();
  await expect(buyerPage.status).toHaveText('paid');
  await expect(buyerPage.orderId).toHaveText(orderId);
  expect(await buyerClient.getOrder(orderId)).toMatchObject({ status: 'paid', paymentEvents: 1 });
  expect(await databaseVerifier.paymentState(tenant.tenantId, orderId)).toEqual({
    status: 'paid',
    paymentEffects: 1,
    uniqueEvents: 1,
  });
});
