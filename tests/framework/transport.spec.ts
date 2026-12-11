import { expect, test } from '@playwright/test';
import { z } from 'zod';

import { defineEndpoint } from '../../src/core/endpoint.js';
import { Transport } from '../../src/core/transport.js';
import { catalogEndpoints } from '../../src/domains/catalog/catalog.endpoints.js';
import { orderEndpoints } from '../../src/domains/orders/order.endpoints.js';
import { paymentEndpoints } from '../../src/domains/payments/payment.endpoints.js';
import { tenantEndpoints } from '../../src/domains/tenants/tenant.endpoints.js';

const REQUEST = catalogEndpoints.getProduct.request({ id: 'private-id' });
const responseSchema = z.object({ priceInCents: z.number() });

test('validates JSON and disposes the response without following redirects', async () => {
  let disposed = false;
  let outgoing: unknown;
  const fake = new Transport(
    {
      fetch: (path, options) => {
        outgoing = { path, ...options };
        return Promise.resolve({
          status: () => 200,
          json: () => Promise.resolve({ priceInCents: 2500 }),
          dispose: () => {
            disposed = true;
            return Promise.resolve();
          },
        });
      },
    },
    250,
  );

  await expect(fake.json(REQUEST, [200], responseSchema)).resolves.toEqual({ priceInCents: 2500 });
  expect(disposed).toBe(true);
  expect(outgoing).toMatchObject({
    path: REQUEST.path,
    method: 'GET',
    maxRedirects: 0,
    maxRetries: 0,
    timeout: 250,
  });
});

test('reports static route and status without body, credential, or resource value', async () => {
  const fake = new Transport(
    {
      fetch: () =>
        Promise.resolve({
          status: () => 200,
          json: () => Promise.resolve({ priceInCents: 'secret-value' }),
          dispose: () => Promise.resolve(),
        }),
    },
    250,
  );

  await expect(fake.json(REQUEST, [200], responseSchema)).rejects.toThrow(
    /^GET \/products\/:id: invalid-contract status=200 requestId=[a-f\d-]+ runId=[a-f\d-]+ payload=none$/,
  );
});

test('sanitizes transport errors before reporting', async () => {
  const fake = new Transport(
    {
      fetch: () => Promise.reject(new Error('Authorization: Bearer private-token-value')),
    },
    250,
  );
  await expect(fake.status(REQUEST)).rejects.toThrow(
    /^GET \/products\/:id: network requestId=[a-f\d-]+ runId=[a-f\d-]+ payload=none$/,
  );
});

test('reports unexpected status while allowing explicit negative status assertions', async () => {
  let jsonReads = 0;
  const fake = new Transport(
    {
      fetch: () =>
        Promise.resolve({
          status: () => 403,
          json: () => {
            jsonReads += 1;
            return Promise.resolve({});
          },
          dispose: () => Promise.resolve(),
        }),
    },
    250,
  );
  await expect(fake.status(REQUEST)).resolves.toBe(403);
  await expect(fake.json(REQUEST, [200], responseSchema)).rejects.toThrow('unexpected-status');
  expect(jsonReads).toBe(0);
});

test('rejects altered paths, method and route labels before transport use', async () => {
  let requests = 0;
  const fake = new Transport(
    {
      fetch: () => {
        requests += 1;
        return Promise.reject(new Error('not expected'));
      },
    },
    250,
  );
  for (const forged of [
    { ...REQUEST },
    { ...REQUEST, path: 'https://example.com' },
    { ...REQUEST, path: '//example.com' },
    { ...REQUEST, path: '/products/../payments' },
    { ...REQUEST, path: '/orders/private-id' },
    { ...REQUEST, route: '/orders/:id' },
    { ...REQUEST, method: 'PATCH' as const },
  ]) {
    await expect(fake.status(forged)).rejects.toThrow('registered same-origin');
  }
  expect(requests).toBe(0);
});

test('rejects unsafe templates, unsafe parameters and extra parameter keys', () => {
  for (const route of [
    '//host',
    '/products/../orders',
    '/products/:id/:id',
    '/orders?q=x',
  ] as const) {
    expect(() => defineEndpoint('GET', route)).toThrow();
  }
  for (const id of ['.', '../order', 'product/a', 'a%2fb', 'a?query=b', '', 'a'.repeat(129)]) {
    expect(() => catalogEndpoints.getProduct.request({ id })).toThrow(
      'Invalid resource identifier',
    );
  }
  const extra = { id: 'product-1', unrelated: 'x' };
  expect(() => catalogEndpoints.getProduct.request(extra)).toThrow('do not match');
  expect(() => defineEndpoint('GET', '/items/:__proto__')).toThrow('Invalid static');
});

test('domain endpoint definitions agree with the reviewed method and path inventory', () => {
  const id = 'literal-1';
  const actual = [
    catalogEndpoints.getProduct.request({ id }),
    catalogEndpoints.updatePrice.request({ id }, { data: { priceInCents: 2500 } }),
    orderEndpoints.create.request({}, { idempotencyKey: 'synthetic-key', data: { productId: id } }),
    orderEndpoints.get.request({ id }),
    paymentEndpoints.deliver.request({}),
    tenantEndpoints.create.request({}),
    tenantEndpoints.delete.request({ id }),
  ];
  expect(actual.map(({ method, route, path }) => [method, route, path])).toEqual([
    ['GET', '/products/:id', '/products/literal-1'],
    ['PATCH', '/products/:id', '/products/literal-1'],
    ['POST', '/orders', '/orders'],
    ['GET', '/orders/:id', '/orders/literal-1'],
    ['POST', '/webhooks/payments', '/webhooks/payments'],
    ['POST', '/__test/tenants', '/__test/tenants'],
    ['DELETE', '/__test/tenants/:id', '/__test/tenants/literal-1'],
  ]);
  expect(actual.every(Object.isFrozen)).toBe(true);
});

test('uses static templates without leaking path parameters, body or transport errors', async () => {
  const fake = new Transport(
    {
      fetch: () => Promise.reject(new Error('private upstream failure')),
    },
    250,
  );
  await expect(
    fake.status(
      catalogEndpoints.updatePrice.request(
        { id: 'private-resource' },
        { data: { password: 'private-payload' } },
      ),
    ),
  ).rejects.toThrow(
    /^PATCH \/products\/:id: network requestId=[a-f\d-]+ runId=[a-f\d-]+ payload=object$/,
  );
});

test('distinguishes response cleanup failure without exposing the error', async () => {
  const fake = new Transport(
    {
      fetch: () =>
        Promise.resolve({
          status: () => 200,
          json: () => Promise.resolve({}),
          dispose: () => Promise.reject(new Error('private cleanup details')),
        }),
    },
    250,
  );
  await expect(fake.status(REQUEST)).rejects.toThrow(
    /^GET \/products\/:id: cleanup requestId=[a-f\d-]+ runId=[a-f\d-]+ payload=none$/,
  );
});
