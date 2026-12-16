import { randomUUID } from 'node:crypto';

import type { Page, Route } from '@playwright/test';

import { orderSchema } from '../../src/domains/orders/order.schema.js';
import { expect, test } from '../../src/fixtures/test.fixture.js';
import { COMMON_ROLES } from '../../src/ui/common.selectors.js';
import {
  checkoutEndpoint,
  checkoutRequestKey,
  orderResponseFor,
} from '../support/checkout-response.js';

const CHECKOUT_UNAVAILABLE = 'Checkout temporarily unavailable';
const UNAVAILABLE_PRODUCT = 'Resource not available to this identity';
const REQUEST_TIMEOUT_MS = 5_000;

type FirstAttemptFault = 'not-sent' | 'response-lost';

async function installFault(
  page: Page,
  baseURL: string,
  productId: string,
  fault: FirstAttemptFault,
) {
  const origin = new URL(baseURL);
  if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1') {
    throw new Error('Checkout recovery requires the disposable loopback lab');
  }
  const endpoint = checkoutEndpoint(origin.href);
  let attempts = 0;
  let originalKey: string | undefined;
  let reusedKey = false;
  let committedId: string | undefined;
  let upstreamStatus: number | undefined;
  const handler = async (route: Route): Promise<void> => {
    const request = route.request();
    const key = await checkoutRequestKey(request, page, endpoint, productId);
    if (key === undefined) {
      await route.fallback();
      return;
    }
    attempts += 1;
    if (attempts === 1) {
      originalKey = key;
      if (fault === 'not-sent') {
        await route.fulfill({ status: 503, json: { message: CHECKOUT_UNAVAILABLE } });
        return;
      }
      // Forward exactly once, then withhold the completed upstream response from the browser.
      // Consume only the bounded local order contract; no credentials enter reports or assertions.
      try {
        const upstream = await route.fetch({
          timeout: REQUEST_TIMEOUT_MS,
          maxRedirects: 0,
          maxRetries: 0,
        });
        try {
          upstreamStatus = upstream.status();
          committedId = orderSchema.parse(await upstream.json()).id;
        } finally {
          await upstream.dispose();
        }
      } finally {
        await route.abort('failed');
      }
      return;
    }
    reusedKey = key === originalKey && (attempts === 2 || reusedKey);
    // A later definitive-looking rejection is not evidence about the earlier commit.
    if (attempts === 2) {
      await route.fulfill({ status: 403, json: { message: UNAVAILABLE_PRODUCT } });
      return;
    }
    if (attempts > 3) {
      await route.abort('failed');
      return;
    }
    await route.continue();
  };
  const match = (url: URL): boolean => url.href === endpoint;
  await page.route(match, handler);
  return {
    retryResponse: () => {
      const key = originalKey;
      if (!key) throw new Error('Checkout response oracle requires an observed first attempt');
      return page.waitForResponse(orderResponseFor(page, origin.href, productId, key), {
        timeout: REQUEST_TIMEOUT_MS,
      });
    },
    observed: () => ({ attempts, reusedKey, committedId, upstreamStatus }),
    remove: async () => {
      originalKey = undefined;
      await page.unroute(match, handler);
    },
  };
}

test.use({ trace: 'off', video: 'off', screenshot: 'off' });

