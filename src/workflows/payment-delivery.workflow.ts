import { setTimeout as delay } from 'node:timers/promises';

import type { PaymentEvent } from '../domains/payments/payment.schema.js';
import type { ProviderClient } from '../domains/payments/provider.client.js';

type DeliveryResult = Readonly<{
  outcome: 'accepted' | 'exhausted' | 'rejected';
  statuses: readonly number[];
}>;
type RetryScheduler = (delayMs: number) => Promise<void>;
const retryDelaysMs = [100, 200] as const;

/** Simulate an explicit provider-side retry policy; only a 503 is retryable.
 * A single immutable event is reused; the injected scheduler permits deterministic verification.
 * The transport retains its existing per-request timeout and never retries implicitly.
 */
export class PaymentDeliveryWorkflow {
  constructor(private readonly provider: Pick<ProviderClient, 'simulateDeliveryStatus'>) {}

  async deliver(
    event: PaymentEvent,
    schedule: RetryScheduler = async (delayMs) => {
      await delay(delayMs);
    },
  ): Promise<DeliveryResult> {
    const immutableEvent = Object.freeze({ ...event });
    const statuses: number[] = [];
    for (const waitMs of [...retryDelaysMs, undefined]) {
      const status = await this.provider.simulateDeliveryStatus(immutableEvent);
      statuses.push(status);
      if (status === 200 || status === 202) return { outcome: 'accepted', statuses };
      if (status !== 503) return { outcome: 'rejected', statuses };
      if (waitMs === undefined) return { outcome: 'exhausted', statuses };
      await schedule(waitMs);
    }
    throw new Error('Invalid payment delivery policy');
  }
}
