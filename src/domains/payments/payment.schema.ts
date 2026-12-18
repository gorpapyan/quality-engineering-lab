import { z } from 'zod';

export const paymentReceiptSchema = z.strictObject({ accepted: z.literal(true) });

export type PaymentReceipt = Readonly<z.infer<typeof paymentReceiptSchema>>;

export type PaymentEvent = Readonly<{
  eventId: string;
  orderId: string;
  status: 'paid' | 'failed';
}>;
