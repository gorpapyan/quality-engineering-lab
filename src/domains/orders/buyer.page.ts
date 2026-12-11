import type { Locator, Page } from '@playwright/test';

export class BuyerPage {
  readonly #page: Page;
  readonly orderId: Locator;
  readonly total: Locator;
  readonly status: Locator;

  constructor(page: Page) {
    this.#page = page;
    this.orderId = page.getByTestId('buyer-order-id').describe('Buyer order identifier');
    this.total = page.getByTestId('buyer-order-total').describe('Buyer order total');
    this.status = page.getByTestId('buyer-order-status').describe('Buyer payment status');
  }

  async open(buyerToken: string): Promise<void> {
    await this.#page.goto('/buyer');
    await this.#page
      .getByLabel('Buyer token')
      .describe('Buyer sign-in token field')
      .fill(buyerToken);
    await this.#page
      .getByRole('button', { name: 'Sign in' })
      .describe('Buyer sign-in button')
      .click();
  }

  async placeOrder(productId: string): Promise<void> {
    await this.#page
      .getByLabel('Product ID')
      .describe('Buyer checkout product field')
      .fill(productId);
    await this.#page
      .getByRole('button', { name: 'Place order' })
      .describe('Place buyer order button')
      .click();
  }

  async retryOrder(): Promise<void> {
    await this.#page
      .getByRole('button', { name: 'Retry order' })
      .describe('Retry current buyer order button')
      .click();
  }

  async refreshStatus(): Promise<void> {
    await this.#page
      .getByRole('button', { name: 'Refresh status' })
      .describe('Refresh buyer payment status button')
      .click();
  }

  async reload(): Promise<void> {
    await this.#page.reload();
  }
}
