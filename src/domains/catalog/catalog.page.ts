import type { Locator, Page } from '@playwright/test';

import { PriceEditor } from './price-editor.component.js';

export class CatalogPage {
  readonly #page: Page;
  readonly #priceEditor: PriceEditor;
  #productId?: string;

  constructor(page: Page) {
    this.#page = page;
    this.#priceEditor = new PriceEditor(page);
  }

  get price(): Locator {
    return this.#priceEditor.price;
  }

  get error(): Locator {
    return this.#priceEditor.error;
  }

  async open(merchantToken: string, productId: string): Promise<void> {
    await this.#page.goto('/merchant');
    await this.#page
      .getByLabel('Merchant token')
      .describe('Merchant sign-in token field')
      .fill(merchantToken);
    await this.#page
      .getByRole('button', { name: 'Sign in' })
      .describe('Merchant sign-in button')
      .click();
    await this.#loadProduct(productId);
    await this.price.waitFor({ state: 'visible' });
    this.#productId = productId;
  }

  async updatePrice(productId: string, priceInCents: number): Promise<void> {
    if (this.#productId !== productId) {
      throw new Error('Catalog page is not initialized for this product');
    }
    await this.#priceEditor.submit(priceInCents);
  }

  async reload(): Promise<void> {
    await this.#page.reload();
  }

  async #loadProduct(productId: string): Promise<void> {
    await this.#page
      .getByLabel('Product ID')
      .describe('Merchant product lookup field')
      .fill(productId);
    await this.#page
      .getByRole('button', { name: 'Load product' })
      .describe('Load merchant product button')
      .click();
  }
}
