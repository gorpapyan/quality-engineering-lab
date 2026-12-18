import { randomUUID } from 'node:crypto';

import { requireLocalCapability } from '../../src/core/config.js';
import { test, expect } from '../../src/fixtures/test.fixture.js';

test('ORD-1 concurrent order retry returns a single order', async ({
  buyerClient,
  product,
  databaseVerifier,
}) => {
  const key = randomUUID();

  const [first, second] = await test.step('Submit the same order concurrently', () =>
    Promise.all([
      buyerClient.createOrder(product.id, key),
      buyerClient.createOrder(product.id, key),
    ]));

  await test.step('Verify the replay preserves the original order', async () => {
    expect(first.id, 'ORD-1 same order ID on replay').toBe(second.id);
    expect(first.status).toBe('pending');
    expect(second.priceInCents).toBe(product.priceInCents);
    expect(await databaseVerifier.ownedOrderCount(product.tenantId, product.id)).toBe(1);
    expect(await buyerClient.getOrder(first.id)).toMatchObject({
      id: first.id,
      productId: product.id,
      status: 'pending',
      priceInCents: product.priceInCents,
      paymentEvents: 0,
    });
  });
});

test('ORD-1 repeated order replay preserves one persisted order', async ({
  buyerClient,
  product,
  databaseVerifier,
}) => {
  const key = randomUUID();

  const order = await test.step('Create the original order', () =>
    buyerClient.createOrder(product.id, key));

  await test.step('Verify replays return the original public identity', async () => {
    const firstReplay = await buyerClient.createOrder(product.id, key);
    const secondReplay = await buyerClient.createOrder(product.id, key);
    expect(firstReplay.id).toBe(order.id);
    expect(secondReplay.id).toBe(order.id);
  });

  await test.step('Verify exactly one order exists independently of returned identities', async () => {
    expect(
      await databaseVerifier.ownedOrderCount(product.tenantId, product.id),
      'ORD-1 exactly one persisted order',
    ).toBe(1);
  });
});

test('ORD-1 reusing an accepted key with a changed product is rejected without collateral orders', async ({
  buyerClient,
  databaseVerifier,
  product,
  rawContractRequest,
  tenant,
  tenantFactory,
}) => {
  const alternate = await tenantFactory.createTenant();
  const key = randomUUID();

  const order = await test.step('Create the original order with its idempotency key', () =>
    buyerClient.createOrder(product.id, key));

  const mismatch = await test.step('Submit a different product under the same key', () =>
    rawContractRequest(tenant.buyerToken, {
      kind: 'placeOrder',
      productId: alternate.productId,
      idempotencyKey: key,
    }));

  await test.step('Verify conflict and independent owned order counts', async () => {
    expect(mismatch).toEqual({ status: 409, body: { message: 'Idempotency key already used' } });
    expect(await buyerClient.getOrder(order.id)).toMatchObject({
      id: order.id,
      productId: product.id,
      status: 'pending',
      paymentEvents: 0,
    });
    expect(await databaseVerifier.ownedOrderCount(product.tenantId, product.id)).toBe(1);
    expect(await databaseVerifier.ownedOrderCount(alternate.tenantId, alternate.productId)).toBe(0);
  });
});

