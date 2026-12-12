import { BUYER_LABELS } from '../../src/domains/orders/buyer.selectors.js';
import { COMMON_ROLES } from '../../src/ui/common.selectors.js';
import { expect, test } from '../../src/fixtures/test.fixture.js';

test('A11Y-2 checkout exposes accessible form and pending-order controls', async ({
  buyerBrowserPage,
  buyerPage,
  product,
}) => {
  await expect(buyerPage.status).toBeHidden();
  const checkout = buyerBrowserPage
    .getByRole(COMMON_ROLES.MAIN)
    .describe('Buyer checkout main landmark');
  // Compare the accessible tree before typing a product ID or generating an order.
  // The checked-in expectation is independent of the locator labels and response values.
  await expect(checkout).toMatchAriaSnapshot(`
    - main:
      - /children: equal
      - heading "Buyer checkout" [level=1]
      - text: Product ID
      - textbox "Product ID" [required]
      - button "Place order"
  `);

  await buyerPage.placeOrder(product.id);
  await expect(buyerPage.status).toHaveText('pending');
  const orderDetails = buyerBrowserPage
    .getByRole(COMMON_ROLES.REGION, { name: BUYER_LABELS.ORDER_DETAILS, exact: true })
    .describe('Buyer order details region');
  // The partial match verifies stable controls without embedding dynamic order values.
  await expect(orderDetails).toMatchAriaSnapshot(`
    - region "Order details":
      - button "Retry order"
      - button "Refresh status"
      - button "Start new order"
  `);
});
