import { randomUUID } from 'node:crypto';

import type { Page } from '@playwright/test';

import { expect, test } from '../../src/fixtures/test.fixture.js';
import { expectedUsd } from '../support/usd-expectation.js';

// This journey exercises two signed-in roles. Keep their browser state out of raw artifacts.
test.use({
  locale: 'en-GB',
  viewport: { width: 1060, height: 700 },
  trace: 'off',
  screenshot: 'off',
  video: 'off',
});

type Role = 'merchant' | 'buyer';

async function markBrowser(page: Page, origin: string, role: Role): Promise<void> {
  await page.context().addCookies([{ name: 'qe_role_marker', value: role, url: origin }]);
  await page.evaluate((marker) => {
    localStorage.setItem('qe-role-proof', marker);
    sessionStorage.setItem('qe-role-proof', marker);
  }, role);
}

async function proveBrowser(page: Page, origin: string, role: Role): Promise<void> {
  const browserState = await page.evaluate(
    (marker) => ({
      language: navigator.language,
      width: window.innerWidth,
      localMarkerMatches: localStorage.getItem('qe-role-proof') === marker,
      sessionMarkerMatches: sessionStorage.getItem('qe-role-proof') === marker,
    }),
    role,
  );
  expect(browserState).toEqual({
    language: 'en-GB',
    width: 1060,
    localMarkerMatches: true,
    sessionMarkerMatches: true,
  });
  const roleMarkerMatches = (await page.context().cookies(origin)).some(
    (cookie) => cookie.name === 'qe_role_marker' && cookie.value === role,
  );
  expect(roleMarkerMatches).toBe(true);
}

test('ROLE-1 merchant catalog and buyer checkout stay isolated while sharing business state', async ({
  merchantBrowserPage,
  buyerBrowserPage,
  frameworkConfig,
  tenant,
  product,
  catalogPage,
  catalogClient,
  buyerPage,
  buyerClient,
  providerClient,
  databaseVerifier,
}) => {
  const origin = new URL(frameworkConfig.baseURL).origin;

  await test.step('Verify the two browser sessions stay isolated', async () => {
    await expect(merchantBrowserPage).toHaveURL(new URL('/merchant', origin).href);
    await expect(buyerBrowserPage).toHaveURL(new URL('/buyer', origin).href);
    expect(merchantBrowserPage.context()).not.toBe(buyerBrowserPage.context());

    await markBrowser(merchantBrowserPage, origin, 'merchant');
    await markBrowser(buyerBrowserPage, origin, 'buyer');
    await proveBrowser(merchantBrowserPage, origin, 'merchant');
    await proveBrowser(buyerBrowserPage, origin, 'buyer');
  });

  // Use a nonzero cent remainder to exercise the displayed precision as well as persistence.
  const priceInCents = 3745;
  const displayedPrice = expectedUsd(priceInCents);

  await test.step('Update the merchant catalog price', async () => {
    await catalogPage.updatePrice(product.id, priceInCents);
    await expect(catalogPage.price).toHaveText(displayedPrice);
    expect(await catalogClient.getProduct(product.id)).toMatchObject({ priceInCents });
  });

  const orderId = await test.step('Place and verify the pending buyer order', async () => {
    await buyerPage.placeOrder(product.id);
    await expect(buyerPage.total).toHaveText(displayedPrice);
    await expect(buyerPage.status).toHaveText('pending');
    await expect(buyerPage.orderId).toHaveText(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu);
    const orderId = await buyerPage.orderId.innerText();
    expect(await buyerClient.getOrder(orderId)).toMatchObject({
      productId: product.id,
      priceInCents,
      status: 'pending',
      paymentEvents: 0,
    });
    return orderId;
  });

  await test.step('Confirm payment and verify the persistent result', async () => {
    await providerClient.deliverPayment({ eventId: randomUUID(), orderId, status: 'paid' });
    await buyerPage.refreshStatus();
    await expect(buyerPage.status).toHaveText('paid');
    await expect(merchantBrowserPage).toHaveURL(new URL('/merchant', origin).href);
    await expect(catalogPage.price).toHaveText(displayedPrice);
    expect(await databaseVerifier.paymentState(tenant.tenantId, orderId)).toEqual({
      status: 'paid',
      paymentEffects: 1,
      uniqueEvents: 1,
    });
  });
});
