import { randomUUID } from 'node:crypto';

import { test, expect } from '../../src/fixtures/test.fixture.js';

test('CAT-1 price persists through independent API read', async ({ product, catalogClient }) => {
  const newPriceInCents = 2500;
  await catalogClient.updatePrice(product.id, newPriceInCents);
  const actual = await catalogClient.getProduct(product.id);
  expect(actual.priceInCents, 'CAT-1 durable price').toBe(newPriceInCents);
});

test('CAT-2 invalid price leaves the original record unchanged', async ({
  product,
  catalogClient,
}) => {
  const invalidPriceInCents = 0;
  const rejection = await catalogClient.updatePriceStatus(product.id, invalidPriceInCents);
  expect(rejection).toBe(400);
  expect((await catalogClient.getProduct(product.id)).priceInCents).toBe(product.priceInCents);
});

test('AUTH-1 cross-tenant access is denied without changing the record', async ({
  tenantFactory,
  catalogClient,
  rawContractRequest,
}) => {
  const other = await tenantFactory.createTenant();
  expect(await catalogClient.getProductStatus(other.productId), 'AUTH-1 GET denial').toBe(403);
  const unauthorizedPriceInCents = 999;
  expect(
    await catalogClient.updatePriceStatus(other.productId, unauthorizedPriceInCents),
    'AUTH-1 PATCH denial',
  ).toBe(403);
  const response = await rawContractRequest(other.merchantToken, {
    kind: 'readProduct',
    productId: other.productId,
  });
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ id: other.productId, priceInCents: other.priceInCents });
});

// Independently reviewed PriceUpdate boundaries in contracts/openapi.json.
const MINIMUM_PRICE = 1;
const MAXIMUM_PRICE = 2_147_483_647;

for (const scenario of [
  { name: 'minimum positive price', price: MINIMUM_PRICE },
  { name: 'maximum supported price', price: MAXIMUM_PRICE },
]) {
  test(`CAT-1 accepts and persists the ${scenario.name}`, async ({
    tenant,
    rawContractRequest,
  }) => {
    const expected = {
      id: tenant.productId,
      tenantId: tenant.tenantId,
      priceInCents: scenario.price,
    };

    const update = await test.step('Apply the reviewed boundary price', () =>
      rawContractRequest(tenant.merchantToken, {
        kind: 'updatePrice',
        productId: tenant.productId,
        priceInCents: scenario.price,
      }));

    expect(update).toEqual({ status: 200, body: expected });

    await test.step('Read the stored product in a separate request', async () => {
      const observed = await rawContractRequest(tenant.merchantToken, {
        kind: 'readProduct',
        productId: tenant.productId,
      });
      expect(observed).toEqual({ status: 200, body: expected });
    });
  });
}

for (const scenario of [
  { name: 'negative price', price: -1 },
  { name: 'fractional cents', price: MINIMUM_PRICE + 0.5 },
  { name: 'price above the storage limit', price: MAXIMUM_PRICE + 1 },
  { name: 'numeric string instead of an integer', price: '2500' },
]) {
  test(`CAT-2 rejects ${scenario.name} without changing the product`, async ({
    tenant,
    rawContractRequest,
  }) => {
    const expected = {
      id: tenant.productId,
      tenantId: tenant.tenantId,
      priceInCents: tenant.priceInCents,
    };

    const update = await test.step('Submit one invalid price', () =>
      rawContractRequest(tenant.merchantToken, {
        kind: 'updatePrice',
        productId: tenant.productId,
        priceInCents: scenario.price,
      }));

    expect(update.status).toBe(400);
    expect(update.body).toEqual({
      message: 'Price must be a positive whole number of cents',
    });

    await test.step('Verify the owned product is unchanged', async () => {
      const observed = await rawContractRequest(tenant.merchantToken, {
        kind: 'readProduct',
        productId: tenant.productId,
      });
      expect(observed).toEqual({ status: 200, body: expected });
    });
  });
}

test('AUTH-1 an owning buyer can read the product but cannot change its price', async ({
  tenant,
  rawContractRequest,
}) => {
  const read = { kind: 'readProduct', productId: tenant.productId } as const;
  const expected = {
    id: tenant.productId,
    tenantId: tenant.tenantId,
    priceInCents: tenant.priceInCents,
  };

  await test.step('Confirm the buyer can read their own product', async () => {
    expect(await rawContractRequest(tenant.buyerToken, read)).toEqual({
      status: 200,
      body: expected,
    });
  });

  await test.step('Deny the merchant-only price change to the buyer', async () => {
    expect(
      await rawContractRequest(tenant.buyerToken, {
        kind: 'updatePrice',
        productId: tenant.productId,
        priceInCents: tenant.priceInCents + 1,
      }),
    ).toEqual({ status: 403, body: { message: 'Resource not available to this identity' } });
  });

  await test.step('Verify the original price through the owning merchant', async () => {
    expect(await rawContractRequest(tenant.merchantToken, read)).toEqual({
      status: 200,
      body: expected,
    });
  });
});

for (const scenario of [
  {
    description: 'read',
    request: (product: { productId: string }) =>
      ({ kind: 'readProduct', productId: product.productId }) as const,
  },
  {
    description: 'update',
    request: (product: { productId: string; priceInCents: number }) =>
      ({
        kind: 'updatePrice',
        productId: product.productId,
        priceInCents: product.priceInCents + 1,
      }) as const,
  },
]) {
  test(`AUTH-1 a foreign buyer cannot ${scenario.description} another tenant product`, async ({
    tenant,
    tenantFactory,
    rawContractRequest,
  }) => {
    const other = await test.step('Arrange a separately owned product', () =>
      tenantFactory.createTenant());

    const request = scenario.request(other);

    await test.step('Deny the foreign buyer operation', async () => {
      expect(await rawContractRequest(tenant.buyerToken, request)).toEqual({
        status: 403,
        body: { message: 'Resource not available to this identity' },
      });
    });

    await test.step('Verify the product through its owning merchant', async () => {
      expect(
        await rawContractRequest(other.merchantToken, {
          kind: 'readProduct',
          productId: other.productId,
        }),
      ).toEqual({
        status: 200,
        body: { id: other.productId, tenantId: other.tenantId, priceInCents: other.priceInCents },
      });
    });
  });
}

test('AUTH-1 an unrecognized bearer cannot read or update the product', async ({
  tenant,
  rawContractRequest,
}) => {
  const unrecognized = randomUUID();
  const read = { kind: 'readProduct', productId: tenant.productId } as const;

  await test.step('Reject both operations before tenant access', async () => {
    expect(await rawContractRequest(unrecognized, read)).toEqual({
      status: 401,
      body: { message: 'Unauthorized' },
    });
    expect(
      await rawContractRequest(unrecognized, {
        kind: 'updatePrice',
        productId: tenant.productId,
        priceInCents: tenant.priceInCents + 1,
      }),
    ).toEqual({ status: 401, body: { message: 'Unauthorized' } });
  });

  await test.step('Verify the product through its owning merchant', async () => {
    expect(await rawContractRequest(tenant.merchantToken, read)).toEqual({
      status: 200,
      body: { id: tenant.productId, tenantId: tenant.tenantId, priceInCents: tenant.priceInCents },
    });
  });
});
