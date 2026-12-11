import { pathSegment, type Transport } from '../../core/transport.js';
import { productSchema, type Product } from './product.schema.js';

export class CatalogClient {
  readonly #transport: Transport;

  constructor(transport: Transport) {
    this.#transport = transport;
  }

  getProduct(productId: string): Promise<Product> {
    return this.#transport.json(this.#get(productId), [200], productSchema);
  }

  getProductStatus(productId: string): Promise<number> {
    return this.#transport.status(this.#get(productId));
  }

  updatePrice(productId: string, priceInCents: number): Promise<Product> {
    return this.#transport.json(this.#update(productId, priceInCents), [200], productSchema);
  }

  updatePriceStatus(productId: string, priceInCents: number): Promise<number> {
    return this.#transport.status(this.#update(productId, priceInCents));
  }

  #get(productId: string) {
    return {
      method: 'GET',
      route: '/products/:id',
      path: `/products/${pathSegment(productId)}`,
    } as const;
  }

  #update(productId: string, priceInCents: number) {
    return { ...this.#get(productId), method: 'PATCH', data: { priceInCents } } as const;
  }
}
