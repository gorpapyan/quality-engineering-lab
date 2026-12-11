import pg from 'pg';
import type { Client } from 'pg';

export type PaymentState = Readonly<{
  status: string;
  paymentEffects: number;
  uniqueEvents: number;
}>;

/** Read-only, test-owned verification boundary. Never accepts arbitrary SQL. */
export class MarketplaceDbVerifier {
  readonly #client: Client;
  constructor(databaseUrl: string) {
    const url = new URL(databaseUrl);
    if (
      url.protocol !== 'postgres:' ||
      !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.pathname !== '/qe'
    ) {
      throw new Error('Database verification is restricted to the disposable local lab');
    }
    this.#client = new pg.Client({
      connectionString: databaseUrl,
      connectionTimeoutMillis: 5000,
      options: '-c default_transaction_read_only=on',
    });
  }
  async connect(): Promise<void> {
    await this.#client.connect();
  }
  async close(): Promise<void> {
    await this.#client.end();
  }
  async paymentState(tenantId: string, orderId: string): Promise<PaymentState> {
    const result = await this.#client.query<{
      status: string;
      payment_effect_count: number;
      unique_events: number;
    }>(
      'SELECT o.status,o.payment_effect_count,(SELECT count(*)::int FROM payment_events e WHERE e.order_id=o.id) AS unique_events FROM orders o WHERE o.tenant_id=$1 AND o.id=$2',
      [tenantId, orderId],
    );
    const row = result.rows[0];
    if (!row) throw new Error('Owned order was not found in verification database');
    return {
      status: row.status,
      paymentEffects: row.payment_effect_count,
      uniqueEvents: row.unique_events,
    };
  }
}
