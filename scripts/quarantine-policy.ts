import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { ReportingError } from './report-metrics.ts';
import type { TestIdentity } from './test-inventory.ts';

const dayMs = 86_400_000;
const policySchema = z.strictObject({
  schemaVersion: z.literal(1),
  tests: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-f0-9]{20}-[a-f0-9]{20}$/),
        project: z.enum(['api', 'contracts', 'ui', 'journeys']),
        owner: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/),
        issue: z.int().positive(),
        reason: z
          .string()
          .trim()
          .min(12)
          .max(240)
          .regex(/^[^\p{Cc}]+$/u),
        recorded: z.iso.date(),
        expires: z.iso.date(),
      }),
    )
    .max(50),
});

function key(test: TestIdentity): string {
  return `${test.project}/${test.id}`;
}

/** Quarantine is for triage only. It never changes test discovery, execution, or gating. */
export function validateQuarantine(
  input: unknown,
  inventory: readonly TestIdentity[],
  now: Date,
): number {
  const result = policySchema.safeParse(input);
  if (!result.success) throw new ReportingError('Invalid quarantine manifest');
  if (!Number.isFinite(now.getTime())) throw new ReportingError('Invalid quarantine review date');
  const known = new Set(inventory.map(key));
  const tracked = new Set<string>();
  for (const row of result.data.tests) {
    const identity = key(row);
    if (!known.has(identity) || tracked.has(identity)) {
      throw new ReportingError('Quarantine manifest includes duplicate or absent test identities');
    }
    const recorded = Date.parse(row.recorded);
    const expires = Date.parse(row.expires);
    const window = expires - recorded;
    if (
      recorded > now.getTime() ||
      expires <= now.getTime() ||
      window <= 0 ||
      window > 30 * dayMs
    ) {
      throw new ReportingError('Quarantine entry expired or outside its 30-day review window');
    }
    tracked.add(identity);
  }
  return tracked.size;
}

export async function loadQuarantineManifest(): Promise<unknown> {
  try {
    return JSON.parse(
      await readFile(new URL('../config/quarantine.json', import.meta.url), 'utf8'),
    );
  } catch {
    throw new ReportingError('Quarantine manifest missing, unreadable, or invalid JSON');
  }
}
