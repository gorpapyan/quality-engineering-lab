import type { ControlClient } from '../domains/tenants/control.client.js';
import type { Tenant } from '../domains/tenants/tenant.schema.js';

/** Own the cleanup ledger for tenants created within a single test scope. */
export class TenantFactory {
  readonly #client: Pick<ControlClient, 'createTenant' | 'deleteTenant'>;
  readonly #pending = new Set<string>();
  readonly #creating = new Set<Promise<Tenant>>();
  #closed = false;

  constructor(client: Pick<ControlClient, 'createTenant' | 'deleteTenant'>) {
    this.#client = client;
  }

  /** Register each completed tenant for cleanup and refuse creation after teardown starts. */
  createTenant(): Promise<Tenant> {
    if (this.#closed) {
      return Promise.reject(new Error('Tenant factory is already closing'));
    }

    const creating = this.#client.createTenant().then((tenant) => {
      this.#pending.add(tenant.tenantId);
      return Object.freeze(tenant);
    });
    this.#creating.add(creating);
    return creating.finally(() => {
      this.#creating.delete(creating);
    });
  }

  /** Wait for pending creations, then attempt all registered deletions before reporting failures. */
  async cleanup(): Promise<void> {
    this.#closed = true;
    await Promise.allSettled(this.#creating);
    let failed = 0;
    for (const tenantId of Array.from(this.#pending).reverse()) {
      try {
        await this.#client.deleteTenant(tenantId);
        this.#pending.delete(tenantId);
      } catch {
        failed += 1;
      }
    }

    if (failed > 0) {
      // No names, IDs, credentials, or unchecked causes are exposed.
      throw new Error(`Test data cleanup failed for ${failed} tenant(s)`);
    }
  }
}
