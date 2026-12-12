import { test, expect } from '../../src/fixtures/test.fixture.js';

test('CAT-1 merchant can update price and reload the saved value', async ({
  product,
  catalogPage,
  catalogClient,
}) => {
  const newPriceInCents = 2500;
  await catalogPage.updatePrice(product.id, newPriceInCents);
  await expect(catalogPage.price).toHaveText('$25.00');
  await catalogPage.reload();
  await expect(catalogPage.price).toHaveText('$25.00');
  expect((await catalogClient.getProduct(product.id)).priceInCents).toBe(newPriceInCents);
});

test('CAT-2 merchant sees invalid price rejection; the price remains unchanged', async ({
  product,
  catalogPage,
  catalogClient,
}) => {
  await catalogPage.updatePrice(product.id, 0);
  await expect(catalogPage.error).toBeVisible();
  await expect(catalogPage.error).toHaveText('Price must be a positive whole number of cents');
  await expect(catalogPage.price).toHaveText('$15.00');
  await catalogPage.reload();
  await expect(catalogPage.price).toHaveText('$15.00');
  expect((await catalogClient.getProduct(product.id)).priceInCents).toBe(product.priceInCents);
});