for (const scenario of [
  {
    title: 'PAY-6 buyer retries checkout after a 503 before any order was committed',
    fault: 'not-sent',
    countAfterFault: 0,
    expectedError: 'Checkout temporarily unavailable',
    upstreamStatus: undefined,
    committedBeforeRetry: false,
    retryStatus: 201,
  },
  {
    title: 'PAY-6 buyer recovers the original order when the committed response was lost',
    fault: 'response-lost',
    countAfterFault: 1,
    expectedError: 'Checkout connection interrupted. Retry to recover your order.',
    upstreamStatus: 201,
    committedBeforeRetry: true,
    retryStatus: 200,
  },
] as const) {
  test(
    scenario.title,
    async ({
      frameworkConfig,
      buyerBrowserPage,
      buyerPage,
      buyerClient,
      providerClient,
      databaseVerifier,
      product,
    }) => {
      const fault = await installFault(
        buyerBrowserPage,
        frameworkConfig.baseURL,
        product.id,
        scenario.fault,
      );
      const alert = buyerBrowserPage
        .getByRole(COMMON_ROLES.ALERT)
        .describe('Checkout recovery error alert');
      const verifyCount = () => databaseVerifier.ownedOrderCount(product.tenantId, product.id);
      try {
        await test.step('Observe checkout failure and independent persisted state', async () => {
          expect(await verifyCount()).toBe(0);
          await buyerPage.placeOrder(product.id);
          await expect(alert).toBeVisible();
          await expect(alert, 'PAY-6 intended checkout recovery error').toHaveText(
            scenario.expectedError,
          );
          await expect(buyerPage.orderId).toBeHidden();
          expect(await verifyCount()).toBe(scenario.countAfterFault);
          expect(fault.observed().attempts).toBe(1);
          expect(fault.observed().upstreamStatus).toBe(scenario.upstreamStatus);
        });

        await test.step('Reload and retain the unresolved order after a later rejection', async () => {
          await buyerPage.reload();
          await expect(buyerPage.productInput).toBeHidden();
          const [rejection] = await Promise.all([fault.retryResponse(), buyerPage.retryOrder()]);
          expect(rejection.status()).toBe(403);
          await expect(alert).toHaveText(UNAVAILABLE_PRODUCT);
          await expect(buyerPage.productInput).toBeHidden();
          expect(await verifyCount()).toBe(scenario.countAfterFault);
          expect(fault.observed().reusedKey).toBe(true);
          await buyerPage.reload();
        });

        const orderId =
          await test.step('Retry checkout with the original attempt identity', async () => {
            const [response] = await Promise.all([fault.retryResponse(), buyerPage.retryOrder()]);
            expect(response.status()).toBe(scenario.retryStatus);
            expect(fault.observed().attempts).toBe(3);
            expect(
              fault.observed().reusedKey,
              'Retry reused the same nonempty idempotency key',
            ).toBe(true);
            await expect(alert).toBeHidden();
            await expect(buyerPage.status).toHaveText('pending');
            const orderId = orderSchema.parse(await response.json()).id;
            await expect(buyerPage.orderId).toHaveText(orderId);
            expect(fault.observed().committedId === orderId).toBe(scenario.committedBeforeRetry);
            expect(fault.observed().committedId !== undefined).toBe(scenario.committedBeforeRetry);
            expect(await verifyCount()).toBe(1);
            expect(await buyerClient.getOrder(orderId)).toMatchObject({
              id: orderId,
              tenantId: product.tenantId,
              productId: product.id,
              priceInCents: product.priceInCents,
              status: 'pending',
              paymentEvents: 0,
            });
            expect(await databaseVerifier.paymentState(product.tenantId, orderId)).toEqual({
              status: 'pending',
              paymentEffects: 0,
              uniqueEvents: 0,
            });

            return orderId;
          });

        await test.step('Settle the recovered order and verify one financial effect', async () => {
          const event = { eventId: randomUUID(), orderId, status: 'paid' } as const;
          await providerClient.deliverPayment(event);
          await providerClient.deliverPayment(event);
          await buyerPage.refreshStatus();
          await expect(buyerPage.status).toHaveText('paid');
          await expect(buyerPage.orderId).toHaveText(orderId);
          expect(await buyerClient.getOrder(orderId)).toMatchObject({
            status: 'paid',
            paymentEvents: 1,
          });
          expect(await databaseVerifier.paymentState(product.tenantId, orderId)).toEqual({
            status: 'paid',
            paymentEffects: 1,
            uniqueEvents: 1,
          });
          expect(await verifyCount()).toBe(1);
        });
      } finally {
        await fault.remove();
      }
    },
  );
}

for (const scenario of [
  {
    title: 'invalid product ID',
    productId: () => 'invalid-id',
    status: 400,
    error: 'A product ID and Idempotency-Key are required',
  },
  { title: 'unavailable product', productId: randomUUID, status: 403, error: UNAVAILABLE_PRODUCT },
] as const) {
  test(`PAY-7 buyer corrects a definitively rejected checkout: ${scenario.title}`, async ({
    frameworkConfig,
    buyerBrowserPage,
    buyerPage,
    buyerClient,
    databaseVerifier,
    product,
  }) => {
    const endpoint = checkoutEndpoint(frameworkConfig.baseURL);
    const rejectedProduct = scenario.productId();
    const alert = buyerBrowserPage
      .getByRole(COMMON_ROLES.ALERT)
      .describe('Checkout rejection alert');
    const count = () => databaseVerifier.ownedOrderCount(product.tenantId, product.id);

    await test.step('Reject the first checkout without creating an order', async () => {
      expect(await count()).toBe(0);
      const [rejection] = await Promise.all([
        buyerBrowserPage.waitForResponse(
          (response) =>
            response.url() === endpoint &&
            response.request().method() === 'POST' &&
            response.request().frame() === buyerBrowserPage.mainFrame() &&
            response.request().postData() === JSON.stringify({ productId: rejectedProduct }),
          { timeout: REQUEST_TIMEOUT_MS },
        ),
        buyerPage.placeOrder(rejectedProduct),
      ]);
      expect(rejection.status()).toBe(scenario.status);
      await expect(alert).toHaveText(scenario.error);
      await expect(buyerPage.productInput).toBeEditable();
      await expect(buyerPage.orderId).toBeHidden();
      expect(await count()).toBe(0);
    });

    await test.step('Reload and verify checkout is editable', async () => {
      await buyerPage.reload();
      await expect(buyerPage.productInput).toBeEditable();
    });

    await test.step('Correct the product and verify one persisted order', async () => {
      const [created] = await Promise.all([
        buyerBrowserPage.waitForResponse(
          orderResponseFor(buyerBrowserPage, frameworkConfig.baseURL, product.id),
          { timeout: REQUEST_TIMEOUT_MS },
        ),
        buyerPage.placeOrder(product.id),
      ]);
      expect(created.status()).toBe(201);
      const order = orderSchema.parse(await created.json());
      await expect(buyerPage.orderId).toHaveText(order.id);
      await expect(alert).toBeHidden();
      expect(await buyerClient.getOrder(order.id)).toMatchObject({
        productId: product.id,
        tenantId: product.tenantId,
        status: 'pending',
      });
      expect(await count()).toBe(1);
    });
  });
}
