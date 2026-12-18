import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import Fastify from 'fastify';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import pg from 'pg';
import type { PoolClient } from 'pg';
import { z } from 'zod';

import { buyerHtml, buyerScript } from './buyer.js';
import { merchantHtml, merchantScript } from './merchant.js';

const defectVariant = z.enum([
  'price-not-persisted',
  'authorization-status-drift',
  'duplicate-payment-effect',
  'order-replay-creates-duplicate',
  'order-replay-hides-duplicate',
  'checkout-connection-error-copy',
  'pending-after-failed-payment',
  'provider-recovery-drops-event',
  'failed-payment-rendered-as-paid',
  'order-replay-uses-current-price',
]);
type Defect = z.infer<typeof defectVariant>;

export function parseDefectVariant(value: string | undefined): Defect | undefined {
  if (!value) return undefined;
  const parsed = defectVariant.safeParse(value);
  if (!parsed.success) throw new Error('Unknown controlled defect variant');
  return parsed.data;
}
type OrderStatus = 'pending' | 'paid' | 'failed';
type Role = 'merchant' | 'buyer';
interface AppOptions {
  databaseUrl: string;
  controlToken?: string;
  providerToken: string;
  defect?: Defect;
}

interface Principal {
  tenant_id: string;
  role: Role;
}

interface ProductRow {
  id: string;
  tenant_id: string;
  price_in_cents: number;
}

interface OrderRow extends ProductRow {
  product_id: string;
  status: OrderStatus;
  payment_effect_count: number;
}

interface EventRow {
  order_id: string;
  status: Exclude<OrderStatus, 'pending'>;
}

const uuid = z.string().uuid();
const idParams = z.object({ id: uuid });
const tenantParams = z.object({ tenantId: uuid });
const updateBody = z
  .object({ priceInCents: z.number().int().positive().max(2_147_483_647) })
  .strict();
const newOrder = z.object({ productId: uuid }).strict();
const additionalProductBody = updateBody.extend({ productId: uuid });
const maxProductsPerFixture = 2;
const eventBody = z
  .object({
    eventId: z.string().min(1).max(128),
    orderId: uuid,
    status: z.enum(['paid', 'failed']),
  })
  .strict();
const requestKey = z.string().min(1).max(128);
const outageParams = z.object({ tenantId: uuid, orderId: uuid });
const outageBody = z.object({ failedDeliveries: z.number().int().min(1).max(3) }).strict();

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function bearer(request: FastifyRequest): string | undefined {
  return /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? '')?.[1];
}

function hasToken(request: FastifyRequest, token: string): boolean {
  const candidate = bearer(request);
  return (
    candidate !== undefined &&
    timingSafeEqual(Buffer.from(digest(candidate)), Buffer.from(digest(token)))
  );
}

function failure(reply: FastifyReply, statusCode: number, message: string): FastifyReply {
  return reply.code(statusCode).send({ message });
}

function productDocument(row: ProductRow): {
  id: string;
  tenantId: string;
  priceInCents: number;
} {
  return { id: row.id, tenantId: row.tenant_id, priceInCents: row.price_in_cents };
}

function orderDocument(row: OrderRow): ReturnType<typeof productDocument> & {
  productId: string;
  status: OrderStatus;
  paymentEvents: number;
} {
  return {
    ...productDocument(row),
    productId: row.product_id,
    status: row.status,
    paymentEvents: row.payment_effect_count,
  };
}

