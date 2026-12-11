import { z } from 'zod';

export const productSchema = z.object({
  id: z.string().min(1),
  tenantId: z.string().min(1),
  priceInCents: z.number().int().positive(),
});

export type Product = Readonly<z.infer<typeof productSchema>>;
