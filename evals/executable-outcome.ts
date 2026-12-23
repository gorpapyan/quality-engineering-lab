import { z } from 'zod';

export const failureIdSchema = z.enum([
  'replay-id',
  'payment-effects',
  'order-status',
  'db-payment',
]);
export const incompleteReasonSchema = z.enum([
  'invalid-plan',
  'invalid-runner-configuration',
  'invalid-evidence',
  'deadline',
  'cancelled',
  'infrastructure',
  'cleanup',
]);

export const executionOutcomeSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('passed') }),
  z.strictObject({ status: z.literal('failed'), observedFailureId: failureIdSchema }),
  z.strictObject({ status: z.literal('skipped'), reason: incompleteReasonSchema }),
]);
export type ExecutionOutcome = z.infer<typeof executionOutcomeSchema>;

export function incomplete(reason: z.infer<typeof incompleteReasonSchema>): ExecutionOutcome {
  return { status: 'skipped', reason };
}
