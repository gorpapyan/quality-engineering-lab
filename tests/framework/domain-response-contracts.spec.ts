import { expect, test } from '@playwright/test';

import { Transport } from '../../src/core/transport.js';
import { BuyerClient } from '../../src/domains/orders/buyer.client.js';
import { ProviderClient } from '../../src/domains/payments/provider.client.js';

const order = {
  id: '8887b837-f63c-45ef-94ed-81c54bfc8a10',
  tenantId: '17f2b1f8-9b07-4909-9df8-af4b60ad5ae8',
  productId: 'c44d5e8e-ec7d-4c07-9b26-84dc377b6a0d',
  status: 'pending',
  priceInCents: 1500,
  paymentEvents: 0,
} as const;
const key = '22222222-2222-4222-8222-222222222222';
const event = { eventId: key, orderId: order.id, status: 'paid' } as const;
const maxPriceInCents = 2_147_483_647;

function responseTransport(status: number, body: unknown): Transport {
  return new Transport(
    {
      fetch: () =>
        Promise.resolve({
          status: () => status,
          json: () => Promise.resolve(body),
          dispose: () => Promise.resolve(),
        }),
    },
    250,
  );
}

const missingPaymentCount = {
  id: order.id,
  tenantId: order.tenantId,
  productId: order.productId,
  status: order.status,
  priceInCents: order.priceInCents,
};

const invalidOrders = [
  { label: 'missing payment-event count', body: missingPaymentCount },
  { label: 'malformed order ID', body: { ...order, id: 'not-a-uuid' } },
  { label: 'malformed tenant ID', body: { ...order, tenantId: 'not-a-uuid' } },
  { label: 'malformed product ID', body: { ...order, productId: 'not-a-uuid' } },
  { label: 'additional field', body: { ...order, currency: 'USD' } },
  { label: 'price outside int32', body: { ...order, priceInCents: maxPriceInCents + 1 } },
  { label: 'zero price', body: { ...order, priceInCents: 0 } },
  { label: 'negative payment-event count', body: { ...order, paymentEvents: -1 } },
  { label: 'unknown status', body: { ...order, status: 'unknown' } },
] as const;

for (const { label, body } of invalidOrders) {
  test(`typed order client rejects ${label} for create, replay and retrieval`, async () => {
    const create = new BuyerClient(responseTransport(201, body));
    const replay = new BuyerClient(responseTransport(200, body));
    await expect(create.createOrder(order.productId, key)).rejects.toMatchObject({
      kind: 'invalid-contract',
      status: 201,
    });
    await expect(replay.createOrder(order.productId, key)).rejects.toMatchObject({
      kind: 'invalid-contract',
      status: 200,
    });
    await expect(replay.getOrder(order.id)).rejects.toMatchObject({
      kind: 'invalid-contract',
      status: 200,
    });
  });
}

test('typed order client accepts reviewed status, UUID and price boundaries', async () => {
  for (const valid of [
    { ...order, priceInCents: 1 },
    { ...order, priceInCents: maxPriceInCents },
    { ...order, status: 'failed', paymentEvents: 1 },
    { ...order, status: 'paid', paymentEvents: 1 },
    { ...order, id: 'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF' },
  ] as const) {
    const create = new BuyerClient(responseTransport(201, valid));
    const replay = new BuyerClient(responseTransport(200, valid));
    await expect(create.createOrder(order.productId, key)).resolves.toEqual(valid);
    await expect(replay.createOrder(order.productId, key)).resolves.toEqual(valid);
    await expect(replay.getOrder(order.id)).resolves.toEqual(valid);
  }
});

test('typed public callback accepts exactly HTTP 200', async () => {
  const accepted = new ProviderClient(responseTransport(200, { accepted: true }));
  await expect(accepted.deliverPayment(event)).resolves.toEqual({ accepted: true });
  const wrongStatus = new ProviderClient(responseTransport(202, { accepted: true }));
  await expect(wrongStatus.deliverPayment(event)).rejects.toMatchObject({
    kind: 'unexpected-status',
    status: 202,
  });
});

test('typed public callback rejects unexpected fields and invalid accepted values', async () => {
  for (const invalid of [
    { accepted: true, extra: 1 },
    {},
    { accepted: false },
    { accepted: 'true' },
  ]) {
    const provider = new ProviderClient(responseTransport(200, invalid));
    await expect(provider.deliverPayment(event)).rejects.toMatchObject({
      kind: 'invalid-contract',
      status: 200,
    });
  }
});
