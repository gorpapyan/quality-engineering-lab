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
  frameworkConfig,
  playwright,
}) => {
  const other = await tenantFactory.createTenant();
  const otherOwner = await playwright.request.newContext({
    baseURL: frameworkConfig.baseURL,
    extraHTTPHeaders: { Authorization: `Bearer ${other.merchantToken}` },
  });
  try {
    expect(await catalogClient.getProductStatus(other.productId), 'AUTH-1 GET denial').toBe(403);
    expect(await catalogClient.updatePriceStatus(other.productId, 999), 'AUTH-1 PATCH denial').toBe(
      403,
    );
    const response = await otherOwner.get(`/products/${other.productId}`);
    try {
      expect(response.status()).toBe(200);
      const actual: unknown = await response.json();
      expect(actual).toMatchObject({ id: other.productId, priceInCents: other.priceInCents });
    } finally {
      await response.dispose();
    }
  } finally {
    await otherOwner.dispose();
  }
});
