import type { Locator, Page } from '@playwright/test';

export class PriceEditor {
  readonly price: Locator;
  readonly error: Locator;
  readonly #input: Locator;
  readonly #save: Locator;

  constructor(page: Page) {
    this.price = page.getByTestId('product-price');
    this.error = page.getByRole('alert');
    this.#input = page.getByLabel('Price in cents');
    this.#save = page.getByRole('button', { name: 'Save price' });
  }

  async submit(priceInCents: number): Promise<void> {
    await this.#input.fill(String(priceInCents));
    await this.#save.click();
  }
}
