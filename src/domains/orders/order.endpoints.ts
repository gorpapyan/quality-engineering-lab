import { defineEndpoint } from '../../core/endpoint.js';

/** Buyer-order create and detail operations, independent of expected response outcomes. */
export const orderEndpoints = Object.freeze({
  create: defineEndpoint('POST', '/orders'),
  get: defineEndpoint('GET', '/orders/:id'),
});