test('AUTH-2 order create and read enforce tenant ownership and reviewed roles', async ({
  buyerClient,
  databaseVerifier,
  product,
  rawContractRequest,
  tenant,
  tenantFactory,
}) => {
  const outsider = await tenantFactory.createTenant();
  const order = await buyerClient.createOrder(product.id, randomUUID());

  await test.step('Reject outsider reads, outsider product orders and merchant writes', async () => {
    const placeOrder = {
      kind: 'placeOrder',
      productId: product.id,
      idempotencyKey: randomUUID(),
    } as const;
    const readOrder = { kind: 'readOrder', orderId: order.id } as const;
    expect((await rawContractRequest(outsider.buyerToken, readOrder, false)).status).toBe(403);
    expect((await rawContractRequest(outsider.buyerToken, placeOrder, false)).status).toBe(403);
    expect((await rawContractRequest(tenant.merchantToken, placeOrder, false)).status).toBe(403);
    expect((await rawContractRequest(randomUUID(), readOrder, false)).status).toBe(401);
  });

  await test.step('Confirm permitted reads and unchanged tenant order counts', async () => {
    expect(
      await rawContractRequest(tenant.merchantToken, { kind: 'readOrder', orderId: order.id }),
    ).toMatchObject({ status: 200, body: { id: order.id, tenantId: tenant.tenantId } });
    expect(await buyerClient.getOrder(order.id)).toMatchObject({
      status: 'pending',
      paymentEvents: 0,
    });
    expect(await databaseVerifier.ownedOrderCount(tenant.tenantId, product.id)).toBe(1);
    expect(await databaseVerifier.ownedOrderCount(outsider.tenantId, outsider.productId)).toBe(0);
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
  const receipt = await checkoutWorkflow.placeAndReportPayment(
    product.id,
    randomUUID(),
    eventId,
    'failed',
  );
  const event = { eventId, orderId: receipt.orderId, status: 'failed' } as const;
  await providerClient.deliverPayment(event);
  const result = await buyerClient.getOrder(receipt.orderId);
  expect(result.status, 'PAY-2 persisted failed status').toBe('failed');
  expect(result.paymentEvents).toBe(1);
  expect(await databaseVerifier.paymentState(product.tenantId, receipt.orderId)).toEqual({
    status: 'failed',
    paymentEffects: 1,
    uniqueEvents: 1,
  });
});

test('PAY-3 conflicting replay cannot change the terminal payment state', async ({
  buyerClient,
  providerClient,
  product,
  databaseVerifier,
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
  expect(await databaseVerifier.paymentState(product.tenantId, order.id)).toEqual({
    status: 'paid',
    paymentEffects: 1,
    uniqueEvents: 1,
  });
});

for (const transition of [
  { terminal: 'paid', contradictory: 'failed' },
  { terminal: 'failed', contradictory: 'paid' },
] as const) {
  test(`PAY-3 ${transition.terminal} stays terminal after a contradictory new event`, async ({
    buyerClient,
    providerClient,
    product,
    databaseVerifier,
  }) => {
    const order = await buyerClient.createOrder(product.id, randomUUID());

    await test.step('Move the pending order to its terminal state', async () => {
      expect(await buyerClient.getOrder(order.id)).toMatchObject({
        status: 'pending',
        paymentEvents: 0,
      });
      expect(await databaseVerifier.paymentState(product.tenantId, order.id)).toEqual({
        status: 'pending',
        paymentEffects: 0,
        uniqueEvents: 0,
      });
      expect(
        await providerClient.deliverPaymentStatus({
          eventId: randomUUID(),
          orderId: order.id,
          status: transition.terminal,
        }),
      ).toBe(200);
    });

    await test.step('Reject a fresh event contradicting the terminal state', async () => {
      expect(
        await providerClient.deliverPaymentStatus({
          eventId: randomUUID(),
          orderId: order.id,
          status: transition.contradictory,
        }),
      ).toBe(409);
    });

    await test.step('Verify the terminal state and ledger are unchanged', async () => {
      expect(await buyerClient.getOrder(order.id)).toMatchObject({
        status: transition.terminal,
        paymentEvents: 1,
      });
      expect(await databaseVerifier.paymentState(product.tenantId, order.id)).toEqual({
        status: transition.terminal,
        paymentEffects: 1,
        uniqueEvents: 1,
      });
    });
  });
}

test('PAY-3 a reused event ID cannot settle a different order', async ({
  buyerClient,
  providerClient,
  product,
  databaseVerifier,
}) => {
  const [source, target] = await Promise.all([
    buyerClient.createOrder(product.id, randomUUID()),
    buyerClient.createOrder(product.id, randomUUID()),
  ]);
  expect(source.id).not.toBe(target.id);
  const eventId = randomUUID();
  await providerClient.deliverPayment({ eventId, orderId: source.id, status: 'paid' });

  await test.step('Reject replay directed at a different pending order', async () => {
    expect(
      await providerClient.deliverPaymentStatus({ eventId, orderId: target.id, status: 'paid' }),
    ).toBe(409);
  });

  await test.step('Verify both orders independently', async () => {
    expect(await buyerClient.getOrder(source.id)).toMatchObject({
      status: 'paid',
      paymentEvents: 1,
    });
    expect(await buyerClient.getOrder(target.id)).toMatchObject({
      status: 'pending',
      paymentEvents: 0,
    });
    expect(await databaseVerifier.paymentState(product.tenantId, source.id)).toEqual({
      status: 'paid',
      paymentEffects: 1,
      uniqueEvents: 1,
    });
    expect(await databaseVerifier.paymentState(product.tenantId, target.id)).toEqual({
      status: 'pending',
      paymentEffects: 0,
      uniqueEvents: 0,
    });
  });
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
  const failedDeliveriesBeforeRecovery = 2;
  await controlClient.configurePaymentOutage(
    product.tenantId,
    order.id,
    failedDeliveriesBeforeRecovery,
  );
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
  const exhaustedDeliveryBudget = 3;
  await controlClient.configurePaymentOutage(product.tenantId, order.id, exhaustedDeliveryBudget);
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
  const unauthorizedOutageDeliveries = 2;
  const scopedOutageDeliveries = 1;
  await expect(
    controlClient.configurePaymentOutage(
      other.tenantId,
      unaffected.id,
      unauthorizedOutageDeliveries,
    ),
  ).rejects.toMatchObject({ status: 404 });
  await controlClient.configurePaymentOutage(product.tenantId, affected.id, scopedOutageDeliveries);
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

test('ORD-1 exact create and replay statuses preserve one order and reject another owned product', async ({
  buyerClient,
  catalogClient,
  controlClient,
  databaseVerifier,
  frameworkConfig,
  product,
  rawContractRequest,
  tenant,
}) => {
  const secondProductId = randomUUID();
  const secondPrice = product.priceInCents + 137;
  const key = randomUUID();
  const operation = { kind: 'placeOrder', productId: product.id, idempotencyKey: key } as const;

  await test.step('Reject invalid fixture setup and preserve the tenant product limit', async () => {
    const seed = {
      kind: 'seedAdditionalProduct',
      tenantId: tenant.tenantId,
      productId: secondProductId,
      priceInCents: secondPrice,
    } as const;
    const controlToken = requireLocalCapability(frameworkConfig, 'controlToken');
    expect(await rawContractRequest(tenant.buyerToken, seed)).toEqual({
      status: 401,
      body: { message: 'Unauthorized' },
    });
    expect(await rawContractRequest(controlToken, { ...seed, priceInCents: 0 })).toEqual({
      status: 400,
      body: { message: 'Invalid product fixture' },
    });
    expect(await rawContractRequest(controlToken, { ...seed, tenantId: randomUUID() })).toEqual({
      status: 404,
      body: { message: 'Tenant fixture not found' },
    });
    expect(await catalogClient.getProductStatus(secondProductId)).toBe(403);
  });

  await test.step('Create and independently verify a second valid owned product', async () => {
    await controlClient.seedAdditionalProduct(tenant.tenantId, secondProductId, secondPrice);
    expect(await catalogClient.getProduct(secondProductId)).toEqual({
      id: secondProductId,
      tenantId: tenant.tenantId,
      priceInCents: secondPrice,
    });
    await expect(
      controlClient.seedAdditionalProduct(tenant.tenantId, randomUUID(), secondPrice),
    ).rejects.toMatchObject({ status: 409 });
    expect(await databaseVerifier.ownedOrderCount(tenant.tenantId, secondProductId)).toBe(0);
  });

  const order =
    await test.step('Submit concurrent retries and verify the exact creation and replay', async () => {
      const [first, second] = await Promise.all([
        rawContractRequest(tenant.buyerToken, operation),
        rawContractRequest(tenant.buyerToken, operation),
      ]);
      expect([first.status, second.status].sort((a, b) => a - b)).toEqual([200, 201]);
      expect(first.body).toEqual(second.body);
      const original = await buyerClient.createOrder(product.id, key);
      expect(first.body).toEqual(original);
      expect(original).toMatchObject({
        productId: product.id,
        tenantId: tenant.tenantId,
        priceInCents: product.priceInCents,
        status: 'pending',
        paymentEvents: 0,
      });
      expect(await databaseVerifier.ownedOrderCount(tenant.tenantId, product.id)).toBe(1);
      return original;
    });

  await test.step('Reject conflicting key reuse for a different valid product without side effects', async () => {
    const mismatch = await rawContractRequest(tenant.buyerToken, {
      ...operation,
      productId: secondProductId,
    });
    expect(mismatch).toEqual({ status: 409, body: { message: 'Idempotency key already used' } });
    expect(await buyerClient.getOrder(order.id)).toEqual(order);
    expect(await databaseVerifier.ownedOrderCount(tenant.tenantId, product.id)).toBe(1);
    expect(await databaseVerifier.ownedOrderCount(tenant.tenantId, secondProductId)).toBe(0);
  });
});

test('ORD-2 an accepted order retains its original price after catalog repricing', async ({
  buyerClient,
  catalogClient,
  databaseVerifier,
  product,
}) => {
  const firstKey = randomUUID();
  const repricedValue = product.priceInCents + 137;

  const original = await test.step('Create an order at the original price', async () => {
    const order = await buyerClient.createOrder(product.id, firstKey);
    expect(order.priceInCents).toBe(product.priceInCents);
    expect(await databaseVerifier.orderPrice(product.tenantId, order.id)).toBe(
      product.priceInCents,
    );
    return order;
  });

  await test.step('Reprice the catalog and verify the stored order remains unchanged', async () => {
    await catalogClient.updatePrice(product.id, repricedValue);
    expect((await catalogClient.getProduct(product.id)).priceInCents).toBe(repricedValue);
    expect(await buyerClient.getOrder(original.id)).toEqual(original);
    const replay = await buyerClient.createOrder(product.id, firstKey);
    expect(replay.priceInCents, 'ORD-2 immutable replay price').toBe(product.priceInCents);
    expect(replay).toEqual(original);
    expect(await databaseVerifier.orderPrice(product.tenantId, original.id)).toBe(
      product.priceInCents,
    );
    expect(await databaseVerifier.ownedOrderCount(product.tenantId, product.id)).toBe(1);
  });

  await test.step('Create a distinct order at the new price while preserving both snapshots', async () => {
    const next = await buyerClient.createOrder(product.id, randomUUID());
    expect(next.id).not.toBe(original.id);
    expect(next.priceInCents).toBe(repricedValue);
    expect(await databaseVerifier.orderPrice(product.tenantId, original.id)).toBe(
      product.priceInCents,
    );
    expect(await databaseVerifier.orderPrice(product.tenantId, next.id)).toBe(repricedValue);
    expect(await databaseVerifier.ownedOrderCount(product.tenantId, product.id)).toBe(2);
  });
});
