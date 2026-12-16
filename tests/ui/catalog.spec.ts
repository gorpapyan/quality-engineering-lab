import { randomUUID } from 'node:crypto';

import { CATALOG_BUTTONS } from '../../src/domains/catalog/catalog.selectors.js';
import { COMMON_LABELS, COMMON_ROLES } from '../../src/ui/common.selectors.js';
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

const rejectedSelections = [
  { name: 'malformed ID', id: () => 'invalid-product-id', message: 'Invalid product ID' },
  {
    name: 'unavailable product',
    id: randomUUID,
    message: 'Resource not available to this identity',
  },
];

for (const scenario of rejectedSelections) {
  test(`CAT-3 prevents stale price edits after ${scenario.name} lookup`, async ({
    product,
    catalogPage,
    catalogClient,
    merchantBrowserPage,
  }) => {
    const target = merchantBrowserPage.getByLabel(COMMON_LABELS.PRODUCT_ID, { exact: true });
    const load = merchantBrowserPage.getByRole(COMMON_ROLES.BUTTON, {
      name: CATALOG_BUTTONS.LOAD_PRODUCT,
      exact: true,
    });

    await test.step('Reject the invalid selection and preserve the saved price', async () => {
      await target.fill(scenario.id());
      await expect(catalogPage.priceInput).toBeHidden();
      await expect(catalogPage.savePriceButton).toBeHidden();
      await load.click();
      await expect(catalogPage.error).toHaveText(scenario.message);
      await expect(catalogPage.priceInput).toBeHidden();
      await expect(catalogPage.savePriceButton).toBeHidden();
      expect((await catalogClient.getProduct(product.id)).priceInCents).toBe(product.priceInCents);
    });

    await test.step('Reselect the valid product and restore editing', async () => {
      await target.fill(product.id);
      await load.click();
      await expect(catalogPage.price).toHaveText(expectedUsd(product.priceInCents));
      await expect(catalogPage.savePriceButton).toBeEnabled();
    });

    await test.step('Save a valid price and verify persisted state', async () => {
      const newPriceInCents = product.priceInCents + 137;
      await catalogPage.updatePrice(product.id, newPriceInCents);
      await expect(catalogPage.price).toHaveText(expectedUsd(newPriceInCents));
      expect((await catalogClient.getProduct(product.id)).priceInCents).toBe(newPriceInCents);
    });
  });
}

function latch(): { reached: Promise<void>; open: () => void } {
  let open!: () => void;
  const reached = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { reached, open };
}

test('CAT-3 ignores merchant responses superseded by a newer selection', async ({
  product,
  catalogPage,
  catalogClient,
  merchantBrowserPage,
}) => {
  const alternate = { ...product, id: randomUUID(), priceInCents: product.priceInCents + 253 };
  const updatedPrice = product.priceInCents + 137;
  const target = merchantBrowserPage.getByLabel(COMMON_LABELS.PRODUCT_ID, { exact: true });
  const load = merchantBrowserPage.getByRole(COMMON_ROLES.BUTTON, {
    name: CATALOG_BUTTONS.LOAD_PRODUCT,
    exact: true,
  });
  const getStarted = latch();
  const releaseGet = latch();
  const patchStarted = latch();
  const releasePatch = latch();
  const alternateUrl = `**/products/${alternate.id}`;
  const originalUrl = `**/products/${product.id}`;

  // This probe acknowledges that the page consumed a held JSON response. The message task
  // runs after the promise continuations for parsing and handling it, not after a fixed sleep.
  await merchantBrowserPage.evaluate(() => {
    const fetchResponse = window.fetch.bind(window);
    window.fetch = async (...args): Promise<Response> => {
      const response = await fetchResponse(...args);
      const marker = response.headers.get('x-qe-catalog-race');
      if (!marker) return response;

      const parse = response.json.bind(response);
      response.json = async (): Promise<unknown> => {
        const body: unknown = await parse();
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          document.documentElement.setAttribute('data-qe-catalog-race', marker);
          channel.port1.close();
          channel.port2.close();
        };
        channel.port2.postMessage(null);
        return body;
      };
      return response;
    };
  });

  const consumed = (marker: string): Promise<void> =>
    expect
      .poll(() =>
        merchantBrowserPage.evaluate(() =>
          document.documentElement.getAttribute('data-qe-catalog-race'),
        ),
      )
      .toBe(marker);

  await merchantBrowserPage.route(
    alternateUrl,
    async (route) => {
      getStarted.open();
      await releaseGet.reached;
      await route.fulfill({ json: alternate, headers: { 'x-qe-catalog-race': 'get' } });
    },
    { times: 1 },
  );
  await merchantBrowserPage.route(originalUrl, async (route) => {
    if (route.request().method() !== 'PATCH') {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    patchStarted.open();
    await releasePatch.reached;
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'x-qe-catalog-race': 'patch' },
    });
  });

  try {
    await test.step('Ignore the superseded product lookup response', async () => {
      await target.fill(alternate.id);
      await load.click();
      await getStarted.reached;
      await expect(catalogPage.priceInput).toBeHidden();
      await target.fill(product.id);
      await load.click();
      await expect(catalogPage.price).toHaveText(expectedUsd(product.priceInCents));
      releaseGet.open();
      await consumed('get');
      await expect(catalogPage.price).toHaveText(expectedUsd(product.priceInCents));
    });

    await test.step('Ignore the superseded price update and verify persisted state', async () => {
      await catalogPage.updatePrice(product.id, updatedPrice);
      await patchStarted.reached;
      await expect(catalogPage.savePriceButton).toBeDisabled();
      await merchantBrowserPage.route(alternateUrl, (route) => route.fulfill({ json: alternate }));
      await target.fill(alternate.id);
      await load.click();
      await expect(catalogPage.price).toHaveText(expectedUsd(alternate.priceInCents));
      releasePatch.open();
      await consumed('patch');
      await expect(catalogPage.price).toHaveText(expectedUsd(alternate.priceInCents));
      await expect(catalogPage.savePriceButton).toBeEnabled();
      expect((await catalogClient.getProduct(product.id)).priceInCents).toBe(updatedPrice);
    });
  } finally {
    releaseGet.open();
    releasePatch.open();
    await merchantBrowserPage.unroute(alternateUrl);
    await merchantBrowserPage.unroute(originalUrl);
  }
});
