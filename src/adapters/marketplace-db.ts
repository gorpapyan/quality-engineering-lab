import pg from 'pg';
import type { Client, QueryResult, QueryResultRow } from 'pg';

const SERVER_STATEMENT_TIMEOUT_MS = 2000;
const CLIENT_QUERY_TIMEOUT_MS = 3000;
const POSTGRES_QUERY_CANCELLED = '57014';

/** Never carry PostgreSQL messages, statements, parameters, or raw causes into test reports. */
function verificationQueryError(error: unknown): Error {
  if (
    (error instanceof pg.DatabaseError && error.code === POSTGRES_QUERY_CANCELLED) ||
    (error instanceof Error && error.message === 'Query read timeout')
  ) {
    return new Error('Database verification query timed out or was cancelled');
  }
  return new Error('Database verification query failed');
}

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
      url.pathname !== '/qe' ||
      url.search ||
      url.hash
    ) {
      throw new Error('Database verification is restricted to the disposable local lab');
    }
    this.#client = new pg.Client({
      connectionString: databaseUrl,
      connectionTimeoutMillis: 5000,
      statement_timeout: SERVER_STATEMENT_TIMEOUT_MS,
      query_timeout: CLIENT_QUERY_TIMEOUT_MS,
      options: '-c default_transaction_read_only=on',
    });
  }
  async connect(): Promise<void> {
    try {
      await this.#client.connect();
    } catch {
      throw new Error('Database verifier connection failed');
    }
  }
  async close(): Promise<void> {
    await this.#client.end();
  }
  async #query<Row extends QueryResultRow>(
    text: string,
    values: string[],
  ): Promise<QueryResult<Row>> {
    try {
      return await this.#client.query<Row>(text, values);
    } catch (error) {
      throw verificationQueryError(error);
    }
  }
  /** Count orders only for the owned tenant and its selected fixture product. */
  async ownedOrderCount(tenantId: string, productId: string): Promise<number> {
    const result = await this.#query<{ order_count: number }>(
      'SELECT count(*)::int AS order_count FROM orders WHERE tenant_id=$1 AND product_id=$2',
      [tenantId, productId],
    );
    const count = result.rows[0]?.order_count;
    if (count === undefined) throw new Error('Owned order count was not returned');
    return count;
  }
  /** Read the immutable price snapshot of a specific owned order. */
  async orderPrice(tenantId: string, orderId: string): Promise<number> {
    const result = await this.#client.query<{ price_in_cents: number }>(
      'SELECT price_in_cents FROM orders WHERE tenant_id=$1 AND id=$2',
      [tenantId, orderId],
    );
    const price = result.rows[0]?.price_in_cents;
    if (price === undefined) throw new Error('Owned order price was not returned');
    return price;
  }
  async paymentState(tenantId: string, orderId: string): Promise<PaymentState> {
    const result = await this.#query<{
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
