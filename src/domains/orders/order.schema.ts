import { z } from 'zod';

export const orderSchema = z.object({
  id: z.string().min(1),
  tenantId: z.string().min(1),
  productId: z.string().min(1),
  status: z.enum(['pending', 'paid', 'failed']),
  priceInCents: z.number().int().positive(),
  paymentEvents: z.number().int().nonnegative().optional(),
});

export const orderDetailsSchema = orderSchema.extend({
  paymentEvents: z.number().int().nonnegative(),
});

export type Order = Readonly<z.infer<typeof orderSchema>>;
export type OrderDetails = Readonly<z.infer<typeof orderDetailsSchema>>;
