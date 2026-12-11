import { randomUUID } from 'node:crypto';

import { orderSchema } from '../../src/domains/orders/order.schema.js';
import { expect, test } from '../../src/fixtures/test.fixture.js';

// Keep the generated buyer credential out of recorded action parameters.
test.use({ trace: 'off' });

test('PAY-4 browser checkout retries the same order and shows a delayed payment after refresh', async ({
  buyerBrowserPage,
  tenant,
  product,
  buyerPage,
  buyerClient,
  providerClient,
  databaseVerifier,
}) => {
  const [creation] = await Promise.all([
    buyerBrowserPage.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/orders' && response.request().method() === 'POST',
    ),
    buyerPage.placeOrder(product.id),
  ]);
  expect(creation.status()).toBe(201);
  await expect(buyerPage.status).toHaveText('pending');
  const orderId = await buyerPage.orderId.innerText();
  expect(orderId).toMatch(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i);
  await expect(buyerPage.total).toHaveText('$15.00');

  await buyerPage.reload();
  await expect(buyerPage.status).toHaveText('pending');
  const [replay] = await Promise.all([
    buyerBrowserPage.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/orders' && response.request().method() === 'POST',
    ),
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
