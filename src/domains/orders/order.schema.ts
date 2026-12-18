import { z } from 'zod';

export const orderSchema = z.strictObject({
  id: z.guid(),
  tenantId: z.guid(),
  productId: z.guid(),
  status: z.enum(['pending', 'paid', 'failed']),
  priceInCents: z.int32().positive(),
  paymentEvents: z.number().int().nonnegative(),
});

// Creation, replay and retrieval share the same reviewed Order contract.
export const orderDetailsSchema = orderSchema;

export type Order = Readonly<z.infer<typeof orderSchema>>;
export type OrderDetails = Readonly<z.infer<typeof orderDetailsSchema>>;
