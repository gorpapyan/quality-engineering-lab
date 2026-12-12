import type { Locator, Page } from '@playwright/test';

import { COMMON_ROLES } from '../../ui/common.selectors.js';
import { CATALOG_BUTTONS, CATALOG_LABELS, CATALOG_TEST_IDS } from './catalog.selectors.js';

export class PriceEditor {
  readonly price: Locator;
  readonly error: Locator;
  readonly input: Locator;
  readonly save: Locator;

  constructor(page: Page) {
    this.price = page
      .getByTestId(CATALOG_TEST_IDS.PRODUCT_PRICE)
      .describe('Displayed catalog price');
    this.error = page.getByRole(COMMON_ROLES.ALERT).describe('Catalog validation error');
    this.input = page
      .getByLabel(CATALOG_LABELS.PRICE_IN_CENTS, { exact: true })
      .describe('Catalog price input');
    this.save = page
      .getByRole(COMMON_ROLES.BUTTON, { name: CATALOG_BUTTONS.SAVE_PRICE, exact: true })
      .describe('Save catalog price button');
  }

  async submit(priceInCents: number): Promise<void> {
    await this.input.fill(String(priceInCents));
    await this.save.click();
  }
}
