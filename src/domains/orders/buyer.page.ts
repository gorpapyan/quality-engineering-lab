import type { Locator, Page } from '@playwright/test';

import { COMMON_LABELS, COMMON_ROLES } from '../../ui/common.selectors.js';
import { BUYER_BUTTONS, BUYER_LABELS, BUYER_TEST_IDS } from './buyer.selectors.js';

export class BuyerPage {
  readonly #page: Page;
  readonly orderId: Locator;
  readonly total: Locator;
  readonly status: Locator;
  readonly productInput: Locator;
  readonly placeOrderButton: Locator;

  constructor(page: Page) {
    this.#page = page;
    this.orderId = page.getByTestId(BUYER_TEST_IDS.ORDER_ID).describe('Buyer order identifier');
    this.total = page.getByTestId(BUYER_TEST_IDS.ORDER_TOTAL).describe('Buyer order total');
    this.status = page.getByTestId(BUYER_TEST_IDS.ORDER_STATUS).describe('Buyer payment status');
    this.productInput = page
      .getByLabel(COMMON_LABELS.PRODUCT_ID, { exact: true })
      .describe('Buyer checkout product field');
    this.placeOrderButton = page
      .getByRole(COMMON_ROLES.BUTTON, { name: BUYER_BUTTONS.PLACE_ORDER, exact: true })
      .describe('Place buyer order button');
  }

  async open(buyerToken: string): Promise<void> {
    await this.#page.goto('/buyer');
    await this.#page
      .getByLabel(BUYER_LABELS.BUYER_TOKEN, { exact: true })
      .describe('Buyer sign-in token field')
      .fill(buyerToken);
    await this.#page
      .getByRole(COMMON_ROLES.BUTTON, { name: COMMON_LABELS.SIGN_IN, exact: true })
      .describe('Buyer sign-in button')
      .click();
  }

  async placeOrder(productId: string): Promise<void> {
    await this.productInput.fill(productId);
    await this.placeOrderButton.click();
  }

  async retryOrder(): Promise<void> {
    await this.#page
      .getByRole(COMMON_ROLES.BUTTON, { name: BUYER_BUTTONS.RETRY_ORDER, exact: true })
      .describe('Retry current buyer order button')
      .click();
  }

  async refreshStatus(): Promise<void> {
    await this.#page
      .getByRole(COMMON_ROLES.BUTTON, { name: BUYER_BUTTONS.REFRESH_STATUS, exact: true })
      .describe('Refresh buyer payment status button')
      .click();
  }

  async reload(): Promise<void> {
    await this.#page.reload();
  }
}
