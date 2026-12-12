import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { orderSchema } from '../../src/domains/orders/order.schema.js';
import { expect, test } from '../../src/fixtures/test.fixture.js';
import { orderResponseFor } from '../support/checkout-response.js';
import { expectedUsd } from '../support/usd-expectation.js';

// Keep the generated buyer credential out of recorded action parameters.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const checkoutKey = z.uuidv4();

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

  const { orderId, key } =
    await test.step('Create the order and verify its initial browser state', async () => {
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
      await expect(buyerPage.total).toHaveText(expectedUsd(product.priceInCents));

      return { orderId, key };
    });

  await test.step('Replay the original checkout attempt and verify one pending order', async () => {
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
  });

  await test.step('Settle the order and verify duplicate delivery has one effect', async () => {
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
});
