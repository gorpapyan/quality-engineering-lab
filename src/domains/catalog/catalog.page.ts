import type { Locator, Page } from '@playwright/test';

import { COMMON_LABELS, COMMON_ROLES } from '../../ui/common.selectors.js';
import { CATALOG_BUTTONS, CATALOG_LABELS } from './catalog.selectors.js';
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

  get priceInput(): Locator {
    return this.#priceEditor.input;
  }

  get savePriceButton(): Locator {
    return this.#priceEditor.save;
  }

  async open(merchantToken: string, productId: string): Promise<void> {
    await this.#page.goto('/merchant');
    await this.#page
      .getByLabel(CATALOG_LABELS.MERCHANT_TOKEN, { exact: true })
      .describe('Merchant sign-in token field')
      .fill(merchantToken);
    await this.#page
      .getByRole(COMMON_ROLES.BUTTON, { name: COMMON_LABELS.SIGN_IN, exact: true })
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
      .getByLabel(COMMON_LABELS.PRODUCT_ID, { exact: true })
      .describe('Merchant product lookup field')
      .fill(productId);
    await this.#page
      .getByRole(COMMON_ROLES.BUTTON, { name: CATALOG_BUTTONS.LOAD_PRODUCT, exact: true })
      .describe('Load merchant product button')
      .click();
  }
}
