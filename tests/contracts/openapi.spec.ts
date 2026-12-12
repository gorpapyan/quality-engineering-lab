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

type ResponseContract = Readonly<{
  path: string;
  method: 'get' | 'patch' | 'post';
  status: number;
  schema: 'Product' | 'Order' | 'Error' | 'PaymentAccepted';
}>;

function reviewedValidator(contract: ResponseContract): ReturnType<Ajv['compile']> {
  const { path, method, status, schema } = contract;
  const reference =
    document.paths[path]?.[method]?.responses[String(status)]?.content?.['application/json']?.schema
      .$ref;
  const component = document.components.schemas[schema];
  if (reference !== `#/components/schemas/${schema}` || !component) {
    throw new Error(`No reviewed ${schema} response contract for ${method} ${path} ${status}`);
  }
  const parsed: AnySchema = component;
  return ajv.compile(parsed);
}

const productContract = {
  path: '/products/{id}',
  method: 'get',
  status: 200,
  schema: 'Product',
} as const;
const priceErrorContract = {
  path: '/products/{id}',
  method: 'patch',
  status: 400,
  schema: 'Error',
} as const;
const orderContract = { path: '/orders', method: 'post', status: 201, schema: 'Order' } as const;
const unauthorizedContract = {
  path: '/__test/provider-deliveries',
  method: 'post',
  status: 401,
  schema: 'Error',
} as const;
const outageContract = {
  path: '/__test/provider-deliveries',
  method: 'post',
  status: 503,
  schema: 'Error',
} as const;
const acceptedContract = {
  path: '/__test/provider-deliveries',
  method: 'post',
  status: 200,
  schema: 'PaymentAccepted',
} as const;

const referenceProduct = {
  id: '8887b837-f63c-45ef-94ed-81c54bfc8a10',
  tenantId: '17f2b1f8-9b07-4909-9df8-af4b60ad5ae8',
  priceInCents: 1500,
} as const;
const referenceOrder = {
  ...referenceProduct,
  productId: 'c44d5e8e-ec7d-4c07-9b26-84dc377b6a0d',
  status: 'pending',
  paymentEvents: 0,
} as const;
const minPriceInCents = 1;
const maxPriceInCents = 2_147_483_647;

function expectAccepted(validate: ReturnType<Ajv['compile']>, body: unknown, label: string): void {
  const accepted = validate(body);
  const keywords = (validate.errors ?? []).map(({ keyword }) => keyword).join(', ');
  expect(accepted, `${label}; schema keywords: ${keywords || 'none'}`).toBe(true);
}

type RejectedControl = Readonly<{ label: string; body: unknown; keyword: string }>;

function expectRejected(
  validate: ReturnType<Ajv['compile']>,
  controls: readonly RejectedControl[],
): void {
  for (const { label, body, keyword } of controls) {
    const accepted = validate(body);
    expect(accepted, `${label} must violate ${keyword}`).toBe(false);
    expect(
      validate.errors?.map((error) => error.keyword),
      label,
    ).toContain(keyword);
  }
}

const errorControls = [
  { label: 'numeric error message', body: { message: 400 }, keyword: 'type' },
  { label: 'missing error message', body: {}, keyword: 'required' },
  {
    label: 'extra error field',
    body: { message: 'Synthetic error', detail: 'extra' },
    keyword: 'additionalProperties',
  },
] as const;

test('CONTRACT-1 product response matches independently reviewed OpenAPI', async ({
  rawContractRequest,
  tenant,
}) => {
  const validate = reviewedValidator(productContract);

  await test.step('Check the product snapshot against the reviewed contract', async () => {
    const response = await rawContractRequest(tenant.merchantToken, {
      kind: 'readProduct',
      productId: tenant.productId,
    });
    expect(response.status).toBe(productContract.status);
    expectAccepted(validate, response.body, 'Product read response');
    expect(response.body).toEqual({
      id: tenant.productId,
      tenantId: tenant.tenantId,
      priceInCents: tenant.priceInCents,
    });
  });

  await test.step('Challenge the product validator with independent controls', () => {
    expectAccepted(
      validate,
      { ...referenceProduct, priceInCents: minPriceInCents },
      'Minimum price',
    );
    expectAccepted(
      validate,
      { ...referenceProduct, priceInCents: maxPriceInCents },
      'Maximum price',
    );
    expectRejected(validate, [
      {
        label: 'string price',
        body: { ...referenceProduct, priceInCents: '1500' },
        keyword: 'type',
      },
      {
        label: 'fractional price',
        body: { ...referenceProduct, priceInCents: 1.5 },
        keyword: 'type',
      },
      {
        label: 'missing price',
        body: { id: referenceProduct.id, tenantId: referenceProduct.tenantId },
        keyword: 'required',
      },
      {
        label: 'extra field',
        body: { ...referenceProduct, currency: 'USD' },
        keyword: 'additionalProperties',
      },
      { label: 'invalid ID', body: { ...referenceProduct, id: 'not-a-uuid' }, keyword: 'format' },
      {
        label: 'price below minimum',
        body: { ...referenceProduct, priceInCents: minPriceInCents - 1 },
        keyword: 'minimum',
      },
      {
        label: 'price above maximum',
        body: { ...referenceProduct, priceInCents: maxPriceInCents + 1 },
        keyword: 'maximum',
      },
    ]);
  });
});

