import type { Locator } from '@playwright/test';

import { CATALOG_BUTTONS, CATALOG_LABELS } from '../../src/domains/catalog/catalog.selectors.js';
import { BUYER_BUTTONS } from '../../src/domains/orders/buyer.selectors.js';
import { expect, test } from '../../src/fixtures/test.fixture.js';
import { COMMON_LABELS, COMMON_ROLES } from '../../src/ui/common.selectors.js';

// Signed-in DOMs can contain browser session data; never retain a raw trace for this test file.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

async function assertUnique(locator: Locator, timeout = 5_000): Promise<void> {
  await expect(locator).toHaveCount(1, { timeout });
}

test('UI-CONTRACT-1 merchant and buyer critical locators match exactly one live element', async ({
  merchantBrowserPage,
  buyerBrowserPage,
  catalogPage,
  buyerPage,
  product,
}) => {
  await assertUnique(merchantBrowserPage.getByLabel(CATALOG_LABELS.PRICE_IN_CENTS));
  await assertUnique(
    merchantBrowserPage.getByRole(COMMON_ROLES.BUTTON, {
      name: CATALOG_BUTTONS.SAVE_PRICE,
      exact: true,
    }),
  );
  await assertUnique(catalogPage.price);
  await expect(catalogPage.price).toHaveText('$15.00');

  await assertUnique(buyerBrowserPage.getByLabel(COMMON_LABELS.PRODUCT_ID));
  await assertUnique(
    buyerBrowserPage.getByRole(COMMON_ROLES.BUTTON, {
      name: BUYER_BUTTONS.PLACE_ORDER,
      exact: true,
    }),
  );
  await buyerPage.placeOrder(product.id);
  await assertUnique(buyerPage.orderId);
  await assertUnique(buyerPage.total);
  await assertUnique(buyerPage.status);
  await expect(buyerPage.status).toHaveText('pending');
  await expect(buyerPage.total).toHaveText('$15.00');
});

test('UI-CONTRACT-1 independent markup detects missing and duplicate critical matches', async ({
  page,
}) => {
  // Do not interpolate selector constants into these controls: the accessible name is an
  // independent fixture expectation and must stay unchanged if the locator regresses.
  const save = page.getByRole(COMMON_ROLES.BUTTON, {
    name: CATALOG_BUTTONS.SAVE_PRICE,
    exact: true,
  });
  await page.setContent('<button>Save price</button><button>Dismiss</button>');
  await assertUnique(save);

  await page.setContent('<button>Dismiss</button>');
  await expect(save).toHaveCount(0);
  await expect(assertUnique(save, 500)).rejects.toThrow(
    /toHaveCount[\s\S]*Expected:[\s\S]*1[\s\S]*Received:[\s\S]*0/u,
  );

  await page.setContent('<button>Save price</button><button>Save price</button>');
  await expect(save).toHaveCount(2);
  await expect(assertUnique(save, 500)).rejects.toThrow(
    /toHaveCount[\s\S]*Expected:[\s\S]*1[\s\S]*Received:[\s\S]*2/u,
  );
});
