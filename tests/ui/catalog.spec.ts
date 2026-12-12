import { test, expect } from '../../src/fixtures/test.fixture.js';
import { expectedUsd } from '../support/usd-expectation.js';

test('CAT-1 merchant can update price and reload the saved value', async ({
  product,
  catalogPage,
  catalogClient,
}) => {
  // Grouped dollars and a nonzero cents remainder exercise distinct display behavior.
  const newPriceInCents = 135_017;
  const displayedPrice = expectedUsd(newPriceInCents);
  expect(displayedPrice).toBe('$1,350.17');
  await catalogPage.updatePrice(product.id, newPriceInCents);
  await expect(catalogPage.price).toHaveText(displayedPrice);
  await catalogPage.reload();
  await expect(catalogPage.price).toHaveText(displayedPrice);
  expect((await catalogClient.getProduct(product.id)).priceInCents).toBe(newPriceInCents);
});

test('CAT-2 merchant sees invalid price rejection; the price remains unchanged', async ({
  product,
  catalogPage,
  catalogClient,
}) => {
  const invalidPriceInCents = 0;
  const originalPrice = expectedUsd(product.priceInCents);
  await expect(catalogPage.price).toHaveText(originalPrice);
  await catalogPage.updatePrice(product.id, invalidPriceInCents);
  await expect(catalogPage.error).toBeVisible();
  await expect(catalogPage.error).toHaveText('Price must be a positive whole number of cents');
  await expect(catalogPage.price).toHaveText(originalPrice);
  await catalogPage.reload();
  await expect(catalogPage.price).toHaveText(originalPrice);
  expect((await catalogClient.getProduct(product.id)).priceInCents).toBe(product.priceInCents);
});
