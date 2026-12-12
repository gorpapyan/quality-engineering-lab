import { expect, test } from '@playwright/test';

import type { PaymentEvent } from '../../src/domains/payments/payment.schema.js';
import { PaymentDeliveryWorkflow } from '../../src/workflows/payment-delivery.workflow.js';

const event = Object.freeze({ eventId: 'event-1', orderId: 'order-1', status: 'paid' } as const);

test('explicit retry policy retains immutable event identity and bounded schedule', async () => {
  const received: PaymentEvent[] = [];
  const responseCodes = [503, 503, 200];
  const workflow = new PaymentDeliveryWorkflow({
    simulateDeliveryStatus: (attempt) => {
      received.push(attempt);
      return Promise.resolve(responseCodes[received.length - 1] ?? 500);
    },
  });
  const waits: number[] = [];
  const result = await workflow.deliver(event, (ms) => {
    waits.push(ms);
    return Promise.resolve();
  });
  expect(result).toEqual({ outcome: 'accepted', statuses: [503, 503, 200] });
  expect(received).toEqual([event, event, event]);
  expect(received.every((value) => value === received[0] && Object.isFrozen(value))).toBe(true);
  expect(waits).toEqual([100, 200]);
});

test('permanent response does not retry', async () => {
  let calls = 0;
  const workflow = new PaymentDeliveryWorkflow({
    simulateDeliveryStatus: () => {
      calls++;
      return Promise.resolve(409);
    },
  });
  const result = await workflow.deliver(event, () => Promise.reject(new Error('unexpected retry')));
  expect(result).toEqual({ outcome: 'rejected', statuses: [409] });
  expect(calls).toBe(1);
});

test('unknown network outcome is surfaced, not automatically retried', async () => {
  const failure = new Error('network');
  let calls = 0;
  const workflow = new PaymentDeliveryWorkflow({
    simulateDeliveryStatus: () => {
      calls++;
      return Promise.reject(failure);
    },
  });
  await expect(workflow.deliver(event)).rejects.toBe(failure);
  expect(calls).toBe(1);
});

test('scheduler failure aborts delivery without another request', async () => {
  let calls = 0;
  const workflow = new PaymentDeliveryWorkflow({
    simulateDeliveryStatus: () => {
      calls++;
      return Promise.resolve(503);
    },
  });
  await expect(
    workflow.deliver(event, () => Promise.reject(new Error('scheduler'))),
  ).rejects.toThrow('scheduler');
  expect(calls).toBe(1);
});
