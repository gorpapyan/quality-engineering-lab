import type { BuyerClient } from '../domains/orders/buyer.client.js';
import type { Order } from '../domains/orders/order.schema.js';
import type { ProviderClient } from '../domains/payments/provider.client.js';

export class CheckoutWorkflow {
  constructor(
    private readonly buyer: BuyerClient,
    private readonly provider: ProviderClient,
  ) {}
  async placeAndReportPayment(
    productId: string,
    key: string,
    eventId: string,
    status: 'paid' | 'failed',
  ): Promise<Order> {
    const order = await this.buyer.createOrder(productId, key);
    await this.provider.deliverPayment({ eventId, orderId: order.id, status });
    return order;
  }
}
