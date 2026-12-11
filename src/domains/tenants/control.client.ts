import { pathSegment, type Transport } from '../../core/transport.js';
import { tenantSchema, type Tenant } from './tenant.schema.js';

/** Low-level client; prefer TenantFactory so created tenants are always tracked for cleanup. */
export class ControlClient {
  readonly #transport: Transport;

  constructor(transport: Transport) {
    this.#transport = transport;
  }

  createTenant(): Promise<Tenant> {
    return this.#transport.json(
      { method: 'POST', route: '/__test/tenants', path: '/__test/tenants' },
      [201],
      tenantSchema,
    );
  }

  deleteTenant(tenantId: string): Promise<void> {
    return this.#transport.expectStatus(
      {
        method: 'DELETE',
        route: '/__test/tenants/:id',
        path: `/__test/tenants/${pathSegment(tenantId)}`,
      },
      [204],
    );
  }
}
