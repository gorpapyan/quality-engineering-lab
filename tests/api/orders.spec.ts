import { randomUUID } from 'node:crypto';

import { test, expect } from '../../src/fixtures/test.fixture.js';

test('ORD-1 concurrent order retry returns a single order', async ({ buyerClient, product }) => {
  const key = randomUUID();
  const [first, second] = await Promise.all([
    buyerClient.createOrder(product.id, key),
    buyerClient.createOrder(product.id, key),
  ]);
  expect(first.id, 'ORD-1 same order ID on replay').toBe(second.id);
  expect(first.status).toBe('pending');
  expect(second.priceInCents).toBe(product.priceInCents);
});

test('PAY-1 duplicate provider callback produces one payment effect', async ({
  buyerClient,
  providerClient,
  product,
  databaseVerifier,
}) => {
  const order = await buyerClient.createOrder(product.id, randomUUID());
  const event = { eventId: randomUUID(), orderId: order.id, status: 'paid' } as const;
  await Promise.all([
    providerClient.deliverPayment(event),
    providerClient.deliverPayment(event),
    providerClient.deliverPayment(event),
  ]);
  const result = await buyerClient.getOrder(order.id);
  expect(result.status).toBe('paid');
  expect(result.paymentEvents, 'PAY-1 unique payment effect').toBe(1);
  expect(await databaseVerifier.paymentState(product.tenantId, order.id)).toEqual({
    status: 'paid',
    paymentEffects: 1,
    uniqueEvents: 1,
  });
});

test('PAY-2 failed payment callback marks order failed without repeating effect', async ({
  buyerClient,
  checkoutWorkflow,
  providerClient,
  product,
  databaseVerifier,
}) => {
  const eventId = randomUUID();
  const order = await checkoutWorkflow.placeAndReportPayment(
    product.id,
    randomUUID(),
    eventId,
    'failed',
  );
  const event = { eventId, orderId: order.id, status: 'failed' } as const;
  await providerClient.deliverPayment(event);
  const result = await buyerClient.getOrder(order.id);
  expect(result.status, 'PAY-2 persisted failed status').toBe('failed');
  expect(result.paymentEvents).toBe(1);
  expect(await databaseVerifier.paymentState(product.tenantId, order.id)).toEqual({
    status: 'failed',
    paymentEffects: 1,
    uniqueEvents: 1,
  });
});

test('PAY-3 conflicting replay cannot change the terminal payment state', async ({
  buyerClient,
  providerClient,
  product,
}) => {
  const order = await buyerClient.createOrder(product.id, randomUUID());
  const eventId = randomUUID();
  await providerClient.deliverPayment({ eventId, orderId: order.id, status: 'paid' });
  expect(
    await providerClient.deliverPaymentStatus({ eventId, orderId: order.id, status: 'failed' }),
  ).toBe(409);
  const result = await buyerClient.getOrder(order.id);
  expect(result.status).toBe('paid');
  expect(result.paymentEvents).toBe(1);
});
