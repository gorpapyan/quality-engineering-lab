import type { Locator, Page } from '@playwright/test';

export class PriceEditor {
  readonly price: Locator;
  readonly error: Locator;
  readonly #input: Locator;
  readonly #save: Locator;

  constructor(page: Page) {
    this.price = page.getByTestId('product-price').describe('Displayed catalog price');
    this.error = page.getByRole('alert').describe('Catalog validation error');
    this.#input = page.getByLabel('Price in cents').describe('Catalog price input');
    this.#save = page
      .getByRole('button', { name: 'Save price' })
      .describe('Save catalog price button');
  }

  async submit(priceInCents: number): Promise<void> {
    await this.#input.fill(String(priceInCents));
    await this.#save.click();
  }
}
