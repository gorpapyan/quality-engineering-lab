import { randomUUID } from 'node:crypto';

import type { Page, Route } from '@playwright/test';

import { orderEndpoints } from '../../src/domains/orders/order.endpoints.js';
import { orderSchema } from '../../src/domains/orders/order.schema.js';
import { expect, test } from '../../src/fixtures/test.fixture.js';
import { COMMON_ROLES } from '../../src/ui/common.selectors.js';

const CHECKOUT_UNAVAILABLE = 'Checkout temporarily unavailable';
const REQUEST_TIMEOUT_MS = 5_000;

type FirstAttemptFault = 'not-sent' | 'response-lost';

async function installFault(page: Page, baseURL: string, fault: FirstAttemptFault) {
  const origin = new URL(baseURL);
  if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1') {
    throw new Error('Checkout recovery requires the disposable loopback lab');
  }
  const endpoint = new URL(orderEndpoints.create.route, origin).href;
  let attempts = 0;
  let originalKey: string | null = null;
  let reusedKey = false;
  let committedId: string | undefined;
  let upstreamStatus: number | undefined;
  const handler = async (route: Route): Promise<void> => {
    const request = route.request();
    if (request.method() !== orderEndpoints.create.method) {
      await route.fallback();
      return;
    }
    attempts += 1;
    const key = await request.headerValue('idempotency-key');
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
    reusedKey =
      attempts === 2 && originalKey !== null && originalKey.length > 0 && key === originalKey;
    if (attempts > 2) {
      await route.abort('failed');
      return;
    }
    await route.continue();
  };
  const match = (url: URL): boolean => url.href === endpoint;
  await page.route(match, handler);
  return {
    endpoint,
    observed: () => ({ attempts, reusedKey, committedId, upstreamStatus }),
    remove: async () => {
      originalKey = null;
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
    retryStatus: 201,
  },
  {
    title: 'PAY-6 buyer recovers the original order when the committed response was lost',
    fault: 'response-lost',
    countAfterFault: 1,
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
      const fault = await installFault(buyerBrowserPage, frameworkConfig.baseURL, scenario.fault);
      const alert = buyerBrowserPage
        .getByRole(COMMON_ROLES.ALERT)
        .describe('Checkout recovery error alert');
      const verifyCount = () => databaseVerifier.ownedOrderCount(product.tenantId, product.id);
      try {
        await test.step('Observe checkout failure and independent persisted state', async () => {
          expect(await verifyCount()).toBe(0);
          await buyerPage.placeOrder(product.id);
          await expect(alert).toBeVisible();
          await expect(alert).toHaveText(
            scenario.fault === 'not-sent' ? CHECKOUT_UNAVAILABLE : /\S/u,
          );
          await expect(buyerPage.orderId).toBeHidden();
          expect(await verifyCount()).toBe(scenario.countAfterFault);
          expect(fault.observed().attempts).toBe(1);
          expect(fault.observed().upstreamStatus).toBe(scenario.countAfterFault ? 201 : undefined);
        });

        const orderId =
          await test.step('Retry checkout with the original attempt identity', async () => {
            const [response] = await Promise.all([
              buyerBrowserPage.waitForResponse(
                (candidate) =>
                  candidate.url() === fault.endpoint &&
                  candidate.request().method() === orderEndpoints.create.method,
                { timeout: REQUEST_TIMEOUT_MS },
              ),
              buyerPage.retryOrder(),
            ]);
            expect(response.status()).toBe(scenario.retryStatus);
            expect(fault.observed().attempts).toBe(2);
            expect(
              fault.observed().reusedKey,
              'Retry reused the same nonempty idempotency key',
            ).toBe(true);
            await expect(alert).toBeHidden();
            await expect(buyerPage.status).toHaveText('pending');
            const orderId = orderSchema.parse(await response.json()).id;
            await expect(buyerPage.orderId).toHaveText(orderId);
            expect(fault.observed().committedId).toBe(
              scenario.countAfterFault ? orderId : undefined,
            );
            expect(await verifyCount()).toBe(1);
            expect(await buyerClient.getOrder(orderId)).toMatchObject({
              id: orderId,
              tenantId: product.tenantId,
              productId: product.id,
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
