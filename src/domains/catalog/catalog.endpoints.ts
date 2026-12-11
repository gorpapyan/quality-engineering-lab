import { defineEndpoint } from '../../core/endpoint.js';

const productRoute = '/products/:id';

/** Catalog operations share the reviewed path but retain distinct HTTP methods. */
export const catalogEndpoints = Object.freeze({
  getProduct: defineEndpoint('GET', productRoute),
  updatePrice: defineEndpoint('PATCH', productRoute),
});
