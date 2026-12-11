import { z } from 'zod';

export const tenantSchema = z.object({
  tenantId: z.string().min(1),
  merchantToken: z.string().min(1),
  buyerToken: z.string().min(1),
  productId: z.string().min(1),
  priceInCents: z.number().int().positive(),
});

export type Tenant = Readonly<z.infer<typeof tenantSchema>>;
