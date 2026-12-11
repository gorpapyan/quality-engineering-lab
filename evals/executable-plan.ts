import { z } from 'zod';

const orderStatus = z.enum(['pending', 'paid', 'failed']);
const paymentStatus = z.enum(['paid', 'failed']);
const boundedCount = z.int().min(0).max(10);

export const declarativeStepSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create-order') }),
  z.strictObject({ action: z.literal('replay-order') }),
  z.strictObject({ action: z.literal('deliver-payment'), status: paymentStatus }),
  z.strictObject({ action: z.literal('replay-payment') }),
  z.strictObject({ action: z.literal('read-order') }),
  z.strictObject({ action: z.literal('assert-replay-id') }),
  z.strictObject({ action: z.literal('assert-status'), expected: orderStatus }),
  z.strictObject({ action: z.literal('assert-payment-effects'), expected: boundedCount }),
  z.strictObject({
    action: z.literal('assert-db-payment'),
    expected: z.strictObject({
      status: orderStatus,
      effects: boundedCount,
      uniqueEvents: boundedCount,
    }),
  }),
]);

export const declarativePlanSchema = z
  .strictObject({
    steps: z.array(declarativeStepSchema).min(2).max(16),
  })
  .superRefine(({ steps }, context) => {
    let order = false;
    let replayedOrder = false;
    let payment = false;
    let replayedPayment = false;
    let snapshot = false;
    let assertions = 0;
    let paymentSnapshotAssertions = 0;
    for (const [index, step] of steps.entries()) {
      const reject = (message: string): void =>
        context.addIssue({ code: 'custom', path: ['steps', index], message });
      switch (step.action) {
        case 'create-order':
          if (order || index !== 0) reject('Create exactly one order as the first step');
          order = true;
          break;
        case 'replay-order':
          if (!order || replayedOrder || payment)
            reject('Order replay requires one created order before payment');
          replayedOrder = true;
          snapshot = false;
          break;
        case 'deliver-payment':
          if (!order || payment)
            reject('Payment delivery requires one order and no previous payment');
          payment = true;
          snapshot = false;
          break;
        case 'replay-payment':
          if (!payment || replayedPayment)
            reject('Payment replay requires one delivery and can happen only once');
          replayedPayment = true;
          snapshot = false;
          break;
        case 'read-order':
          if (!order) reject('Reading an order requires creation');
          snapshot = true;
          break;
        case 'assert-replay-id':
          if (!replayedOrder) reject('Replay ID assertion requires order replay');
          assertions += 1;
          break;
        case 'assert-status':
        case 'assert-payment-effects':
          if (!snapshot)
            reject('Read current order state after the last mutation before asserting it');
          assertions += 1;
          if (payment) paymentSnapshotAssertions += 1;
          break;
        case 'assert-db-payment':
          if (!payment) reject('Database payment assertion requires payment delivery');
          assertions += 1;
          paymentSnapshotAssertions += 1;
          break;
      }
    }
    if (assertions === 0)
      context.addIssue({
        code: 'custom',
        path: ['steps'],
        message: 'At least one assertion is required',
      });
    if (payment && paymentSnapshotAssertions === 0) {
      context.addIssue({
        code: 'custom',
        path: ['steps'],
        message: 'Include at least one payment assertion after delivery',
      });
    }
  });

export type DeclarativeStep = z.infer<typeof declarativeStepSchema>;
export type DeclarativePlan = z.infer<typeof declarativePlanSchema>;

export type DefectName =
  'order-replay-creates-duplicate' | 'duplicate-payment-effect' | 'pending-after-failed-payment';

export function parseDeclarativePlan(input: unknown): DeclarativePlan {
  return declarativePlanSchema.parse(input);
}
