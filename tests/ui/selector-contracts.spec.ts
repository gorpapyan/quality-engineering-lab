import type { Locator } from '@playwright/test';

import { CatalogPage } from '../../src/domains/catalog/catalog.page.js';
import { expect, test } from '../../src/fixtures/test.fixture.js';
import { expectedUsd } from '../support/usd-expectation.js';

// Signed-in DOMs can contain browser session data; never retain a raw trace for this test file.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const LOCATOR_READY_TIMEOUT_MS = 5_000;
const NEGATIVE_PROBE_TIMEOUT_MS = 500;

async function assertUnique(locator: Locator, timeout = LOCATOR_READY_TIMEOUT_MS): Promise<void> {
  await expect(locator).toHaveCount(1, { timeout });
}

test('UI-CONTRACT-1 merchant and buyer critical locators match exactly one live element', async ({
  catalogPage,
  buyerPage,
  product,
}) => {
  await assertUnique(catalogPage.priceInput);
  await assertUnique(catalogPage.savePriceButton);
  await assertUnique(catalogPage.price);
  await expect(catalogPage.price).toHaveText(expectedUsd(product.priceInCents));

  await assertUnique(buyerPage.productInput);
  await assertUnique(buyerPage.placeOrderButton);
  await buyerPage.placeOrder(product.id);
  await assertUnique(buyerPage.orderId);
  await assertUnique(buyerPage.total);
  await assertUnique(buyerPage.status);
  await expect(buyerPage.status).toHaveText('pending');
  await expect(buyerPage.total).toHaveText(expectedUsd(product.priceInCents));
});

test('UI-CONTRACT-1 independent markup detects missing and duplicate critical matches', async ({
  page,
}) => {
  // Do not interpolate selector constants into these controls: the accessible name is an
  // independent fixture expectation and must stay unchanged if the locator regresses.
  const save = new CatalogPage(page).savePriceButton;
  await page.setContent('<button>Save price</button><button>Save price later</button>');
  await assertUnique(save);
  await expect(save).toHaveAccessibleName('Save price');

  await page.setContent('<button>Save price later</button>');
  await expect(save).toHaveCount(0);
  await expect(assertUnique(save, NEGATIVE_PROBE_TIMEOUT_MS)).rejects.toThrow(
    /toHaveCount[\s\S]*Expected:[\s\S]*1[\s\S]*Received:[\s\S]*0/u,
  );

  await page.setContent('<button>Save price</button><button>Save price</button>');
  await expect(save).toHaveCount(2);
  await expect(assertUnique(save, NEGATIVE_PROBE_TIMEOUT_MS)).rejects.toThrow(
    /toHaveCount[\s\S]*Expected:[\s\S]*1[\s\S]*Received:[\s\S]*2/u,
  );
});
