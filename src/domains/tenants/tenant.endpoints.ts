import { defineEndpoint } from '../../core/endpoint.js';

/** Disposable-lab tenant setup and teardown routes; fixture restrictions still apply. */
export const tenantEndpoints = Object.freeze({
  create: defineEndpoint('POST', '/__test/tenants'),
  delete: defineEndpoint('DELETE', '/__test/tenants/:id'),
});