test('CONTRACT-2 invalid update response matches reviewed error contract', async ({
  rawContractRequest,
  tenant,
}) => {
  const validate = reviewedValidator(priceErrorContract);

  await test.step('Verify invalid price rejection on the wire', async () => {
    const response = await rawContractRequest(tenant.merchantToken, {
      kind: 'updatePrice',
      productId: tenant.productId,
      priceInCents: minPriceInCents - 1,
    });
    expect(response.status).toBe(priceErrorContract.status);
    expectAccepted(validate, response.body, 'Invalid price error response');
  });

  await test.step('Challenge the error envelope with independent controls', () => {
    expectAccepted(validate, { message: 'Synthetic error' }, 'Error envelope control');
    expectRejected(validate, errorControls);
  });
});

test('CONTRACT-3 actual order response matches reviewed OpenAPI', async ({
  rawContractRequest,
  tenant,
}) => {
  const validate = reviewedValidator(orderContract);

  await test.step('Verify the newly created pending order on the wire', async () => {
    const response = await rawContractRequest(tenant.buyerToken, {
      kind: 'placeOrder',
      idempotencyKey: randomUUID(),
      productId: tenant.productId,
    });
    expect(response.status).toBe(orderContract.status);
    expectAccepted(validate, response.body, 'Created order response');
    expect(response.body).toMatchObject({
      tenantId: tenant.tenantId,
      productId: tenant.productId,
      priceInCents: tenant.priceInCents,
      status: 'pending',
      paymentEvents: 0,
    });
  });

  await test.step('Challenge the order validator with independent controls', () => {
    expectAccepted(validate, referenceOrder, 'Pending order without payment events');
    expectRejected(validate, [
      {
        label: 'string payment-event count',
        body: { ...referenceOrder, paymentEvents: '0' },
        keyword: 'type',
      },
      {
        label: 'missing product reference',
        body: {
          id: referenceOrder.id,
          tenantId: referenceOrder.tenantId,
          priceInCents: 1500,
          status: 'pending',
          paymentEvents: 0,
        },
        keyword: 'required',
      },
      {
        label: 'extra order field',
        body: { ...referenceOrder, currency: 'USD' },
        keyword: 'additionalProperties',
      },
      {
        label: 'unknown order status',
        body: { ...referenceOrder, status: 'unknown' },
        keyword: 'enum',
      },
      {
        label: 'negative event count',
        body: { ...referenceOrder, paymentEvents: -1 },
        keyword: 'minimum',
      },
    ]);
  });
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
  const unavailableDeliveries = 1;
  await controlClient.configurePaymentOutage(product.tenantId, order.id, unavailableDeliveries);
  const event = {
    kind: 'deliverPayment',
    eventId: randomUUID(),
    orderId: order.id,
    status: 'paid',
  } as const;
  const providerToken = requireLocalCapability(frameworkConfig, 'providerToken');

  await test.step('Verify authorization and outage response contracts', async () => {
    const unauthorized = await rawContractRequest(tenant.buyerToken, event);
    expect(unauthorized.status).toBe(unauthorizedContract.status);
    expectAccepted(
      reviewedValidator(unauthorizedContract),
      unauthorized.body,
      'Unauthorized provider request',
    );
    const unavailable = await rawContractRequest(providerToken, event);
    expect(unavailable.status).toBe(outageContract.status);
    const validate = reviewedValidator(outageContract);
    expectAccepted(validate, unavailable.body, 'Temporary provider outage response');
    expectRejected(validate, errorControls);
  });

  await test.step('Verify the recovered delivery acceptance contract', async () => {
    const accepted = await rawContractRequest(providerToken, event);
    expect(accepted.status).toBe(acceptedContract.status);
    const validate = reviewedValidator(acceptedContract);
    expectAccepted(validate, accepted.body, 'Recovered payment acceptance response');
    expect(accepted.body).toEqual({ accepted: true });
    expectRejected(validate, [
      { label: 'wrong accepted type', body: { accepted: 'true' }, keyword: 'type' },
      { label: 'missing accepted value', body: {}, keyword: 'required' },
      {
        label: 'extra acceptance field',
        body: { accepted: true, detail: 'extra' },
        keyword: 'additionalProperties',
      },
      { label: 'false acceptance', body: { accepted: false }, keyword: 'enum' },
    ]);
  });
});
