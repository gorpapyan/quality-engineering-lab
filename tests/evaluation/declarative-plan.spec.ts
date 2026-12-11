import { randomUUID } from 'node:crypto';

import { parseDeclarativePlan, type DeclarativePlan } from '../../evals/executable-plan.js';
import type { Product } from '../../src/domains/catalog/product.schema.js';
import type { BuyerClient } from '../../src/domains/orders/buyer.client.js';
import type { Order, OrderDetails } from '../../src/domains/orders/order.schema.js';
import type { PaymentEvent } from '../../src/domains/payments/payment.schema.js';
import type { ProviderClient } from '../../src/domains/payments/provider.client.js';
import { expect, test } from '../../src/fixtures/test.fixture.js';

type FailureId = 'replay-id' | 'payment-effects' | 'order-status' | 'db-payment';
type FixtureInputs = {
  product: Product;
  buyerClient: BuyerClient;
  providerClient: ProviderClient;
  databaseVerifier: {
    paymentState(
      tenantId: string,
      orderId: string,
    ): Promise<{ status: string; paymentEffects: number; uniqueEvents: number }>;
  };
};

function requireValue<T>(value: T | undefined): T {
  if (value === undefined)
    throw new Error('Declarative operation prerequisites were not satisfied');
  return value;
}

function assertResult(matches: boolean, failureId: FailureId): void {
  if (!matches) throw new Error(`QE_EVAL_ASSERTION:${failureId}`);
}

function readPlan(): DeclarativePlan {
  const input = process.env.QE_EVAL_PLAN;
  if (
    process.env.QE_EVAL_MODE !== 'declarative' ||
    !input ||
    Buffer.byteLength(input, 'utf8') > 16_384
  ) {
    throw new Error('Expected a bounded declarative evaluation plan');
  }
  const parsed: unknown = JSON.parse(input);
  return parseDeclarativePlan(parsed);
}

async function execute(plan: DeclarativePlan, fixtures: FixtureInputs): Promise<number> {
  const key = randomUUID();
  const { product, buyerClient, providerClient, databaseVerifier } = fixtures;
  let created: Order | undefined;
  let replayed: Order | undefined;
  let captured: OrderDetails | undefined;
  let event: PaymentEvent | undefined;
  let assertions = 0;
  for (const step of plan.steps) {
    switch (step.action) {
      case 'create-order':
        created = await buyerClient.createOrder(product.id, key);
        break;
      case 'replay-order':
        requireValue(created);
        replayed = await buyerClient.createOrder(product.id, key);
        captured = undefined;
        break;
      case 'deliver-payment':
        event = { eventId: randomUUID(), orderId: requireValue(created).id, status: step.status };
        await providerClient.deliverPayment(event);
        captured = undefined;
        break;
      case 'replay-payment':
        await providerClient.deliverPayment(requireValue(event));
        captured = undefined;
        break;
      case 'read-order':
        captured = await buyerClient.getOrder(requireValue(created).id);
        break;
      case 'assert-replay-id':
        assertResult(requireValue(created).id === requireValue(replayed).id, 'replay-id');
        assertions++;
        break;
      case 'assert-status':
        assertResult(requireValue(captured).status === step.expected, 'order-status');
        assertions++;
        break;
      case 'assert-payment-effects':
        assertResult(requireValue(captured).paymentEvents === step.expected, 'payment-effects');
        assertions++;
        break;
      case 'assert-db-payment': {
        const state = await databaseVerifier.paymentState(
          product.tenantId,
          requireValue(created).id,
        );
        assertResult(
          state.status === step.expected.status &&
            state.paymentEffects === step.expected.effects &&
            state.uniqueEvents === step.expected.uniqueEvents,
          'db-payment',
        );
        assertions++;
        break;
      }
      default: {
        const invalid: never = step;
        throw new Error(`Unsupported declarative action: ${typeof invalid}`);
      }
    }
  }
  return assertions;
}

const plan = readPlan();

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

test('trusted declarative evaluation', async ({
  product,
  buyerClient,
  providerClient,
  databaseVerifier,
}) => {
  const assertions = await execute(plan, {
    product,
    buyerClient,
    providerClient,
    databaseVerifier,
  });
  expect(assertions).toBeGreaterThan(0);
});
