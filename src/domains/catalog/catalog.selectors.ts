// The catalog domain owns these stable accessible names, labels and explicit test IDs.
export const CATALOG_LABELS = {
  MERCHANT_TOKEN: 'Merchant token',
  PRICE_IN_CENTS: 'Price in cents',
} as const;

export const CATALOG_BUTTONS = {
  LOAD_PRODUCT: 'Load product',
  SAVE_PRICE: 'Save price',
} as const;

export const CATALOG_TEST_IDS = {
  PRODUCT_PRICE: 'product-price',
} as const;
