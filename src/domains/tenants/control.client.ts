import type { Transport } from '../../core/transport.js';
import { tenantEndpoints } from './tenant.endpoints.js';
import { tenantSchema, type Tenant } from './tenant.schema.js';

/** Low-level client; prefer TenantFactory so created tenants are always tracked for cleanup. */
export class ControlClient {
  readonly #transport: Transport;

  constructor(transport: Transport) {
    this.#transport = transport;
  }

  createTenant(): Promise<Tenant> {
    return this.#transport.json(tenantEndpoints.create.request({}), [201], tenantSchema);
  }

  deleteTenant(tenantId: string): Promise<void> {
    return this.#transport.expectStatus(tenantEndpoints.delete.request({ id: tenantId }), [204]);
  }
}
