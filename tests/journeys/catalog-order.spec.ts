import { randomUUID } from 'node:crypto';

import { test, expect } from '../../src/fixtures/test.fixture.js';
import { expectedUsd } from '../support/usd-expectation.js';

test('JOURNEY-1 merchant price change is reflected in a paid buyer order', async ({
  product,
  catalogPage,
  buyerClient,
  checkoutWorkflow,
}) => {
  const priceInCents = 3243;
  await catalogPage.updatePrice(product.id, priceInCents);
  await expect(catalogPage.price).toHaveText(expectedUsd(priceInCents));
  const receipt = await checkoutWorkflow.placeAndReportPayment(
    product.id,
    randomUUID(),
    randomUUID(),
    'paid',
  );
  expect(receipt.creationPriceInCents).toBe(priceInCents);
  const paid = await buyerClient.getOrder(receipt.orderId);
  expect(paid).toMatchObject({ status: 'paid', priceInCents, paymentEvents: 1 });
});
