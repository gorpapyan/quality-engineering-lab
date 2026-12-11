import type { Locator, Page } from '@playwright/test';

import { COMMON_LABELS, COMMON_ROLES } from '../../ui/common.selectors.js';
import { BUYER_BUTTONS, BUYER_LABELS, BUYER_TEST_IDS } from './buyer.selectors.js';

export class BuyerPage {
  readonly #page: Page;
  readonly orderId: Locator;
  readonly total: Locator;
  readonly status: Locator;

  constructor(page: Page) {
    this.#page = page;
    this.orderId = page.getByTestId(BUYER_TEST_IDS.ORDER_ID).describe('Buyer order identifier');
    this.total = page.getByTestId(BUYER_TEST_IDS.ORDER_TOTAL).describe('Buyer order total');
    this.status = page.getByTestId(BUYER_TEST_IDS.ORDER_STATUS).describe('Buyer payment status');
  }

  async open(buyerToken: string): Promise<void> {
    await this.#page.goto('/buyer');
    await this.#page
      .getByLabel(BUYER_LABELS.BUYER_TOKEN)
      .describe('Buyer sign-in token field')
      .fill(buyerToken);
    await this.#page
      .getByRole(COMMON_ROLES.BUTTON, { name: COMMON_LABELS.SIGN_IN })
      .describe('Buyer sign-in button')
      .click();
  }

  async placeOrder(productId: string): Promise<void> {
    await this.#page
      .getByLabel(COMMON_LABELS.PRODUCT_ID)
      .describe('Buyer checkout product field')
      .fill(productId);
    await this.#page
      .getByRole(COMMON_ROLES.BUTTON, { name: BUYER_BUTTONS.PLACE_ORDER })
      .describe('Place buyer order button')
      .click();
  }

  async retryOrder(): Promise<void> {
    await this.#page
      .getByRole(COMMON_ROLES.BUTTON, { name: BUYER_BUTTONS.RETRY_ORDER })
      .describe('Retry current buyer order button')
      .click();
  }

  async refreshStatus(): Promise<void> {
    await this.#page
      .getByRole(COMMON_ROLES.BUTTON, { name: BUYER_BUTTONS.REFRESH_STATUS })
      .describe('Refresh buyer payment status button')
      .click();
  }

  async reload(): Promise<void> {
    await this.#page.reload();
  }
}
