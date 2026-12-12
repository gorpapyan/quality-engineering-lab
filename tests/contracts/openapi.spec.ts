import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

import { Ajv } from 'ajv';
import type { AnySchema } from 'ajv';
import { z } from 'zod';

import { requireLocalCapability } from '../../src/core/config.js';
import { test, expect } from '../../src/fixtures/test.fixture.js';

const document = z
  .object({
    openapi: z.string(),
    paths: z.record(
      z.string(),
      z.record(
        z.string(),
        z.object({
          responses: z.record(
            z.string(),
            z.object({
              content: z
                .record(z.string(), z.object({ schema: z.object({ $ref: z.string().optional() }) }))
                .optional(),
            }),
          ),
        }),
      ),
    ),
    components: z.object({ schemas: z.record(z.string(), z.record(z.string(), z.unknown())) }),
  })
  .parse(
    JSON.parse(await readFile(new URL('../../contracts/openapi.json', import.meta.url), 'utf8')),
  );
const ajv = new Ajv({ strict: true, allErrors: true });
ajv.addFormat('uuid', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu);

function validator(path: string, method: string, status: number): ReturnType<Ajv['compile']> {
  const reference =
    document.paths[path]?.[method]?.responses[String(status)]?.content?.['application/json']?.schema
      .$ref;
  const schemaName = reference?.split('/').at(-1);
  const schema = schemaName ? document.components.schemas[schemaName] : undefined;
  if (!schema) throw new Error(`No reviewed response contract for ${method} ${path} ${status}`);
  const parsed: AnySchema = schema;
  return ajv.compile(parsed);
}

test('CONTRACT-1 product response matches independently reviewed OpenAPI', async ({
  request,
  tenant,
}) => {
  const headers = { Authorization: `Bearer ${tenant.merchantToken}` };
  const response = await request.get(`/products/${tenant.productId}`, { headers });
  try {
    expect(response.status()).toBe(200);
    const body: unknown = await response.json();
    const validate = validator('/products/{id}', 'get', 200);
    expect(validate(body), JSON.stringify(validate.errors)).toBe(true);
    expect(
      validate({ id: tenant.productId, tenantId: tenant.tenantId, priceInCents: '2500' }),
    ).toBe(false);
  } finally {
    await response.dispose();
  }
});

test('CONTRACT-2 invalid update response matches reviewed error contract', async ({
  request,
  tenant,
}) => {
  const response = await request.patch(`/products/${tenant.productId}`, {
    headers: { Authorization: `Bearer ${tenant.merchantToken}` },
    data: { priceInCents: 0 },
  });
  try {
    expect(response.status()).toBe(400);
    const body: unknown = await response.json();
    const validate = validator('/products/{id}', 'patch', 400);
    expect(validate(body), JSON.stringify(validate.errors)).toBe(true);
  } finally {
    await response.dispose();
  }
});

test('CONTRACT-3 actual order response matches reviewed OpenAPI', async ({ request, tenant }) => {
  const response = await request.post('/orders', {
    headers: { Authorization: `Bearer ${tenant.buyerToken}`, 'Idempotency-Key': randomUUID() },
    data: { productId: tenant.productId },
  });
  try {
    expect(response.status()).toBe(201);
    const body: unknown = await response.json();
    const validate = validator('/orders', 'post', 201);
    expect(validate(body), JSON.stringify(validate.errors)).toBe(true);
  } finally {
    await response.dispose();
  }
});

test('PAY-5 synthetic delivery unavailability matches the independently reviewed error contract', async ({
  buyerClient,
  controlClient,
  request,
  product,
  frameworkConfig,
  tenant,
}) => {
  const order = await buyerClient.createOrder(product.id, randomUUID());
  await controlClient.configurePaymentOutage(product.tenantId, order.id, 1);
  const event = { eventId: randomUUID(), orderId: order.id, status: 'paid' };
  const unauthorized = await request.post('/__test/provider-deliveries', {
    headers: { Authorization: `Bearer ${tenant.buyerToken}` },
    data: event,
  });
  try {
    expect(unauthorized.status()).toBe(401);
  } finally {
    await unauthorized.dispose();
  }
  const response = await request.post('/__test/provider-deliveries', {
    headers: {
      Authorization: `Bearer ${requireLocalCapability(frameworkConfig, 'providerToken')}`,
    },
    data: event,
  });
  try {
    expect(response.status()).toBe(503);
    const body: unknown = await response.json();
    const validate = validator('/__test/provider-deliveries', 'post', 503);
    expect(validate(body), JSON.stringify(validate.errors)).toBe(true);
    expect(validate({ message: 503 })).toBe(false);
  } finally {
    await response.dispose();
  }
});
