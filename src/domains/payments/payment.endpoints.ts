import { defineEndpoint } from '../../core/endpoint.js';

/** Delivery route for the synthetic payment-provider fixture. */
export const paymentEndpoints = Object.freeze({
  deliver: defineEndpoint('POST', '/webhooks/payments'),
});
