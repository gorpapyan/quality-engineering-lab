import type { Locator, Page } from '@playwright/test';

export class BuyerPage {
  readonly #page: Page;

  constructor(page: Page) {
    this.#page = page;
  }

  get orderId(): Locator {
    return this.#page.getByTestId('buyer-order-id');
  }

  get total(): Locator {
    return this.#page.getByTestId('buyer-order-total');
  }

  get status(): Locator {
    return this.#page.getByTestId('buyer-order-status');
  }

  async open(buyerToken: string): Promise<void> {
    await this.#page.goto('/buyer');
    await this.#page.getByLabel('Buyer token').fill(buyerToken);
    await this.#page.getByRole('button', { name: 'Sign in' }).click();
  }

  async placeOrder(productId: string): Promise<void> {
    await this.#page.getByLabel('Product ID').fill(productId);
    await this.#page.getByRole('button', { name: 'Place order' }).click();
  }

  async retryOrder(): Promise<void> {
    await this.#page.getByRole('button', { name: 'Retry order' }).click();
  }

  async refreshStatus(): Promise<void> {
    await this.#page.getByRole('button', { name: 'Refresh status' }).click();
  }

  async reload(): Promise<void> {
    await this.#page.reload();
  }
}
