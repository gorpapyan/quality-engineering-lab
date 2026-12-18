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

  /** Add one bounded product to an owned synthetic tenant; tenant cleanup owns its lifetime. */
  seedAdditionalProduct(tenantId: string, productId: string, priceInCents: number): Promise<void> {
    return this.#transport.expectStatus(
      tenantEndpoints.seedAdditionalProduct.request(
        { tenantId },
        { data: { productId, priceInCents } },
      ),
      [204],
    );
  }

  /** Configure a bounded outage for a pending order owned by this disposable tenant. */
  configurePaymentOutage(
    tenantId: string,
    orderId: string,
    failedDeliveries: number,
  ): Promise<void> {
    return this.#transport.expectStatus(
      tenantEndpoints.paymentOutage.request({ tenantId, orderId }, { data: { failedDeliveries } }),
      [204],
    );
  }

  deleteTenant(tenantId: string): Promise<void> {
    return this.#transport.expectStatus(tenantEndpoints.delete.request({ id: tenantId }), [204]);
  }
}
