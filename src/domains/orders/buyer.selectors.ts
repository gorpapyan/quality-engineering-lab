// The buyer domain owns these stable accessible names, labels and explicit test IDs.
export const BUYER_LABELS = {
  BUYER_TOKEN: 'Buyer token',
  ORDER_DETAILS: 'Order details',
} as const;

export const BUYER_BUTTONS = {
  PLACE_ORDER: 'Place order',
  RETRY_ORDER: 'Retry order',
  REFRESH_STATUS: 'Refresh status',
} as const;

export const BUYER_TEST_IDS = {
  ORDER_ID: 'buyer-order-id',
  ORDER_TOTAL: 'buyer-order-total',
  ORDER_STATUS: 'buyer-order-status',
} as const;
