import type { BuyerClient } from '../domains/orders/buyer.client.js';
import type { ProviderClient } from '../domains/payments/provider.client.js';

type OrderCreationReceipt = Readonly<{ orderId: string; creationPriceInCents: number }>;

export class CheckoutWorkflow {
  constructor(
    private readonly buyer: BuyerClient,
    private readonly provider: ProviderClient,
  ) {}
  /** Returns creation facts only. Re-read the order to observe the final payment state. */
  async placeAndReportPayment(
    productId: string,
    key: string,
    eventId: string,
    status: 'paid' | 'failed',
  ): Promise<OrderCreationReceipt> {
    const order = await this.buyer.createOrder(productId, key);
    await this.provider.deliverPayment({ eventId, orderId: order.id, status });
    return { orderId: order.id, creationPriceInCents: order.priceInCents };
  }
}
