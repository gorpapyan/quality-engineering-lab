import type { Transport } from '../../core/transport.js';
import { paymentEndpoints } from './payment.endpoints.js';
import { paymentReceiptSchema, type PaymentEvent, type PaymentReceipt } from './payment.schema.js';

export class ProviderClient {
  readonly #transport: Transport;

  constructor(transport: Transport) {
    this.#transport = transport;
  }

  deliverPayment(event: PaymentEvent): Promise<PaymentReceipt> {
    return this.#transport.json(this.#deliver(event), [200, 202], paymentReceiptSchema);
  }

  deliverPaymentStatus(event: PaymentEvent): Promise<number> {
    return this.#transport.status(this.#deliver(event));
  }

  /** One explicit synthetic delivery attempt, with fault injection restricted to the lab. */
  simulateDeliveryStatus(event: PaymentEvent): Promise<number> {
    return this.#transport.status(paymentEndpoints.simulateDelivery.request({}, { data: event }));
  }

  #deliver(event: PaymentEvent) {
    return paymentEndpoints.deliver.request({}, { data: event });
  }
}
