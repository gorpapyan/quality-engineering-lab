import { z } from 'zod';
import { mergedSummarySchema, shardSummarySchema } from './report-metrics.ts';

// Match only the pinned reporter's opaque IDs and our named projects; never accept titles or paths.
const testId = z.string().regex(/^[a-f0-9]{20}-[a-f0-9]{20}$/u);
const project = z.enum([
  'framework',
  'agents',
  'api',
  'contracts',
  'ui',
  'journeys',
  'ui-firefox',
  'ui-webkit',
  'staging',
]);
const inventoryIdentity = z.strictObject({ id: testId, project });
const inventory = z.strictObject({ tests: z.array(inventoryIdentity).min(1) });
const validIdentity = (row: { id: string; project: string }): boolean =>
  testId.safeParse(row.id).success && project.safeParse(row.project).success;
function validInventoryKey(key: string): boolean {
  const [namespace, id, ...remainder] = key.split('/');
  return (
    remainder.length === 0 &&
    namespace !== undefined &&
    project.safeParse(namespace).success &&
    testId.safeParse(id).success
  );
}

const failureMarkers = {
  'price-not-persisted': 'CAT-1 durable price',
  'authorization-status-drift': 'AUTH-1 GET denial',
  'duplicate-payment-effect': 'PAY-1 unique payment effect',
  'order-replay-creates-duplicate': 'ORD-1 same order ID on replay',
  'pending-after-failed-payment': 'PAY-2 persisted failed status',
  'provider-recovery-drops-event': 'PAY-5 recovered payment persisted',
  'order-replay-hides-duplicate': 'ORD-1 exactly one persisted order',
  'checkout-connection-error-copy': 'PAY-6 intended checkout recovery error',
  'order-replay-uses-current-price': 'ORD-2 immutable replay price',
  'failed-payment-rendered-as-paid': 'PAY-2 failed browser status',
} as const;
const defect = z
  .strictObject({
    defect: z.enum(Object.keys(failureMarkers)),
    confirmed: z.literal(true),
    expectedFailure: z.string(),
  })
  .refine(
    (row) =>
      Object.hasOwn(failureMarkers, row.defect) &&
      Object.entries(failureMarkers).some(
        ([key, marker]) => key === row.defect && marker === row.expectedFailure,
      ),
  );
const defects = z
  .array(defect)
  .length(Object.keys(failureMarkers).length)
  .refine((rows) => new Set(rows.map((row) => row.defect)).size === rows.length);

export function isAllowedPublicArtifact(value: unknown): boolean {
  if (inventory.safeParse(value).success || defects.safeParse(value).success) return true;
  const shard = shardSummarySchema.safeParse(value);
  if (shard.success) return shard.data.provenance !== null && shard.data.tests.every(validIdentity);
  const merged = mergedSummarySchema.safeParse(value);
  return (
    merged.success &&
    merged.data.testsById.every(validIdentity) &&
    merged.data.missing.every(validInventoryKey) &&
    merged.data.unexpected.every(validInventoryKey)
  );
}
