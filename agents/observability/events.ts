import { z } from 'zod';

import { coordinatorPolicyRevision } from '../guardrails/coordinator-policy.ts';

const stage = z.enum([
  'plan',
  'plan-approval',
  'propose',
  'validate',
  'investigate',
  'repair',
  'review',
  'merge-approval',
  'done',
  'stopped',
]);
const role = z.enum(['analyst', 'engineer', 'reviewer', 'investigator', 'maintainer']);
const action = z.enum(['approve-plan', 'approve-merge', 'validate-proposal']);
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const call = z.int().min(1).max(5);

export const safeStopReasonSchema = z.enum([
  'invalid-workflow-budget',
  'duplicate-requirement-ids',
  'ungrounded-risk-plan',
  'plan-not-approved',
  'forbidden-proposal',
  'unsupported-diagnosis',
  'repair-not-authorized',
  'repair-did-not-pass',
  'review-not-approved',
  'merge-not-approved',
  'illegal-transition',
  'deadline-exceeded',
  'call-budget-exceeded',
  'output-budget-exceeded',
  'invalid-agent-output',
  'invalid-agent-context',
  'unauthorized-provider-role',
  'unauthorized-host-action',
  'workflow-error',
]);

export type StopReason = z.infer<typeof safeStopReasonSchema>;

export function safeStopReason(error: unknown): StopReason {
  const parsed = safeStopReasonSchema.safeParse(error instanceof Error ? error.message : error);
  return parsed.success ? parsed.data : 'workflow-error';
}

const terminal = z.strictObject({
  event: z.literal('terminal'),
  stage,
  outcome: z.enum(['approved-proposal', 'stopped']),
  reason: z.union([z.literal('completed'), safeStopReasonSchema]),
  calls: z.int().min(0).max(5),
  outputBytes: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
});
const variants = [
  z.strictObject({ event: z.literal('enter'), stage }),
  z.strictObject({
    event: z.literal('provider-request'),
    stage,
    role,
    call,
    promptId: z.templateLiteral(['coordinator.', role]),
    promptRevision: z.int().positive().max(1_000_000),
    promptSha256: digest,
    outputSchemaVersion: z.enum([
      'risk-analysis.v1',
      'test-edits.v1',
      'proposal-review.v1',
      'diagnosis.v1',
    ]),
    schemaSha256: digest,
  }),
  z.strictObject({
    event: z.literal('provider-result'),
    stage,
    role,
    call,
    outcome: z.enum(['accepted', 'rejected']),
  }),
  z.strictObject({ event: z.literal('host-request'), stage, action }),
  z.strictObject({
    event: z.literal('host-result'),
    stage,
    action,
    outcome: z.enum(['approved', 'denied', 'pass', 'fail', 'error']),
  }),
  z.strictObject({
    event: z.literal('policy'),
    stage,
    check: z.enum(['grounding', 'proposal', 'diagnosis', 'repair', 'review']),
    outcome: z.enum(['allow', 'deny']),
  }),
  terminal,
] as const;
export const traceEventInputSchema = z.discriminatedUnion('event', variants);
export type TraceEventInput = z.infer<typeof traceEventInputSchema>;

const envelope = {
  version: z.literal(1),
  runId: z.uuid(),
  sequence: z.int().min(1).max(128),
  durationMs: z.int().min(0).max(60_000),
  policyRevision: z.literal(coordinatorPolicyRevision),
};
export const traceEventSchema = z.discriminatedUnion('event', [
  variants[0].extend(envelope),
  variants[1].extend(envelope),
  variants[2].extend(envelope),
  variants[3].extend(envelope),
  variants[4].extend(envelope),
  variants[5].extend(envelope),
  variants[6].extend(envelope),
]);
export type TraceEvent = z.infer<typeof traceEventSchema>;

export function createTraceRecorder(runId: string): {
  record: (input: TraceEventInput) => void;
  snapshot: () => readonly TraceEvent[];
} {
  const id = envelope.runId.parse(runId);
  const start = performance.now();
  const events: TraceEvent[] = [];
  return {
    record(input) {
      if (events.at(-1)?.event === 'terminal') throw new Error('trace-already-terminal');
      const event = traceEventSchema.parse({
        ...traceEventInputSchema.parse(input),
        version: 1,
        runId: id,
        sequence: events.length + 1,
        durationMs: Math.min(60_000, Math.max(0, Math.floor(performance.now() - start))),
        policyRevision: coordinatorPolicyRevision,
      });
      events.push(Object.freeze(event));
    },
    snapshot: () => Object.freeze(events.slice()),
  };
}
