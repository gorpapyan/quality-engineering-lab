import type { Transport } from '../../core/transport.js';
import { orderEndpoints } from './order.endpoints.js';
import { orderDetailsSchema, orderSchema, type Order, type OrderDetails } from './order.schema.js';

export class BuyerClient {
  readonly #transport: Transport;

  constructor(transport: Transport) {
    this.#transport = transport;
  }

  createOrder(productId: string, idempotencyKey: string): Promise<Order> {
    return this.#transport.json(this.#create(productId, idempotencyKey), [200, 201], orderSchema);
  }

  createOrderStatus(productId: string, idempotencyKey: string): Promise<number> {
    return this.#transport.status(this.#create(productId, idempotencyKey));
  }

  getOrder(orderId: string): Promise<OrderDetails> {
    return this.#transport.json(this.#get(orderId), [200], orderDetailsSchema);
  }

  getOrderStatus(orderId: string): Promise<number> {
    return this.#transport.status(this.#get(orderId));
  }

  #create(productId: string, idempotencyKey: string) {
    return orderEndpoints.create.request({}, { idempotencyKey, data: { productId } });
  }

  #get(orderId: string) {
    return orderEndpoints.get.request({ id: orderId });
  }
}
