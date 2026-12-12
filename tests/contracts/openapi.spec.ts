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
  rawContractRequest,
  tenant,
}) => {
  const response = await rawContractRequest(tenant.merchantToken, {
    kind: 'readProduct',
    productId: tenant.productId,
  });
  expect(response.status).toBe(200);
  const validate = validator('/products/{id}', 'get', 200);
  expect(validate(response.body), JSON.stringify(validate.errors)).toBe(true);
  expect(validate({ id: tenant.productId, tenantId: tenant.tenantId, priceInCents: '2500' })).toBe(
    false,
  );
});

test('CONTRACT-2 invalid update response matches reviewed error contract', async ({
  rawContractRequest,
  tenant,
}) => {
  const response = await rawContractRequest(tenant.merchantToken, {
    kind: 'updatePrice',
    productId: tenant.productId,
    priceInCents: 0,
  });
  expect(response.status).toBe(400);
  const validate = validator('/products/{id}', 'patch', 400);
  expect(validate(response.body), JSON.stringify(validate.errors)).toBe(true);
});

test('CONTRACT-3 actual order response matches reviewed OpenAPI', async ({
  rawContractRequest,
  tenant,
}) => {
  const response = await rawContractRequest(tenant.buyerToken, {
    kind: 'placeOrder',
    idempotencyKey: randomUUID(),
    productId: tenant.productId,
  });
  expect(response.status).toBe(201);
  const validate = validator('/orders', 'post', 201);
  expect(validate(response.body), JSON.stringify(validate.errors)).toBe(true);
});

test('PAY-5 synthetic delivery unavailability matches the independently reviewed error contract', async ({
  buyerClient,
  controlClient,
  rawContractRequest,
  product,
  frameworkConfig,
  tenant,
}) => {
  const order = await buyerClient.createOrder(product.id, randomUUID());
  await controlClient.configurePaymentOutage(product.tenantId, order.id, 1);
  const event = {
    kind: 'deliverPayment',
    eventId: randomUUID(),
    orderId: order.id,
    status: 'paid',
  } as const;
  const unauthorized = await rawContractRequest(tenant.buyerToken, event, false);
  expect(unauthorized.status).toBe(401);
  const response = await rawContractRequest(
    requireLocalCapability(frameworkConfig, 'providerToken'),
    event,
  );
  expect(response.status).toBe(503);
  const validate = validator('/__test/provider-deliveries', 'post', 503);
  expect(validate(response.body), JSON.stringify(validate.errors)).toBe(true);
  expect(validate({ message: 503 })).toBe(false);
});
