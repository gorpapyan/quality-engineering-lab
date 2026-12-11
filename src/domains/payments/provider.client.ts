import type { Transport } from '../../core/transport.js';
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

  #deliver(event: PaymentEvent) {
    return {
      method: 'POST',
      route: '/webhooks/payments',
      path: '/webhooks/payments',
      data: event,
    } as const;
  }
}
