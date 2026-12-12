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
  const rejection = await catalogClient.updatePriceStatus(product.id, 0);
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
  expect(await catalogClient.updatePriceStatus(other.productId, 999), 'AUTH-1 PATCH denial').toBe(
    403,
  );
  const response = await rawContractRequest(other.merchantToken, {
    kind: 'readProduct',
    productId: other.productId,
  });
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ id: other.productId, priceInCents: other.priceInCents });
});