export async function createApp(options: AppOptions): Promise<FastifyInstance> {
  if (!options.databaseUrl || !options.providerToken) {
    throw new Error('Database URL and provider token are required');
  }
  if (options.defect) {
    const url = new URL(options.databaseUrl);
    if (
      !options.controlToken ||
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      url.hostname !== '127.0.0.1' ||
      url.pathname !== '/qe'
    ) {
      throw new Error(
        'Synthetic regression modes require the explicitly enabled disposable test environment',
      );
    }
  }
  const app = Fastify({
    logger: false,
    bodyLimit: 16_384,
    requestIdHeader: false,
    genReqId: (request) => {
      const supplied = request.headers['x-request-id'];
      return typeof supplied === 'string' &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(supplied)
        ? supplied
        : randomUUID();
    },
  });
  app.addHook('onRequest', (request, reply, done) => {
    reply.header('x-request-id', request.id);
    done();
  });
  const pool = new pg.Pool({
    connectionString: options.databaseUrl,
    connectionTimeoutMillis: 5_000,
  });
  let closing = false;
  pool.on('error', () => {
    if (!closing)
      console.error('Idle database connection failed; health probe will recheck availability');
  });
  const { controlToken, providerToken, defect } = options;
  app.addHook('onClose', async () => {
    closing = true;
    await pool.end();
  });
  app.setNotFoundHandler((_request, reply) => failure(reply, 404, 'Resource not found'));
  app.setErrorHandler((error, _request, reply) => {
    const status = error instanceof Error && 'statusCode' in error ? error.statusCode : undefined;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return failure(reply, status, 'Invalid request');
    }
    return failure(reply, 500, 'Unexpected application error');
  });

  async function transaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  try {
    await transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1)', [724_019_001]);
      await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY)');
      for (const id of ['001_marketplace', '002_payment_delivery_faults']) {
        const { rows } = await client.query<{ id: string }>(
          'SELECT id FROM schema_migrations WHERE id = $1',
          [id],
        );
        if (!rows.length) {
          const migration = await readFile(
            new URL(`./migrations/${id}.sql`, import.meta.url),
            'utf8',
          );
          await client.query(migration);
          await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [id]);
        }
      }
    });
  } catch (error) {
    await pool.end();
    throw error;
  }

  async function authenticate(request: FastifyRequest): Promise<Principal | undefined> {
    const token = bearer(request);
    if (!token) return undefined;
    const { rows } = await pool.query<Principal>(
      'SELECT tenant_id, role FROM principals WHERE token_digest = $1',
      [digest(token)],
    );
    return rows[0];
  }

  function forbidden(reply: FastifyReply): FastifyReply {
    const status = defect === 'authorization-status-drift' ? 404 : 403;
    return failure(
      reply,
      status,
      status === 404 ? 'Resource not found' : 'Resource not available to this identity',
    );
  }

  app.get('/health', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      return failure(reply, 503, 'Database unavailable');
    }
  });

  if (controlToken) {
    app.post('/__test/tenants', async (request, reply) => {
      if (!hasToken(request, controlToken)) return failure(reply, 401, 'Unauthorized');
      const tenantId = randomUUID();
      const productId = randomUUID();
      const merchantToken = randomBytes(32).toString('base64url');
      const buyerToken = randomBytes(32).toString('base64url');
      const priceInCents = 1500;
      await transaction(async (client) => {
        await client.query('INSERT INTO tenants (id) VALUES ($1)', [tenantId]);
        await client.query(
          "INSERT INTO principals (token_digest, tenant_id, role) VALUES ($1, $2, 'merchant'), ($3, $2, 'buyer')",
          [digest(merchantToken), tenantId, digest(buyerToken)],
        );
        await client.query(
          'INSERT INTO products (id, tenant_id, price_in_cents) VALUES ($1, $2, $3)',
          [productId, tenantId, priceInCents],
        );
      });
      return reply.code(201).send({ tenantId, merchantToken, buyerToken, productId, priceInCents });
    });

    // Test-only additional product, bounded and serialized under the existing tenant fixture.
    app.post('/__test/tenants/:tenantId/products', async (request, reply) => {
      if (!hasToken(request, controlToken)) return failure(reply, 401, 'Unauthorized');
      const params = tenantParams.safeParse(request.params);
      const body = additionalProductBody.safeParse(request.body);
      if (!params.success || !body.success) return failure(reply, 400, 'Invalid product fixture');
      const { tenantId } = params.data;
      const { productId, priceInCents } = body.data;
      const outcome = await transaction(async (client) => {
        const tenant = await client.query('SELECT id FROM tenants WHERE id = $1 FOR UPDATE', [
          tenantId,
        ]);
        if (!tenant.rows.length) return 'missing';
        const count = await client.query<{ count: number }>(
          'SELECT count(*)::int AS count FROM products WHERE tenant_id = $1',
          [tenantId],
        );
        if ((count.rows[0]?.count ?? maxProductsPerFixture) >= maxProductsPerFixture)
          return 'limit';
        const inserted = await client.query(
          'INSERT INTO products (id, tenant_id, price_in_cents) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING',
          [productId, tenantId, priceInCents],
        );
        return inserted.rowCount === 1 ? 'created' : 'conflict';
      });
      if (outcome === 'missing') return failure(reply, 404, 'Tenant fixture not found');
      if (outcome === 'limit') return failure(reply, 409, 'Product fixture limit reached');
      if (outcome === 'conflict') return failure(reply, 409, 'Product fixture already exists');
      return reply.code(204).send();
    });

    // Test-only delivery-boundary fault, scoped by tenant and order. Never changes a payment.
    app.patch(
      '/__test/tenants/:tenantId/orders/:orderId/payment-outage',
      async (request, reply) => {
        if (!hasToken(request, controlToken)) return failure(reply, 401, 'Unauthorized');
        const params = outageParams.safeParse(request.params);
        const body = outageBody.safeParse(request.body);
        if (!params.success || !body.success) return failure(reply, 400, 'Invalid outage request');
        const { tenantId, orderId } = params.data;
        const configured = await transaction(async (client) => {
          const { rows } = await client.query<OrderRow>(
            "SELECT * FROM orders WHERE id = $1 AND tenant_id = $2 AND status = 'pending' FOR UPDATE",
            [orderId, tenantId],
          );
          if (!rows.length) return false;
          await client.query(
            'INSERT INTO payment_delivery_faults (order_id, remaining_failures) VALUES ($1, $2) ON CONFLICT (order_id) DO UPDATE SET remaining_failures = EXCLUDED.remaining_failures',
            [orderId, body.data.failedDeliveries],
          );
          return true;
        });
        return configured ? reply.code(204).send() : failure(reply, 404, 'Pending order not found');
      },
    );

    app.delete('/__test/tenants/:tenantId', async (request, reply) => {
      if (!hasToken(request, controlToken)) return failure(reply, 401, 'Unauthorized');
      const params = tenantParams.safeParse(request.params);
      if (!params.success) return failure(reply, 400, 'Invalid tenant ID');
      await pool.query('DELETE FROM tenants WHERE id = $1', [params.data.tenantId]);
      return reply.code(204).send();
    });
  }

  app.get('/products/:id', async (request, reply) => {
    const principal = await authenticate(request);
    if (!principal) return failure(reply, 401, 'Unauthorized');
    const params = idParams.safeParse(request.params);
    if (!params.success) return failure(reply, 400, 'Invalid product ID');
    const { rows } = await pool.query<ProductRow>(
      'SELECT id, tenant_id, price_in_cents FROM products WHERE id = $1 AND tenant_id = $2',
      [params.data.id, principal.tenant_id],
    );
    const product = rows[0];
    return product ? productDocument(product) : forbidden(reply);
  });

  app.patch('/products/:id', async (request, reply) => {
    const principal = await authenticate(request);
    if (!principal) return failure(reply, 401, 'Unauthorized');
    if (principal.role !== 'merchant') return forbidden(reply);
    const params = idParams.safeParse(request.params);
    const body = updateBody.safeParse(request.body);
    if (!params.success || !body.success)
      return failure(reply, 400, 'Price must be a positive whole number of cents');
    const values = [params.data.id, principal.tenant_id, body.data.priceInCents];
    const { rows } = await pool.query<ProductRow>(
      defect === 'price-not-persisted'
        ? 'SELECT id, tenant_id, $3::integer AS price_in_cents FROM products WHERE id = $1 AND tenant_id = $2'
        : 'UPDATE products SET price_in_cents = $3 WHERE id = $1 AND tenant_id = $2 RETURNING id, tenant_id, price_in_cents',
      values,
    );
    const product = rows[0];
    return product ? productDocument(product) : forbidden(reply);
  });

  app.post('/orders', async (request, reply) => {
    const principal = await authenticate(request);
    if (!principal) return failure(reply, 401, 'Unauthorized');
    if (principal.role !== 'buyer') return forbidden(reply);
    const body = newOrder.safeParse(request.body);
    const key = requestKey.safeParse(request.headers['idempotency-key']);
    if (!body.success || !key.success)
      return failure(reply, 400, 'A product ID and Idempotency-Key are required');
    // This variant is deliberately limited to synthetic order creation in the isolated lab.
    const idempotencyKey = defect === 'order-replay-creates-duplicate' ? randomUUID() : key.data;
    const existing = await transaction(async (client) => {
      const created = await client.query<OrderRow>(
        `INSERT INTO orders (id, tenant_id, product_id, idempotency_key, price_in_cents)
         SELECT $1, tenant_id, id, $2, price_in_cents FROM products WHERE id = $3 AND tenant_id = $4
         ON CONFLICT (tenant_id, idempotency_key) DO NOTHING RETURNING *`,
        [randomUUID(), idempotencyKey, body.data.productId, principal.tenant_id],
      );
      const order = created.rows[0];
      if (order) return { order, created: true };
      const stored = await client.query<OrderRow>(
        'SELECT * FROM orders WHERE tenant_id = $1 AND idempotency_key = $2',
        [principal.tenant_id, idempotencyKey],
      );
      const replay = stored.rows[0];
      if (defect === 'order-replay-hides-duplicate' && replay?.product_id === body.data.productId) {
        // Laboratory fault: the original response masks an extra durable order row.
        await client.query(
          'INSERT INTO orders (id, tenant_id, product_id, idempotency_key, price_in_cents) VALUES ($1, $2, $3, $4, $5)',
          [randomUUID(), replay.tenant_id, replay.product_id, randomUUID(), replay.price_in_cents],
        );
      }
      return { order: replay, created: false };
    });
    if (!existing.order) return forbidden(reply);
    if (existing.order.product_id !== body.data.productId)
      return failure(reply, 409, 'Idempotency key already used');
    if (defect === 'order-replay-uses-current-price' && !existing.created) {
      const current = await pool.query<ProductRow>(
        'SELECT id, tenant_id, price_in_cents FROM products WHERE id = $1 AND tenant_id = $2',
        [existing.order.product_id, existing.order.tenant_id],
      );
      const product = current.rows[0];
      if (product)
        return reply
          .code(200)
          .send(orderDocument({ ...existing.order, price_in_cents: product.price_in_cents }));
    }
    return reply.code(existing.created ? 201 : 200).send(orderDocument(existing.order));
  });

  app.get('/orders/:id', async (request, reply) => {
    const principal = await authenticate(request);
    if (!principal) return failure(reply, 401, 'Unauthorized');
    const params = idParams.safeParse(request.params);
    if (!params.success) return failure(reply, 400, 'Invalid order ID');
    const { rows } = await pool.query<OrderRow>(
      'SELECT * FROM orders WHERE id = $1 AND tenant_id = $2',
      [params.data.id, principal.tenant_id],
    );
    const order = rows[0];
    return order ? orderDocument(order) : forbidden(reply);
  });

  async function receivePayment(
    request: FastifyRequest,
    reply: FastifyReply,
    simulateDeliveryOutage: boolean,
  ): Promise<FastifyReply | { accepted: boolean }> {
    if (!hasToken(request, providerToken)) return failure(reply, 401, 'Unauthorized');
    const parsed = eventBody.safeParse(request.body);
    if (!parsed.success) return failure(reply, 400, 'Invalid payment event');
    const { eventId, orderId, status } = parsed.data;
    const outcome = await transaction(async (client) => {
      const { rows } = await client.query<OrderRow>(
        'SELECT * FROM orders WHERE id = $1 FOR UPDATE',
        [orderId],
      );
      const order = rows[0];
      if (!order) return 'missing';
      if (simulateDeliveryOutage) {
        const fault = await client.query<{ remaining_failures: number }>(
          'SELECT remaining_failures FROM payment_delivery_faults WHERE order_id = $1',
          [orderId],
        );
        const remaining = fault.rows[0]?.remaining_failures;
        if (remaining !== undefined && remaining > 0) {
          await client.query(
            'UPDATE payment_delivery_faults SET remaining_failures = remaining_failures - 1 WHERE order_id = $1',
            [orderId],
          );
          return 'unavailable';
        }
        // Controlled regression: a recovered delivery is acknowledged but lost.
        if (remaining === 0 && defect === 'provider-recovery-drops-event') return 'accepted';
      }
      if (order.status !== 'pending' && order.status !== status) return 'conflict';
      const inserted = await client.query(
        `INSERT INTO payment_events (event_id, order_id, status) VALUES ($1, $2, $3)
         ON CONFLICT (event_id) DO NOTHING`,
        [eventId, orderId, status],
      );
      if (inserted.rowCount === 0) {
        const previous = await client.query<EventRow>(
          'SELECT order_id, status FROM payment_events WHERE event_id = $1',
          [eventId],
        );
        const event = previous.rows[0];
        if (event?.order_id !== orderId || event.status !== status) return 'conflict';
      }
      if (
        (order.status === 'pending' && inserted.rowCount !== 0) ||
        (defect === 'duplicate-payment-effect' && inserted.rowCount === 0)
      ) {
        const persistedStatus =
          defect === 'pending-after-failed-payment' && status === 'failed' ? 'pending' : status;
        await client.query(
          'UPDATE orders SET status = $2, payment_effect_count = payment_effect_count + 1 WHERE id = $1',
          [orderId, persistedStatus],
        );
      }
      return 'accepted';
    });
    if (outcome === 'unavailable')
      return failure(reply, 503, 'Payment delivery temporarily unavailable');
    if (outcome === 'missing') return failure(reply, 404, 'Order not found');
    if (outcome === 'conflict') return failure(reply, 409, 'Conflicting payment event');
    return { accepted: true };
  }

  app.post('/webhooks/payments', (request, reply) => receivePayment(request, reply, false));
  if (controlToken) {
    app.post('/__test/provider-deliveries', (request, reply) =>
      receivePayment(request, reply, true),
    );
  }

  function mountBrowserPage(route: '/merchant' | '/buyer', html: string, script: string): void {
    app.get(route, async (_request, reply) =>
      reply
        .type('text/html; charset=utf-8')
        .header('Cache-Control', 'no-store')
        .header(
          'Content-Security-Policy',
          "default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
        )
        .send(html),
    );
    app.get(`${route}.js`, async (_request, reply) =>
      reply
        .type('text/javascript; charset=utf-8')
        .header('X-Content-Type-Options', 'nosniff')
        .send(script),
    );
  }
  mountBrowserPage('/merchant', merchantHtml, merchantScript);
  mountBrowserPage(
    '/buyer',
    buyerHtml,
    buyerScript(
      defect === 'checkout-connection-error-copy',
      defect === 'failed-payment-rendered-as-paid',
    ),
  );

  return app;
}
