import { randomUUID } from 'node:crypto';

import { test, expect } from '../../src/fixtures/test.fixture.js';

test('ORD-1 concurrent order retry returns a single order', async ({ buyerClient, product }) => {
  const key = randomUUID();

  const [first, second] = await test.step('Submit the same order concurrently', () =>
    Promise.all([
      buyerClient.createOrder(product.id, key),
      buyerClient.createOrder(product.id, key),
    ]));

  await test.step('Verify the replay preserves the original order', () => {
    expect(first.id, 'ORD-1 same order ID on replay').toBe(second.id);
    expect(first.status).toBe('pending');
    expect(second.priceInCents).toBe(product.priceInCents);
  });
});

test('PAY-1 duplicate provider callback produces one payment effect', async ({
  buyerClient,
  providerClient,
  product,
  databaseVerifier,
}) => {
  const order = await test.step('Create the order to settle', () =>
    buyerClient.createOrder(product.id, randomUUID()));

  const event = { eventId: randomUUID(), orderId: order.id, status: 'paid' } as const;

  await test.step('Deliver the same payment event concurrently', () =>
    Promise.all([
      providerClient.deliverPayment(event),
      providerClient.deliverPayment(event),
      providerClient.deliverPayment(event),
    ]));

  await test.step('Verify one financial effect in the API and database', async () => {
    const result = await buyerClient.getOrder(order.id);
    expect(result.status).toBe('paid');
    expect(result.paymentEvents, 'PAY-1 unique payment effect').toBe(1);
    expect(await databaseVerifier.paymentState(product.tenantId, order.id)).toEqual({
      status: 'paid',
      paymentEffects: 1,
      uniqueEvents: 1,
    });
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

test('PAY-5 provider outage recovery preserves the payment event', async ({
  buyerClient,
  controlClient,
  paymentDelivery,
  providerClient,
  product,
  databaseVerifier,
}) => {
  const order = await buyerClient.createOrder(product.id, randomUUID());
  const event = { eventId: randomUUID(), orderId: order.id, status: 'paid' } as const;
  await controlClient.configurePaymentOutage(product.tenantId, order.id, 2);
  const observations: unknown[] = [];
  const delays: number[] = [];
  const delivered = await paymentDelivery.deliver(event, async (delayMs) => {
    delays.push(delayMs);
    const current = await buyerClient.getOrder(order.id);
    observations.push({
      status: current.status,
      effects: current.paymentEvents,
      stored: await databaseVerifier.paymentState(product.tenantId, order.id),
    });
  });
  expect(delays).toEqual([100, 200]);
  expect(delivered).toEqual({ outcome: 'accepted', statuses: [503, 503, 200] });
  const pending = {
    status: 'pending',
    effects: 0,
    stored: { status: 'pending', paymentEffects: 0, uniqueEvents: 0 },
  };
  expect(observations).toEqual([pending, pending]);
  const recovered = await buyerClient.getOrder(order.id);
  expect(recovered.status, 'PAY-5 recovered payment persisted').toBe('paid');
  expect(recovered.paymentEvents).toBe(1);
  await providerClient.deliverPayment(event);
  expect(await databaseVerifier.paymentState(product.tenantId, order.id)).toEqual({
    status: 'paid',
    paymentEffects: 1,
    uniqueEvents: 1,
  });
});

test('PAY-5 persistent outage exhausts the bounded delivery budget', async ({
  buyerClient,
  controlClient,
  paymentDelivery,
  product,
  databaseVerifier,
}) => {
  const order = await buyerClient.createOrder(product.id, randomUUID());
  const event = { eventId: randomUUID(), orderId: order.id, status: 'paid' } as const;
  await controlClient.configurePaymentOutage(product.tenantId, order.id, 3);
  const delays: number[] = [];
  const delivered = await paymentDelivery.deliver(event, (delayMs) => {
    delays.push(delayMs);
    return Promise.resolve();
  });
  expect(delays).toEqual([100, 200]);
  expect(delivered).toEqual({ outcome: 'exhausted', statuses: [503, 503, 503] });
  expect(await buyerClient.getOrder(order.id)).toMatchObject({
    status: 'pending',
    paymentEvents: 0,
  });
  expect(await databaseVerifier.paymentState(product.tenantId, order.id)).toEqual({
    status: 'pending',
    paymentEffects: 0,
    uniqueEvents: 0,
  });
});

test('PAY-5 delivery outage is scoped to the selected owned order', async ({
  tenantFactory,
  buyerClient,
  controlClient,
  providerClient,
  product,
  databaseVerifier,
}) => {
  const other = await tenantFactory.createTenant();
  const affected = await buyerClient.createOrder(product.id, randomUUID());
  const unaffected = await buyerClient.createOrder(product.id, randomUUID());
  await expect(
    controlClient.configurePaymentOutage(other.tenantId, unaffected.id, 2),
  ).rejects.toMatchObject({ status: 404 });
  await controlClient.configurePaymentOutage(product.tenantId, affected.id, 1);
  expect(
    await providerClient.simulateDeliveryStatus({
      eventId: randomUUID(),
      orderId: affected.id,
      status: 'paid',
    }),
  ).toBe(503);
  expect(
    await providerClient.simulateDeliveryStatus({
      eventId: randomUUID(),
      orderId: unaffected.id,
      status: 'paid',
    }),
  ).toBe(200);
  expect(await databaseVerifier.paymentState(product.tenantId, unaffected.id)).toEqual({
    status: 'paid',
    paymentEffects: 1,
    uniqueEvents: 1,
  });
  expect(await databaseVerifier.paymentState(product.tenantId, affected.id)).toEqual({
    status: 'pending',
    paymentEffects: 0,
    uniqueEvents: 0,
  });
});
