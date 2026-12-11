import { randomUUID } from 'node:crypto';

import { test, expect } from '../../src/fixtures/test.fixture.js';

test('JOURNEY-1 merchant price change is reflected in a paid buyer order', async ({
  product,
  catalogPage,
  buyerClient,
  checkoutWorkflow,
}) => {
  const priceInCents = 3200;
  await catalogPage.updatePrice(product.id, priceInCents);
  await expect(catalogPage.price).toHaveText('$32.00');
  const order = await checkoutWorkflow.placeAndReportPayment(
    product.id,
    randomUUID(),
    randomUUID(),
    'paid',
  );
  expect(order.priceInCents).toBe(priceInCents);
  const paid = await buyerClient.getOrder(order.id);
  expect(paid).toMatchObject({ status: 'paid', priceInCents, paymentEvents: 1 });
});
